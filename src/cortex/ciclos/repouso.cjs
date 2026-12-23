/*
 * Cortex · ciclo de repouso: lembrar (busca nas lembranças), a voz (o tom do Cortex), a reflexão local quando fica
 * devida e o que a Conversa mostra do que ele pensou sozinho (o pensamento em si é de pensamento.cjs).
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Arvore = require('../arvore.cjs');
const Lembrancas = require('../lembrancas.js');
const { classeDe } = require('../ppmf.cjs');
const Voz = require('../voz.js');
const { DAY } = require('./comum.cjs');

function instalarRepouso(cerebro) {
  const {
    deps, emit, iaReady, log, memory, now, safe
  } = cerebro;

  // ---------- Cortex 2.0 (fase 3, 0.11.16): lembranças, reflexões, repouso, voz, replay, retificação, colateral ----------

  const rotulo = (key) => { try { return typeof deps.rotulo === 'function' ? String(deps.rotulo(key) || key) : String(key); } catch (_) { return String(key); } };
  const LEMBRAVEIS = ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'receita', 'lembranca', 'descoberta', 'pensamento'];
  const REFLETE = ['conclusao', 'replay', 'retificacao', 'colateral', 'receita', 'descoberta', 'pensamento', 'lembranca'];
  const APRENDIDO = ['achado', 'consolidado']; // das lembranças, só as que dizem algo novo contam para refletir
  /** O que a busca não deve trazer: o que se apoiava em conclusão corrigida ou já venceu, a receita que já caiu e a síntese da noite (ela vai inteira, por sintesePronta). */
  const passou = (r) => !cerebro.serve(r) || (r.kind === 'receita' && !cerebro.receitaVale(r)) || (r.kind === 'lembranca' && r.data?.tipo === 'contexto');
  /** A conclusão não tem texto próprio: usa o motivo dela ou o último pensamento da investigação. */
  function comTexto(r) {
    if (!r || r.kind !== 'conclusao') return r;
    const p = memory.latest('pensamento', { inv: r.inv });
    const texto = (r.data && typeof r.data.reason === 'string' && r.data.reason) || (p && p.data && p.data.text) || '';
    return { ...r, data: { ...(r.data || {}), texto } };
  }
  /**
   * Memória ponderada (item 14): o que vai no pacote da Conversa para esta pergunta. Candidatos = o que a busca acha
   * (por palavra e, com o `vetor` da pergunta, também por sentido: 0.11.19) + o que é importante e recente (60 dias), e
   * o Lembrancas.escolher pesa os três.
   */
  function lembrar(pergunta, { k = 6, vetor = null, modelo = null } = {}) {
    return safe('lembrar', () => {
      const cands = new Map();
      const q = typeof pergunta === 'string' ? pergunta.slice(0, 400) : '';
      if (q && typeof memory.buscar === 'function') for (const r of memory.buscar(q, { limit: 30, kinds: LEMBRAVEIS, vetor, modelo })) cands.set(r.id, { ...r, achada: true });
      for (const kind of ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'receita', 'lembranca']) {
        for (const r of memory.list(kind, { since: now() - 60 * DAY, limit: 15 })) if (!cands.has(r.id)) cands.set(r.id, { ...r, rank: 0 });
      }
      // Texto tirado da internet só entra quando tem a ver com a pergunta: com ele no pacote, a IA não muda nada sem confirmar.
      const serve = (r) => !passou(r) && (r.achada || classeDe(r) !== 'EXTERNAL_WEB');
      return Lembrancas.escolher([...cands.values()].filter(serve).map(comTexto), { agora: now(), k: Math.max(1, Math.min(12, Number(k) || 6)) })
        .map((l) => ({ id: l.id, at: l.at, kind: l.kind, texto: l.texto, importancia: l.importancia, origem: classeDe(cands.get(l.id)) }));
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
    const rows = REFLETE.flatMap((kind) => memory.list(kind, { since: desde + 1, limit: 200 })).filter((r) => !cerebro.caiu(r) && (r.kind !== 'lembranca' || APRENDIDO.includes(r.data?.tipo))).sort((a, b) => a.id - b.id).map(comTexto);
    return { desde, rows, ...Lembrancas.reflexaoDevida(rows, desde) };
  }
  function guardarReflexoes(lista, via, fontes) {
    let n = 0;
    for (const r of lista) if (memory.record('reflexao', { data: { ...Arvore.comFontes(r, fontes), via } }) > 0) n += 1;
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
    const n = guardarReflexoes(Lembrancas.refletirLocal(d.rows), 'local', d.rows);
    if (n) emit({ repouso: true });
    return n;
  }

  /** O que o Cortex pensou sozinho (para a Conversa): reflexões, respostas preparadas e achados dos últimos 3 dias. */
  const GUARDOU = ['preparada', 'achado', 'hipotese', 'consolidado'];
  function repouso() {
    const conta = () => ({ ...cerebro.pensamentoHoje(), ativo: iaReady() && typeof deps.pensar === 'function' });
    return safe('repouso', () => {
      const since = now() - 3 * DAY;
      const itens = [...memory.list('reflexao', { since, limit: 12 }).filter((r) => !cerebro.caiu(r)).map((r) => ({ at: r.at, tipo: 'reflexao', texto: r.data.texto, via: r.data.via || null })),
        ...memory.list('receita', { since, limit: 6 }).map((r) => ({ at: r.at, tipo: 'receita', texto: r.data.texto })),
        ...memory.list('lembranca', { since, limit: 24 }).filter((r) => r.data && GUARDOU.includes(r.data.tipo) && !cerebro.caiu(r)).map((r) => ({ at: r.at, tipo: r.data.tipo, pergunta: r.data.pergunta || null, texto: r.data.texto }))]
        .filter((x) => typeof x.texto === 'string' && x.texto).sort((a, b) => b.at - a.at).slice(0, 6);
      const proximo = safe('repouso', () => cerebro.textoDoPasso(cerebro.proximoPasso()), null);
      return { itens, humor: tom(), proximo, ...conta() };
    }, { itens: [], humor: null, proximo: null, hoje: 0, max: 0, ativo: false });
  }
  /** Os textos da memória que ainda não têm vetor e a gravação deles (quem calcula é electron/ia/embeddings.cjs). */
  const vetoresPendentes = (pedido) => safe('vetores', () => memory.vetoresPendentes(pedido), []);
  const guardarVetores = (pedido) => safe('vetores', () => memory.guardarVetores(pedido), 0);
  Object.assign(cerebro, { comTexto, desdeReflexao, guardarReflexoes, guardarVetores, lembrar, refletirLocal, repouso, rotulo, sentir, sentirConclusao, tom, vetoresPendentes });
}

module.exports = { instalarRepouso };
