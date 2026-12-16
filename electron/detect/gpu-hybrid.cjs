/*
 * GPUs híbridas e energia (v0.11.17, item 45): qual é a integrada (iGPU) e qual é a dedicada (dGPU), qual o Windows
 * manda cada jogo usar (UserGpuPreferences do DirectX) e se o notebook está na tomada. Num híbrido, um jogo rodando na
 * iGPU é o motivo número 1 de "meu notebook gamer está fraco": isso vira diagnóstico, nunca troca automática.
 */
const { lerPnp, lerSysfs } = require('./pci-ids.cjs');

// Nomes de iGPU: Intel UHD/Iris/HD e as Radeon "Graphics"/Vega das APUs. Arc e RX são dedicadas.
const IGPU_NOME = /(intel\(r\)\s*(uhd|iris|hd)\b|\biris\s*xe\b|\buhd graphics\b|radeon\(tm\)\s*(\d{3}m\s*)?graphics|radeon vega(?: \d+)? graphics|\bradeon graphics\b|amd radeon\(tm\) graphics|\bradeon \d{3}m\b)/i;
const DGPU_NOME = /(geforce|quadro|rtx\s*a?\d|radeon\s*(rx|pro)\b|\barc(?:\(tm\))?\s*[ab]\d{3}|tesla|firepro)/i;
const PREFERENCIA = Object.freeze({ 0: 'auto', 1: 'economia', 2: 'alto-desempenho' });

/** Integrada ou dedicada pelo nome e fabricante (NVIDIA é sempre dedicada; Intel só é dedicada se for Arc A/B). */
function tipoDaGpu(nome, ven) {
  if (String(ven).toUpperCase() === '10DE') return 'dedicada';
  if (DGPU_NOME.test(nome || '')) return 'dedicada';
  if (IGPU_NOME.test(nome || '')) return 'integrada';
  if (String(ven).toUpperCase() === '8086') return 'integrada';
  return null;
}

/** Win32_VideoController -> [{ nome, tipo, fabricante, ven, dev, vramMb, hz, ativa }] (vídeo virtual/remoto fora). */
function classificarWindows(controladores) {
  const out = [];
  for (const c of controladores || []) {
    const nome = String(c?.Name || '').trim();
    if (!nome || /(remote|basic display|virtual|parsec|meta virtual|citrix|vmware|hyper-v)/i.test(nome)) continue;
    const ids = lerPnp(c.PNPDeviceID);
    const hz = Number(c.CurrentRefreshRate);
    out.push({
      nome: nome.slice(0, 100), tipo: tipoDaGpu(nome, ids?.ven), fabricante: ids?.fabricante || null, ven: ids?.ven || null, dev: ids?.dev || null,
      vramMb: Number(c.AdapterRAM) > 0 ? Math.round(Number(c.AdapterRAM) / 1048576) : null, hz: hz > 1 ? hz : null, ativa: hz > 1
    });
  }
  return out;
}

/** sysfs (/sys/class/drm/cardN/device): [{ vendor, device, boot_vga, nome? }] -> mesma forma; boot_vga=1 é a que liga a tela. */
function classificarLinux(cartoes) {
  const out = [];
  for (const c of cartoes || []) {
    const ids = lerSysfs(c);
    if (!ids) continue;
    const nome = c.nome ? String(c.nome).slice(0, 100) : `${ids.fabricante || ids.ven} ${ids.dev}`;
    out.push({ nome, tipo: tipoDaGpu(c.nome || '', ids.ven), fabricante: ids.fabricante, ven: ids.ven, dev: ids.dev, vramMb: null, hz: null, ativa: String(c.boot_vga).trim() === '1' });
  }
  return out;
}

/** Valores de HKCU\Software\Microsoft\DirectX\UserGpuPreferences -> { 'c:\\jogos\\x.exe': 'alto-desempenho' }. */
function lerPreferencias(valores) {
  const out = {};
  for (const [exe, dado] of Object.entries(valores || {})) {
    if (exe === 'DirectXUserGlobalSettings' || !/\.exe$/i.test(exe)) continue;
    const m = /GpuPreference=(\d)/.exec(String(dado || ''));
    if (m && PREFERENCIA[m[1]]) out[exe.toLowerCase()] = PREFERENCIA[m[1]];
  }
  return out;
}

/** Em qual GPU o jogo deve rodar: preferência explícita manda; sem ela num híbrido, 'auto' (o Windows decide). */
function gpuDoJogo(exe, preferencias, gpus) {
  const hibrido = gpus.some((g) => g.tipo === 'integrada') && gpus.some((g) => g.tipo === 'dedicada');
  const pref = exe ? preferencias[String(exe).toLowerCase()] || 'auto' : 'auto';
  if (!hibrido) return { hibrido, preferencia: pref, tipo: gpus[0]?.tipo || null, alerta: false };
  if (pref === 'economia') return { hibrido, preferencia: pref, tipo: 'integrada', alerta: true };
  if (pref === 'alto-desempenho') return { hibrido, preferencia: pref, tipo: 'dedicada', alerta: false };
  return { hibrido, preferencia: pref, tipo: null, alerta: false };
}

/** Energia: Win32_Battery (BatteryStatus 2 = na tomada) ou /sys/class/power_supply. Sem bateria = desktop. */
function energia({ baterias = [], acOnline = null } = {}) {
  if (!baterias.length && acOnline === null) return { bateria: false, tomada: true, carga: null };
  const b = baterias[0] || {};
  const carga = Number.isFinite(Number(b.EstimatedChargeRemaining)) ? Number(b.EstimatedChargeRemaining) : null;
  let tomada = null;
  if (acOnline !== null) tomada = Boolean(acOnline);
  else if (b.BatteryStatus !== undefined) tomada = [2, 6, 7, 8, 9].includes(Number(b.BatteryStatus));
  return { bateria: baterias.length > 0 || acOnline !== null, tomada, carga };
}

module.exports = { tipoDaGpu, classificarWindows, classificarLinux, lerPreferencias, gpuDoJogo, energia, PREFERENCIA };
