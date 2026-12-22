/*
 * Busca por sentido (v0.11.19, fatia 19.1f): liga o modelo que a pessoa baixou à memória do Cortex.
 *
 *  - Em segundo plano, os textos da memória ganham vetor aos poucos: 8 por vez, com pausa, nunca com jogo aberto nem na
 *    bateria. Os mais novos primeiro. Poucos textos esperam juntar 8 (ou 1 h): abrir o modelo por um só não vale.
 *  - Na Conversa, a pergunta vira vetor na hora. Se o motor demorar (a primeira pergunta depois de um tempo parado), a
 *    resposta não espera: a busca por palavras segue sozinha.
 *
 *  - Aberto, o modelo ocupa perto de 900 MB de RAM (medido) e solta tudo 2 min depois. Sem folga, ele nem abre.
 *
 *   createEmbeddings({ modelo, motor, cortex, podeTrabalhar, memoriaLivre }) → { daPergunta(texto), aquecer(), rodada(), comecar(), parar() }
 */
'use strict';

const LOTE = 8;
const ESPERA_MS = 2500; // quanto a Conversa espera pelo vetor da pergunta
const PAUSA_MS = 400; // entre um lote e outro
const RONDA_MS = 60000;
const JUNTAR_MS = 60 * 60000; // quanto um texto sozinho espera por companhia
const RAM_LIVRE_MIN = 2.5e9; // com menos do que isto livre, o modelo não abre
const FALHAS_MAX = 3; // falhou 3 vezes seguidas: só tenta de novo na próxima abertura do app

function createEmbeddings({ modelo, motor, cortex, podeTrabalhar, memoriaLivre = () => Infinity, now = Date.now, log = () => {}, esperaMs = ESPERA_MS, pausaMs = PAUSA_MS, rondaMs = RONDA_MS }) {
  let relogio = null;
  let andando = false;
  let falhas = 0;
  let ultima = -Infinity; // quando o último lote terminou
  const pronto = () => falhas < FALHAS_MAX && modelo.instalado() && (motor.vivo() || memoriaLivre() >= RAM_LIVRE_MIN);
  const falhou = (etapa, e) => { falhas += 1; log(etapa, e); };

  /** -> { vetor, modelo } para cortex.lembrar, ou {} quando não dá (sem modelo, erro, demora). */
  async function daPergunta(texto) {
    const pergunta = typeof texto === 'string' ? texto.trim().slice(0, 400) : '';
    if (!pergunta || !pronto()) return {};
    let limite;
    try {
      const demora = new Promise((resolve) => { limite = setTimeout(resolve, esperaMs, null); });
      const conta = motor.gerar([pergunta]);
      conta.catch(() => {}); // chegou tarde e falhou: ninguém mais espera por ela
      const vetores = await Promise.race([conta, demora]);
      return vetores?.[0] ? { vetor: vetores[0], modelo: modelo.id } : {};
    } catch (e) { falhou('pergunta', e); return {}; } finally { clearTimeout(limite); }
  }

  /** A pessoa começou a escrever: o motor já vai acordando. */
  function aquecer() {
    if (pronto() && !motor.vivo()) motor.gerar(['oi']).catch((e) => falhou('aquecer', e));
  }

  /** Um lote. -> quantos textos ganharam vetor (0: em dia, ou não é hora). */
  async function rodada() {
    if (!pronto() || !(await podeTrabalhar())) return 0;
    const itens = await cortex().vetoresPendentes({ modelo: modelo.id, limit: LOTE });
    if (!itens?.length) return 0;
    if (itens.length < LOTE && !motor.vivo() && now() - ultima < JUNTAR_MS) return 0;
    const vetores = await motor.gerar(itens.map((i) => i.texto));
    const gravou = await cortex().guardarVetores({ modelo: modelo.id, itens: itens.map((i, n) => ({ id: i.id, v: vetores[n] })) });
    falhas = 0;
    ultima = now();
    return gravou || 0;
  }

  async function ronda() {
    if (andando) return;
    andando = true;
    try {
      const lote = async () => (relogio ? rodada() : 0); // parou no meio: não pega outro lote
      let gravou = await lote();
      while (gravou > 0) {
        await new Promise((resolve) => { setTimeout(resolve, pausaMs); });
        gravou = await lote();
      }
    } catch (e) { falhou('indice', e); } finally { andando = false; }
  }

  function comecar() {
    if (relogio) return;
    ultima = now(); // o PC acabou de ligar: sem pressa por meia dúzia de textos
    relogio = setInterval(() => { void ronda(); }, rondaMs);
    relogio.unref?.();
  }
  function parar() {
    clearInterval(relogio);
    relogio = null;
    return motor.parar();
  }
  /** O modelo acabou de chegar: começa já, sem esperar a próxima ronda. */
  function chegou() { falhas = 0; ultima = -Infinity; void ronda(); }

  return { aquecer, chegou, comecar, daPergunta, parar, rodada };
}

module.exports = { createEmbeddings, JUNTAR_MS, LOTE, RAM_LIVRE_MIN };
