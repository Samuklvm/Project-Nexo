/*
 * Cortex · manutenção (saúde do PC): o que pode rodar sozinho, o dia de cada habilidade, a vigia que corta quando a
 * pessoa volta (bateria ou PC ocupado), o registro de cada resultado e a leitura para a sala Saúde.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Salas = require('../salas.cjs');
const { DAY, HEALTH_IDLE_SEC, MIN, WATCH_MS, finite } = require('./comum.cjs');

function instalarSaude(cerebro) {
  const {
    askTool, busy, closeToolAsks, config, consumeTool, deep, deps, emit, guardMeasure, heavyHeld, held, holdFor,
    idleSec, interruptActive, log, memory, now, onBattery, platform, safe, startWait, today, toolState
  } = cerebro;

  /* ---------- Saúde (sala do Cortex): otimizar unidade e SFC como habilidades ---------- */

  const health = deps.health && typeof deps.health === 'object' ? deps.health : null;
  const healthPlatform = health && typeof health.platform === 'string' ? health.platform : platform;
  /** Muda com o app aberto: a pessoa dá ou tira a permissão do "Testar sozinho". Com `skill`, só aquele trabalho. */
  const canSilent = async (skill = null) => (await Promise.resolve().then(() => health.canElevateSilently && health.canElevateSilently(skill)).catch(() => false)) === true;
  let windowsLastCache = null;
  async function windowsLast() {
    if (windowsLastCache && now() - windowsLastCache.at < DAY) return windowsLastCache.value;
    const v = await Promise.resolve().then(() => health.windowsLast && health.windowsLast()).catch(() => ({}));
    windowsLastCache = { at: now(), value: v && typeof v === 'object' ? v : {} };
    return windowsLastCache.value;
  }
  const healthHistory = () => memory.events({ kind: 'manutencao', from: now() - 60 * DAY, limit: 500, order: 'desc' });
  const lastDeep = () => memory.events({ kind: 'analise-profunda', from: now() - 60 * DAY, limit: 1, order: 'desc' })[0] || null;
  /** Os trabalhos de saúde deste PC e quando cada um fica na hora (a sala mostra; o tique pega o primeiro vencido). */
  let drivesCache = null; // as unidades mudam pouco: uma leitura por hora (o profundo tica a cada 15 s)
  async function healthJobs() {
    if (!drivesCache || now() - drivesCache.at >= 60 * MIN) drivesCache = { at: now(), value: await Promise.resolve().then(() => health.drives && health.drives()).catch(() => []) };
    const drives = drivesCache.value;
    const jobs = (Array.isArray(drives) ? drives : []).slice(0, 12).filter((d) => d && typeof d.letter === 'string' && d.letter).map((d) => ({ skill: 'otimizar-unidade', target: d.letter.slice(0, 120), media: d.media || null }));
    if (healthPlatform === 'win32') jobs.push({ skill: 'sfc', target: null });
    const history = healthHistory();
    const win = await windowsLast();
    const deepRow = lastDeep();
    return jobs.map((j) => ({ ...j, ...Salas.healthDue({ skill: j.skill, target: j.target, now: now(), history, windowsLast: win, deep: deepRow }) }));
  }
  const HEALTH_TEXT = {
    'otimizar-unidade': (target, admin) => {
      const win = /^[A-Z]$/.test(target);
      return `Quero otimizar a unidade ${target}${win ? ': (TRIM no SSD, desfragmentação no HD), como o Windows faz' : ' (TRIM pelo fstrim do sistema)'}${admin ? `. Ela pede permissão de administrador, então só faço com você aqui: ${win ? 'o Windows vai perguntar' : 'o sistema vai pedir a sua senha'}` : ' com o PC parado e sem jogo; paro na hora se você voltar'}.`;
    },
    sfc: (_target, admin) => `Quero conferir os arquivos do sistema (SFC do Windows, alguns minutos)${admin ? '. Ele pede permissão de administrador, então só faço com você aqui: o Windows vai perguntar' : ' com o PC parado e sem jogo; paro na hora se você voltar'}.`
  };
  const healthAction = (job, admin) => ({ type: 'manutencao', target: `${job.skill}:${job.target || ''}`, skill: job.skill, drive: job.target || null, ...(admin ? { needsAdmin: true } : {}) });
  /** Resultado de uma habilidade (do Cortex ou da pessoa) na memória eterna. */
  function recordHealth(r, origem) {
    const skill = Salas.HEALTH_SKILLS.includes(r && r.skill) ? r.skill : null;
    if (!skill) return false;
    const status = r.status === 'cancelamento-pedido' ? 'cancelamento-pedido' : r.cortada ? 'cortada' : r.declined ? 'recusada' : r.ok === true ? 'concluida' : 'falhou';
    const data = { skill, target: typeof r.target === 'string' ? r.target.slice(0, 120) : null, origem: origem === 'cortex' ? 'cortex' : 'pessoa', ok: r.ok === true, code: finite(r.code) ? r.code : null, status,
      resumo: typeof r.resumo === 'string' ? r.resumo.slice(0, 400) : null, ...(r.declined ? { declined: true } : {}), ...(status === 'cortada' ? { cortada: true } : {}), ...(finite(r.ms) ? { ms: Math.round(r.ms) } : {}),
      ...(origem === 'cortex' ? { modo: config().permission } : {}) };
    const id = memory.addEvent({ kind: 'manutencao', at: now(), data });
    if (!(id > 0)) log('saude', 'o resultado da manutenção não gravou');
    emit({ saude: { ...data, id: id > 0 ? id : null, permission: config().permission } }); // o id e o modo real vão para o Diário (m-6)
    return id > 0;
  }
  /** A pessoa rodou (botão da sala ou "Pode fazer" do cartão): entra na memória e fecha o pedido do mesmo alvo. */
  function observeHealth(result, origem = 'pessoa') {
    return safe('saude', () => {
      const ok = recordHealth(result, origem);
      if (ok && origem !== 'cortex') {
        const key = `${result.skill}:${typeof result.target === 'string' ? result.target : ''}`;
        consumeTool({ type: 'manutencao', target: key });
        closeToolAsks((a) => a.type === 'manutencao' && a.target === key, 'resolvido'); // a pessoa fez: o cartão pendente fecha (m-8)
      }
      return ok;
    }, false);
  }
  const HEALTH_PAUSE = { bateria: 'o PC foi para a bateria', ocupado: 'outro programa começou a usar o PC', voltou: 'você voltou ao PC' };
  function watchHealth(run) {
    const ms = finite(deps.watchMs) && deps.watchMs > 0 ? deps.watchMs : WATCH_MS;
    let timer = null; let stopped = false;
    const arm = () => { timer = setTimeout(check, ms); };
    async function check() {
      timer = null;
      if (stopped || cerebro.active !== run || run.interrupted) return;
      const motivo = onBattery() ? 'bateria' : (await Promise.resolve().then(() => busy()).catch(() => false)) ? 'ocupado' : null;
      if (stopped || cerebro.active !== run || run.interrupted) return;
      if (motivo) { run.cut = { motivo }; interruptActive(); return; }
      arm();
    }
    arm();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }
  async function healthInstrument() {
    if (!health || typeof health.run !== 'function' || cerebro.active || !deep() || held() || await heavyHeld() || await busy()) return;
    const c = config();
    if (c.permission === 'observar') return;
    // O corte do SFC e da otimização não é garantido (o trabalho é de um serviço do Windows): só com uma janela parada
    // longa, nunca logo depois da pessoa mexer (I-2).
    const idle = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
    if (!(Number.isFinite(idle) && idle >= HEALTH_IDLE_SEC)) return;
    const day = today();
    const jobs = (await healthJobs()).filter((j) => j.due && memory.getMeta(`cortex.saude.dia.${j.skill}`) !== day);
    const job = jobs[0];
    if (!job) return;
    const silent = await canSilent(job.skill);
    const action = healthAction(job, !silent);
    if (!silent) { // pede elevação e o app não consegue elevar em silêncio: nunca sozinho, vira um cartão
      if (toolState(action) === null) askTool(action, HEALTH_TEXT[job.skill](job.target, true));
      return;
    }
    if (c.permission === 'pedir') {
      const st = toolState(action);
      if (st !== 'sim') { if (st === null) askTool(action, HEALTH_TEXT[job.skill](job.target, false)); return; }
    }
    if (onBattery()) { holdFor('bateria'); return; }
    try { await guardMeasure(); } catch (e) { log('saude', `manutenção adiada: ${e.message}`, 'aviso'); holdFor(e.motivo); return; }
    if (cerebro.active || !deep() || await busy()) return; // a leitura do sensor é assíncrona: algo pode ter começado
    if (!memory.setMeta(`cortex.saude.dia.${job.skill}`, day)) { log('saude', 'não gravou o dia da manutenção'); return; }
    const run = { type: 'saude', skill: job.skill, interrupted: false, cut: null };
    cerebro.active = run;
    cerebro.testRan = true;
    const stopWatch = watchHealth(run);
    const started = now();
    try {
      const result = await health.run(job.skill, job.target);
      if (run.interrupted || (result && result.cortada)) {
        const motivo = (run.cut && run.cut.motivo) || 'voltou';
        const why = HEALTH_PAUSE[motivo] || HEALTH_PAUSE.voltou;
        const what = job.skill === 'sfc' ? 'conferir os arquivos do sistema' : `otimizar a unidade ${job.target}`;
        // Matar o cliente não garante que o serviço do Windows parou. O Cortex solta a vez na hora (a pessoa não espera)
        // e não roda a conferência com ela de volta ao PC (n2-2): a espera, com o resultado pendente, segura o pesado até
        // a primeira conferência no ritmo profundo (ou até o teto).
        startWait(job.skill, { target: job.target, why, what, motivo });
        if (run.cut) holdFor(run.cut.motivo);
        return;
      }
      if (c.permission === 'pedir') consumeTool(action);
      recordHealth({ ...(result || {}), skill: job.skill, target: job.target, ms: now() - started }, 'cortex');
    } catch (e) {
      recordHealth({ skill: job.skill, target: job.target, ok: false, resumo: String((e && e.message) || e).slice(0, 300) }, 'cortex');
      log('saude', e, 'aviso');
    } finally { stopWatch(); cerebro.active = null; }
  }
  /** A sala Saúde: o que foi feito (pelo Cortex ou pela pessoa) e quando cada habilidade volta a ficar na hora. */
  async function healthView() {
    try {
      const items = healthHistory().slice(0, 8).map((e) => ({ id: e.id, at: e.at, ...e.data }));
      const jobs = health ? await healthJobs() : [];
      const c = config();
      return { items, next: jobs.map((j) => ({ skill: j.skill, target: j.target, at: j.at, due: j.due, why: j.why })), permission: c.permission, needsAdmin: health ? !(await canSilent('otimizar-unidade')) : null, ativo: Boolean(health) };
    } catch (e) { log('saude', e); return { items: [], next: [], permission: config().permission, needsAdmin: null, ativo: false }; }
  }
  Object.assign(cerebro, { canSilent, health, healthInstrument, healthView, observeHealth, recordHealth });
}

module.exports = { instalarSaude };
