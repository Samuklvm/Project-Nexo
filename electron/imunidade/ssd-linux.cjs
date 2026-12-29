/*
 * A saúde dos discos no Linux sem senha (v0.11.21, itens 43 e 44): o UDisks2, que GNOME e KDE já trazem, lê o registro de
 * saúde como root e responde a qualquer pessoa. Só leitura: nada de autoteste, e nunca abre pedido de senha.
 * storaged-project/udisks, data/org.freedesktop.UDisks2.xml: NVMe.Controller (desde a 2.10) e Drive.Ata.
 *
 *   createSsdLinux({ run, achar }) → ler() → [{ serial, nome, log }] ou null (sem UDisks2)
 *   log: o mesmo formato de nvmeLog (src/cortex/imunidade-pecas.js); num disco SATA, só `falhando` e a temperatura.
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const SERVICO = 'org.freedesktop.UDisks2';
const CHAMAR = ['--system', '--json=short', '--timeout=8', 'call', SERVICO];
const LISTAR = [...CHAMAR, '/org/freedesktop/UDisks2', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects'];
const DRIVE = /^\/org\/freedesktop\/UDisks2\/drives\/\w{1,200}$/;
/** Os avisos do controlador, no mesmo byte do registro NVMe. */
const AVISOS = Object.freeze({ spare: 0x01, temperature: 0x02, degraded: 0x04, readonly: 0x08, volatile_mem: 0x10, pmr_readonly: 0x20 });
const ZERO_C = 273.15;

const valor = (grupo, nome) => grupo?.[nome]?.data;
const numero = (grupo, nome) => { const v = valor(grupo, nome); return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null; };
const graus = (kelvin) => (kelvin > 0 ? Math.round(kelvin - ZERO_C) : null);
const resposta = (texto) => { try { return JSON.parse(texto)?.data?.[0] ?? null; } catch { return null; } };

function doNvme(controlador, atributos) {
  if (!numero(controlador, 'SmartUpdated')) return null; // nunca lido: os outros campos não valem
  const avisos = valor(controlador, 'SmartCriticalWarning');
  const unidades = (nome) => { const bytes = numero(atributos, nome); return bytes === null ? null : bytes / 512000; };
  return {
    fonte: 'udisks', critical: (Array.isArray(avisos) ? avisos : []).reduce((soma, a) => soma | (AVISOS[a] || 0), 0),
    tempC: graus(numero(controlador, 'SmartTemperature')), powerOnHours: numero(controlador, 'SmartPowerOnHours') || null,
    spare: numero(atributos, 'avail_spare'), spareThreshold: numero(atributos, 'spare_thresh'), used: numero(atributos, 'percent_used'),
    unitsRead: unidades('total_data_read'), unitsWritten: unidades('total_data_written'), powerCycles: numero(atributos, 'power_cycles'),
    unsafeShutdowns: numero(atributos, 'unsafe_shutdowns'), mediaErrors: numero(atributos, 'media_errors'), critTempMin: numero(atributos, 'critical_temp_time')
  };
}
function doSata(ata) {
  if (valor(ata, 'SmartEnabled') !== true || !numero(ata, 'SmartUpdated')) return null;
  return { fonte: 'udisks', falhando: valor(ata, 'SmartFailing') === true, tempC: graus(numero(ata, 'SmartTemperature')), powerOnHours: Math.round((numero(ata, 'SmartPowerOnSeconds') || 0) / 3600) || null };
}

function createSsdLinux({ run, achar = linuxTool } = {}) {
  async function chamar(busctl, args) {
    const r = await run(busctl, args, 10000).catch(() => null);
    return r?.code === 0 ? resposta(r.stdout) : null;
  }
  return {
    async ler() {
      const busctl = achar('busctl');
      const objetos = busctl ? await chamar(busctl, LISTAR) : null;
      if (!objetos) return null;
      const out = [];
      for (const [caminho, partes] of Object.entries(objetos).filter(([c]) => DRIVE.test(c)).slice(0, 12)) {
        const [disco, nvme, ata] = ['Drive', 'NVMe.Controller', 'Drive.Ata'].map((nome) => partes[`${SERVICO}.${nome}`]);
        if (!disco || (!nvme && !ata)) continue;
        const atributos = nvme ? await chamar(busctl, [...CHAMAR, caminho, `${SERVICO}.NVMe.Controller`, 'SmartGetAttributes', 'a{sv}', '1', 'auth.no_user_interaction', 'b', 'true']) : null;
        const log = nvme ? doNvme(nvme, atributos) : doSata(ata);
        if (log) out.push({ serial: String(valor(disco, 'Serial') || caminho).slice(0, 80), nome: String(valor(disco, 'Model') || '').replace(/[^\w .-]/g, '').trim().slice(0, 60) || null, log });
      }
      return out;
    }
  };
}

module.exports = { createSsdLinux };
