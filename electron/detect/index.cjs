/*
 * Detecção 2.0 (v0.11.17, itens 43 a 47 e A10): junta coletor + análises num retrato do PC agora.
 *   createDetector({ platform, runPowerShell, fs, run, exists, library, launchers, now })
 *     -> { contexto({ gpu3d }) , vanguard(), corrigirVanguard(elevate) }
 * O retrato fica 5 s em cache (duas telas pedindo juntas dividem a mesma leitura).
 */
const { montarArvore } = require('./process-tree.cjs');
const { contexto: contextoApps } = require('./apps-context.cjs');
const { avaliar: avaliarAntiCheat } = require('./anticheat.cjs');
const Gpu = require('./gpu-hybrid.cjs');
const Monitor = require('./monitor-vrr.cjs');
const Pci = require('./pci-ids.cjs');
const { detectarJogos, lerContadoresGpu, LAUNCHERS } = require('./games-multi.cjs');
const { ancestralCom } = require('./process-tree.cjs');
const { scriptWindows, lerJsonWindows, coletarLinux } = require('./coletor.cjs');

const CACHE_MS = 5000;
const LIBS = /(d3d12|dxgi|vulkan|dxvk|vkd3d|wined3d|libGLX_nvidia)[^/\s]*$/i;

/** Linux: bibliotecas gráficas carregadas, só nos processos filhos de launcher (até 12), lendo /proc/<pid>/maps. */
async function apisLinux(fs, processos) {
  const arvore = montarArvore(processos);
  const apis = new Map();
  const candidatos = [...arvore.porPid.values()].filter((p) => ancestralCom(arvore, p.pid, LAUNCHERS)).slice(0, 12);
  for (const p of candidatos) {
    const maps = await fs.readFile(`/proc/${p.pid}/maps`, 'utf8').catch(() => '');
    const libs = new Set();
    for (const linha of maps.split('\n')) { const m = LIBS.exec(linha); if (m) libs.add(m[1].toLowerCase()); }
    if (libs.size) apis.set(p.pid, [...libs]);
  }
  return apis;
}

/** Análise pura de uma coleta normalizada (testável sem sistema). */
function analisar(coleta, { library = null } = {}) {
  const arvore = montarArvore(coleta.processos);
  const procs = [...arvore.porPid.values()];
  const gpus = coleta.plataforma === 'linux' ? Gpu.classificarLinux(coleta.cartoes) : Gpu.classificarWindows(coleta.gpus);
  const preferencias = Gpu.lerPreferencias(coleta.prefs);
  const gpu3d = lerContadoresGpu(coleta.gpu3d);
  const jogos = detectarJogos(procs, { arvore, biblioteca: library, gpu3d, apis: coleta.apis || null }).slice(0, 5).map((j) => {
    const proc = arvore.porPid.get(j.pid);
    return { ...j, gpu: Gpu.gpuDoJogo(proc?.caminho, preferencias, gpus) };
  });
  const xrandr = coleta.xrandr ? Monitor.lerXrandr(coleta.xrandr) : null;
  const pontes = coleta.plataforma === 'linux' ? (coleta.pci || []).map((d) => ({ ids: Pci.lerSysfs(d), nome: null })) : coleta.pontes;
  return {
    plataforma: coleta.plataforma,
    jogos,
    antiCheats: avaliarAntiCheat({ servicos: coleta.servicos, drivers: coleta.drivers, processos: procs }),
    apps: contextoApps(procs, arvore),
    gpus,
    hibrido: gpus.some((g) => g.tipo === 'integrada') && gpus.some((g) => g.tipo === 'dedicada'),
    monitores: Monitor.resumir({ gpus, xrandr, globalDx: coleta.prefs?.DirectXUserGlobalSettings || null }),
    energia: Gpu.energia(coleta.energia || { baterias: coleta.baterias || [] }),
    hardware: { bios: Pci.bios(coleta.bios), chipset: Pci.chipset(pontes), gpusPci: gpus.map((g) => ({ ven: g.ven, dev: g.dev, fabricante: g.fabricante })) },
    processos: procs.length
  };
}

function createDetector({ platform = process.platform, runPowerShell = null, fs = null, run = null, exists = () => false, library = null, launchers = null, now = Date.now } = {}) {
  let cache = null;
  let emVoo = null;

  async function coletar(gpu3d) {
    if (platform === 'win32' && runPowerShell) {
      const r = await runPowerShell(scriptWindows(gpu3d), 30000);
      return { plataforma: 'win32', ...lerJsonWindows(r?.stdout) };
    }
    if (platform === 'linux' && fs) {
      const coleta = await coletarLinux({ fs, run, exists });
      return { plataforma: 'linux', ...coleta, apis: await apisLinux(fs, coleta.processos).catch(() => null) };
    }
    return { plataforma: platform, processos: [] };
  }

  async function contexto({ gpu3d = false } = {}) {
    if (cache && now() - cache.em < CACHE_MS && (!gpu3d || cache.gpu3d)) return cache.dados;
    if (emVoo) return emVoo;
    emVoo = (async () => {
      try {
        const dados = analisar(await coletar(gpu3d), { library });
        cache = { em: now(), gpu3d, dados };
        return dados;
      } finally { emVoo = null; }
    })();
    return emVoo;
  }

  const vanguard = async () => (launchers ? launchers.vanguard() : { presente: false, devOverride: null, risco: false, acao: null });

  /** Só com a pessoa pedindo (clique): eleva pela lista fechada e devolve se precisa reiniciar. Nunca reinicia sozinho. */
  async function corrigirVanguard(elevate) {
    const antes = await vanguard();
    if (!antes.risco) return { ok: true, mudou: false, reinicio: false };
    const out = await elevate('vanguard-dev-override', {});
    if (out?.declined) return { ok: false, recusado: true };
    return { ok: Boolean(out?.result?.ok), mudou: Boolean(out?.result?.reinicio), reinicio: Boolean(out?.result?.reinicio) };
  }

  return { contexto, vanguard, corrigirVanguard };
}

module.exports = { createDetector, analisar, apisLinux };
