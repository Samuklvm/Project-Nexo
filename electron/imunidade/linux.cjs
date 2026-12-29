/*
 * A leitura do Linux: parte de electron/imunidade.cjs (separada de windows.cjs na 0.11.21). Só leitura, sem senha.
 * Discos: o UDisks2 responde a qualquer pessoa; sem ele, o nvme-cli (que costuma pedir root) ainda é tentado.
 */
'use strict';

const fs = require('fs');
const { execFile } = require('child_process');
const { hashLite, num, text } = require('./base.cjs');

const NVME_CLI = ['/usr/sbin/nvme', '/usr/bin/nvme', '/sbin/nvme'];

function peloNvmeCli() {
  return new Promise((resolve) => {
    const programa = NVME_CLI.find((b) => fs.existsSync(b));
    if (!programa) { resolve(null); return; }
    execFile(programa, ['smart-log', '/dev/nvme0', '-o', 'json'], { timeout: 8000 }, (erro, saida) => {
      try { resolve(erro ? null : doNvmeCli(JSON.parse(saida))); } catch { resolve(null); }
    });
  });
}
function doNvmeCli(j) {
  const kelvin = num(j.temperature, 1, 500);
  return {
    fonte: 'nvme-cli', critical: num(j.critical_warning, 0, 255), tempC: kelvin === null ? null : kelvin - 273, spare: num(j.avail_spare, 0, 255), spareThreshold: num(j.spare_thresh, 0, 255),
    used: num(j.percent_used, 0, 255), unitsRead: num(j.data_units_read, 0), unitsWritten: num(j.data_units_written, 0), powerOnHours: num(j.power_on_hours, 0),
    unsafeShutdowns: num(j.unsafe_shutdowns, 0), mediaErrors: num(j.media_errors, 0), powerCycles: num(j.power_cycles, 0)
  };
}

function createLinux({ readDir, readFile, cacheLinux, forja, noteWear, noteDriver, save, shaders, carencia, lerOuNada, bateria, ssdLinux, errosDeMemoria }) {
  const read = async (p) => { try { return String(await readFile(p, 'utf8')).trim(); } catch { return null; } };

  async function marcados() {
    const modulos = [];
    try {
      for (const m of (await readDir('/sys/module')).slice(0, 600)) {
        const letras = await read(`/sys/module/${m}/taint`);
        if (letras) modulos.push({ nome: text(String(m), 60), letras: text(letras, 20) });
      }
    } catch { /* sem /sys */ }
    return modulos;
  }
  async function discos() {
    const lidos = await lerOuNada(ssdLinux) || [];
    if (!lidos.some((d) => 'used' in d.log)) {
      const log = await peloNvmeCli();
      if (log) lidos.push({ serial: 'linux-nvme0', nome: 'nvme0', log });
    }
    return lidos.map(({ serial, nome, log }) => {
      const tb = Number.isFinite(log.unitsWritten) ? (log.unitsWritten * 512000) / 1e12 : null;
      return { id: `s${hashLite(serial)}`, nome, log, historico: noteWear(serial, log.used, tb), err: null };
    });
  }

  return async function linux() {
    const tainted = Number(await read('/proc/sys/kernel/tainted') ?? Number.NaN);
    const [modulos, nvme, baterias, memoria] = await Promise.all([marcados(), discos(), lerOuNada(bateria), lerOuNada(errosDeMemoria)]);
    const drv = noteDriver(await cacheLinux.driver());
    forja.notarProtons(await cacheLinux.protons());
    save();
    const caches = await shaders();
    return { platform: 'linux', admin: false, nvme, baterias, memoria, dumps: [], eventos: { whea: [], tdr: [], firmware37: 0 },
      drivers: { platform: 'linux', tainted: { valor: Number.isInteger(tainted) ? tainted : null, modulos } }, gpus: [], ...await carencia(drv),
      shaders: caches, steam: await cacheLinux.problemas(caches.find((c) => c.id === 'nv-gl')?.bytes), discoLivreGB: null, windowsUpdate: null };
  };
}

module.exports = { createLinux, doNvmeCli };
