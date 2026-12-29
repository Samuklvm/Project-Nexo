/*
 * O Cortex visto do processo principal quando ele mora no processo auxiliar (v0.11.18, itens 1 e 17).
 *
 * criarHospedeiro({ host, config, deps, saude, ambiente, aoEmitir, aoViver, aoRegistrar, aoDesistir }) →
 *   abrir()   sobe o Cortex lá → { cortex, memoria } | null (flag desligada ou o processo não subiu: abra aqui mesmo)
 *   fechar()  fecha a memória e o processo; resolve quando ele saiu (ou em 2,5 s)
 *
 * ambiente(completo) devolve o retrato de agora; com `completo`, inclui a lista de jogos mesmo sem mudança.
 *
 * `cortex` tem os mesmos métodos do createCortex, mas todos devolvem promessa, menos settings() e rhythm(), que leem o
 * último espelho. Se o processo cair, o que estava no meio falha, o teste em andamento no PC é cancelado (o laboratório
 * volta ao original) e o Cortex reabre com o processo. Se ele desistir, ou a flag for desligada, aoDesistir() abre o
 * Cortex no processo principal: nunca os dois ao mesmo tempo.
 */
'use strict';

const { t } = require('../../src/i18n.js');
const { TIPO, criarPonte } = require('./ponte.cjs');

const AMBIENTE_MS = 2000;
/** Os métodos do createCortex que o app usa (tests/cortex-remoto.test.cjs confere com o Cortex de verdade). */
const METODOS = Object.freeze([
  'adotarMetodo', 'ajustarMetodos', 'answerTool', 'antesDaParada', 'approve', 'armExtremo', 'cancelActive', 'checkRhythm', 'convites',
  'consultar', 'coordenador', 'coordenar', 'deny', 'discoveries', 'encerrarParadas', 'gameSessionsSince', 'get', 'guardarVetores', 'healthView', 'horasLigado',
  'importLegacy', 'incidentes', 'jornal', 'jornalLido', 'labForRun', 'labMemory', 'labRemember', 'labRestart', 'lembrar', 'linhaDoTempo', 'list', 'metodos',
  'migrateLab', 'migrateSessions', 'observeDeep', 'observeEvent', 'observeHealth', 'observeIncidente', 'observeMinute',
  'observeOptimization', 'observePlan', 'observeQuick', 'observeSession', 'observeWhea', 'paginaDaMemoria', 'proposals', 'repouso', 'responderColateral',
  'responderConvite', 'retrato', 'sentir', 'sessionGet', 'sessionsPage', 'setSettings', 'sintesePronta', 'stats', 'testNow', 'testarMetodo', 'tick',
  'tom', 'toolAsk', 'vetoresPendentes', 'views'
]);
/** Quem chama estes não espera resposta: a falha vira registro, nunca uma rejeição solta. */
const SO_AVISA = /^(observe\w+|sentir|labRemember)$/;
const FORA = Object.freeze({ ativo: false, settings: { ativo: false, permission: 'observar' }, rhythm: { state: 'leve', get reason() { return t('cortex.ocupado.abrindo'); }, at: null, testando: null } });

function criarHospedeiro({ host, config, deps, saude = {}, ambiente, aoEmitir = () => {}, aoViver = () => {}, aoRegistrar = () => {}, aoDesistir = () => {}, tempo = { setInterval, clearInterval, setTimeout, clearTimeout } }) {
  let espelho = FORA;
  let relogio = null;
  let encerrado = false;
  let iniciado = false;
  let pronto = null; // promessa do Cortex aberto no processo de agora
  let volta = null; // quem espera o processo voltar depois de uma queda
  const saiu = [];

  const registrar = (message, level = 'aviso') => { try { aoRegistrar({ source: 'cortex', level, message, context: { etapa: 'processo-auxiliar' } }); } catch { /* registro indisponível */ } };

  async function atender(nome, args) {
    if (nome === 'espelho') { espelho = args[0] || FORA; return undefined; }
    if (nome === 'emitir') return aoEmitir(...args);
    if (nome === 'viver') { aoViver(...args); return undefined; }
    if (nome === 'registrar') return aoRegistrar(...args);
    const [grupo, metodo] = [nome.slice(0, nome.indexOf('.')), nome.slice(nome.indexOf('.') + 1)];
    const lista = grupo === 'dep' ? deps : grupo === 'saude' ? saude : null;
    if (!lista || !Object.prototype.hasOwnProperty.call(lista, metodo) || typeof lista[metodo] !== 'function') throw new Error(`pedido desconhecido do Cortex: ${nome}`);
    return lista[metodo](...args);
  }
  const ponte = criarPonte({ enviar: (msg) => { if (!host.enviar(msg)) throw new Error('o processo do Cortex não está no ar'); }, atender });

  const mandarAmbiente = () => { try { ponte.avisar('ambiente', [ambiente()]); } catch { /* sem leitura: o outro lado trata como pessoa no PC */ } };

  /** Abre o Cortex no processo que acabou de subir. O 'comecar' corre depois: ele já pode pedir coisas ao app. */
  function abrirLa() {
    const vez = (async () => {
      const r = await ponte.pedir('abrir', [{ ...config, tem: Object.keys(deps), saude: Object.keys(saude), ambiente: ambiente(true) }]);
      espelho = r.espelho || FORA;
      relogio = tempo.setInterval(mandarAmbiente, AMBIENTE_MS);
      relogio?.unref?.();
      return r;
    })();
    vez.catch(() => {});
    if (volta) { void vez.then(volta.resolve, volta.reject); volta = null; } else pronto = vez;
    if (iniciado) vez.then(() => ponte.pedir('comecar', [config.versao])).catch((erro) => registrar(`O Cortex não recomeçou no processo auxiliar: ${erro.message}`));
    return vez;
  }

  const caiuNoMeio = () => Object.assign(new Error(t('cortex.ocupado.reiniciouNoMeio')), { code: 'CORTEX_REINICIOU' });
  /** O processo saiu: solta quem esperava e corta o que o Cortex tinha mandado fazer no PC. */
  function limpar() {
    if (relogio) tempo.clearInterval(relogio);
    relogio = null;
    espelho = { ...espelho, rhythm: FORA.rhythm };
    ponte.encerrar(caiuNoMeio());
    volta?.reject(caiuNoMeio());
    pronto = new Promise((resolve, reject) => { volta = { resolve, reject }; });
    pronto.catch(() => {});
    for (const cortar of ['labCancel', 'deepCancel', 'cancelarPensar']) { try { deps[cortar]?.(); } catch { /* nada rodando */ } }
    for (const avisa of saiu.splice(0)) avisa();
  }

  function desistir(motivo) {
    if (encerrado) return;
    encerrado = true;
    volta?.reject(caiuNoMeio());
    host.desligarServico(TIPO);
    registrar(`O Cortex voltou para o processo principal: ${motivo}.`);
    aoDesistir();
  }

  function aoEvento(tipo) {
    if (tipo === 'subiu') { if (!encerrado) void abrirLa(); return; }
    if (!['caiu', 'desligado', 'saiu', 'desistiu'].includes(tipo)) return;
    if (tipo !== 'desistiu') limpar();
    if (!iniciado) return; // caiu antes de abrir: abrir() resolve
    if (tipo === 'desistiu') desistir('o processo auxiliar caiu vezes demais');
    if (tipo === 'desligado' && !host.status().ligado) desistir('a chave app.utilityWorker foi desligada');
  }

  function fachada() {
    const cortex = {
      get ativo() { return espelho.ativo; },
      settings: () => espelho.settings,
      rhythm: () => espelho.rhythm,
      start: async () => {},
      stop: () => {}
    };
    for (const metodo of METODOS) {
      cortex[metodo] = async (...args) => {
        try { await pronto; return await ponte.pedir(`cortex.${metodo}`, args); } catch (erro) {
          if (!SO_AVISA.test(metodo)) throw erro;
          registrar(`${metodo} não chegou ao Cortex: ${erro.message}`);
          return null;
        }
      };
    }
    return cortex;
  }
  const memoria = Object.fromEntries(['getMeta', 'setMeta', 'backup', 'reimportar', 'cura'].map((metodo) => [metodo, async (...args) => { await pronto; return ponte.pedir(`memoria.${metodo}`, args); }]));

  async function abrir() {
    host.ligarServico(TIPO, { receber: ponte.receber, aoEvento });
    if (!host.iniciar()) { encerrado = true; host.desligarServico(TIPO); return null; }
    try {
      const r = await (pronto || abrirLa());
      iniciado = true;
      return { cortex: fachada(), memoria: r.memoria ? memoria : null, comecar: () => ponte.pedir('comecar', [config.versao]) };
    } catch (erro) {
      registrar(`O Cortex não abriu no processo auxiliar: ${erro.message}`);
      encerrado = true;
      // só abre aqui depois que o outro processo largou o banco (se ele caiu, já largou)
      await ponte.pedir('largar').catch(() => {});
      if (relogio) tempo.clearInterval(relogio);
      host.desligarServico(TIPO);
      return null;
    }
  }

  function fechar() {
    encerrado = true;
    if (!host.status().pid) { host.desligarServico(TIPO); return Promise.resolve(); }
    return new Promise((resolve) => {
      const teto = tempo.setTimeout(resolve, 2500);
      saiu.push(() => { tempo.clearTimeout(teto); resolve(); });
      host.parar();
    }).finally(() => host.desligarServico(TIPO));
  }

  return { abrir, fechar };
}

module.exports = { METODOS, criarHospedeiro };
