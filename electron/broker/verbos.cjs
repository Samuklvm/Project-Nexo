/*
 * De uma tarefa do elevate (electron/elevate.cjs) para um verbo do serviço do Nexo, e a resposta de volta no formato que
 * o resto do app já entende. Tarefa sem tradução aqui (drivers, sensores, BIOS…) continua pedindo a permissão do Windows.
 */
'use strict';

const { validateChange } = require('../system-scan.cjs');
const { daRede } = require('../snapshots/registro.cjs');
const { t } = require('../../src/i18n.js');

/** Os valores de HKLM de cada ajuste do Raio-X (a parte de HKCU o app grava sozinho). */
function doRaioX({ changes } = {}) {
  return (Array.isArray(changes) ? changes : []).map((change) => {
    const tweak = validateChange(change);
    const values = tweak.entries.map((entry, i) => ({ hive: entry.hive, key: entry.key, name: entry.name, value: change.values[i] }))
      .filter((v) => v.hive === 'HKLM').map(({ hive, ...v }) => v);
    return { id: tweak.id, values };
  }).filter((change) => change.values.length);
}

const lista = (valor) => (Array.isArray(valor) ? valor.map(String) : []);
const VERBOS = {
  'registry-tweaks': {
    montar: (args) => ({ verb: 'registry-set', args: { changes: doRaioX(args) } }),
    ler: (r) => ({ ok: r.ok === true, note: '', steps: Number(r.steps) || 0, failed: lista(r.failed) })
  },
  'net-ipv6': {
    montar: (args) => {
      const [{ key, name }] = daRede('preferir-ipv4');
      return { verb: 'registry-set', args: { changes: [{ id: 'ipv6', values: [{ key, name, value: args?.value ?? null }] }] } };
    },
    ler: (r) => ({ ok: r.ok === true && !lista(r.failed).length, note: lista(r.failed).length ? t('ajustes.servico.windowsRecusouValor') : '' })
  },
  'net-dns': {
    montar: (args) => ({ verb: 'net-dns', args: args?.reset === true ? { ifIndex: args.ifIndex, reset: true } : { ifIndex: args?.ifIndex, servers: lista(args?.servers), doh: args?.doh === true } }),
    ler: (r) => ({ ok: r.ok === true, note: '', doh: r.doh === true })
  },
  'net-flush': { montar: () => ({ verb: 'net-flush', args: {} }), ler: (r) => ({ ok: r.ok === true, note: '' }) },
  'audio-restart': { montar: () => ({ verb: 'audio-restart', args: {} }), ler: (r) => ({ ok: r.ok === true, desativados: lista(r.desativados) }) },
  'usb-reset': { montar: () => ({ verb: 'usb-reset', args: {} }), ler: (r) => ({ ok: r.ok === true, tentados: Number(r.tentados) || 0, voltaram: Number(r.voltaram) || 0 }) },
  // O serviço põe no grupo a conta de quem pediu; o SID que a tela mandou não é usado.
  'perf-log-users': {
    montar: (args) => ({ verb: 'fps-access', args: { action: args?.action === 'remove' ? 'remove' : 'add' } }),
    ler: (r) => ({ ok: r.ok === true, changed: r.changed === true, note: r.changed === true ? '' : t('ajustes.servico.jaEstavaAssim') })
  },
  'restore-point': {
    montar: (args) => ({ verb: 'restore-point', args: { description: String(args?.description || 'Nexo').slice(0, 64) } }),
    ler: (r) => ({ ok: r.ok === true, created: r.created === true, note: String(r.note || '').slice(0, 200) })
  }
};

module.exports = { VERBOS, doRaioX };
