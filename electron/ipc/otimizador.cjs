/*
 * Processo principal · otimizador: o plano (com a análise profunda), aplicar e desfazer, e o que fica para depois do
 * boot.
 */
const { app } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { systemTool } = require('../system-path.cjs');
const NexoLab = require('../../src/lab.js');
const NexoOptimizer = require('../../src/optimizer.js');
const NexoDeepRules = require('../../src/deep-analysis.js');
const OptimizerActions = require('../optimizer-actions.cjs');
const { createOptimizerSystem } = require('../optimizer-system.cjs');

module.exports = function instalar(nx) {
  const {
    connectTime, crumb, deepAnalysis, elevate, execFileAsync, findGateway, labBench, labState, labSystem, library,
    listPowerPlans, noteInterruption, rebootTest, registerIpcHandler, runCode, runPowerShellCode, sendToWindow,
    systemScan, yieldCortex
  } = nx;
  const optimizerSystem = createOptimizerSystem({
    runPowerShell: runPowerShellCode, run: (file, args) => runCode(file, args, 15000), elevate, systemScan, fs, path, platform: process.platform,
    storeFile: path.join(app.getPath('userData'), 'otimizacoes.json'), connectTime, findGateway,
    labPreflight: () => labSystem.preflight(), powerPlans: listPowerPlans,
    setPowerPlan: (guid) => execFileAsync(systemTool('powercfg'), ['/setactive', guid], { windowsHide: true, timeout: 10000 }),
    library: () => library.list(), deepLast: () => deepAnalysis.last(), copiar: nx.copias.guardar
  });
  const optState = { running: false, signal: null, plan: null };
  /** O plano da análise (BIOS, laboratório) é refeito a partir do perfil: o relatório guardado não traz ele. */
  function deepPlanOf(report) { try { return NexoDeepRules.plan(report.profile, report.findings || []); } catch { return []; } }
  function stopBench() { if (nx.activeBench) { nx.activeBench.cancelled = true; for (const worker of nx.activeBench.workers) worker.terminate(); } }
  const PLAN_TTL_MS = 30 * 60 * 1000;
  /** O que vai para a tela: sem os dados internos de cada mudança (a interface devolve só os ids marcados). */
  const publicPlan = (plan) => ({ ...plan, steps: plan.steps.map(({ change, ...step }) => ({ ...step, changes: change?.kind === 'reboot-test' ? change.changes : undefined, node: change?.kind === 'pagefile' ? 'memory' : undefined })) });
  const publicRun = (result) => ({ ...result, records: (result.records || []).map(({ id, stepId, kind, title, category, risk, reboot, undone }) => ({ id, stepId, kind, title, category, risk, reboot, undone: Boolean(undone) })) });
  async function optimizerBusy() {
    if (labState.running) return 'O laboratório está medindo agora; espere ele terminar.';
    if (deepAnalysis.isRunning()) return 'A análise profunda está rodando; espere ela terminar.';
    if (nx.activeBench) return 'Há um teste de desempenho em andamento; espere ele terminar.';
    if (await rebootTest.active()) return 'Há um teste com reinício em andamento; termine ou cancele ele antes (as medidas se misturariam).';
    return null;
  }
  registerIpcHandler('opt:games', async () => optimizerSystem.games());
  /** Lê o PC e monta o plano (guardado aqui: a interface só devolve os ids do que marcou). */
  async function buildOptimizerPlan(options) {
    const report = await deepAnalysis.last();
    if (!report?.profile) throw new Error('Faça a análise profunda primeiro: o plano sai dela.');
    const gameKey = typeof options?.game === 'string' ? options.game.slice(0, 120) : '';
    const game = gameKey ? await optimizerSystem.resolveGame(gameKey) : null;
    if (gameKey && !game) throw new Error('Não achei o executável desse jogo. Abra o jogo uma vez e tente de novo.');
    const allowRisk = ['baixo', 'moderado', 'alto'].includes(options?.allowRisk) ? options.allowRisk : 'moderado';
    const [scan, startup, nics, power, pre] = await Promise.all([systemScan.scan().catch(() => null), optimizerSystem.readStartup().catch(() => []), optimizerSystem.readNics().catch(() => []), optimizerSystem.readPower().catch(() => null), labSystem.preflight().catch(() => null)]);
    const sensors = Number.isFinite(pre?.tempC);
    const plan = NexoOptimizer.buildPlan({ report: { ...report, plan: deepPlanOf(report) }, scan, startup, nics, game, power, nicTweaks: OptimizerActions.NIC_TWEAKS, allowRisk, sensors });
    optState.plan = { ...plan, at: Date.now(), game, reportAt: report.at };
    nx.cortex.observePlan(plan); // os itens do plano viram propostas do Cortex (só ids, títulos, risco e ajustes do lab)
    return { supported: true, plan: publicPlan(plan), sensors, onBattery: Boolean(pre?.onBattery), reportAt: report.at, startupCount: startup.filter((item) => item.enabled).length };
  }
  registerIpcHandler('opt:plan', async (_event, options) => {
    if (process.platform !== 'win32') return { supported: false };
    if (optState.running) throw new Error('A otimização já está rodando.');
    return buildOptimizerPlan(options);
  });
  registerIpcHandler('opt:run', async (_event, options) => {
    if (optState.running) throw new Error('A otimização já está rodando.');
    await yieldCortex();
    const busy = await optimizerBusy();
    if (busy) throw new Error(busy);
    const stored = optState.plan;
    if (!stored || Date.now() - stored.at > PLAN_TTL_MS) throw new Error('O plano ficou velho; monte de novo para o Nexo ler o PC como está agora.');
    const picked = new Set((Array.isArray(options?.selected) ? options.selected : []).slice(0, 400).map(String));
    const plan = { ...stored, steps: stored.steps.map((step) => ({ ...step, selected: picked.has(step.id) && !['manual', 'testar'].includes(step.method) && !step.blocked })) };
    const consent = { acknowledged: options?.consent?.acknowledged === true, phrase: String(options?.consent?.phrase || '').slice(0, 40) };
    // O laboratório dentro da otimização lê e grava a mesma memória (eterna depois da migração; antes, a cópia local).
    const sourceLab = await nx.cortex.labForRun({ evidence: options?.labMemory?.evidence, tabu: options?.labMemory?.tabu, runs: options?.labMemory?.runs });
    const memory = NexoLab.sanitizeMemory(sourceLab.evidence, sourceLab.tabu);
    const allowRisk = ['baixo', 'moderado', 'alto'].includes(options?.allowRisk) ? options.allowRisk : 'moderado';
    const signal = { cancelled: false };
    optState.running = true;
    optState.signal = signal;
    let restore = null;
    const system = {
      now: () => Date.now(),
      preflight: async () => ({ ...(await labSystem.preflight()), busy: await optimizerBusy() }),
      bench: async (name) => (await labBench(name)).mopsPerSec,
      ping: () => optimizerSystem.ping(),
      apply: async (changes, extra) => { const outcome = await optimizerSystem.execute(changes, { ...extra, game: stored.game }); restore = outcome.restore; return outcome; },
      revert: (records) => optimizerSystem.execute(records, { revert: true }),
      waitNetwork: () => optimizerSystem.waitNetwork(),
      sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
      /* O laboratório dentro da otimização: o ponto de restauração já foi criado no lote (sem pedir outro UAC). */
      lab: async (labOptions) => {
        labState.running = true;
        labState.signal = signal;
        try {
          const labRunner = { ...labSystem, createRestorePoint: async () => restore || { ok: false, created: false, note: 'criado só quando há ajustes de sistema' } };
          const labResult = await NexoLab.run(labRunner, {
            consent: labOptions.consent, autonomy: 'autonomo', allowRisk: labOptions.allowRisk, maxArms: labOptions.maxArms, goal: labOptions.goal, combos: 1, wild: false,
            limits: { budgetMs: labOptions.budgetMin * 60 * 1000 }, requireRestorePoint: false, evidence: memory.evidence, tabu: memory.tabu, signal,
            emit: (event) => sendToWindow('opt:event', { type: 'lab', event: event.type === 'done' ? { type: 'done' } : event })
          });
          nx.cortex.labRemember(memory, labResult, 'otimizador');
          return labResult;
        } finally { labState.running = false; labState.signal = null; }
      }
    };
    try {
      const result = await NexoOptimizer.run(system, plan, { consent, allowRisk, goal: 'jogos', signal, emit: (event) => sendToWindow('opt:event', event) });
      const id = `opt-${result.startedAt.toString(36)}`;
      // Com ajuste que só vale depois de reiniciar, guarda também a medição de antes: a conferência depois do reinício compara com ela.
      const baseline = result.status === 'completed' && result.rebootPending && result.before ? { before: result.before, rebootPending: true, endedAt: result.endedAt } : {};
      if (result.records.length) await optimizerSystem.saveRun({ id, at: result.startedAt, game: stored.game ? stored.game.name : null, records: result.records, ...baseline }).catch(() => {});
      if (result.status === 'aborted') noteInterruption('otimizacao', result.reason, { codigo: result.code || 'erro', passos: plan.steps.filter((step) => step.selected).length });
      crumb('otimizacao', result.status, String(result.records.length));
      nx.cortex.observeOptimization({ ...publicRun(result), id }); // o Cortex lê o que a pessoa aplicou
      return { ...publicRun(result), id, summary: NexoOptimizer.summarize(result, plan) };
    } finally { optState.running = false; optState.signal = null; }
  });
  /* "Resolver agora" num achado da análise: só os passos daquele achado, sem a medição longa. */
  registerIpcHandler('opt:fix', async (_event, options) => {
    if (process.platform !== 'win32') throw new Error('A correção automática funciona no Windows.');
    if (optState.running) throw new Error('A otimização está rodando; espere ela terminar.');
    await yieldCortex();
    const ids = (Array.isArray(options?.ids) ? options.ids : []).slice(0, 60).map((value) => String(value).slice(0, 80));
    if (!optState.plan || Date.now() - optState.plan.at > PLAN_TTL_MS) await buildOptimizerPlan({});
    const stored = optState.plan;
    const consent = { acknowledged: options?.consent?.acknowledged === true, phrase: String(options?.consent?.phrase || '').slice(0, 40) };
    optState.running = true;
    try {
      const system = {
        now: () => Date.now(),
        preflight: async () => ({ platform: process.platform, busy: await optimizerBusy() }),
        apply: (changes, extra) => optimizerSystem.execute(changes, { ...extra, game: stored.game }),
        waitNetwork: () => optimizerSystem.waitNetwork()
      };
      const result = await NexoOptimizer.fix(system, stored, ids, { consent });
      const id = `fix-${result.startedAt.toString(36)}`;
      if (result.records.length) await optimizerSystem.saveRun({ id, at: result.startedAt, game: null, records: result.records }).catch(() => {});
      crumb('correcao', result.status, ids.join(',').slice(0, 80));
      nx.cortex.observeOptimization({ ...publicRun(result), id });
      // Depois de mudar o PC, o plano antigo não vale mais (o que já foi feito sai da lista na próxima leitura).
      optState.plan = null;
      return { ...publicRun(result), id };
    } finally { optState.running = false; }
  });
  /* Reiniciar agora (reinício pendente) ou direto na BIOS/UEFI (para ligar XMP, Resizable BAR...): só com o clique. */
  registerIpcHandler('system:restart', async (_event, options) => {
    if (process.platform !== 'win32') throw new Error('Reinicie pelo menu do sistema.');
    const firmware = options?.firmware === true;
    if (firmware) {
      nx.pontoDeRetomada('reiniciar');
      const answer = await elevate('restart-firmware', {});
      if (answer.declined) return { declined: true };
      if (!answer.result?.ok) throw new Error(answer.result?.note || 'Este PC não aceitou reiniciar direto na BIOS. Reinicie e aperte Del (ou F2) na tela do fabricante.');
      return { ok: true, seconds: 15 };
    }
    nx.pontoDeRetomada('reiniciar');
    const result = await runCode(systemTool('shutdown'), ['/r', '/t', '15', '/c', 'O Nexo vai reiniciar o PC em 15 segundos (você pediu). Salve o que estiver aberto.'], 10000);
    if (result.code !== 0) throw new Error('O Windows não aceitou reiniciar agora.');
    return { ok: true, seconds: 15 };
  });
  registerIpcHandler('system:restart-abort', async () => { await runCode(systemTool('shutdown'), ['/a'], 10000); return { ok: true }; });
  registerIpcHandler('opt:cancel', async () => { if (optState.signal) optState.signal.cancelled = true; stopBench(); return { ok: true }; });
  registerIpcHandler('opt:status', async () => ({ running: optState.running }));
  async function pendingAfterBoot() {
    if (process.platform !== 'win32') return null;
    const bootAt = Date.now() - os.uptime() * 1000;
    const runs = (await optimizerSystem.loadStore().catch(() => ({ runs: [] }))).runs;
    const run = [...runs].reverse().find((item) => item.rebootPending && item.before && !item.afterBoot);
    if (!run || !(Number(run.endedAt) < bootAt - 30000)) return null;
    const count = run.records.filter((record) => record.ok !== false && !record.undone && record.reboot && record.reboot !== 'nao').length;
    return count ? { id: run.id, at: run.at, game: run.game || null, count } : null;
  }
  registerIpcHandler('opt:after-boot', async () => pendingAfterBoot());
  registerIpcHandler('opt:after-boot-run', async () => {
    if (optState.running) throw new Error('A otimização já está rodando.');
    await yieldCortex();
    const pending = await pendingAfterBoot();
    if (!pending) throw new Error('Não há ajuste esperando reinício para conferir.');
    const store = await optimizerSystem.loadStore();
    const saved = store.runs.find((item) => item.id === pending.id);
    const signal = { cancelled: false };
    optState.running = true;
    optState.signal = signal;
    const system = {
      now: () => Date.now(),
      preflight: async () => ({ ...(await labSystem.preflight()), busy: await optimizerBusy(), uptimeSec: os.uptime() }),
      bench: async (name) => (await labBench(name)).mopsPerSec,
      ping: () => optimizerSystem.ping(),
      revert: async (ids) => {
        await optimizerSystem.revertRun(saved.id, ids);
        const after = (await optimizerSystem.loadStore()).runs.find((item) => item.id === saved.id);
        return { records: ids.map((recordId) => ({ id: recordId, ok: Boolean(after?.records.find((record) => record.id === recordId)?.undone) })) };
      }
    };
    try {
      const result = await NexoOptimizer.afterBoot(system, saved, { signal, emit: (event) => sendToWindow('opt:event', { ...event, scope: 'afterboot' }) });
      // Medida de verdade (ou nada para conferir): marca como conferida. PC ocupado ou recém-ligado: fica para depois.
      if (result.status === 'completed') {
        const fresh = await optimizerSystem.loadStore();
        const run = fresh.runs.find((item) => item.id === saved.id);
        if (run) { run.afterBoot = { at: result.endedAt, comparison: result.comparison, undone: result.undone, rebootAgain: result.rebootAgain }; await optimizerSystem.saveRun(run).catch(() => {}); }
      }
      crumb('otimizacao', `depois-do-reinicio:${result.status}`, String(result.undone.length));
      nx.cortex.observeOptimization(result, 'reinicio'); // o "depois do reinício" vira um resultado que o Cortex lê
      return { status: result.status, reason: result.reason, code: result.code || null, comparison: result.comparison, undone: result.undone, rebootAgain: result.rebootAgain, log: result.log.slice(-8) };
    } finally { optState.running = false; optState.signal = null; }
  });
  registerIpcHandler('opt:revert', async (_event, options) => {
    if (optState.running) throw new Error('A otimização está rodando; espere ela terminar.');
    const runId = String(options?.runId || '').slice(0, 40);
    const ids = Array.isArray(options?.ids) ? options.ids.slice(0, 400).map((value) => String(value).slice(0, 8)) : null;
    return optimizerSystem.revertRun(runId, ids);
  });
  registerIpcHandler('opt:runs', async () => (await optimizerSystem.loadStore()).runs.map((run) => ({ id: run.id, at: run.at, game: run.game, total: run.records.filter((record) => record.ok).length, active: run.records.filter((record) => record.ok && !record.undone).length })));
  Object.assign(nx, { optState });
};
