/*
 * Detector multi-sinal de jogos (v0.11.17, item 43): decide se um processo é jogo somando sinais independentes, em vez
 * de depender de um só (o observador antigo só olhava a biblioteca). Sinais e pesos:
 *  - biblioteca: o caminho/nome bate com um jogo instalado (Steam, Epic, GOG, Xbox, Ubisoft, EA, Riot, Battle.net,
 *    Rockstar, Heroic/Lutris)                                                           0,60
 *  - pasta: o caminho está numa pasta típica de jogo (steamapps\common, Riot Games...)  0,35
 *  - launcher: algum ancestral é um launcher (steam, EpicGamesLauncher, RiotClient...) 0,30
 *  - gpu3d: uso do motor 3D da GPU pelo processo (contador do Windows, sem abrir o processo)  até 0,30
 *  - api: DX12/Vulkan/DXVK/Proton carregados (só no Linux, por /proc/<pid>/maps do próprio usuário)  0,20
 * Programas que nunca são jogo (navegador, OBS, Discord, o próprio Nexo) ficam em zero mesmo com GPU alta.
 * É jogo com pontuação >= 0,5. Cada decisão vem com os motivos, para o Raio-X e o Jarvis explicarem.
 */
const { base, ancestralCom } = require('./process-tree.cjs');

const PESOS = Object.freeze({ biblioteca: 0.6, pasta: 0.35, launcher: 0.3, gpu3d: 0.3, api: 0.2 });
const LIMIAR = 0.5;
const LAUNCHERS = new Set(['steam', 'steamwebhelper', 'epicgameslauncher', 'riotclientservices', 'riotclientux', 'battle.net', 'upc', 'uplaywebcore',
  'eadesktop', 'origin', 'galaxyclient', 'rockstarlauncher', 'playnite.desktopapp', 'heroic', 'lutris', 'reaper', 'pressure-vessel-wrap', 'gamescope', 'wine', 'wine64-preloader', 'proton', 'umu-run', 'bottles']);
const NUNCA_JOGO = new Set(['chrome', 'msedge', 'firefox', 'opera', 'brave', 'vivaldi', 'obs64', 'obs', 'discord', 'nexo', 'nexo device care', 'electron', 'explorer', 'dwm',
  'steamwebhelper', 'epicgameslauncher', 'riotclientservices', 'riotclientux', 'battle.net', 'eadesktop', 'galaxyclient', 'upc', 'vgtray', 'easyanticheat', 'beservice',
  'blender', 'davinci resolve', 'resolve', 'premiere pro', 'afterfx', 'photoshop', 'unity', 'unrealeditor', 'code', 'devenv', 'xorg', 'xwayland', 'gnome-shell', 'kwin_wayland', 'kwin_x11', 'mpv', 'vlc']);
const PASTA_JOGO = [/[\\/]steamapps[\\/]common[\\/]/i, /[\\/]epic games[\\/](?!launcher)/i, /[\\/]gog(?: galaxy[\\/])?games[\\/]/i, /[\\/]riot games[\\/](?!riot client)/i,
  /[\\/]xboxgames[\\/]/i, /[\\/]ea games[\\/]/i, /[\\/]ubisoft game launcher[\\/]games[\\/]/i, /[\\/]rockstar games[\\/](?!launcher)/i, /[\\/]battle\.net[\\/](?!battle\.net)/i,
  /[\\/]heroic[\\/](?:games|prefixes)[\\/]/i, /[\\/]games[\\/][^\\/]+[\\/]drive_c[\\/]/i, /[\\/]compatdata[\\/]\d+[\\/]/i];
const API_GRAFICA = /(d3d12|dxgi|vulkan|libvulkan|dxvk|vkd3d|wined3d|libGLX_nvidia|proton)/i;

/** Uso 3D (0-100) vira 0..PESOS.gpu3d: começa a contar em 5% e satura em 40%. */
function pesoGpu(uso) {
  const u = Number(uso);
  if (!Number.isFinite(u) || u < 5) return 0;
  return Math.round(Math.min(1, (u - 5) / 35) * PESOS.gpu3d * 100) / 100;
}

/**
 * pontuar(proc, { arvore, biblioteca, gpu3d, apis }) -> { pid, nome, jogo, pontos, motivos, titulo }
 *  biblioteca: { matchPath(caminho), matchName(nome) } (electron/games.cjs); gpu3d: Map pid -> %; apis: Map pid -> [libs]
 */
function pontuar(proc, { arvore = null, biblioteca = null, gpu3d = null, apis = null } = {}) {
  const nome = base(proc.nome || proc.name);
  const motivos = [];
  let pontos = 0;
  let titulo = null;
  if (NUNCA_JOGO.has(nome)) return { pid: proc.pid, nome, jogo: false, pontos: 0, motivos: ['nunca-jogo'], titulo };
  const caminho = proc.caminho || proc.path || null;
  const daBiblioteca = biblioteca ? (caminho && biblioteca.matchPath(caminho)) || biblioteca.matchName(nome) : null;
  if (daBiblioteca) { pontos += PESOS.biblioteca; motivos.push('biblioteca'); titulo = daBiblioteca.name || null; }
  if (caminho && PASTA_JOGO.some((re) => re.test(caminho))) { pontos += PESOS.pasta; motivos.push('pasta'); }
  if (arvore && ancestralCom(arvore, proc.pid, LAUNCHERS)) { pontos += PESOS.launcher; motivos.push('launcher'); }
  const g = pesoGpu(gpu3d?.get(proc.pid));
  if (g > 0) { pontos += g; motivos.push('gpu3d'); }
  if ((apis?.get(proc.pid) || []).some((lib) => API_GRAFICA.test(lib))) { pontos += PESOS.api; motivos.push('api'); }
  pontos = Math.round(Math.min(1, pontos) * 100) / 100;
  return { pid: proc.pid, nome, jogo: pontos >= LIMIAR, pontos, motivos, titulo };
}

/** Todos os processos -> só os jogos, do mais provável para o menos (empate: maior uso de GPU). */
function detectarJogos(procs, deps = {}) {
  const out = [];
  for (const p of procs || []) {
    const r = pontuar(p, deps);
    if (r.jogo) out.push(r);
  }
  const gpuDe = (pid) => Number(deps.gpu3d?.get(pid)) || 0;
  out.sort((a, b) => b.pontos - a.pontos || gpuDe(b.pid) - gpuDe(a.pid) || a.pid - b.pid);
  return out;
}

/** Contadores "\GPU Engine(pid_1234_luid_..._engtype_3D)\Utilization Percentage" -> Map pid -> % somado por processo. */
function lerContadoresGpu(amostras) {
  const porPid = new Map();
  for (const a of amostras || []) {
    const m = /pid_(\d+)_.*engtype_3d/i.exec(String(a?.caminho || a?.Path || ''));
    const valor = Number(a?.valor ?? a?.CookedValue);
    if (!m || !Number.isFinite(valor)) continue;
    const pid = Number(m[1]);
    porPid.set(pid, Math.min(100, (porPid.get(pid) || 0) + valor));
  }
  return porPid;
}

module.exports = { PESOS, LIMIAR, LAUNCHERS, NUNCA_JOGO, pontuar, detectarJogos, lerContadoresGpu, pesoGpu };
