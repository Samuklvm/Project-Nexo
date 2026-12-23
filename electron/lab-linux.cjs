/*
 * Adaptador do laboratório para o Linux: testa os perfis do power-profiles-daemon (economia, equilibrado,
 * desempenho) — sem root, reversível e com trava para voltar ao perfil original se o app fechar no meio. Desde a
 * 0.11.21, também o GameMode e, só quando a pessoa começa a rodada e digita a senha, o processador, a fila do disco e a
 * memória comprimida (`ajustes`: electron/linux/ajustes-lab.cjs; `mesa`: electron/linux/mesa.cjs).
 * Não existe "ponto de restauração do sistema" no Linux: o Nexo guarda o que cada ajuste tinha e volta a isso. Erros graves: conta linhas de erro do kernel no journal desde o início (se o journal permitir).
 */
const Lab = require('../src/lab.js');
const { quietCheck } = require('./lab-system.cjs');
const { t } = require('../src/i18n.js');

function createLinuxLabSystem({ linux, run, bench, ajustes = null, mesa = null, pedirGameMode = async () => {},  readTemp, cpuLoad, onBattery, diskBusy = null, fs, path, dir, now = Date.now, sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  const lockFile = path.join(dir, 'lab-lock.json');
  const order = linux.PROFILE_ORDER;
  let session = null;
  let daPessoa = false; // quem começou a rodada foi a pessoa: o Cortex sozinho só mexe no perfil de energia
  let comSenha = false; // ela também marcou os ajustes que pedem senha
  let daRodada = {}; // os ajustes além do perfil: { id: valor original }
  const readLock = async () => { try { return JSON.parse(await fs.readFile(lockFile, 'utf8')); } catch { return null; } };
  const activeProfile = async () => (await linux.powerProfiles()).find((profile) => profile.active)?.guid || null;

  const textoDaMesa = (motivo) => ({ recusado: t('system.laboratorio.linuxMesaRecusada'), ocupada: t('system.laboratorio.linuxMesaOcupada') }[motivo] || t('system.laboratorio.linuxMesaSemPkexec'));
  const perfis = (antes, depois) => (depois ? { guid: depois, name: linux.PROFILES[depois], before: { guid: antes, name: linux.PROFILES[antes] || t('system.laboratorio.equilibrado') } } : {});
  /** O que a adoção mudou além do perfil. Adotar o GameMode é pedir por ele a cada jogo. */
  const adotados = async (itens) => {
    if (!itens.length) return {};
    if (itens.some((item) => item.gamemode)) await pedirGameMode(true);
    return { name: t('system.laboratorio.linuxAjustes'), itens };
  };
  /** Abre a mesa só para uma tarefa. O que a tarefa não mandou ficar volta quando ela fecha. */
  async function comMesa(tarefa, precisa = true) {
    if (!precisa) return tarefa();
    const { ok, motivo } = await mesa.abrir();
    if (!ok) throw new Error(textoDaMesa(motivo));
    try { return await tarefa(); } finally { await mesa.fechar(); }
  }

  const system = {
    now, sleep,
    async preflight() {
      const profiles = await linux.powerProfiles();
      const active = profiles.find((profile) => profile.active)?.guid;
      const [tempC, load, battery, pending, outros] = await Promise.all([readTemp(), cpuLoad(), onBattery(), system.hasPendingLock(), daPessoa ? ajustes.ler() : {}]);
      const knobs = { ppd: profiles.length >= 2 && active ? { available: true, current: order.indexOf(active) } : { available: false } };
      for (const [id, info] of Object.entries(outros)) if (!info.senha || comSenha) knobs[id] = info;
      const benches = Object.hasOwn(outros, 'mglru') || Object.hasOwn(outros, 'pagecluster') || Object.hasOwn(outros, 'zramtipo') ? null : { aperto: false };
      return { platform: 'linux', tempC, cpuLoad: load, onBattery: battery, pending, knobs, ...(benches ? { benches } : {}) };
    },
    /** Quem chama avisa que é a pessoa, e no fim chama encerrar(): sem isso, só o perfil de energia. */
    pelaPessoa({ senha = false } = {}) { daPessoa = Boolean(ajustes); comSenha = senha === true && Boolean(mesa); },
    async encerrar() { daPessoa = false; comSenha = false; return mesa ? mesa.fechar() : true; },
    async createRestorePoint() {
      if (!comSenha) return { ok: true, created: false, note: t('system.laboratorio.linuxGuardaValores') };
      const { ok, motivo } = await mesa.abrir();
      if (!ok) comSenha = false;
      return { ok: true, created: false, note: ok ? t('system.laboratorio.linuxMesaAberta') : textoDaMesa(motivo) };
    },
    async begin() {
      const original = await activeProfile();
      daRodada = daPessoa ? await ajustes.comecar() : {};
      if (!original && !Object.keys(daRodada).length) throw new Error(t('system.laboratorio.powerProfilesDaemonNaoEsta'));
      session = { original, startedAt: now() };
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(lockFile, JSON.stringify(session), 'utf8');
    },
    async readConfig() { const active = await activeProfile(); return { ...(active ? { ppd: order.indexOf(active) } : {}), ...daRodada }; },
    async apply(changes) {
      for (const change of changes) {
        const knob = Lab.knob(change.id);
        if (knob && Object.hasOwn(daRodada, knob.id)) { await ajustes.aplicar(knob.id, change.value); continue; }
        if (!knob || knob.id !== 'ppd' || !order[change.value]) throw new Error(t('system.laboratorio.ajusteForaEspacoLaboratorio'));
        await linux.setPowerProfile(order[change.value]);
      }
    },
    bench: async (mode) => (await bench(mode)).mopsPerSec,
    // Antes de medir: processador e disco calmos, a mesma regra do Windows (até ~6 s esperando).
    load: () => cpuLoad().catch(() => null),
    quiet: () => quietCheck({ cpuLoad, diskBusy, sleep }),
    async sample() { const [tempC, battery, load] = await Promise.all([readTemp(), onBattery(), cpuLoad()]); return { tempC, onBattery: battery, cpuLoad: load }; },
    async errorEventsSince(since) {
      const result = await run('journalctl', ['-k', '-p', '3', `--since=@${Math.floor(Number(since) / 1000)}`, '-q', '-o', 'cat', '--no-pager']);
      if (result.code !== 0) return 0;
      return String(result.stdout).split('\n').filter((line) => /mce|machine check|thermal|throttl|amdgpu|nvidia|nouveau|i915|xe |gpu hang|watchdog/i.test(line)).length;
    },
    async restore() {
      const lock = session || await readLock();
      if (!lock) return { ok: true };
      // O perfil volta por último, mas volta mesmo que um dos outros reclame.
      const outros = Object.keys(daRodada).length ? await ajustes.voltar().catch(() => false) : true;
      if (!lock.original) return { ok: outros, target: null };
      await linux.setPowerProfile(lock.original);
      return { ok: outros && (await activeProfile()) === lock.original, target: lock.original };
    },
    async adopt(config) {
      const lock = session || await readLock();
      const target = order[config.ppd];
      const itens = Object.keys(daRodada).length ? await ajustes.adotar(config) : [];
      if (!target && !itens.length) throw new Error(t('system.laboratorio.perfilInvalido'));
      if (target) await linux.setPowerProfile(target);
      return { ...await adotados(itens), ...perfis(lock?.original || 'balanced', itens.length && target === lock?.original ? null : target), config };
    },
    async adoptCurrent(config) {
      const original = await activeProfile();
      const target = order[config?.ppd];
      const pedidos = Object.entries(config || {}).filter(([id]) => id !== 'ppd');
      const agora = ajustes && pedidos.length ? await ajustes.ler() : {};
      const outros = Object.fromEntries(pedidos.filter(([id, value]) => agora[id] && agora[id].current !== value && agora[id].values.includes(value)));
      const itens = Object.keys(outros).length ? await comMesa(async () => { await ajustes.comecar(); return ajustes.adotar(outros); }, Object.keys(outros).some((id) => agora[id].senha)) : [];
      if ((!target || target === original) && !itens.length) throw new Error(t('system.laboratorio.perfilAtivoJaEsse'));
      if (target && target !== original) await linux.setPowerProfile(target);
      return { ...await adotados(itens), ...perfis(original, target === original ? null : target), config };
    },
    /** Desfaz uma adoção do Diário. `mesmoAssim`: a pessoa já soube que alguém mudou depois. */
    async desfazer(itens, mesmoAssim = false) {
      if (!mesmoAssim && await ajustes.mudou(itens)) return { ok: false, mudou: true };
      if (itens.some((item) => item.gamemode)) await pedirGameMode(false);
      if (itens.some((item) => !item.gamemode)) await comMesa(() => ajustes.desfazer(itens));
      return { ok: true };
    },
    async finish() { session = null; daRodada = {}; await fs.rm(lockFile, { force: true }); },
    async hasPendingLock() { return Boolean(await readLock()); },
    async recover() {
      const lock = await readLock();
      if (!lock) return { recovered: false };
      session = lock;
      const restored = await system.restore().catch(() => ({ ok: false }));
      if (restored.ok) await system.finish();
      return { recovered: restored.ok, startedAt: lock.startedAt, originalName: linux.PROFILES[lock.original] };
    }
  };
  return system;
}

module.exports = { createLinuxLabSystem };
