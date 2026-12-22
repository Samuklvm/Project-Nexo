/*
 * O envio único do Nexo (0.11.18, itens 55 e 56): tira da fila (outbox.cjs) e manda para POST /v1/ingest em CBOR, com
 * Gzip acima de 1 KB e X-Payload-BLAKE3 do CBOR.
 *
 *  - Erros (P0) saem em segundos; o resumo do dia (P1) sai quando é guardado, no máximo a cada 2 h (quem controla é o
 *    cloud.cjs). Com um jogo na frente, nada sai: a fila espera, e volta de 5 a 45 s depois que ele sai da frente
 *    (sorteado, para os PCs não chegarem todos juntos).
 *  - Um envelope leva um tipo só: o e-mail que a pessoa deixou nos erros nunca viaja junto da telemetria. O sinal de vida
 *    e o "desligou a contagem" vão sozinhos, sem o código da instalação e fora da fila (são um pedido de bytes por dia).
 *  - Sem internet ou com o servidor fora: tenta de novo cada vez mais espaçado. Limite do dia (429): só amanhã. Recusa de
 *    vez (400, 413, 422): sai da fila e o motivo aparece em Privacidade. Servidor sem a rota (404): usa as antigas.
 */
'use strict';
const zlib = require('node:zlib');
const { encodeCbor } = require('./cbor.cjs');
const { blake3Hex } = require('../sync/payload.cjs');
const { t } = require('../../src/i18n.js');

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const ESPERA_MS = 5000;
const EM_JOGO_MS = MIN;
const MAX_ESPERA = 2 * 60 * MIN;
const SEM_ROTA_MS = 6 * 60 * MIN;
const PEQUENO = 1024;
const ROTA_ANTIGA = { errors: '/v1/errors', telemetry: '/v1/telemetry', pulse: '/v1/pulse', optout: '/v1/optout' };
const DE_VEZ = new Set([400, 413, 422]);

/** Corpo e cabeçalhos de um envelope. */
function empacotar(envelope) {
  const raw = encodeCbor(envelope);
  const headers = { 'content-type': 'application/cbor', 'x-payload-blake3': blake3Hex(raw) };
  if (raw.length < PEQUENO) return { body: raw, headers };
  return { body: zlib.gzipSync(raw), headers: { ...headers, 'content-encoding': 'gzip' } };
}

/**
 * pedir(método, rota, { body | raw, auth, optionalAuth }) é o pedido do cloud.cjs (prazo, falta de rede e status já
 * tratados). contexto() → { installId, version, platform, ligado(tipo), email() }. aoResultado({ tipo, itens, error?,
 * recusados?, deVez? }) conta para a tela como foi.
 */
function createIngestClient({ outbox, pedir, contexto, emJogo = async () => false, aoResultado = () => {}, now = Date.now, sorteio = Math.random, agendar = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, cancelar = clearTimeout }) {
  let timer = null;
  let marcado = Infinity;
  let rodando = null;
  let congelado = false;
  let parado = false;
  let semRotaAte = 0;

  /** Marca a próxima rodada; uma marcada para antes continua valendo. */
  function acordar(ms = ESPERA_MS) {
    const quando = now() + ms;
    if (parado || (timer && marcado <= quando)) return;
    if (timer) cancelar(timer);
    marcado = quando;
    timer = agendar(() => { timer = null; marcado = Infinity; void rodar(); }, ms);
  }

  /** Manda um envelope pela rota única. `false` = o servidor não tem a rota. */
  async function mandar(envelope, sessao = false) {
    if (now() < semRotaAte) return false;
    let data;
    try { data = await pedir('POST', '/v1/ingest', { raw: empacotar(envelope), auth: false, optionalAuth: sessao }); }
    catch (error) {
      if (error?.status !== 404 && error?.status !== 405) throw error;
      semRotaAte = now() + SEM_ROTA_MS;
      return false;
    }
    // Página de login de Wi-Fi público também responde 200: só vale a resposta do Nexo.
    if (data?.ok !== true) throw Object.assign(new Error(t('servidor.respostaDeOutro')), { offline: true });
    return data;
  }

  /** Um item pela rota antiga dele (JSON). */
  const mandarAntigo = ({ kind, ...item }, quem, sessao = false) => pedir('POST', ROTA_ANTIGA[kind], { body: { ...quem, ...item }, auth: false, optionalAuth: sessao });

  /** Sinal de vida ou "desligou": na hora, fora da fila. `id` igual numa nova tentativa não conta duas vezes. */
  async function direto(item, { id, version, platform }) {
    const quem = { version, platform };
    if (!(await mandar({ v: 1, id, ...quem, items: [item] }))) await mandarAntigo(item, quem);
  }

  /** Quando tentar de novo depois de uma falha. */
  function proxima(error, tentativas) {
    const agora = now();
    if (error?.status === 429) return (Math.floor(agora / DAY) + 1) * DAY + Math.round(sorteio() * 60 * MIN);
    return agora + Math.round(Math.min(MAX_ESPERA, MIN * 2 ** Math.min(tentativas, 10)) * (0.8 + sorteio() * 0.4));
  }

  async function mandarLote(lote) {
    const { tipo, envelope } = lote;
    const ctx = await contexto();
    if (!ctx.ligado(tipo)) { outbox.limpar(tipo); return; }
    const hoje = new Date(now()).toISOString().slice(0, 10);
    // Um resumo parcial que ficou para o dia seguinte não vale mais: o completo daquele dia vai no lugar dele.
    const vencido = (item) => item.corpo.partial === true && item.corpo.day !== hoje;
    for (const item of lote.itens.filter(vencido)) outbox.tirar(envelope, item.chave);
    const itens = lote.itens.filter((item) => !vencido(item));
    if (!itens.length) return;
    const { sessao = false, ...email } = tipo === 'errors' ? await ctx.email() : {};
    const quem = { installId: ctx.installId, version: ctx.version, platform: ctx.platform };
    const items = itens.map((item) => ({ kind: tipo, ...item.corpo, ...email }));
    const data = await mandar({ v: 1, id: envelope, ...quem, items }, sessao);
    if (!data) for (const [i, item] of items.entries()) {
      // eslint-disable-next-line no-await-in-loop -- um por vez: o que já foi sai da fila antes do próximo
      await mandarAntigo(item, quem, sessao);
      outbox.tirar(envelope, itens[i].chave);
    }
    outbox.tirar(envelope);
    aoResultado({ tipo, itens: items.length, recusados: data?.refused || [] });
  }

  async function rodada() {
    if ((await Promise.resolve().then(emJogo).catch(() => false)) === true) { congelado = true; acordar(EM_JOGO_MS); return; }
    if (congelado) { congelado = false; acordar(5000 + Math.round(sorteio() * 40000)); return; }
    const proximoLote = () => (parado ? null : outbox.lote(now()));
    for (let lote = proximoLote(); lote; lote = proximoLote()) {
      try {
        // eslint-disable-next-line no-await-in-loop -- um envelope por vez, na ordem da fila
        await mandarLote(lote);
      } catch (error) {
        const deVez = DE_VEZ.has(error?.status);
        if (deVez) outbox.tirar(lote.envelope); else outbox.adiar(lote.envelope, proxima(error, lote.tentativas));
        aoResultado({ tipo: lote.tipo, itens: lote.itens.length, error, deVez });
        if (error?.offline) break; // sem rede: os outros esperam a próxima rodada
      }
    }
    const { proximo } = outbox.estado();
    if (proximo !== null) acordar(Math.max(MIN, proximo - now()));
  }
  /** Uma rodada por vez. */
  function rodar() {
    if (parado) return Promise.resolve();
    rodando ||= rodada().catch(() => acordar(10 * MIN)).finally(() => { rodando = null; });
    return rodando;
  }

  return {
    guardar(tipo, chave, corpo) { const ok = outbox.guardar({ chave, tipo, corpo, agora: now() }); if (ok) acordar(); return ok; },
    limpar: (tipo) => outbox.limpar(tipo),
    direto, acordar, rodar,
    parar() { parado = true; if (timer) cancelar(timer); timer = null; }
  };
}

/** Divide os relatórios em itens de até 10 e ~20 KB, para caberem num envelope. */
function fatiar(reports, { maximo = 10, bytes = 20 * 1024 } = {}) {
  const out = [];
  let size = 0;
  for (const report of reports) {
    const own = Buffer.byteLength(JSON.stringify(report), 'utf8');
    const last = out[out.length - 1];
    if (last && last.length < maximo && size + own <= bytes) { last.push(report); size += own; }
    else { out.push([report]); size = own; }
  }
  return out;
}

/** Erro novo: junta os que vierem nos próximos segundos e manda; depois, no máximo a cada 15 min (o resto acumula). */
function createColetaRapida({ coletar, now = Date.now, agendar = (fn, ms) => { setTimeout(fn, ms).unref?.(); }, juntaMs = 3000, intervaloMs = 15 * MIN }) {
  let marcada = false;
  let ultima = -Infinity;
  return (entry) => {
    if (entry?.level !== 'erro' || marcada) return;
    marcada = true;
    agendar(() => { marcada = false; ultima = now(); void coletar(); }, Math.max(juntaMs, ultima + intervaloMs - now()));
  };
}

module.exports = { createIngestClient, createColetaRapida, empacotar, fatiar };
