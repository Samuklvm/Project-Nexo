/*
 * Vigia dos processos do Nexo (v0.11.18, item 69): percebe quando um processo caiu, travou ou inchou e o traz de volta.
 *
 * createWatchdog({ tela, utility, registrar, crumb, perguntar, metricas, podeReiniciar, ... }) →
 *   telaCaiu(detalhes)      render-process-gone: recarrega a tela; na 3ª queda em 5 min para de insistir e pergunta
 *   processoCaiu(detalhes)  child-process-gone: confere o processo auxiliar (o 'exit' dele pode dar código 0 numa queda)
 *   travou() / voltou()     unresponsive / responsive: 15 s depois ainda travada, pergunta (na frente) ou recarrega
 *                           (escondida, depois de 60 s)
 *   dormiu()                o PC suspendeu: o tempo dormindo não conta como tela travada
 *   mostrou()               a janela apareceu: faz a pergunta que ficou esperando
 *   conferirMemoria()       a cada 5 min: avisa acima de 1,5 GB e reinicia o processo auxiliar que passou de 700 MB
 *                           em duas leituras seguidas (a memória do Cortex está no disco: ele volta de onde parou)
 *
 * tela: { recarregar(), derrubar(), naFrente(), visivel() }. perguntar(tipo) → 'recarregar' | 'reabrir' | 'esperar'.
 * Aqui só se decide; quem mexe no Electron é electron/ipc/vida.cjs.
 */
'use strict';

const { memoryAlarm } = require('../watch-main.cjs');

const MAX_QUEDAS = 3;
const JANELA_QUEDAS_MS = 5 * 60 * 1000;
const TRAVADA_MS = 15 * 1000;
const TRAVADA_ESCONDIDA_MS = 60 * 1000;
const MEMORIA_CADA_MS = 5 * 60 * 1000;
const UTILITY_MAX_MB = 700;
const NOME_UTILITY = 'Nexo Utility';

function createWatchdog({
  tela, utility = null, registrar = () => {}, crumb = () => {}, perguntar = async () => 'esperar', reabrir = () => {},
  metricas = () => [], podeReiniciar = () => true, saindo = () => false, now = Date.now, agendar = setTimeout, cancelar = clearTimeout
}) {
  const quedas = [];
  let relogio = null;
  let derrubada = false; // a queda que o próprio vigia provocou para recarregar uma tela travada
  let pendente = null; // pergunta que espera a janela aparecer
  let perguntando = false;
  let pesado = 0;
  let avisouMemoria = false;

  async function responder(tipo) {
    if (perguntando) return;
    if (!tela.visivel()) { pendente = tipo; return; }
    perguntando = true;
    pendente = null;
    let resposta = 'esperar';
    try { resposta = await perguntar(tipo); } catch { /* sem diálogo: espera */ } finally { perguntando = false; }
    if (resposta === 'reabrir') { reabrir(); return; }
    // enquanto a pergunta estava aberta a tela pode ter voltado sozinha: recarregar jogaria fora o que a pessoa fazia
    if (tipo === 'travada') { if (resposta === 'recarregar' && relogio !== null) recarregarTravada(); else if (relogio !== null) vigiarTravada(); return; }
    if (resposta === 'recarregar') { quedas.length = 0; tela.recarregar(); }
  }

  function telaCaiu(detalhes = {}) {
    if (saindo() || detalhes.reason === 'clean-exit') return 'ignorada';
    voltou();
    if (derrubada) { derrubada = false; tela.recarregar(); return 'recarregada'; }
    const t = now();
    quedas.push(t);
    while (t - quedas[0] > JANELA_QUEDAS_MS) quedas.shift();
    if (quedas.length >= MAX_QUEDAS) {
      registrar({ source: 'processo', level: 'erro', message: 'A tela do Nexo caiu várias vezes seguidas', context: { quedas: quedas.length, motivo: detalhes.reason } });
      void responder('caiu');
      return 'desistiu';
    }
    crumb('vigia', 'tela', `recarregou (${detalhes.reason || '?'})`);
    tela.recarregar();
    return 'recarregada';
  }

  function processoCaiu(detalhes = {}) {
    if (saindo() || detalhes.type !== 'Utility' || ![detalhes.name, detalhes.serviceName].includes(NOME_UTILITY)) return false;
    utility?.sumiu?.(detalhes.reason);
    return true;
  }

  function recarregarTravada() {
    voltou();
    derrubada = true;
    crumb('vigia', 'tela', 'recarregou a tela travada');
    try { tela.derrubar(); } catch { derrubada = false; }
  }
  function vigiarTravada(ms = TRAVADA_MS) {
    cancelar(relogio);
    relogio = agendar(() => {
      if (saindo()) return;
      if (tela.naFrente()) { void responder('travada'); return; }
      // escondida ou atrás de um jogo: nada de janela por cima; só recarrega se ninguém está vendo
      if (ms < TRAVADA_ESCONDIDA_MS) { vigiarTravada(TRAVADA_ESCONDIDA_MS); return; }
      if (tela.visivel()) vigiarTravada(); else recarregarTravada();
    }, ms);
    relogio?.unref?.();
  }
  const travou = () => { if (relogio === null) vigiarTravada(); };
  function voltou() { cancelar(relogio); relogio = null; }

  function conferirMemoria() {
    let lista = [];
    try { lista = metricas() || []; } catch { return null; }
    const alarme = memoryAlarm(lista);
    if (alarme && !avisouMemoria) {
      avisouMemoria = true;
      registrar({ source: 'principal', level: 'aviso', message: 'O Nexo está usando muita memória', context: { ...alarme, vigia: 'memoria-alta' } });
    }
    const pid = utility?.status?.().pid;
    const mb = pid ? (Number(lista.find((m) => m.pid === pid)?.memory?.workingSetSize) || 0) / 1024 : 0;
    pesado = mb > UTILITY_MAX_MB ? pesado + 1 : 0;
    if (pesado < 2 || !podeReiniciar()) return alarme;
    pesado = 0;
    registrar({ source: 'processo', level: 'aviso', message: 'O processo auxiliar do Nexo passou do limite de memória e foi reiniciado', context: { mb: Math.round(mb), vigia: 'memoria-alta' } });
    utility?.reiniciar();
    return alarme;
  }

  return {
    telaCaiu, processoCaiu, travou, voltou, conferirMemoria,
    dormiu: () => { if (relogio !== null) vigiarTravada(); },
    mostrou: () => { if (pendente) void responder(pendente); }
  };
}

module.exports = { MAX_QUEDAS, JANELA_QUEDAS_MS, TRAVADA_MS, TRAVADA_ESCONDIDA_MS, MEMORIA_CADA_MS, UTILITY_MAX_MB, NOME_UTILITY, createWatchdog };
