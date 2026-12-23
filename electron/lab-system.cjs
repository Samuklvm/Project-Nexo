/*
 * Adaptador real do laboratório para o Windows. O motor (src/lab.js) só enxerga esta interface.
 *
 * Ambiente de testes dentro do PC:
 *  - o plano de energia ATIVO é copiado (powercfg /duplicatescheme) para "Nexo Lab (temporário)"; o original nunca é editado;
 *  - os ajustes vão só para o clone, só na tomada, e só valores validados pelo motor;
 *  - uma trava (lab-lock.json) + uma entrada RunOnce garantem a volta ao plano original mesmo se o PC travar no meio;
 *  - no fim: plano original ativo de novo, clone apagado, trava e RunOnce removidos.
 * Planos: electron/windows/energia.cjs (o coletor, ou o powercfg só com os verbos da lista ALLOWED_POWERCFG).
 */
const Lab = require('../src/lab.js');
const { t } = require('../src/i18n.js');
const { createEnergia, parseActive, parseAliases, parseDuplicate, parseIndexes, parseList, parseQueryAll } = require('./windows/energia.cjs');

const LAB_PLAN_NAME = 'Nexo Lab (temporário)';
const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';
const RUNONCE_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce';
const RUNONCE_VALUE = 'NexoLabRecovery';
const ALLOWED_POWERCFG = new Set(['/aliases', '/getactivescheme', '/list', '/duplicatescheme', '/changename', '/setactive', '/setacvalueindex', '/qh', '/export', '/delete']);
const ERROR_PROVIDERS = ['Microsoft-Windows-WHEA-Logger', 'Microsoft-Windows-Kernel-Power', 'Microsoft-Windows-Kernel-Processor-Power', 'Display', 'nvlddmkm', 'amdkmdag', 'amdwddmg', 'igfx'];

function interpretRestorePoint(elevated) {
  if (!elevated) return { ok: false, created: false, note: t('system.laboratorio.semResposta') };
  if (elevated.declined) return { ok: false, created: false, note: t('system.laboratorio.permissaoAdministradorFoiRecusada') };
  const result = elevated.result;
  if (!result) return { ok: false, created: false, note: t('system.laboratorio.windowsNaoRespondeuCodigo', { code: elevated.code }) };
  return { ok: Boolean(result.ok), created: Boolean(result.created), note: String(result.note || '').slice(0, 200), sequence: Number.isFinite(result.sequence) ? result.sequence : null, at: typeof result.at === 'string' ? result.at.slice(0, 40) : null };
}

/** Argumentos do powercfg para um ajuste: apelido (os sete originais) ou GUIDs (todos os outros). */
const settingArgs = (knob) => (knob.alias ? [knob.sub, knob.setting] : [knob.subGuid, knob.guid]);

/** Processador abaixo de QUIET_CPU % e disco mais ocupado abaixo de QUIET_DISK %; até 4 tentativas com 1,5 s entre elas. */
const QUIET_CPU = 30;
const QUIET_DISK = 50;
async function quietCheck({ cpuLoad, diskBusy, sleep }) {
  let last = {};
  for (let i = 0; i < 4; i += 1) {
    const load = await cpuLoad().catch(() => null);
    const cpuOk = !Number.isFinite(load) || load < QUIET_CPU;
    // O disco só é lido com o processador calmo: a leitura leva ~1 s e não adianta se a CPU já reprovou.
    const disk = cpuOk && typeof diskBusy === 'function' ? await diskBusy().catch(() => null) : null;
    if (cpuOk && (!Number.isFinite(disk) || disk < QUIET_DISK)) return { ok: true, load, disk };
    last = { load, disk, motivo: cpuOk ? 'disco' : 'processador' };
    if (i < 3) await sleep(1500);
  }
  return { ok: false, ...last };
}

function createLabSystem(deps) {
  const { diskBusy = null, run, nativo = null, runSync = null, runPowerShell, bench, readTemp, cpuLoad, onBattery, isHybrid = async () => null, benchSupport = async () => null, envTag = async () => null, elevate, fs, path, dir, exePath, isPackaged, platform = process.platform, now = Date.now, sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = deps;
  const lockFile = path.join(dir, 'lab-lock.json');
  let session = null;

  async function powercfg(args) {
    if (!ALLOWED_POWERCFG.has(args[0])) throw new Error(t('system.laboratorio.powercfgNaoPermitidoLaboratorio', { args: args[0] }));
    const result = await run('powercfg', args);
    if (result.code !== 0) throw new Error(t('system.laboratorio.powercfgFalhouCodigo', { args: args[0], code: result.code }));
    return result.stdout;
  }
  const energia = createEnergia({ powercfg, nativo });
  const active = energia.ativo;
  const plans = energia.planos;
  const readLock = async () => { try { return JSON.parse(await fs.readFile(lockFile, 'utf8')); } catch { return null; } };

  let lastInfo = {};
  /**
   * Lê todos os ajustes do plano de uma vez. Se a leitura não vier inteira (formato inesperado), cai para uma consulta
   * por ajuste. Guarda faixa e índices para recusar valores que o PC não aceita.
   */
  async function readKnobs(scheme) {
    const knobs = {};
    const dump = await energia.ler(scheme);
    const fromDump = Object.keys(dump).length > 0;
    for (const knob of Lab.SPACE) {
      let entry = fromDump ? dump[`${knob.subGuid}/${knob.guid}`] || (knob.alias ? dump[`alias:${knob.sub}/${knob.setting}`] : null) : null;
      if (!fromDump) {
        try {
          const text = await powercfg(['/qh', scheme, ...settingArgs(knob)]);
          const single = parseQueryAll(text);
          entry = Object.values(single)[0] || (() => { const indexes = parseIndexes(text); return indexes ? { ac: indexes.ac, dc: indexes.dc } : null; })();
        } catch { entry = null; }
      }
      knobs[knob.id] = entry ? { available: true, current: entry.ac, ...(entry.indexes ? { indexes: entry.indexes } : {}), ...(Number.isFinite(entry.min) ? { min: entry.min, max: entry.max } : {}) } : { available: false };
    }
    lastInfo = knobs;
    return knobs;
  }
  /**
   * Defesa extra: o valor tem que caber no que o próprio Windows informou para este PC NESTA sessão. Sem leitura
   * (ajuste que o PC não expõe ou leitura que falhou), recusa — antes aceitava às cegas.
   */
  function fitsPc(id, value) {
    const info = lastInfo[id];
    if (!info || !info.available) return false;
    if (value === info.current) return true;
    if (Array.isArray(info.indexes) && info.indexes.length) return info.indexes.includes(value);
    if (Number.isFinite(info.min) && Number.isFinite(info.max)) return value >= info.min && value <= info.max;
    return true;
  }

  const valorDe = (knob, valor) => ({ sub: knob.subGuid, ajuste: knob.guid, ac: valor, nomes: settingArgs(knob), label: knob.label });
  async function gravar(plano, valores) {
    const [recusado] = await energia.gravar(plano, valores);
    const valor = recusado && valores.find((v) => `${v.sub}/${v.ajuste}` === recusado);
    if (recusado) throw new Error(t('system.laboratorio.estePcNaoAceitaValor', { label: valor?.label || recusado, value: valor?.ac ?? '' }));
  }

  const system = {
    now, sleep,
    async preflight() {
      if (platform !== 'win32') return { platform, knobs: {} };
      const scheme = await active();
      const [tempC, load, battery, pending, hybrid, benches, env] = await Promise.all([readTemp(), cpuLoad(), onBattery(), system.hasPendingLock(), Promise.resolve(isHybrid()).catch(() => null), Promise.resolve(benchSupport()).catch(() => null), Promise.resolve(envTag()).catch(() => null)]);
      // env: Windows + driver de vídeo; o TPE do laboratório dá mais peso ao que foi medido neste mesmo ambiente.
      return { platform, activeGuid: scheme, tempC, cpuLoad: load, onBattery: battery, pending, hybrid, benches, env: typeof env === 'string' ? env.slice(0, 80) : null, knobs: await readKnobs(scheme) };
    },
    async createRestorePoint() {
      return interpretRestorePoint(await elevate('restore-point', { description: t('system.laboratorio.nexoAntesLaboratorio') }).catch((error) => ({ result: { ok: false, note: error.message } })));
    },
    async begin() {
      const originalGuid = await active();
      const list = await plans();
      const original = list.find((plan) => plan.guid === originalGuid);
      await fs.mkdir(dir, { recursive: true });
      await powercfg(['/export', path.join(dir, `plano-original-${originalGuid}.pow`), originalGuid]).catch(() => {});
      const labGuid = await energia.copiar(originalGuid, LAB_PLAN_NAME, t('system.laboratorio.planoTemporarioLaboratorioNexoApagado'));
      if (!labGuid) throw new Error(t('system.laboratorio.naoConseguiClonarPlanoEnergia'));
      session = { originalGuid, originalName: original?.name || t('system.laboratorio.planoAnterior'), labGuid, startedAt: now() };
      await fs.writeFile(lockFile, JSON.stringify(session), 'utf8');
      if (isPackaged && exePath) await run('reg', ['add', RUNONCE_KEY, '/v', RUNONCE_VALUE, '/t', 'REG_SZ', '/d', `"${exePath}" --lab-recover`, '/f']);
      await energia.ativar(labGuid);
      return { labGuid };
    },
    async readConfig() {
      if (!session) throw new Error(t('system.laboratorio.ambienteTestesNaoIniciado'));
      const knobs = await readKnobs(session.labGuid);
      return Object.fromEntries(Object.entries(knobs).filter(([, knob]) => knob.available).map(([id, knob]) => [id, knob.current]));
    },
    async apply(changes) {
      if (!session) throw new Error(t('system.laboratorio.ambienteTestesNaoIniciado'));
      const valores = changes.map((change) => {
        const knob = Lab.knob(change.id);
        if (!knob || knob.setting !== change.setting || knob.sub !== change.sub || !Number.isInteger(change.value)) throw new Error(t('system.laboratorio.ajusteForaEspacoLaboratorio'));
        if (!fitsPc(change.id, change.value)) throw new Error(t('system.laboratorio.estePcNaoAceitaValor', { label: knob.label, value: change.value }));
        return valorDe(knob, change.value);
      });
      await gravar(session.labGuid, valores);
      // Ativar de novo o plano (que já é o ativo) é o que faz o Windows aplicar os valores novos: sem isso, só muda o que
      // está gravado e a medição seguinte rodaria com o valor antigo. Uma vez por lote.
      await energia.ativar(session.labGuid);
    },
    bench: async (mode) => (await bench(mode)).mopsPerSec,
    /**
     * Antes de medir: espera até ~6 s o processador e o disco sossegarem (outro programa pesando, ou o disco a 100 % com
     * atualização ou antivírus, estragaria a comparação). Disco ilegível não segura nada: aí só o processador decide.
     */
    load: () => cpuLoad().catch(() => null),
    quiet: () => quietCheck({ cpuLoad, diskBusy, sleep }),
    async sample() { const [tempC, battery, load] = await Promise.all([readTemp(), onBattery(), cpuLoad()]); return { tempC, onBattery: battery, cpuLoad: load }; },
    async errorEventsSince(since) {
      const providers = ERROR_PROVIDERS.map((name) => `'${name}'`).join(',');
      const script = `$s=[DateTimeOffset]::FromUnixTimeMilliseconds(${Math.floor(Number(since) || 0)}).LocalDateTime; $p=@(${providers}); $n=@(Get-WinEvent -FilterHashtable @{LogName='System'; Level=1,2; StartTime=$s} -ErrorAction SilentlyContinue | Where-Object { $p -contains $_.ProviderName }).Count; [Console]::Out.Write($n)`;
      const result = await runPowerShell(script, 15000);
      const count = Number.parseInt(String(result.stdout).trim(), 10);
      return Number.isFinite(count) ? count : 0;
    },
    /**
     * O PC vai dormir agora: ativa o plano da pessoa sem esperar promessa (o Windows suspende assim que o app responde).
     * O clone e a trava ficam para o restore() de sempre, quando o teste cortado terminar de sair ou na próxima abertura.
     */
    restoreNow(prazoMs) {
      if (!session || !runSync) return false;
      runSync('powercfg', ['/setactive', session.originalGuid], prazoMs);
      return true;
    },
    async restore() {
      const lock = session || await readLock();
      if (!lock) return { ok: true };
      const known = await plans();
      const target = known.some((plan) => plan.guid === lock.originalGuid) ? lock.originalGuid : BALANCED;
      await energia.ativar(target);
      if (known.some((plan) => plan.guid === lock.labGuid)) await powercfg(['/delete', lock.labGuid]).catch(() => {});
      const ok = (await active()) === target;
      return { ok, target };
    },
    /** Modo assistido: a pessoa adota depois. Parte do plano ATIVO agora e aplica só os valores revisados que mudam. */
    async adoptCurrent(config) {
      if (session || await readLock()) throw new Error(t('system.laboratorio.termineOuRecupereTesteAndamento'));
      const originalGuid = await active();
      const current = await readKnobs(originalGuid);
      const changes = {};
      for (const [id, value] of Object.entries(config || {})) {
        if (!current[id]?.available || current[id].current === value) continue;
        Lab.validateStep(id, value, undefined);
        changes[id] = value;
      }
      if (!Object.keys(changes).length) throw new Error(t('system.laboratorio.planoAtivoJaTemEsses'));
      const original = (await plans()).find((plan) => plan.guid === originalGuid);
      return system.adopt(changes, { originalGuid, originalName: original?.name || t('system.laboratorio.planoAnterior') });
    },
    async adopt(config, base = null) {
      const lock = base || session || await readLock();
      if (!lock) throw new Error(t('system.laboratorio.semSessaoLaboratorio'));
      const valores = Object.entries(config).map(([id, value]) => valorDe(Lab.validateStep(id, value, value), value));
      const name = `Nexo — Ajustado (${new Date(now()).toLocaleDateString('pt-BR')})`;
      const guid = await energia.copiar(lock.originalGuid, name, t('system.laboratorio.criadoPeloLaboratorioNexoPartir'));
      if (!guid) throw new Error(t('system.laboratorio.naoConseguiCriarPlanoAjustado'));
      await gravar(guid, valores);
      await energia.ativar(guid);
      return { guid, name, before: { guid: lock.originalGuid, name: lock.originalName || t('system.laboratorio.planoAnterior') }, config };
    },
    async finish() {
      session = null;
      lastInfo = {};
      await fs.rm(lockFile, { force: true });
      await fs.rm(path.join(dir, 'disk-probe.bin'), { force: true }).catch(() => {}); // arquivo do teste de disco
      await run('reg', ['delete', RUNONCE_KEY, '/v', RUNONCE_VALUE, '/f']).catch(() => {});
    },
    async hasPendingLock() { return Boolean(await readLock()); },
    /** Chamado na abertura do Nexo (e pelo RunOnce com --lab-recover) quando a trava ficou para trás. */
    async recover() {
      const lock = await readLock();
      if (!lock) return { recovered: false };
      session = lock;
      const restored = await system.restore().catch(() => ({ ok: false }));
      if (restored.ok) await system.finish();
      return { recovered: restored.ok, startedAt: lock.startedAt, originalName: lock.originalName };
    }
  };
  return system;
}

module.exports = { quietCheck, QUIET_CPU, QUIET_DISK, createLabSystem, parseAliases, parseActive, parseList, parseDuplicate, parseIndexes, parseQueryAll, settingArgs, interpretRestorePoint, LAB_PLAN_NAME, BALANCED, RUNONCE_KEY, RUNONCE_VALUE, ALLOWED_POWERCFG, ERROR_PROVIDERS };
