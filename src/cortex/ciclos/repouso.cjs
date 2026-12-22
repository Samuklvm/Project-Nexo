/*
 * Cortex · ciclo de repouso: lembrar (busca nas lembranças), a voz (o tom do Cortex), a reflexão local quando fica
 * devida e o repouso com o PC parado.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Lembrancas = require('../lembrancas.js');
const Voz = require('../voz.js');
const { DAY, MIN, finite } = require('./comum.cjs');

function instalarRepouso(cerebro) {
  const {
    asGame, deps, emit, gameInForeground, iaReady, list, log, memory, now, onBattery, proposals, safe, today
  } = cerebro;

  // ---------- Cortex 2.0 (fase 3, 0.11.16): lembranças, reflexões, repouso, voz, replay, retificação, colateral ----------

  const rotulo = (key) => { try { return typeof deps.rotulo === 'function' ? String(deps.rotulo(key) || key) : String(key); } catch (_) { return String(key); } };
  const LEMBRAVEIS = ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'lembranca', 'descoberta', 'pensamento'];
  const REFLETE = ['conclusao', 'replay', 'retificacao', 'colateral', 'descoberta', 'pensamento'];
  /** A conclusão não tem texto próprio: usa o motivo dela ou o último pensamento da investigação. */
  function comTexto(r) {
    if (!r || r.kind !== 'conclusao') return r;
    const p = memory.latest('pensamento', { inv: r.inv });
    const texto = (r.data && typeof r.data.reason === 'string' && r.data.reason) || (p && p.data && p.data.text) || '';
    return { ...r, data: { ...(r.data || {}), texto } };
  }
  /**
   * Memória ponderada (item 14): o que vai no pacote da Conversa para esta pergunta. Candidatos = o que a busca de texto
   * completo acha (relevância) + o que é importante e recente (60 dias), e o Lembrancas.escolher pesa os três.
   */
  function lembrar(pergunta, { k = 6 } = {}) {
    return safe('lembrar', () => {
      const cands = new Map();
      const q = typeof pergunta === 'string' ? pergunta.slice(0, 400) : '';
      if (q && typeof memory.buscar === 'function') for (const r of memory.buscar(q, { limit: 30, kinds: LEMBRAVEIS })) cands.set(r.id, r);
      for (const kind of ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'lembranca']) {
        for (const r of memory.list(kind, { since: now() - 60 * DAY, limit: 15 })) if (!cands.has(r.id)) cands.set(r.id, { ...r, rank: 0 });
      }
      return Lembrancas.escolher([...cands.values()].map(comTexto), { agora: now(), k: Math.max(1, Math.min(12, Number(k) || 6)) })
        .map((l) => ({ at: l.at, kind: l.kind, texto: l.texto, importancia: l.importancia }));
    }, []);
  }

  /* Voz com estado (item 17): o vetor PAD vive no meta 'cortex.pad' e volta sozinho ao temperamento. */
  const VOZ_KEY = 'cortex.pad';
  let voz = safe('voz', () => Voz.criar(JSON.parse(memory.getMeta(VOZ_KEY) || 'null'), now()), null) || Voz.criar(null, now());
  function sentir(tipo) {
    return safe('voz', () => {
      if (!Object.prototype.hasOwnProperty.call(Voz.EMPURRAO, tipo)) return null;
      voz = Voz.evento(voz, tipo, now());
      if (!memory.setMeta(VOZ_KEY, JSON.stringify(voz))) log('voz', 'o humor do Cortex não gravou', 'aviso');
      return Voz.tom(voz, now());
    }, null);
  }
  const tom = () => safe('voz', () => Voz.tom(voz, now()), null);
  /** O fim de uma investigação mexe no humor: causa provada anima, suspeita derrubada também ensina. */
  function sentirConclusao(inv) {
    const end = memory.latest('conclusao', { inv });
    const v = end && end.data && end.data.verdict;
    if (!v) return;
    if (v.status === 'apoiada') sentir('provou');
    else if (Array.isArray(v.refuted) && v.refuted.length) sentir('derrubou');
  }

  /* Reflexões (item 15): a importância somada desde a última passa de 150 = hora de pensar no que aprendeu. */
  const REFLEXAO_KEY = 'cortex.reflexao.em';
  function desdeReflexao() {
    const desde = Number(memory.getMeta(REFLEXAO_KEY)) || 0;
    const rows = REFLETE.flatMap((kind) => memory.list(kind, { since: desde + 1, limit: 200 })).sort((a, b) => a.id - b.id).map(comTexto);
    return { desde, rows, ...Lembrancas.reflexaoDevida(rows, desde) };
  }
  function guardarReflexoes(lista, via) {
    let n = 0;
    for (const r of lista) if (memory.record('reflexao', { data: { texto: r.texto, refs: Array.isArray(r.refs) ? r.refs.slice(0, 12) : [], via, importancia: r.importancia || 6 } }) > 0) n += 1;
    if (!memory.setMeta(REFLEXAO_KEY, String(now()))) log('reflexao', 'a marca da reflexão não gravou');
    if (n) sentir('refletiu');
    return n;
  }
  /** Sem IA (ou com a IA sem achar o PC parado há um dia), a reflexão local: o Cortex nunca fica sem pensar. */
  let devidaDesde = null; // quando a reflexão ficou devida (nesta abertura): com a IA, o repouso tem um dia para fazê-la
  function refletirLocal() {
    const d = desdeReflexao();
    if (!d.devida) { devidaDesde = null; return 0; }
    if (devidaDesde == null) devidaDesde = now();
    if (iaReady() && now() - devidaDesde < DAY) return 0;
    const n = guardarReflexoes(Lembrancas.refletirLocal(d.rows), 'local');
    if (n) emit({ repouso: true });
    return n;
  }

  /*
   * Pensamento contínuo (item 16): com o PC parado (10 min sem mexer), sem jogo, na tomada e sem teste do Cortex, ele
   * pensa sozinho com a IA grátis (deps.pensar nunca usa chave paga): reflete sobre as lembranças e prepara a resposta
   * da pergunta que a pessoa provavelmente fará. No máximo 6 por dia, 45 min entre um e outro.
   */
  const REPOUSO_KEY = 'cortex.repouso';
  let repousando = false;
  function readRepouso() { try { const r = JSON.parse(memory.getMeta(REPOUSO_KEY) || 'null'); return r && typeof r === 'object' ? r : {}; } catch (_) { return {}; } }
  async function repousoInstrument() {
    if (repousando || typeof deps.pensar !== 'function') return;
    const st = readRepouso();
    const feitosHoje = st.dia === today() ? Number(st.feitos) || 0 : 0;
    // A ociosidade da última volta do ritmo; velha (mais de 2 min) ou ausente, lê de novo.
    const idle = cerebro.lastIdle.at && now() - cerebro.lastIdle.at < 2 * MIN ? cerebro.lastIdle.sec : safe('ocioso', () => Number(typeof deps.idleSec === 'function' ? deps.idleSec() : Number.NaN), Number.NaN);
    const base = { iaConectada: iaReady(), idleSec: finite(idle) ? idle : null, bateria: onBattery(), testando: !!cerebro.active || cerebro.forcing != null, feitosHoje, ultimoEm: Number(st.ultimoEm) || 0, agora: now() };
    if (!Lembrancas.repousoPode({ ...base, jogo: false }).pode) return; // o barato primeiro; o primeiro plano só se o resto deixar
    const game = await Promise.resolve().then(gameInForeground).catch(() => true);
    if (!Lembrancas.repousoPode({ ...base, jogo: asGame(game) !== false }).pode) return;
    repousando = true;
    try {
      if (!memory.setMeta(REPOUSO_KEY, JSON.stringify({ dia: today(), feitos: feitosHoje + 1, ultimoEm: now() }))) { log('repouso', 'a cota do repouso não gravou', 'aviso'); return; }
      const pacote = typeof deps.pacote === 'function' ? String(await Promise.resolve().then(deps.pacote).catch(() => '') || '') : '';
      let pensou = 0;
      const d = desdeReflexao();
      if (d.devida && d.rows.length) {
        const recentes = d.rows.slice(-30);
        const texto = await deps.pensar(Lembrancas.pedidoReflexao(recentes, { pacote }), { motivo: 'reflexao' }).catch((e) => { log('repouso', e, 'aviso'); return ''; });
        const daIa = Lembrancas.lerReflexao(texto, recentes);
        pensou += guardarReflexoes(daIa.length ? daIa : Lembrancas.refletirLocal(recentes), daIa.length ? 'ia' : 'local');
      }
      const pergunta = Lembrancas.perguntaProvavel({
        investigacoes: list({ limit: 10 }).map((i) => ({ sintoma: rotulo(i.symptom), status: i.status })),
        propostas: proposals().items
      });
      const resposta = Lembrancas.lerPreparada(await deps.pensar(Lembrancas.pedidoPreparada(pergunta, pacote), { motivo: 'preparar' }).catch((e) => { log('repouso', e, 'aviso'); return ''; }));
      if (resposta && memory.record('lembranca', { data: { tipo: 'preparada', pergunta, texto: resposta, importancia: 5 } }) > 0) pensou += 1;
      if (!pensou) sentir('ocioso');
      emit({ repouso: true });
    } catch (e) { log('repouso', e, 'aviso'); } finally { repousando = false; }
  }
  /** O que o Cortex pensou sozinho (para a Conversa): reflexões e respostas preparadas dos últimos 3 dias. */
  function repouso() {
    return safe('repouso', () => {
      const since = now() - 3 * DAY;
      const itens = [...memory.list('reflexao', { since, limit: 12 }).map((r) => ({ at: r.at, tipo: 'reflexao', texto: r.data.texto, via: r.data.via || null })),
        ...memory.list('lembranca', { since, limit: 12 }).filter((r) => r.data && r.data.tipo === 'preparada').map((r) => ({ at: r.at, tipo: 'preparada', pergunta: r.data.pergunta || null, texto: r.data.texto }))]
        .filter((x) => typeof x.texto === 'string' && x.texto).sort((a, b) => b.at - a.at).slice(0, 6);
      const st = readRepouso();
      return { itens, humor: tom(), hoje: st.dia === today() ? Number(st.feitos) || 0 : 0, max: Lembrancas.MAX_POR_DIA, ativo: iaReady() && typeof deps.pensar === 'function' };
    }, { itens: [], humor: null, hoje: 0, max: Lembrancas.MAX_POR_DIA, ativo: false });
  }
  Object.assign(cerebro, { lembrar, refletirLocal, repouso, repousoInstrument, rotulo, sentir, sentirConclusao, tom });
}

module.exports = { instalarRepouso };
