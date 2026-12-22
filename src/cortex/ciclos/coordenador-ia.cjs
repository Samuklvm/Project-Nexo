/*
 * Cortex · ciclo do Coordenador Científico (0.11.17, item 28): com o PC parado, a IA grátis lê os dados brutos das
 * investigações abertas, formula hipóteses desta máquina, escolhe a medição de maior valor (o planejador dá um empurrão
 * a ela) e encerra as que pararam de render. Sem IA, o encerramento determinístico segue (casos parados há semanas).
 * A parte pura (pedido, validação, limites) está em src/cortex/coordenador.js.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Coordenador = require('../coordenador.js');
const Planner = require('../planner.js');
const { MIN } = require('./comum.cjs');

const HOUR = 60 * MIN;

const META = 'cortex.coordenador';
const ENCERRA_TEXTO = 'Encerrei esta investigação: ela parou de render (nenhum teste novo separou as explicações há dias). Se o problema voltar, abro um caso novo.';

function instalarCoordenador(cerebro) {
  const { asGame, benchesHere, busy, deep, deps, emit, gameInForeground, held, iaReady, log, memory, now, safe, today } = cerebro;

  function ler() { try { const r = JSON.parse(memory.getMeta(META) || 'null'); return r && typeof r === 'object' ? r : {}; } catch (_) { return {}; } }
  function gravar(patch) { return memory.setMeta(META, JSON.stringify({ ...ler(), ...patch })); }

  /** Os detalhes das investigações ainda em andamento (aberta ou esperando), das mais novas para as mais velhas. */
  function abertas() {
    return cerebro.list({ limit: 40 }).filter((i) => i.status === 'aberta' || i.status === 'esperando')
      .map((i) => cerebro.get(i.inv)).filter(Boolean);
  }

  /** As medições que ainda separam hipóteses nesta investigação, com o ganho em bits do próprio planejador. */
  function candidatas(d) {
    const hyps = Array.isArray(d.hipoteses) ? d.hipoteses : [];
    const feitos = new Set((d.experimentos || []).filter((e) => e.action).map((e) => `${e.action.type}:${e.action.target}`));
    const aqui = new Set(benchesHere);
    return Planner.actionsFor(hyps).filter((a) => a.type === 'medir' && aqui.has(String(a.target).replace(/^bench:/, '')))
      .map((a) => ({ acao: `${a.type}:${a.target}`, ganho: Math.round(Planner.expectedGain(a, hyps, d.crenca || {}) * 100) / 100 }))
      .filter((m) => !feitos.has(m.acao) && m.ganho >= Planner.MIN_GAIN).sort((a, b) => b.ganho - a.ganho);
  }

  /** Fecha uma investigação parada: conclusão 'nao-resolvido' + pensamento 'arquivada', só acrescentando. */
  function encerrar(inv, via, porque) {
    if (memory.latest('conclusao', { inv })) return false;
    const reason = porque ? `${ENCERRA_TEXTO} ${porque}` : ENCERRA_TEXTO;
    const done = memory.record('conclusao', { inv, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [] }, missing: [], leading: null, events: [], reason, via } });
    if (!(done > 0)) { log('coordenador', `a conclusão da investigação ${inv} não gravou`); return false; }
    memory.record('pensamento', { inv, data: { step: { type: 'arquivada', motivo: 'improdutiva', via }, text: reason } });
    return true;
  }

  /** Sem IA também: o caso aberto há 14 dias e parado há 7 é encerrado. Barato; no máximo uma vez por hora. */
  let checadoEm = -Infinity;
  function encerrarParadas() {
    if (cerebro.active || now() - checadoEm < HOUR) return 0;
    checadoEm = now();
    const { hard } = Coordenador.improdutivas(abertas(), now());
    let n = 0;
    for (const inv of hard) if (encerrar(inv, 'coordenador')) n += 1;
    if (n) emit({ coordenador: true });
    return n;
  }

  /** A escolha da IA para o planejador: { [inv]: 'medir:bench:x' } enquanto vale (FOCO_VALE), senão null. */
  function focoCoordenador() {
    const f = ler().foco;
    if (!f || typeof f.acao !== 'string' || !(Number(f.ate) > now())) return null;
    return { [Number(f.inv)]: f.acao };
  }

  let coordenando = false;
  async function coordenadorInstrument() {
    if (coordenando || cerebro.active || typeof deps.pensar !== 'function') return null;
    const st = ler();
    const feitosHoje = st.dia === today() ? Number(st.feitos) || 0 : 0;
    const base = { iaConectada: iaReady(), profundo: deep() && !held(), testando: cerebro.forcing != null, feitosHoje, ultimoEm: Number(st.ultimoEm) || 0, agora: now() };
    if (!Coordenador.podeRodar({ ...base, jogo: false }).pode) return null; // o barato primeiro
    const detalhes = abertas();
    if (!detalhes.length) return null;
    if (await busy()) return null;
    const game = await Promise.resolve().then(gameInForeground).catch(() => true);
    if (!Coordenador.podeRodar({ ...base, jogo: asGame(game) !== false }).pode) return null;
    // A cota é gravada antes de perguntar: sem conseguir gravar, nem pergunta (senão perguntaria a cada tique).
    if (!gravar({ dia: today(), feitos: feitosHoje + 1, ultimoEm: now() })) { log('coordenador', 'a cota do coordenador não gravou', 'aviso'); return null; }
    coordenando = true;
    try {
      const rotulo = (k) => (typeof cerebro.rotulo === 'function' ? cerebro.rotulo(k) : String(k));
      const resumos = detalhes.slice(0, 6).map((d) => Coordenador.resumo(d, { rotulo, candidatas: candidatas(d), agora: now() }));
      const podeEncerrar = Coordenador.improdutivas(detalhes, now()).soft;
      const texto = await deps.pensar(Coordenador.pedido(resumos, podeEncerrar), { motivo: 'coordenador' }).catch((e) => { log('coordenador', e, 'aviso'); return ''; });
      const plano = Coordenador.ler(texto, { resumos, podeEncerrar, rotulo });
      if (!plano) return null;
      if (plano.cortadas.total) cerebro.mente.contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', cortes: plano.cortadas.textos, dados: { cortadas: plano.cortadas.total } });
      // Algo pode ter começado a testar enquanto a IA pensava: aí só guarda as hipóteses, não encerra nada.
      for (const h of plano.hipoteses) memory.record('pensamento', { inv: h.inv, data: { step: { type: 'coordenador', via: 'ia' }, text: h.texto } });
      if (plano.medir) gravar({ foco: { inv: plano.medir.inv, acao: plano.medir.acao, porque: plano.medir.porque, ate: now() + Coordenador.FOCO_VALE } });
      const encerradas = cerebro.active ? [] : plano.encerrar.filter((e) => encerrar(e.inv, 'coordenador-ia', e.porque)).map((e) => e.inv);
      emit({ coordenador: true });
      return { hipoteses: plano.hipoteses.length, medir: plano.medir, encerradas };
    } catch (e) { log('coordenador', e, 'aviso'); return null; } finally { coordenando = false; }
  }

  /** Para a tela e a Conversa: o que o coordenador fez hoje e a medição que ele escolheu. */
  function coordenador() {
    return safe('coordenador', () => {
      const st = ler();
      return { hoje: st.dia === today() ? Number(st.feitos) || 0 : 0, max: Coordenador.MAX_POR_DIA, foco: focoCoordenador() ? st.foco : null, ativo: iaReady() && typeof deps.pensar === 'function' };
    }, { hoje: 0, max: Coordenador.MAX_POR_DIA, foco: null, ativo: false });
  }

  Object.assign(cerebro, { coordenador, coordenadorInstrument, encerrarParadas, focoCoordenador });
}

module.exports = { instalarCoordenador };
