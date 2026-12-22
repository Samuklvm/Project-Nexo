/*
 * Cortex · ciclo dos métodos novos de teste (0.11.17, item 29). A investigação que terminou com "falta separar estas
 * explicações" (o catálogo fixo não isolou a causa) ganha, com a IA e o PC parado, um método projetado pela IA: um
 * protocolo declarativo validado por electron/forge/test-composer.cjs (deps.compositor), executado aqui com os mesmos
 * cortes de qualquer teste ativo (a pessoa voltou, jogo, bateria, ritmo). O resultado vira pensamento na investigação e
 * o método entra na biblioteca local (meta), de onde a Biblioteca Global (itens 30 e 31) publica os que decidiram.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const { DAY, MIN } = require('./comum.cjs');
const { t: txt, fmtNumber } = require('../../i18n.js');

const META = 'cortex.metodos';
const BIBLIOTECA = 'cortex.metodos.biblioteca';
const MAX_POR_DIA = 2;
const INTERVALO = 6 * 60 * MIN;
const JANELA = 14 * DAY; // só investigações encerradas nas últimas duas semanas
const MAX_BIBLIOTECA = 30;

function instalarMetodos(cerebro) {
  const { asGame, benchesHere, busy, deep, deps, emit, gameInForeground, held, iaReady, log, memory, now, onBattery, recordTest, today } = cerebro;

  const lerJson = (key, vazio) => { try { const v = JSON.parse(memory.getMeta(key) || 'null'); return v && typeof v === 'object' ? v : vazio; } catch (_) { return vazio; } };
  const rotulo = (k) => (typeof cerebro.rotulo === 'function' ? cerebro.rotulo(k) : String(k));

  /** A investigação mais recente que o catálogo não separou e ainda não ganhou método. */
  function alvo(tentados) {
    for (const end of memory.list('conclusao', { since: now() - JANELA, limit: 50 }).reverse()) {
      if (!end.inv || tentados.includes(end.inv) || (end.data && end.data.verdict && end.data.verdict.status) !== 'nao-resolvido') continue;
      const need = memory.latest('necessidade', { inv: end.inv });
      if (need && need.data && need.data.goal === 'separar' && Array.isArray(need.data.between) && need.data.between.length >= 2) return { inv: end.inv, entre: need.data.between };
    }
    return null;
  }

  /** O método vai para a biblioteca local (pelo hash); repetido só soma a execução. */
  function guardar(v, inv, resultado) {
    const lib = lerJson(BIBLIOTECA, { itens: [] });
    const itens = Array.isArray(lib.itens) ? lib.itens : [];
    const decidiu = resultado.ok && resultado.comparacoes.some((c) => c.significant);
    const cur = itens.find((m) => m.hash === v.hash);
    if (cur) Object.assign(cur, { execucoes: (cur.execucoes || 0) + 1, decisivas: (cur.decisivas || 0) + (decidiu ? 1 : 0), ultimaEm: now() });
    else itens.unshift({ hash: v.hash, protocolo: v.protocolo, inv, criadoEm: now(), ultimaEm: now(), execucoes: 1, decisivas: decidiu ? 1 : 0, origem: 'ia' });
    if (!memory.setMeta(BIBLIOTECA, JSON.stringify({ itens: itens.slice(0, MAX_BIBLIOTECA) }))) log('metodos', 'a biblioteca de métodos não gravou', 'aviso');
  }

  function narrar(v, resultado) {
    const c = resultado.comparacoes[0];
    if (!resultado.ok || !c) return txt('cortex.metodo.parei', { nome: v.protocolo.nome, motivo: resultado.motivo || txt('cortex.metodo.interrompido') });
    const delta = Number.isFinite(c.deltaPct) ? ` (${fmtNumber(c.deltaPct, { signDisplay: 'exceptZero' })}%)` : '';
    const vars = { nome: v.protocolo.nome, b: c.b, a: c.a, delta, peso: fmtNumber(c.weight) };
    const viu = ['sobe', 'desce', 'igual'].includes(c.observed) ? c.observed : 'interrompido';
    return `${txt(`cortex.metodo.viu.${viu}`, vars)} ${txt(c.confirma ? 'cortex.metodo.bateu' : 'cortex.metodo.naoBateu')}`;
  }

  /** O melhor método baixado (origem 'global') para o sintoma desta investigação que ainda vale nesta máquina. */
  function daBiblioteca(inv, comp) {
    const d = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === inv);
    const sintoma = d && d.data && d.data.symptom;
    for (const m of metodos().itens) {
      if (m.origem !== 'global' || !m.protocolo || m.protocolo.sintoma !== sintoma || typeof comp.validar !== 'function') continue;
      const v = comp.validar(m.protocolo, { benches: benchesHere });
      if (v && v.ok && v.hash === m.hash) return v;
    }
    return null;
  }

  let rodando = false;
  async function metodoInstrument() {
    const comp = deps.compositor;
    if (rodando || cerebro.active || cerebro.forcing != null || !comp || typeof comp.projetar !== 'function' || !deep() || held() || onBattery()) return null;
    const st = lerJson(META, {});
    const feitosHoje = st.dia === today() ? Number(st.feitos) || 0 : 0;
    const ultimo = Number(st.ultimoEm) || 0;
    if (feitosHoje >= MAX_POR_DIA || (ultimo <= now() && now() - ultimo < INTERVALO)) return null;
    const tentados = Array.isArray(st.tentados) ? st.tentados : [];
    const a = alvo(tentados);
    if (!a) return null;
    const global = daBiblioteca(a.inv, comp);
    if ((!global && !iaReady()) || await busy()) return null; // sem método pronto para o sintoma, só com a IA
    const game = await Promise.resolve().then(gameInForeground).catch(() => true);
    if (asGame(game) !== false) return null;
    // A marca vai antes: mesmo falhando, esta investigação não pede outro método amanhã.
    if (!memory.setMeta(META, JSON.stringify({ dia: today(), feitos: feitosHoje + 1, ultimoEm: now(), tentados: [a.inv, ...tentados].slice(0, 50) }))) { log('metodos', 'a marca do método não gravou', 'aviso'); return null; }
    rodando = true;
    try {
      const d = cerebro.get(a.inv) || {};
      const hyps = new Map((d.hipoteses || []).map((h) => [h.key, h]));
      const entre = a.entre.map((k) => { const h = hyps.get(k) || {}; return { chave: k, causa: rotulo(h.cause || k), preve: (h.predictions || []).slice(0, 6) }; });
      // Um método da Biblioteca Global para o mesmo sintoma, validado aqui de novo, é reaproveitado sem gastar a IA.
      const bruto = global || await comp.projetar({ benches: benchesHere.slice(), sintoma: rotulo(d.symptom), entre, tentados: lerJson(BIBLIOTECA, { itens: [] }).itens.map((m) => m.protocolo && m.protocolo.nome).filter(Boolean) });
      // O sintoma do método é o id (não o nome traduzido): é por ele que outro Nexo acha o método para o mesmo sintoma.
      const v = bruto && bruto.ok && !global ? comp.validar({ ...bruto.protocolo, sintoma: typeof d.symptom === 'string' ? d.symptom.slice(0, 40) : null }, { benches: benchesHere }) : bruto;
      if (!v || !v.ok) { log('metodos', `a IA não projetou um método válido: ${(v && v.erros || []).slice(0, 3).join('; ')}`, 'aviso'); return null; }
      if (cerebro.active || !deep() || await busy()) return null; // algo começou enquanto a IA pensava
      cerebro.active = { type: 'metodo', interrupted: false };
      const guard = async () => (cerebro.active.interrupted || !deep() || onBattery() || await busy() ? { ok: false, reason: txt('cortex.ciclo.pcVoltouSerUsado') } : { ok: true });
      const resultado = await comp.executar(v.protocolo, { bench: (id) => cerebro.bench(id), sample: deps.sample, guard });
      recordTest();
      guardar(v, a.inv, resultado);
      const c = resultado.comparacoes && resultado.comparacoes[0];
      memory.record('pensamento', { inv: a.inv, data: { step: { type: 'metodo', hash: v.hash, observed: c ? c.observed : 'interrompido', weight: c ? c.weight : 0, confirma: !!(c && c.confirma) }, text: narrar(v, resultado) } });
      emit({ inv: a.inv, metodo: true });
      return { inv: a.inv, hash: v.hash, resultado };
    } catch (e) { log('metodos', e, 'aviso'); return null; } finally { if (cerebro.active && cerebro.active.type === 'metodo') cerebro.active = null; rodando = false; }
  }

  /** A biblioteca local, para a tela e para a Biblioteca Global (os que decidiram algum caso). */
  function metodos() {
    const lib = lerJson(BIBLIOTECA, { itens: [] });
    return { itens: Array.isArray(lib.itens) ? lib.itens : [], max: MAX_BIBLIOTECA, catalogo: benchesHere.slice() };
  }
  /** Um método baixado da Biblioteca Global entra na local (o protocolo já vem validado pelo cliente). */
  function adotarMetodo(m) {
    if (!m || typeof m.hash !== 'string' || !m.protocolo) return false;
    const lib = metodos();
    if (lib.itens.some((x) => x.hash === m.hash)) return false;
    const itens = [{ hash: m.hash, protocolo: m.protocolo, inv: null, criadoEm: now(), ultimaEm: null, execucoes: 0, decisivas: 0, origem: 'global' }, ...lib.itens];
    return memory.setMeta(BIBLIOTECA, JSON.stringify({ itens: itens.slice(0, MAX_BIBLIOTECA) }));
  }

  /**
   * A Biblioteca Global mexe na local: marca o que já foi publicado ou votado ({ hash: { publicado, votado } }) e tira os
   * métodos revogados lá. Só acrescenta marcas e remove; o protocolo de um método nunca muda.
   */
  function ajustarMetodos({ marcar = {}, remover = [] } = {}) {
    const fora = new Set(Array.isArray(remover) ? remover : []);
    const itens = metodos().itens.filter((m) => !fora.has(m.hash)).map((m) => {
      const p = marcar[m.hash];
      return p ? { ...m, ...(p.publicado === true ? { publicado: true } : {}), ...(Number.isInteger(p.votado) ? { votado: p.votado } : {}) } : m;
    });
    return memory.setMeta(BIBLIOTECA, JSON.stringify({ itens }));
  }

  Object.assign(cerebro, { adotarMetodo, ajustarMetodos, metodoInstrument, metodos });
}

module.exports = { instalarMetodos };
