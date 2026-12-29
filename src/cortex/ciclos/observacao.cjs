/*
 * Cortex · ciclo de observação: a análise rápida, as visões do histórico (minutos lentos), o motor que abre e conduz
 * as investigações, a fila de anomalias (relida depois de reiniciar), minutos, eventos e incidentes da Caixa-Preta.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const CaixaPreta = require('../caixapreta.js');
const Engine = require('../engine.js');
const Forense = require('../rlm/forense.cjs');
const Skills = require('../skills.cjs');
const { t: txt, tp: txp } = require('../../i18n.js');
const Marcas = require('../marcas.cjs');
const { createSinais } = require('../engine/sinais.cjs');
const {
  DAY, GAME_LOAD, HOT_C, HOT_MINUTES, MIN, QUEUE_KINDS, QUEUE_MAX, diarioKnobs, finite, labMapEvents, machineOf,
  symptomOfEpisode, symptomsOfSession
} = require('./comum.cjs');

function instalarObservacao(cerebro) {
  const {
    act, anomalyOf, benchesHere, config, deep, emit, held, isGame, knobsHere, log, map, memory, now, onBattery,
    safe, syncMap, testsToday
  } = cerebro;
  /** Análise rápida: evento + retrato da máquina; curiosidade só com problema real nos minutos recentes (fora de jogo). */
  const QUICK_WINDOW_MS = 30 * MIN;
  function observeQuick(input, snapshot) {
    return safe('analise-rapida', () => {
      const data = Skills.quickEvent(input);
      if (!(memory.addEvent({ kind: 'analise-rapida', at: now(), data }) > 0)) { log('analise-rapida', 'a análise rápida não gravou'); return { ok: false }; }
      if (snapshot && typeof snapshot === 'object') memory.addMachine(machineOf(snapshot));
      const t = now();
      const rows = cerebro.withoutGames(memory.minutes({ from: t - QUICK_WINDOW_MS, to: t, limit: 60 }));
      const hot = rows.filter((r) => finite(r.cpuTemp) && r.cpuTemp >= HOT_C).length >= HOT_MINUTES;
      const slow = rows.filter((r) => finite(r.clockRatio) && r.clockRatio <= 0.75 && finite(r.cpu) && r.cpu >= 50).length >= HOT_MINUTES;
      const open = new Set(memory.list('investigacao', { limit: 1000 }).filter((r) => !memory.latest('conclusao', { inv: r.id })).map((r) => r.data && r.data.symptom));
      const opened = [];
      for (const [symptom, real] of [['temp_cpu', hot], ['clock_queda', slow]]) {
        if (!real || open.has(symptom) || pending.some((p) => p.anomaly && p.anomaly.symptom === symptom)) continue;
        enqueue({ kind: 'curiosidade', symptom, at: t, window: { from: t - QUICK_WINDOW_MS, to: t }, data: { origem: 'analise-rapida' } });
        opened.push(symptom);
      }
      viewsCache = null;
      return { ok: true, curiosidades: opened };
    }, { ok: false });
  }

  /** Os minutos de dentro das lentidões (janelas juntadas; no máximo SLOW_ROWS_MAX), para tirar da grade da rotina. */
  const SLOW_ROWS_MAX = 6000;
  function slowMinutes(slow, from) {
    const wins = slow.map((e) => e.data).filter((d) => d && finite(d.start) && finite(d.end) && d.end >= from).map((d) => [Math.max(d.start, from), d.end]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const w of wins) { const last = merged[merged.length - 1]; if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]); else merged.push(w.slice()); }
    const out = [];
    for (const [a, b] of merged) {
      if (out.length >= SLOW_ROWS_MAX) break;
      out.push(...memory.minutes({ from: a, to: b, limit: Math.min(1440, SLOW_ROWS_MAX - out.length) }));
    }
    return out;
  }
  /** Quatro semanas de minutos, por hora: em que horas este PC costuma estar ligado (o Raio-X sugere as horas ativas). */
  const horasLigado = () => safe('horas-ligado', () => memory.minuteBuckets({ from: now() - 28 * DAY, to: now(), bucketMs: 3600000 }), []);

  /** As vistas da parte de análise, da memória eterna (60 s de cache: a página pode redesenhar à vontade). */
  let viewsCache = null;
  function views() {
    if (viewsCache && now() - viewsCache.at < 60000) return viewsCache.data;
    const data = safe('vistas', () => {
      const t = now();
      const slow = memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' });
      // A grade vem agregada do SQL (blocos de 15 min); só os minutos de dentro das lentidões são lidos, para sair da média.
      const buckets = Skills.withoutRows(memory.minuteBuckets({ from: t - 28 * DAY, to: t }), slowMinutes(slow, t - 28 * DAY));
      const habit = { cpu: Skills.habitGrid(buckets, 'cpu'), mem: Skills.habitGrid(buckets, 'mem') };
      const ledger = Skills.ledger(slow, isGame);
      const episodes = slow.filter((e) => e.at >= t - 14 * DAY && e.data).slice(0, 8).map((e) => ({ kind: typeof e.data.kind === 'string' ? e.data.kind : null, start: finite(e.data.start) ? e.data.start : e.at, end: finite(e.data.end) ? e.data.end : e.at,
        peak: finite(e.data.peak) ? e.data.peak : null, minutes: finite(e.data.minutes) ? e.data.minutes : null, culprit: typeof e.data.culprit === 'string' ? e.data.culprit.slice(0, 80) : null, game: isGame(e.data.culprit) }));
      const first = memory.minutes({ limit: 1 })[0];
      const days = first && finite(first.t) ? Math.max(1, Math.ceil((t - first.t) / DAY)) : 0;
      const deepLast = memory.events({ kind: 'analise-profunda', from: t - 90 * DAY, limit: 1, order: 'desc' })[0] || null;
      const quickLast = memory.events({ kind: 'analise-rapida', from: t - 90 * DAY, limit: 1, order: 'desc' })[0] || null;
      const insights = [];
      const top = ledger[0];
      if (top && top.events >= 2) {
        insights.push({ category: 'cortex-culpado', severity: 'warn', confidence: Math.min(90, 40 + top.events * 10), title: txt('cortex.ciclo.apareceLentidoesCortexGuardou', { name: top.name }),
          summary: txt('cortex.ciclo.memoriaCortexEsteProgramaEstava'),
          evidence: [txp('cortex.ciclo.lentidoesDoPrograma', top.events, { minutos: top.minutes })], actions: [{ type: 'task-manager', label: txt('cortex.ciclo.verProcessos') }] });
      }
      if (deepLast && deepLast.data) {
        const problems = (deepLast.data.findings || []).filter((f) => ['alta', 'media'].includes(f.severity)).length;
        insights.push({ category: 'cortex-analise', severity: 'info', confidence: 80, title: deepLast.data.origem === 'cortex' ? txt('cortex.ciclo.cortexFezVerificacaoCompletaSozinho') : txt('cortex.ciclo.verificacaoCompletaEstaMemoriaCortex'),
          summary: txt('cortex.ciclo.achadosDelaViramPistasInvestigacoes'),
          evidence: [txp('cortex.ciclo.pontosParaAjustar', problems)], actions: [] });
      }
      return { learning: { days, coverage: habit.cpu.coverage, episodes: slow.length, culprits: ledger.length }, episodes, ledger: ledger.slice(0, 6), habit,
        quick: quickLast ? { at: quickLast.at, programs: (quickLast.data && quickLast.data.programs) || [] } : null,
        deep: deepLast ? { at: deepLast.at, origem: deepLast.data && deepLast.data.origem, signals: (deepLast.data && deepLast.data.signals) || [] } : null, insights };
    }, null);
    if (data) viewsCache = { at: now(), data };
    return data;
  }

  // ---------- motor ----------

  /*
   * Diário de alterações → ajustes mexidos (0.11.16): a tela manda cada registro do Diário como evento 'diario'
   * ({ actionId, title, detail, status, id, titles }). Um ajuste conta quando o id do registro é o dele ou quando o nome
   * dele (o mesmo do catálogo do laboratório) aparece no título, no detalhe ou na lista de títulos. Aplicado ou
   * revertido nos últimos DIARIO_DIAS dias: os dois mudaram o PC. O forjador pesa mais esses ajustes, sem podar nenhum.
   */
  const DIARIO_DIAS = 30;
  let mudadosCache = null;
  function mudados() {
    const t = now();
    if (mudadosCache && t - mudadosCache.at < 5 * MIN) return mudadosCache.value;
    const value = {};
    for (const e of memory.events({ kind: 'diario', from: t - DIARIO_DIAS * DAY, limit: 300 })) {
      const d = e.data || {};
      if (d.status !== 'applied' && d.status !== 'reverted') continue;
      for (const k of diarioKnobs(d, knobsHere)) value[k] = Math.max(value[k] || 0, e.at);
    }
    mudadosCache = { at: t, value };
    return value;
  }

  const changed = new Set();
  // Item 70 (0.11.18): Caixa-Preta, Imunidade e CUSUM entram como pistas ao abrir uma investigação.
  const sinais = createSinais({ memory, now, imunidade: () => (typeof cerebro.deps?.imunidade === 'function' ? cerebro.deps.imunidade() : null) });
  const engine = Engine.createEngine({
    store: memory, map, act, now, correlations: (anomaly) => safe('sinais', () => sinais.correlations(anomaly), []),
    ctx: () => ({ ...cerebro.pick(config()), activeToday: testsToday(), deep: deep() || cerebro.forcing != null, onBattery: onBattery(), hold: held(), knobs: knobsHere, benches: benchesHere, mudados: safe('diario', mudados, {}), prefer: typeof cerebro.focoCoordenador === 'function' ? safe('coordenador', cerebro.focoCoordenador, null) : null }),
    onThought: (_text, meta) => { if (meta && meta.inv != null) changed.add(meta.inv); }
  });

  // ---------- o que chega da tela ----------

  /*
   * Fila de anomalias à espera do próximo tique. As que vêm de eventos gravados (lentidão, sessão) sobrevivem a fechar o
   * app: o meta 'cortex.ultima-anomalia' = { id, at } marca o último evento tratado, e o start relê os depois dele.
   */
  const pending = [];
  const queued = new Set(); // ids de evento já na fila
  function enqueue(anomaly, eventId = null) {
    if (eventId != null) { if (queued.has(eventId)) return; queued.add(eventId); }
    pending.push({ anomaly, eventId });
    if (pending.length > QUEUE_MAX) { const old = pending.shift(); if (old.eventId != null) queued.delete(old.eventId); }
  }
  const readMark = () => { try { const m = JSON.parse(memory.getMeta('cortex.ultima-anomalia') || 'null'); return m && finite(m.id) ? m : { id: 0, at: 0 }; } catch (_) { return { id: 0, at: 0 }; } };
  function markDone(eventId, at) {
    const m = readMark();
    if (eventId <= m.id) return;
    if (!memory.setMeta('cortex.ultima-anomalia', JSON.stringify({ id: eventId, at: Math.max(m.at, at) }))) log('fila', 'a marca da fila não gravou');
  }

  /** Anomalias de um evento gravado (o mesmo texto que a tela mandou). */
  function anomaliesOf(kind, at, data, id) {
    const dosLacos = cerebro.anomaliasDosLacos(kind, at, data, id); // Caixa-Preta, pulso e Imunidade (lacos.cjs)
    if (dosLacos) return dosLacos;
    if (kind === 'lentidao') {
      const symptom = symptomOfEpisode(data);
      if (!symptom) return [];
      if (GAME_LOAD.has(symptom) && isGame(data.culprit)) return []; // o jogo pesando: esperado (o evento já está na memória)
      const from = finite(data.start) ? data.start : at - 5 * MIN;
      const to = finite(data.end) ? data.end : at;
      const value = data.kind !== 'throttle' && finite(data.peak) ? data.peak : undefined;
      return [{ kind: 'lentidao', symptom, at: to, window: { from, to }, data: { value, culprit: typeof data.culprit === 'string' ? data.culprit.slice(0, 80) : null, eventId: id } }];
    }
    if (kind === 'sessao') {
      if (data.migrada) return []; // sessão antiga trazida do armazenamento local: fica na memória, não vira investigação agora
      const summary = { verdict: data.verdict, findings: (data.findings || []).map((f) => ({ id: f })) };
      // P5 com a detecção de jogo do Cortex (I-3): o booleano 'jogo' do evento; eventos antigos usam o nome do jogo.
      const game = typeof data.jogo === 'boolean' ? data.jogo : typeof data.game === 'string' && !!data.game;
      return symptomsOfSession(summary, { game }).map((symptom) => ({ kind: 'sessao', symptom, at: data.to, window: { from: data.from, to: data.to }, data: { session: data.id, verdict: data.verdict || null, game } }));
    }
    return [];
  }
  function queueEvent(id, kind, at, data) {
    if (!(id > 0)) return; // não gravou: não dá para marcar; abre só nesta sessão
    const list = anomaliesOf(kind, at, data, id);
    if (!list.length) { markDone(id, at); return; }
    list.forEach((an, i) => enqueue(an, i === list.length - 1 ? id : null));
  }
  /** Depois de reiniciar: relê os eventos gravados depois da marca e que ainda não abriram nada. */
  function reloadQueue() {
    const m = readMark();
    // Na ordem dos ids (a marca é o maior id tratado: fora de ordem, um evento mais antigo poderia ser pulado).
    // A tela azul é gravada com a hora em que aconteceu, dias antes da leitura.
    const evs = QUEUE_KINDS.flatMap((kind) => memory.events({ kind, from: kind === 'tela-azul' ? now() - 7 * DAY : m.at, limit: 500 })).filter((e) => e.id > m.id && !queued.has(e.id)).sort((a, b) => a.id - b.id);
    for (const e of evs) queueEvent(e.id, e.kind, e.at, e.data || {});
    cerebro.filaLida = true;
  }

  function observeMinute(m) {
    safe('minuto', () => {
      if (!m || typeof m !== 'object') return;
      const row = { t: Number(m.t) };
      for (const k of ['cpu', 'mem', 'disk', 'gpu', 'temp', 'cpuTemp', 'clock', 'clockRatio']) row[k] = finite(m[k]) ? m[k] : null;
      cerebro.leitura = { t: now(), cpuTemp: row.cpuTemp, bateria: finite(m.bateria) ? m.bateria : null }; // o pensamento 24 horas confere calor e carga
      row.culprit = typeof m.culprit === 'string' ? m.culprit.slice(0, 80) : null;
      memory.addMinute(row);
    }, null);
  }

  /**
   * Eventos de relação: grava os do lab; resultado que contradiz uma relação apoiada reabre a conclusão dela. Só de
   * sessão concluída: cancelada ou abortada no meio não prova nada.
   */
  function noteLab(result) {
    if (!result || result.status !== 'completed') return;
    const evs = labMapEvents(result, now());
    for (const ev of evs) {
      if (ev.kind === 'experimento-contra' && map.state(ev.edgeId) === 'apoiada') reopen(ev.edgeId);
      if (!(memory.record('relacao', { data: ev }) > 0)) log('lab-mapa', 'relação do lab não gravou');
    }
    syncMap();
  }

  /** O evento entra no mapa deste PC e abre (ou alimenta) a investigação na hora. */
  function fecharLaco(id, kind, at, data) {
    safe('lacos', () => { cerebro.notarNoMapa(kind, at, data); queueEvent(id, kind, at, data); cerebro.abrirJa(); }, null);
  }

  function reopen(edgeId) {
    for (const c of memory.list('conclusao', { limit: 1000 })) {
      const d = c.data || {};
      if (!d.verdict || d.verdict.status !== 'apoiada' || !(d.events || []).some((e) => e.edgeId === edgeId && e.kind === 'experimento-a-favor')) continue;
      const anomaly = anomalyOf(c.inv);
      if (anomaly) enqueue({ ...anomaly, at: now(), data: { ...(anomaly.data || {}), reaberta: { inv: c.inv, edgeId } } });
    }
  }

  const cleanKind = (k) => (typeof k === 'string' && /^[a-z][a-z-]{0,39}$/.test(k) ? k : null);
  function observeEvent(e) {
    safe('evento', () => {
      const kind = e && cleanKind(e.kind);
      if (!kind) return;
      const at = finite(Number(e.at)) ? Number(e.at) : now();
      let data = e.data && typeof e.data === 'object' ? e.data : {};
      if (JSON.stringify(data).length > 64 * 1024) data = { truncado: true };
      // a Imunidade relê os mesmos despejos a cada verificação; até a 0.11.20, a hora guardada era a do arquivo
      if (kind === 'tela-azul' && [at, data.gravadoEm].some((h) => finite(h) && memory.events({ kind, from: h, to: h, limit: 1 }).length)) return;
      const id = memory.addEvent({ kind, at, data });
      if (id < 0) log('evento', 'evento não gravou');
      if (kind === 'lentidao') {
        if (id > 0) queueEvent(id, kind, at, data);
        else anomaliesOf(kind, at, data, null).forEach((an) => enqueue(an));
        // "Quem mais atrapalha": programa (não jogo) em primeiro plano numa lentidão do processador é visto como programa pesado.
        const culprit = typeof data.culprit === 'string' ? data.culprit.slice(0, 80) : null;
        if (culprit && data.kind === 'cpu' && !isGame(culprit) && !(memory.record('relacao', { data: { edgeId: 'programa_pesado>cpu', kind: 'visto', at, culprit, origem: 'lentidao' } }) > 0)) log('evento', 'relação do culpado não gravou');
      } else if (kind === 'lab') noteLab(data); // um resultado do lab não abre investigação
      else if (id > 0 && (kind === 'surpresa' || kind === 'tela-azul')) fecharLaco(id, kind, at, data);
      else if (kind === 'diario') mudadosCache = null; // o Diário mudou: a próxima investigação relê os ajustes mexidos
    }, null);
  }

  /*
   * Caixa-preta (fase 4, itens 22 a 28): o incidente (os últimos 2 minutos do anel) vira um evento 'incidente' com o
   * que ele mostra, e as amostras vão para a câmera (podada com o tempo; o evento fica). ctx: { driverMudouEm,
   * aberturasDesde } da Imunidade, para cruzar com o cache de shader, e { placa }, a leitura do nvidia-smi.
   */
  function observeIncidente(inc, ctx = {}) {
    return safe('incidente', () => {
      if (!inc || !finite(inc.at) || !CaixaPreta.MOTIVO[inc.motivo]) return null;
      const amostras = Array.isArray(inc.amostras) ? inc.amostras.slice(-1200) : [];
      const sinais = [...CaixaPreta.analisar(amostras, inc, ctx || {}), ...Marcas.sinais(inc.marcas)].map((x) => ({ id: x.id, nivel: x.nivel, texto: x.texto, valor: finite(x.valor) ? x.valor : null }));
      const extra = {};
      for (const k of ['de', 'para', 'quadroMs', 'silencioMs']) if (finite(inc[k])) extra[k] = Math.round(inc[k]);
      // "Travou agora!": quanto tempo antes do atalho o quadro ruim aconteceu
      if (finite(inc.quadroEm) && inc.quadroEm <= inc.at) extra.quadroHaMs = Math.round(inc.at - inc.quadroEm);
      if (typeof inc.nome === 'string' && inc.nome) extra.nome = inc.nome.slice(0, 80);
      const placa = Forense.placaNaHora(ctx?.placa, inc.at);
      const data = { motivo: inc.motivo, jogo: inc.jogo === true, sinais, n: amostras.length, ...extra, ...(placa ? { placa } : {}), ...(inc.marcas?.length ? { marcas: inc.marcas } : {}) };
      const id = memory.addEvent({ kind: 'incidente', at: inc.at, data });
      if (!(id > 0)) { log('incidente', 'o incidente da caixa-preta não gravou'); return null; }
      if (amostras.length) memory.camera.put(`incidente:${id}`, amostras);
      cerebro.sentir('travou');
      fecharLaco(id, 'incidente', inc.at, data);
      emit({ incidente: id });
      return { id, at: inc.at, ...data };
    }, null);
  }
  /**
   * Os incidentes dos últimos 30 dias, do mais novo ao mais antigo (para a sala Sessões e a Conversa). Com `texto`, os que
   * combinam com ele vêm antes, de qualquer data.
   */
  function incidentes({ limit = 12, texto = '' } = {}) {
    return safe('incidente', () => {
      const n = Math.max(1, Math.min(100, Number(limit) || 12));
      // as duas mais novas sempre cabem: a pergunta pode ser sobre a travada de agora
      const achados = texto ? (memory.canonico?.buscarIncidentes(texto, Math.max(1, n - 2)) || []).map((id) => memory.evento(id)).filter(Boolean) : [];
      const novos = memory.events({ kind: 'incidente', from: now() - 30 * DAY, limit: n, order: 'desc' });
      return [...new Map([...achados, ...novos].map((e) => [e.id, e])).values()].slice(0, n).map(resumoDoIncidente);
    }, []);
  }
  /** O driver que segurou o processador na hora da travada, se isso não é o normal deste PC. */
  const driverDe = (marcas) => marcas?.find((m) => ['irq', 'driver-soma'].includes(m.tipo) && m.comum !== true)?.quem;
  const resumoDoIncidente = (e) => ({ id: e.id, at: e.at, motivo: e.data.motivo, porque: CaixaPreta.MOTIVO[e.data.motivo] || e.data.motivo, jogo: e.data.jogo === true, sinais: Array.isArray(e.data.sinais) ? e.data.sinais : [], n: e.data.n || 0, ...(e.data.nome ? { nome: e.data.nome } : {}), ...(driverDe(e.data.marcas) ? { driver: driverDe(e.data.marcas) } : {}) });
  /** A temperatura do processador mudou de patamar nos últimos 3 dias? (effort-controller.cjs) */
  const patamarSubiu = () => safe('sinais', () => sinais.patamar(), false);
  Object.assign(cerebro, {
    anomaliesOf, changed, engine, enqueue, horasLigado, incidentes, markDone, noteLab, observeEvent, observeIncidente,
    observeMinute, observeQuick, patamarSubiu, pending, queueEvent, queued, reloadQueue, resumoDoIncidente, views
  });
}

module.exports = { instalarObservacao };
