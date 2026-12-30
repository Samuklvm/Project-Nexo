/*
 * Página de Drivers: o que está instalado neste PC e a versão mais recente nos sites oficiais.
 *  - Local: os drivers por função e os dispositivos sem driver (drivers/pnp.cjs) e os
 *    componentes que os jogos usam (Visual C++, DirectX 9, .NET, Vulkan, PhysX), mais placa-mãe/notebook para achar a
 *    página de suporte certa.
 *  - Online, só de fontes oficiais e só leitura: o serviço de busca de drivers da NVIDIA e o índice de versões do .NET
 *    da Microsoft, as listas da Intel e da AMD (drivers/fabricantes.cjs), o fabricante do PC e o que o Windows Update tem para este PC (drivers/windows-update.cjs).
 *  - O que vem da internet é tratado como dado não confiável: versão no formato esperado, link só https e só do
 *    domínio do fabricante.
 */
'use strict';
const Scan = require('./deep-scan.cjs');
const Vendors = require('../src/vendors.js');
const OemCatalogs = require('./oem-catalogs.cjs');
const MsCatalog = require('./ms-catalog.cjs');
const Pnp = require('./drivers/pnp.cjs');
const { paraOCatalogo } = require('./drivers/quem-falta.cjs');
const Nvidia = require('./drivers/nvidia.cjs');
const { nvidiaLine, nvidiaUrl, officialLink, parseNvidia } = Nvidia;
const { createFabricantes } = require('./drivers/fabricantes.cjs');
const { amdDoPC } = require('../src/drivers.js');
const { createWindowsUpdate } = require('./drivers/windows-update.cjs');
const { ALL_DRIVERS_SCRIPT, COMPONENTES_SCRIPT, RUNTIMES_SCRIPT } = require('./drivers/scripts.cjs');

function parseAllDrivers(stdout) {
  const body = String(stdout || '').trim();
  const start = body.indexOf('{');
  let raw = null;
  try { raw = start >= 0 ? JSON.parse(body.slice(start)) : null; } catch { raw = null; }
  return raw && typeof raw === 'object' ? limparDrivers(raw) : null;
}
function limparDrivers(raw) {
  // Cada linha passa pela mesma limpeza da verificação completa, mais os códigos de hardware e o INF.
  const rows = (list, max) => asList(list).slice(0, max).map((item) => {
    const row = Scan.parseDrivers(JSON.stringify([item]))[0];
    return row ? { ...row, ...codigosDe(item), nota: Number.isInteger(item?.nota) ? item.nota : null, inf: /^[\w.-]{1,40}\.inf$/i.test(String(item?.inf || '')) ? item.inf : '' } : null;
  }).filter(Boolean);
  const generic = Number(raw.generic);
  return { devices: rows(raw.devices, 220), others: rows(raw.others, 160), genericDevices: rows(raw.genericDevices, 300), generic: Number.isInteger(generic) && generic >= 0 && generic < 100000 ? generic : null };
}

const text = (value, max = 120) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const asList = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []);
/** Até 6 códigos de hardware do Windows, maiúsculos, só os caracteres que eles usam (o resto é descartado). */
const hwidsOf = (value) => asList(typeof value === 'string' ? [value] : value).slice(0, 6).map((id) => String(id ?? '').trim().toUpperCase()).filter((id) => id.length > 0 && id.length <= 200 && /^[A-Z0-9_&\\.-]+$/.test(id));
/** Os códigos da peça, os parecidos ("compatíveis") e os dos componentes que o driver dela cria. */
const codigosDe = (item) => ({ hwids: hwidsOf(item?.hwids), compat: hwidsOf(item?.compat), partes: hwidsOf(item?.partes) });
/* Cortes sem expressão regular (o SonarCloud acusa retrocesso nas versões com regex). */
const trimEndChar = (v, ch) => { let end = v.length; while (end > 0 && v[end - 1] === ch) end -= 1; return v.slice(0, end); };
const trimChar = (v, ch) => { let start = 0; while (start < v.length && v[start] === ch) start += 1; return trimEndChar(v.slice(start), ch); };
// "C:\pasta\app.exe",0  ->  "C:\pasta\app.exe (tira o índice do ícone do fim, com a aspa e os espaços antes da vírgula)
const withoutIconIndex = (v) => {
  const comma = v.lastIndexOf(',');
  if (comma < 0 || !/^\s*-?\d+\s*$/.test(v.slice(comma + 1))) return v;
  const head = v.slice(0, comma).trimEnd();
  return head.endsWith('"') ? head.slice(0, -1) : head;
};
const version = (value) => { const v = text(value, 40).replace(/^v(?=\d)/i, ''); const head = /^\d+(?:\.\d+){1,3}/.exec(v); return head && /^[a-z0-9.-]*$/i.test(v.slice(head[0].length)) ? v : null; };

/*
 * Caminho de ícone vindo do registro (DisplayIcon: "C:\\...\\x.exe",0): só arquivo local de verdade (letra de unidade,
 * nunca \\servidor — abrir caminho de rede mandaria as credenciais do Windows para fora), só .exe/.dll/.ico.
 */
function iconPath(value) {
  let v = trimChar(text(String(value || ''), 400), '"');
  v = trimChar(withoutIconIndex(v), '"').trim();
  if (!/^[A-Za-z]:\\[^<>"|?*\u0000-\u001f]+\.(exe|dll|ico)$/i.test(v) || v.includes('..')) return null;
  return v;
}
const localDir = (value) => { const v = text(String(value || ''), 200); return /^[A-Za-z]:\\[^<>"|?*\u0000-\u001f]*$/.test(v) && !v.includes('..') ? trimEndChar(v, '\\') : null; };

const limparSemDriver = (lista) => asList(lista).slice(0, 12).map((item) => ({ name: text(item?.name, 90), code: Number.isInteger(item?.code) ? item.code : null, cls: text(item?.cls, 30), ids: /^[0-9A-F]{4}:[0-9A-F]{4}$/.test(String(item?.ids || '')) ? item.ids : null, ...codigosDe(item) })).filter((item) => item.name);

function parseRuntimes(stdout) {
  const body = String(stdout || '').trim();
  const start = body.indexOf('{');
  let raw = null;
  try { raw = start >= 0 ? JSON.parse(body.slice(start)) : null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object') return null;
  const build = Number(raw.os?.build);
  return {
    os: { build: Number.isInteger(build) && build > 0 ? build : null, name: text(raw.os?.name, 60), display: text(raw.os?.display, 12) },
    board: { maker: text(raw.board?.maker, 60), product: text(raw.board?.product, 60), systemMaker: text(raw.board?.systemMaker, 60), model: text(raw.board?.model, 80), mobile: raw.board?.mobile === true, sku: text(raw.board?.sku, 20), version: text(raw.board?.version, 80), bios: text(raw.board?.bios, 40) },
    vc: { x64: version(raw.vc?.x64), x86: version(raw.vc?.x86), arm64: version(raw.vc?.arm64) },
    uninstall: asList(raw.uninstall).slice(0, 80).map((item) => ({ name: text(item?.name, 120), version: version(item?.version) })).filter((item) => item.name),
    dx: { d3dx9: raw.dx?.d3dx9 === true, xinput13: raw.dx?.xinput13 === true, x3daudio: raw.dx?.x3daudio === true },
    netfx: Number.isInteger(raw.netfx) && raw.netfx > 0 ? raw.netfx : null,
    desktop: [...new Set(asList(raw.desktop).map((item) => version(item)).filter(Boolean))].slice(0, 16),
    vulkan: version(raw.vulkan),
    amd: version(raw.amd),
    apps: asList(raw.apps).slice(0, 400).map((item) => ({ name: text(item?.name, 120), publisher: text(item?.publisher, 80), icon: iconPath(item?.icon) })).filter((item) => item.name && item.icon),
    systemRoot: localDir(raw.systemRoot), programFiles: localDir(raw.programFiles),
    missing: limparSemDriver(raw.missing)
  };
}

/* ---------------- .NET: o índice oficial de versões da Microsoft ---------------- */
const DOTNET_INDEX = 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json';
function parseDotnet(json) {
  const rows = asList(json?.['releases-index']);
  const out = {};
  for (const row of rows) {
    const channel = String(row?.['channel-version'] || '');
    const latest = version(row?.['latest-runtime'] || row?.['latest-release']);
    if (!/^\d+\.\d+$/.test(channel) || !latest) continue;
    out[channel] = { latest, phase: text(row?.['support-phase'], 16) || null, eol: /^\d{4}-\d{2}-\d{2}$/.test(String(row?.['eol-date'] || '')) ? row['eol-date'] : null, type: text(row?.['release-type'], 8) || null };
  }
  return Object.keys(out).length ? out : null;
}

/** O arquivo do .NET Desktop Runtime (x64) da versão mais recente de um canal: só link da Microsoft e só com SHA-512. */
const dotnetReleaseUrl = (channel) => `https://builds.dotnet.microsoft.com/dotnet/release-metadata/${channel}/releases.json`;
function parseDotnetRelease(json) {
  const desk = asList(json?.releases)[0]?.windowsdesktop;
  const file = asList(desk?.files).find((item) => item?.rid === 'win-x64' && /\.exe$/i.test(String(item?.name || '')));
  const url = officialLink(file?.url, ['microsoft.com', 'dot.net']);
  const sha512 = /^[0-9a-f]{128}$/i.test(String(file?.hash || '')) ? String(file.hash).toLowerCase() : null;
  const v = version(desk?.version);
  return url && sha512 && v ? { version: v, url, sha512 } : null;
}

/*
 * O ícone de verdade de cada componente e fabricante, tirado dos programas instalados neste PC (o mesmo que o Windows
 * mostra em "Aplicativos instalados"): Visual C++ do instalador do Visual C++, .NET do runtime, PhysX do PhysX,
 * DirectX do dxdiag do Windows; para os fabricantes, o do pacote de driver deles. Volta chave → caminho do arquivo.
 */
const COMPONENT_APPS = [
  ['vs', /visual c\+\+ (2015|2017|2019|2022|v14).*redistributable.*(x64|amd64)/i],
  ['vs', /visual c\+\+ .*redistributable/i],
  ['dotnet', /windows desktop runtime|\.net (desktop )?runtime|microsoft \.net/i],
  ['physx', /physx/i]
];
const DRIVER_APP = /driver|graphics|gráfico|audio|áudio|chipset|wi-?fi|wireless|bluetooth|ethernet|\blan\b|control panel|painel|software|synapse|g hub|icue|engine/i;
function iconSources(runtimes) {
  const out = {};
  const apps = runtimes?.apps || [];
  for (const [key, re] of COMPONENT_APPS) if (!out[key]) { const hit = apps.find((app) => re.test(app.name)); if (hit) out[key] = hit.icon; }
  if (runtimes?.systemRoot) out.directx = `${runtimes.systemRoot}\\System32\\dxdiag.exe`;
  // Fabricantes: o programa dele que tem cara de driver primeiro, depois qualquer outro dele.
  const ranked = [...apps].sort((a, b) => Number(DRIVER_APP.test(b.name)) - Number(DRIVER_APP.test(a.name)));
  for (const app of ranked) {
    const vendor = app.publisher ? Vendors.vendorOf({ provider: app.publisher }) : null;
    if (vendor && !out[vendor.key] && vendor.key !== 'microsoft') out[vendor.key] = app.icon;
  }
  return out;
}

const LINHAS_NVIDIA = new Set(['modern', 'legacy', 'pro', 'pro-legacy']);
function createDrivers({ runPowerShellCode, linux = null, pnp = null, windowsUpdate = null, nvidiaStudio = () => false, fetchJson, fetchText = null, dicasDoCatalogo = () => [], fetchBytes = null, fs = null, catalogDir = null, oemLimitMs, fileIcon = null, now = () => Date.now(), platform = process.platform } = {}) {
  // Catálogo oficial do fabricante do PC (Dell, HP, Lenovo, ASUS...): só quando o app injeta rede, disco e pasta.
  // O Catálogo da Microsoft: para a peça sem driver, e para todas quando o Windows Update não responde.
  const msCatalog = typeof fetchText === 'function' ? MsCatalog.createMsCatalog({ fetchText, now, dicas: dicasDoCatalogo }) : null;
  const doWindows = windowsUpdate ? createWindowsUpdate({ now, ...windowsUpdate, linkDe: (id) => (msCatalog ? msCatalog.linkDe(id) : Promise.resolve(null)) }) : null;
  const doFabricante = fetchBytes ? createFabricantes({ fetchBytes, now }) : null;
  const oemCatalogs = OemCatalogs.createOemCatalogs({ fetchBytes, runPowerShellCode, fs, catalogDir, now, ...(oemLimitMs ? { limitMs: oemLimitMs } : {}) });
  const iconCache = new Map(); // caminho → data: URL (ou null)
  async function localIcons(runtimes) {
    if (!fileIcon) return {};
    const entries = Object.entries(iconSources(runtimes)).slice(0, 60);
    const out = {};
    await Promise.all(entries.map(async ([key, file]) => {
      if (!iconCache.has(file)) iconCache.set(file, await fileIcon(file).catch(() => null));
      const data = iconCache.get(file);
      if (typeof data === 'string' && /^data:image\/png;base64,/.test(data) && data.length > 200) out[key] = data;
    }));
    return out;
  }
  let local = null;
  let localAt = 0;
  const online = new Map(); // url → { at, value }
  const ONLINE_TTL = 6 * 3600 * 1000;
  async function cachedFetch(url, parse) {
    const hit = online.get(url);
    if (hit && now() - hit.at < ONLINE_TTL) return hit.value;
    let value = null;
    try { value = parse(await fetchJson(url)); } catch { value = null; }
    if (value) online.set(url, { at: now(), value });
    return value;
  }
  /** Com o ramo para criação escolhido em Ajustes, vale o Studio; a linha que não tem Studio continua no Game Ready. */
  async function daNvidia(line, options) {
    const studio = nvidiaStudio() && line === 'modern' ? await cachedFetch(nvidiaUrl(line, { ...options, studio: true }), parseNvidia) : null;
    return studio || cachedFetch(nvidiaUrl(line, options), parseNvidia);
  }
  async function readLocal(force) {
    if (local && !force && now() - localAt < 10 * 60 * 1000) return local;
    const aparelhos = pnp ? await pnp.ler() : null;
    const [drivers, runtimes] = await Promise.all([
      aparelhos ? limparDrivers(Pnp.daPagina(aparelhos)) : runPowerShellCode(ALL_DRIVERS_SCRIPT, 110000).then((out) => parseAllDrivers(out.stdout)).catch(() => null),
      runPowerShellCode(aparelhos ? COMPONENTES_SCRIPT : RUNTIMES_SCRIPT, 60000).then((out) => parseRuntimes(out.stdout)).catch(() => null)
    ]);
    if (aparelhos && runtimes) runtimes.missing = limparSemDriver(Pnp.semDriver(aparelhos));
    local = { devices: drivers?.devices || [], others: drivers?.others || [], genericDevices: drivers?.genericDevices || [], generic: drivers?.generic ?? null, runtimes };
    localAt = now();
    return local;
  }
  /** Tudo que a página precisa. `online: false` não consulta nada fora do PC. */
  async function scan({ force = false, online: allowOnline = true } = {}) {
    if (platform !== 'win32') return { platform, linux: linux ? await linux.ler({ force, online: allowOnline }) : null, devices: [], others: [], genericDevices: [], generic: null, runtimes: null, latest: {}, icons: {}, at: now() };
    const { devices, others, genericDevices, generic, runtimes } = await readLocal(force);
    const latest = {};
    if (allowOnline) {
      const win11 = (runtimes?.os?.build || 0) >= 22000;
      const lines = [...new Set((devices || []).filter((item) => item.cls === 'DISPLAY').map((item) => nvidiaLine(item.name)).filter((line) => LINHAS_NVIDIA.has(line)))];
      const nv = await Promise.all(lines.map(async (line) => [line, await daNvidia(line, { win11 })]));
      if (nv.length) latest.nvidia = Object.fromEntries(nv);
      if (nv.length && runtimes?.board?.mobile === true) {
        latest.nvidiaNotebook = Object.fromEntries(await Promise.all(lines.map(async (line) => [line, await daNvidia(line, { win11, notebook: true })])));
      }
      if (runtimes?.desktop?.length) {
        latest.dotnet = await cachedFetch(DOTNET_INDEX, parseDotnet);
        // O arquivo oficial (com hash) só dos canais instalados, no máximo 3.
        const channels = [...new Set(runtimes.desktop.map((v) => v.split('.').slice(0, 2).join('.')))].filter((c) => latest.dotnet?.[c]).slice(0, 3);
        const files = await Promise.all(channels.map(async (c) => [c, await cachedFetch(dotnetReleaseUrl(c), parseDotnetRelease)]));
        if (files.some(([, value]) => value)) latest.dotnetFiles = Object.fromEntries(files.filter(([, value]) => value));
      }
      if (oemCatalogs) {
        let oem = null;
        try { oem = await oemCatalogs.lookup({ runtimes, devices: [...(devices || []), ...(genericDevices || []), ...(runtimes?.missing || [])] }); } catch { oem = null; }
        if (oem) latest.oem = oem;
      }
      if (doFabricante) {
        latest.fabricantes = doFabricante.lookup({ force, build: runtimes?.os?.build || 0, linhasAmd: amdDoPC(devices || [], runtimes?.board),
          aparelhos: [...(devices || []), ...(others || []), ...(genericDevices || []), ...(runtimes?.missing || [])] });
      }
      if (doWindows) latest.windowsUpdate = doWindows.lookup({ force });
      if (msCatalog) {
        const pecas = paraOCatalogo({ devices, others, missing: runtimes?.missing, latest });
        if (pecas.length) latest.catalog = msCatalog.lookup(pecas, { build: runtimes?.os?.build });
      }
    }
    const icons = await localIcons(runtimes);
    return { platform, devices: devices || [], others: others || [], genericDevices: genericDevices || [], generic, runtimes, latest, icons, at: now() };
  }
  // A busca do fabricante do PC roda em segundo plano; isto espera ela terminar (a tela pergunta de novo depois).
  const oemSettled = () => Promise.all([oemCatalogs ? oemCatalogs.settled() : null, msCatalog ? msCatalog.settled() : null, doWindows ? doWindows.settled() : null, doFabricante ? doFabricante.settled() : null]).then(() => undefined);
  return { scan, oemSettled };
}

module.exports = { expandCabScript: OemCatalogs.expandCabScript, createDrivers, parseDotnetRelease, dotnetReleaseUrl, iconSources, iconPath, ALL_DRIVERS_SCRIPT, RUNTIMES_SCRIPT, parseRuntimes, parseAllDrivers, parseDotnet, DOTNET_INDEX, ...Nvidia };
