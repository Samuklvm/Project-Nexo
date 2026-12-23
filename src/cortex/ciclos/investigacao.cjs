/*
 * Cortex · ciclo de investigação: o que cada investigação lembra (episódios, rotina, histórico), o teste pedido na hora
 * ("Testar agora" com a vigia que corta), os convites para testar e a leitura das investigações para a tela.
 * Parte do orquestrador src/cortex/index.cjs (o estado comum é o objeto cerebro).
 */
'use strict';

const { t: txt } = require('../../i18n.js');
const Lab = require('../../lab.js');
const Replay = require('../replay.js');
const Skills = require('../skills.cjs');
const Evidence = require('../evidencia.cjs');
const Coordenador = require('../coordenador.js');
const {
  BASE_MIN, COLUMN, DAY, EPISODES_MAX, LEAD_MIN, MIN, MIN_RISE, ROWS_MAX, WATCH_MS, WINDOW_MAX_MIN, finite,
  symptomOfEpisode, valueOf
} = require('./comum.cjs');

function instalarInvestigacao(cerebro) {
  const { busy, deps, emit, gameInForeground, isGame, log, memory, now, onBattery, safe } = cerebro;

  function anomalyOf(inv) {
    const row = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === inv);
    return row && row.data ? row.data.anomaly : null;
  }

  /** Um pensamento para a tela; o palpite da IA passa pelo limpador (os gravados antes da 0.11.18 vinham com código cru). */
  function pensamentoDe(r) {
    const type = r.data.step && r.data.step.type;
    const rotulo = (k) => (typeof cerebro.rotulo === 'function' ? cerebro.rotulo(k) : k);
    const text = type === 'coordenador' ? Coordenador.humaniza(String(r.data.text || ''), rotulo) : r.data.text;
    return { at: r.at, text, type, step: r.data.step || null };
  }

  /** Lentidões guardadas do mesmo sintoma (as mais recentes), mais a janela da anomalia atual. */
  function episodesFor(symptom, anomaly) {
    const t = now();
    const out = [];
    const win = anomaly && anomaly.window;
    if (win && finite(win.from) && finite(win.to)) out.push({ from: Math.max(win.from, win.to - WINDOW_MAX_MIN * MIN), to: win.to, current: true });
    // As 500 mais novas dos 30 dias (da mais nova para a mais antiga).
    const past = memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 500, order: 'desc' })
      .filter((e) => e.data && symptomOfEpisode(e.data) === symptom && finite(e.data.start) && finite(e.data.end))
      .map((e) => ({ from: Math.max(e.data.start, e.data.end - WINDOW_MAX_MIN * MIN), to: e.data.end, culprit: e.data.culprit || null }))
      .concat(cerebro.janelasDosCasos(symptom));
    for (const ep of past) {
      if (out.length >= EPISODES_MAX) break;
      if (out.some((o) => Math.abs(o.to - ep.to) < 5 * MIN)) continue; // a própria lentidão atual
      out.push(ep);
    }
    return out;
  }

  /** Num episódio: o sinal apareceu? começou a subir antes do sintoma? (null = sem minutos para dizer) */
  function lookEpisode(signal, ep) {
    const rows = memory.minutes({ from: ep.from - (BASE_MIN + LEAD_MIN) * MIN, to: ep.to, limit: ROWS_MAX });
    const inside = rows.filter((r) => r.t >= ep.from - LEAD_MIN * MIN);
    if (signal === 'programa_pesado') {
      const marked = inside.filter((r) => r.culprit && !isGame(r.culprit));
      const own = ep.culprit && !isGame(ep.culprit) ? ep.culprit : null;
      if (!marked.length && !own) return inside.length || ep.culprit ? { present: false } : null;
      const names = [...(own ? [own] : []), ...marked.map((r) => r.culprit)];
      return { present: true, before: marked.length ? marked[0].t < ep.from : null, names };
    }
    const col = COLUMN[signal];
    const base = rows.filter((r) => r.t < ep.from - LEAD_MIN * MIN).map((r) => valueOf(r, col)).filter(finite);
    const ins = inside.filter((r) => finite(valueOf(r, col)));
    if (base.length < 5 || !ins.length) return null;
    const mean = base.reduce((s, v) => s + v, 0) / base.length;
    const sd = Math.sqrt(base.reduce((s, v) => s + (v - mean) ** 2, 0) / base.length);
    const limit = mean + Math.max(2 * sd, MIN_RISE[col]);
    const first = ins.find((r) => valueOf(r, col) >= limit);
    return first ? { present: true, before: first.t < ep.from } : { present: false };
  }

  /** "Rotina": as lentidões deste sintoma costumam cair neste horário? */
  function lookRoutine(eps, symptom) {
    const cur = eps.find((e) => e.current) || eps[0];
    const past = eps.filter((e) => e !== cur);
    if (cur && past.length < 2) {
      // Pouco histórico de lentidões: a rotina da semana (minutos guardados) diz se este horário costuma ser pesado.
      const t = now();
      const habit = Skills.routineFromHabit(symptom, cur.to, memory.minuteBuckets({ from: t - 28 * DAY, to: t }));
      if (habit) return habit;
    }
    if (!cur || past.length < 2) throw new Error(txt('cortex.ciclo.poucoHistoricoLentidoesDizerRotina'));
    const hour = (t) => new Date(t).getHours();
    const near = past.filter((e) => Math.min(Math.abs(hour(e.to) - hour(cur.to)), 24 - Math.abs(hour(e.to) - hour(cur.to))) <= 1).length;
    const frac = near / past.length;
    const observed = frac >= 0.5 ? 'presente' : 'ausente';
    const weight = Evidence.ofCount(observed === 'presente' ? near : past.length - near, past.length);
    return { observed, weight, significant: Evidence.significantCount(weight, past.length) };
  }

  function remember(target, symptom, anomaly) {
    const eps = episodesFor(symptom, anomaly);
    if (target === 'rotina') return lookRoutine(eps, symptom);
    const fromDeep = Skills.DEEP_SIGNALS.has(target);
    const casos = cerebro.lembraPorIncidente(target, symptom) ? cerebro.olharCasos(target, symptom) : null;
    if (!casos && !COLUMN[target] && target !== 'programa_pesado' && !fromDeep) throw new Error(txt('cortex.ciclo.naoGuardoMinutos', { target }));
    const analyses = fromDeep && !casos ? memory.events({ kind: 'analise-profunda', from: now() - 60 * DAY, limit: 200, order: 'desc' }) : null;
    if (analyses && !analyses.length) throw new Error(txt('cortex.ciclo.aindaNaoHaAnaliseProfunda'));
    const looks = casos || eps.map((ep) => (fromDeep ? Skills.lookDeep(target, ep, analyses) : lookEpisode(target, ep))).filter(Boolean);
    if (!looks.length) throw new Error(txt('cortex.ciclo.semMinutosGuardadosVoltaLentidoes'));
    const seen = looks.filter((l) => l.present);
    const frac = seen.length / looks.length;
    if (frac >= 0.5) {
      const timed = seen.filter((l) => l.before !== null && l.before !== undefined);
      const before = timed.filter((l) => l.before).length;
      const observed = timed.length ? (before * 2 >= timed.length ? 'antes' : 'depois') : 'presente';
      const weight = Evidence.ofCount(seen.length, looks.length);
      const out = { observed, weight, significant: Evidence.significantCount(weight, looks.length) };
      if (target === 'programa_pesado') { const name = Skills.topCulprit(seen.flatMap((l) => l.names || [])); if (name) out.culprit = name; } // "quem mais atrapalha"
      return out;
    }
    const weight = Evidence.ofCount(looks.length - seen.length, looks.length);
    return { observed: 'ausente', weight, significant: Evidence.significantCount(weight, looks.length) };
  }

  /** Corta o que o Cortex estiver rodando (teste, lab ou análise). */
  /*
   * "Testar agora" (modo extremo "só quando eu apertar", na sala Laboratório): a pessoa está na frente do PC e manda o
   * pedido aberto daquela investigação rodar já, mesmo no ritmo leve. Travas de sempre: nenhum teste do Cortex
   * rodando, nada pesado ocupando o PC (lab, benchmark, análise), nenhum jogo em primeiro plano e na tomada (calor e
   * carga o lab confere antes de medir). Passou: aprova (o ponto de restauração é criado agora, com a pessoa ali) e dá
   * um passo forçado só nesta investigação. Travado: nada muda e o pedido continua aberto. -> { ok, reason?, status? }
   */
  cerebro.forcing = null;
  async function testNow(inv) {
    const id = Number(inv);
    try {
      if (statusOf(id).status !== 'aguardando') return { ok: false, reason: txt('cortex.ciclo.essePedidoJaNaoEsta') };
      if (cerebro.active || cerebro.ticking) return { ok: false, reason: txt('cortex.ciclo.cortexJaEstaMeioTeste') };
      if (await busy()) return { ok: false, reason: txt('cortex.ciclo.temOutroTesteOuPrograma') };
      if (onBattery()) return { ok: false, reason: txt('cortex.ciclo.bateriaCortexNaoTestaAjustes') };
      let game = null;
      try { game = await gameInForeground(); } catch (_) { game = null; }
      if (game === true) return { ok: false, reason: txt('cortex.ciclo.temJogoAbertoFrenteFeche') };
      const approved = await cerebro.approve(id);
      if (!approved.ok) return approved;
      cerebro.ticking = true;
      cerebro.forcing = id;
      let status = null;
      const stopWatch = watchForced();
      try { status = await cerebro.engine.step(id); } finally { stopWatch(); cerebro.forcing = null; cerebro.ticking = false; emit({ inv: id }); }
      return { ok: true, status };
    } catch (e) {
      log('testar-agora', e);
      return { ok: false, reason: txt('cortex.ciclo.naoConseguiComecarTesteAgora') };
    }
  }

  /*
   * Enquanto o "Testar agora" roda no ritmo leve, o ritmo não vê um jogo abrindo (ele já está no leve, nada muda).
   * Este vigia olha a cada WATCH_MS: jogo em primeiro plano ou tirar da tomada cortam o teste e o ajuste volta.
   */
  function watchForced() {
    const ms = finite(deps.watchMs) && deps.watchMs > 0 ? deps.watchMs : WATCH_MS;
    let timer = null;
    let on = true;
    const look = async () => {
      if (!on) return;
      let game = null;
      try { game = await gameInForeground(); } catch (_) { game = null; }
      if (!on) return;
      if (game === true || safe('bateria', onBattery, false)) { safe('cancelar', interruptActive, null); return; }
      timer = setTimeout(look, ms);
      timer.unref?.();
    };
    timer = setTimeout(look, ms);
    timer.unref?.();
    return () => { on = false; clearTimeout(timer); };
  }

  function interruptActive() {
    if (!cerebro.active) return false;
    cerebro.active.interrupted = true;
    if (cerebro.active.type === 'intervir' || cerebro.active.type === 'proposta') safe('cancelar', () => deps.labCancel && deps.labCancel(), null);
    if (cerebro.active.type === 'analise') safe('cancelar', () => deps.deepCancel && deps.deepCancel(), null);
    if (cerebro.active.type === 'saude') safe('cancelar', () => cerebro.health && cerebro.health.cancel && cerebro.health.cancel(cerebro.active.skill), null);
    return true;
  }

  /*
   * Ideia 7 (item 29): o Cortex convida pela Conversa. Cada pedido aberto vira um convite com objetivo, alvo, duração,
   * o que muda e como volta. "Testar agora" = approve + testNow; "Depois" esconde por 4 h; "Não" nega; "Parar" corta o
   * teste (vira interrompido, não conta).
   */
  const ADIADOS_KEY = 'cortex.convites.adiados';
  const ADIAR_MS = 4 * 60 * MIN;
  function readAdiados() { try { const r = JSON.parse(memory.getMeta(ADIADOS_KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch (_) { return {}; } }
  function convites() {
    return safe('convites', () => {
      const adiados = readAdiados();
      const out = [];
      for (const r of memory.list('investigacao', { limit: 200 }).reverse()) {
        const st = statusOf(r.id);
        if (st.status !== 'aguardando' || (finite(adiados[r.id]) && adiados[r.id] > now())) continue;
        const a = st.pedido || {};
        const target = String(a.target || '');
        const knob = target.startsWith('ajuste:') ? target.slice(7) : null;
        const info = knob ? Lab.knob(knob) : null;
        const name = info ? info.label || knob : cerebro.rotulo(target.replace(/^[a-z]+:/, ''));
        out.push({ id: `inv:${r.id}`, tipo: 'teste', inv: r.id, objetivo: txt('cortex.ciclo.descobrirCausa', { symptom: cerebro.rotulo(r.data.symptom) }), alvo: name,
          duracao: info ? txt('cortex.ciclo.cerca10Minutos') : txt('cortex.ciclo.13Minutos'),
          alteracoes: info ? txt('cortex.ciclo.mudaSoDuranteTeste', { name }) : txt('cortex.ciclo.naoMudaNadaPcSo'),
          volta: info ? txt('cortex.ciclo.voltaOriginalFimMesmoDer') : txt('cortex.ciclo.nadaVoltar'),
          risco: info ? info.risk || 'baixo' : 'baixo' });
        if (out.length >= 5) break;
      }
      for (const q of cerebro.colateralPerguntas()) out.push({ id: `colateral:${q.knob}`, tipo: 'colateral', knob: q.knob, texto: q.texto, contextos: q.contextos.map((c) => Replay.nomeDoContexto(c.contexto)) });
      return { itens: out, testando: cerebro.active ? { tipo: cerebro.active.type, inv: cerebro.forcing } : null };
    }, { itens: [], testando: null });
  }
  /** -> { ok, reason? } escolha: 'agora' | 'depois' | 'nao' */
  async function responderConvite(inv, escolha) {
    const id = Number(inv);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, reason: txt('cortex.ciclo.conviteInvalido') };
    if (escolha === 'agora') return testNow(id);
    if (escolha === 'nao') return { ok: cerebro.answer(id, false) };
    if (escolha === 'depois') {
      const a = readAdiados();
      for (const k of Object.keys(a)) if (!(finite(a[k]) && a[k] > now())) delete a[k];
      a[id] = now() + ADIAR_MS;
      const ok = memory.setMeta(ADIADOS_KEY, JSON.stringify(a));
      emit({ convites: true });
      return { ok };
    }
    return { ok: false, reason: txt('cortex.ciclo.escolhaInvalida') };
  }

  // ---------- leitura para a tela ----------

  function statusOf(inv) {
    const end = memory.latest('conclusao', { inv });
    if (end) return { status: 'concluida', verdict: end.data.verdict, fimAt: end.at };
    const asks = memory.list('pedido', { inv, limit: 1000 });
    const answered = new Set(asks.filter((r) => r.ref != null).map((r) => r.ref));
    const ask = asks.filter((r) => r.ref == null && !answered.has(r.id)).pop();
    if (ask) return { status: 'aguardando', pedido: ask.data.action };
    const exps = memory.list('experimento', { inv, limit: 1000 });
    const resolved = new Set(exps.filter((r) => r.prev != null).map((r) => r.prev));
    if (exps.some((r) => r.data.status === 'esperando' && !resolved.has(r.id))) return { status: 'esperando' };
    return { status: 'aberta' };
  }

  function list({ limit = 50 } = {}) {
    return safe('listar', () => memory.list('investigacao', { limit: Math.max(1, Math.min(500, Number(limit) || 50)) }).reverse().map((r) => {
      const last = memory.latest('pensamento', { inv: r.id });
      return { inv: r.id, at: r.at, symptom: r.data.symptom, kind: (r.data.anomaly && r.data.anomaly.kind) || null, ...statusOf(r.id), pensamento: last ? last.data.text : null, pensamentoStep: last ? last.data.step || null : null };
    }), []);
  }

  function get(inv) {
    return safe('ler', () => {
      const id = Number(inv);
      const head = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === id);
      if (!head) return null;
      const rows = (kind) => memory.list(kind, { inv: id, limit: 500 });
      const crenca = memory.latest('crenca', { inv: id });
      const end = memory.latest('conclusao', { inv: id });
      const need = memory.latest('necessidade', { inv: id });
      return { inv: id, at: head.at, symptom: head.data.symptom, anomaly: head.data.anomaly, ...statusOf(id),
        hipoteses: rows('hipotese').map((r) => r.data), crenca: crenca ? crenca.data.beliefs : null, crencas: rows('crenca').map((r) => ({ at: r.at, beliefs: r.data.beliefs })),
        experimentos: rows('experimento').map((r) => ({ id: r.id, at: r.at, ...r.data })), provas: rows('prova').map((r) => ({ id: r.id, at: r.at, ref: r.ref, ...r.data })),
        pedidos: rows('pedido').map((r) => ({ id: r.id, at: r.at, ref: r.ref, ...r.data })), pensamentos: rows('pensamento').map(pensamentoDe).filter((p) => p.text),
        necessidade: need ? need.data : null, conclusao: end ? end.data : null };
    }, null);
  }
  Object.assign(cerebro, {
    anomalyOf, convites, get, interruptActive, list, remember, responderConvite, statusOf, testNow
  });
}

module.exports = { instalarInvestigacao };
