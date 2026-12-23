/*
 * Cortex · sessões de jogo: a série de cada sessão, o evento guardado na memória, as páginas para a tela e a migração
 * das sessões antigas.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Salas = require('../salas.cjs');
const { MIN, finite } = require('./comum.cjs');

function instalarSessoes(cerebro) {
  const { anomaliesOf, enqueue, isGame, log, memory, now, queueEvent, safe } = cerebro;

  /*
   * Sessão gravada (sala Sessões): o evento 'sessao' leva o resumo eterno (Salas.sessionResumo: jogo, duração, médias,
   * 1% piores, travadas, FPS e o que o Nexo notou); as séries pesadas vão para a câmera (amostras de 1 s na sessão `id`,
   * linha do tempo e FPS por segundo em `id#serie`), com a poda de sempre. Sessão com travadas ou quadros caindo fora
   * da carga normal do jogo vira anomalia pela fila de sempre (P5 em symptomsOfSession).
   */
  const SERIE = (id) => `${id}#serie`;
  function putSerie(id, startedAt, record) {
    const timeline = Array.isArray(record && record.timeline) ? record.timeline.slice(0, 2000) : [];
    const fpsSeries = Array.isArray(record && record.fpsSeries) ? record.fpsSeries.slice(0, 7200).map((v) => (finite(v) ? Math.round(v * 10) / 10 : null)) : [];
    if (!timeline.length && !fpsSeries.length) return;
    memory.camera.put(SERIE(id), [{ t: finite(startedAt) ? startedAt : now(), timeline, fpsSeries }]);
  }
  /** O evento 'sessao' (o mesmo formato de antes, mais o jogo e o resumo eterno). */
  function sessionEventData(id, summary, record, extra = {}) {
    const resumo = record ? Salas.sessionResumo({ ...record, id }) : null;
    if (resumo && record && record.focus && typeof record.focus === 'object') resumo.focus = { probes: finite(record.focus.probes) ? record.focus.probes : 0, nulo: finite(record.focus.nulo) ? record.focus.nulo : 0 };
    const meta = (summary && summary.meta) || (resumo && resumo.report.meta) || {};
    const to = finite(meta.endedAt) ? meta.endedAt : resumo && finite(resumo.endedAt) ? resumo.endedAt : now();
    const from = finite(meta.startedAt) ? meta.startedAt : resumo && finite(resumo.startedAt) ? resumo.startedAt : to - 5 * MIN;
    const b = (summary && summary.bottleneck) || (resumo && resumo.report.bottleneck) || {};
    const findings = (summary && Array.isArray(summary.findings) ? summary.findings : resumo ? resumo.report.findings : []);
    const fps = (summary && summary.fps) || (resumo && resumo.report.fps) || null;
    const game = (summary && typeof summary.game === 'string' && summary.game) || (resumo && resumo.game) || null;
    const jogo = Boolean(game) || (record ? Salas.sessionIsGame(record, isGame) : false);
    return { id, from, to, name: typeof meta.name === 'string' ? meta.name.slice(0, 80) : null, game: game ? String(game).slice(0, 80) : null, jogo, verdict: b.verdict || (summary && summary.verdict) || null,
      findings: findings.map((f) => f && f.id).filter((x) => typeof x === 'string').slice(0, 20), fps: fps && typeof fps === 'object' ? { avg: fps.avgFps ?? null, p1Low: fps.p1LowFps ?? null } : null,
      ...(resumo ? { resumo } : {}), ...extra };
  }
  function observeSession(s) {
    safe('sessao', () => {
      if (!s || typeof s !== 'object') return;
      const id = String(s.id || '').slice(0, 80);
      if (!id) return;
      const summary = s.summary && typeof s.summary === 'object' ? s.summary : {};
      const record = s.record && typeof s.record === 'object' ? s.record : null;
      if (Array.isArray(s.samples) && s.samples.length) memory.camera.put(id, s.samples.slice(0, 20000));
      const data = sessionEventData(id, summary, record);
      if (record) putSerie(id, data.from, record);
      const to = data.to;
      const eventId = memory.addEvent({ kind: 'sessao', at: to, data });
      if (eventId > 0) queueEvent(eventId, 'sessao', to, data);
      else { log('sessao', 'resumo da sessão não gravou'); anomaliesOf('sessao', to, data, null).forEach((an) => enqueue(an)); }
    }, null);
  }

  /*
   * A lista da sala Sessões: TODAS as sessões da memória, das mais novas para as mais antigas, em páginas (cursor
   * { at, id } da última mostrada; cada leitura tem limite pequeno, nunca a lista inteira). Sessão antiga do Cortex
   * (só o resumo curto) que ganhou o resumo completo na migração vem junto do evento 'sessao-resumo' dela.
   */
  const PAGE_MAX = 50;
  function sessionsPage({ before = null, limit = 12 } = {}) {
    return safe('sessoes', () => {
      const n = Math.max(1, Math.min(PAGE_MAX, Math.floor(Number(limit) || 12)));
      const cur = before && finite(Number(before.at)) && finite(Number(before.id)) ? { at: Number(before.at), id: Number(before.id) } : null;
      const rows = memory.events({ kind: 'sessao', to: cur ? cur.at : undefined, limit: n + 10, order: 'desc' })
        .filter((e) => !cur || e.at < cur.at || e.id < cur.id).slice(0, n);
      const bare = rows.filter((e) => !(e.data && e.data.resumo));
      const extra = new Map();
      if (bare.length) {
        const ats = bare.map((e) => e.at);
        for (const e of memory.events({ kind: 'sessao-resumo', from: Math.min(...ats), to: Math.max(...ats), limit: PAGE_MAX + 10 })) if (e.data && e.data.id) extra.set(e.data.id, e.data.resumo);
      }
      const items = rows.map((e) => Salas.sessionCard(e, extra.get(e.data && e.data.id) || null)).filter((c) => c.id);
      const last = rows[rows.length - 1];
      return { items, next: rows.length === n && last ? { at: last.at, id: last.id } : null, total: memory.countEvents('sessao') };
    }, { items: [], next: null, total: 0 });
  }
  /** O relatório de uma sessão: o resumo eterno e, enquanto a câmera tiver, a linha do tempo e o FPS por segundo. */
  function sessionGet(id) {
    return safe('sessoes', () => {
      const key = String(id || '').slice(0, 80);
      if (!key) return null;
      const ev = memory.findEvent('sessao', 'id', key);
      if (!ev) return null;
      const resumo = (ev.data && ev.data.resumo) || ((memory.findEvent('sessao-resumo', 'id', key) || {}).data || {}).resumo || null;
      const serie = memory.camera.get(SERIE(key), { limit: 1 })[0] || null;
      return { card: Salas.sessionCard(ev, resumo), resumo, timeline: serie && Array.isArray(serie.timeline) ? serie.timeline : [], fpsSeries: serie && Array.isArray(serie.fpsSeries) ? serie.fpsSeries : [], serieGone: !serie, fluidez: cerebro.fluidezDaSessao(ev) };
    }, null);
  }
  /*
   * Migração única das sessões do armazenamento local (até 10) para a memória eterna. Idempotente: a marca
   * 'cortex.sessoes.migradas' e o id de cada sessão impedem duplicar; tudo num lote só (falha no meio não grava nada nem
   * marca, e a tela tenta de novo na próxima abertura; o armazenamento local nunca é apagado aqui). Sessão que o Cortex
   * já tinha só pela metade ganha um 'sessao-resumo'. Sessão migrada não abre investigação (é passado).
   */
  const MIGRATED_SESSIONS = 'cortex.sessoes.migradas';
  function migrateSessions(list) {
    try {
      if (memory.getMeta(MIGRATED_SESSIONS)) return { ok: true, migrated: 0 };
      const records = (Array.isArray(list) ? list : []).slice(0, 20).filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id && r.report && typeof r.report === 'object');
      let migrated = 0;
      memory.batch(() => {
        for (const raw of records) {
          const id = raw.id.slice(0, 80);
          const have = memory.findEvent('sessao', 'id', id);
          if (have && have.data && have.data.resumo) continue;
          if (have) {
            if (memory.findEvent('sessao-resumo', 'id', id)) continue;
            const resumo = Salas.sessionResumo({ ...raw, id });
            if (!(memory.addEvent({ kind: 'sessao-resumo', at: have.at, data: { id, resumo, migrada: true } }) > 0)) throw new Error('o resumo migrado não gravou');
          } else {
            const data = sessionEventData(id, null, raw, { migrada: true });
            if (!(memory.addEvent({ kind: 'sessao', at: data.to, data }) > 0)) throw new Error('a sessão migrada não gravou');
          }
          putSerie(id, raw.startedAt, raw);
          migrated += 1;
        }
        if (!memory.setMeta(MIGRATED_SESSIONS, String(now()))) throw new Error('a marca da migração não gravou');
      });
      return { ok: true, migrated };
    } catch (e) {
      log('sessoes', `migração das sessões locais: ${(e && e.message) || e}`);
      return { ok: false, migrated: 0 };
    }
  }

  function importLegacy(data) {
    return safe('importar', () => {
      const d = data && typeof data === 'object' ? data : {};
      const r = memory.importLegacy({ history: Array.isArray(d.history) ? d.history.slice(-20000) : [], brain: d.brain && typeof d.brain === 'object' ? d.brain : null });
      // ok:false = a memória falhou (a tela tenta de novo na próxima abertura); ok:true com 0 = nada novo a importar.
      return r && r.ok === true ? { ok: true, imported: Number(r.imported) || 0 } : { ok: false };
    }, { ok: false });
  }
  Object.assign(cerebro, { importLegacy, migrateSessions, observeSession, sessionGet, sessionsPage });
}

module.exports = { instalarSessoes };
