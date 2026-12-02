/*
 * Cortex — regras puras das salas que entraram na fase 1 (Sessões, Laboratório e Saúde). Sem disco nem relógio: o
 * cortex.cjs grava e lê a memória eterna; aqui só se decide o que guardar e como ler.
 *
 *  Sessões
 *   - sessionResumo(registro): o que fica para sempre de uma sessão gravada (jogo ou programa, duração, médias, 1% piores,
 *     travadas, FPS, o que o Nexo notou, com textos cortados). As séries pesadas (amostras de 1 s, linha do tempo,
 *     FPS por segundo) não entram: vão para a câmera, que a poda de sempre limpa.
 *   - sessionCard(evento, resumoExtra): o cartão da lista da sala a partir do evento 'sessao' (e do 'sessao-resumo' das
 *     sessões antigas que o Cortex só tinha pela metade).
 */
'use strict';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const text = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null);
const num = (v) => (finite(v) ? Math.round(v * 100) / 100 : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

/* ======================= Sessões ======================= */

const STAT_KEYS = ['n', 'avg', 'min', 'max', 'p50', 'p95', 'p99'];
function stats(s) {
  const o = obj(s);
  if (!o) return null;
  const out = {};
  for (const k of STAT_KEYS) if (finite(o[k])) out[k] = num(o[k]);
  return Object.keys(out).length ? out : null;
}
/** Números (e textos curtos) de um objeto pequeno, um nível só: o detalhe do gargalo, o FPS. */
function flat(o, depth = 1) {
  const src = obj(o);
  if (!src) return null;
  const out = {};
  for (const [k, v] of Object.entries(src).slice(0, 24)) {
    if (finite(v)) out[k.slice(0, 30)] = num(v);
    else if (typeof v === 'boolean') out[k.slice(0, 30)] = v;
    else if (typeof v === 'string') out[k.slice(0, 30)] = v.slice(0, 80);
    else if (depth > 0 && obj(v)) out[k.slice(0, 30)] = flat(v, depth - 1);
  }
  return out;
}
function finding(f) {
  const o = obj(f);
  if (!o || typeof o.id !== 'string') return null;
  return { id: o.id.slice(0, 40), severity: text(o.severity, 10) || 'info', title: text(o.title, 160) || '', detail: text(o.detail, 600) || '',
    evidence: list(o.evidence, 8).filter((e) => typeof e === 'string').map((e) => e.slice(0, 240)), limits: list(o.limits, 4).filter((e) => typeof e === 'string').map((e) => e.slice(0, 240)),
    confidence: finite(o.confidence) ? Math.round(o.confidence) : null };
}

/**
 * O resumo eterno de uma sessão gravada (o mesmo formato que a sala desenha). Aceita o registro da sala
 * ({ id, name, startedAt, endedAt, profile, auto, gameId, report, timeline?, fpsSeries? }); devolve null sem relatório.
 */
function sessionResumo(record) {
  const r = obj(record);
  const rep = r && obj(r.report);
  if (!rep || typeof r.id !== 'string' || !r.id) return null;
  const meta = obj(rep.meta) || {};
  const startedAt = finite(r.startedAt) ? r.startedAt : finite(meta.startedAt) ? meta.startedAt : null;
  const endedAt = finite(r.endedAt) ? r.endedAt : finite(meta.endedAt) ? meta.endedAt : null;
  const game = obj(rep.game) && typeof rep.game.name === 'string' ? rep.game.name.slice(0, 80) : null;
  const summary = {};
  for (const k of ['cpu', 'maxCore', 'mem', 'gpu', 'temp', 'gpuTemp']) { const s = stats(obj(rep.summary) && rep.summary[k]); if (s) summary[k] = s; }
  const b = obj(rep.bottleneck);
  const background = obj(rep.background) || {};
  const bg = (x) => (obj(x) && typeof x.name === 'string' ? { name: x.name.slice(0, 80), avg: num(x.avg), presence: num(x.presence) } : null);
  return {
    id: r.id.slice(0, 80), name: text(r.name, 80), startedAt, endedAt, durationS: finite(meta.durationS) ? Math.round(meta.durationS) : startedAt != null && endedAt != null ? Math.round((endedAt - startedAt) / 1000) : null,
    profile: text(r.profile, 20), auto: r.auto === true, gameId: text(r.gameId, 80), game,
    report: {
      meta: flat(meta), summary, game: game ? { name: game, seconds: finite(rep.game.seconds) ? Math.round(rep.game.seconds) : null } : null,
      foreground: list(rep.foreground, 8).filter((x) => obj(x) && typeof x.name === 'string').map((x) => ({ name: x.name.slice(0, 80), seconds: finite(x.seconds) ? Math.round(x.seconds) : 0, isGame: x.isGame === true })),
      findings: list(rep.findings, 12).map(finding).filter(Boolean),
      bottleneck: b ? { verdict: text(b.verdict, 30), label: text(b.label, 120), explain: text(b.explain, 400), limiter: text(b.limiter, 30), gpu: flat(b.gpu), cpu: flat(b.cpu) } : null,
      background: { cpu: bg(background.cpu), gpu: bg(background.gpu) },
      fps: flat(rep.fps), overhead: flat(rep.overhead),
      conclusion: text(rep.conclusion, 400) || '', limits: text(rep.limits, 400) || ''
    }
  };
}

/** O cartão da lista da sala Sessões, de um evento 'sessao' (e o resumo migrado, se a sessão antiga não tinha). */
function sessionCard(event, extra = null) {
  const d = obj(event && event.data) || {};
  const resumo = obj(d.resumo) || obj(extra);
  const rep = resumo && obj(resumo.report);
  const fps = rep && obj(rep.fps);
  const findings = rep ? list(rep.findings, 12).filter((f) => obj(f) && f.severity !== 'info').slice(0, 3).map((f) => ({ title: text(f.title, 160) || '', severity: text(f.severity, 10) || 'warn' })) : [];
  return {
    id: text(d.id, 80), at: event && event.at, name: (resumo && resumo.name) || text(d.name, 80) || null, game: (resumo && resumo.game) || text(d.game, 80) || null,
    startedAt: (resumo && resumo.startedAt) ?? (finite(d.from) ? d.from : null), endedAt: (resumo && resumo.endedAt) ?? (finite(d.to) ? d.to : null),
    durationS: (resumo && resumo.durationS) ?? (finite(d.from) && finite(d.to) ? Math.round((d.to - d.from) / 1000) : null),
    profile: (resumo && resumo.profile) || null, auto: resumo ? resumo.auto === true : false,
    fpsAvg: fps && finite(fps.avgFps) ? fps.avgFps : obj(d.fps) && finite(d.fps.avg) ? d.fps.avg : null,
    conclusion: rep ? rep.conclusion || '' : '', findings, verdict: text(d.verdict, 30), hasResumo: Boolean(rep), migrada: d.migrada === true
  };
}

module.exports = { sessionResumo, sessionCard };
