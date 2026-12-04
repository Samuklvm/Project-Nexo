'use strict';
// Fase 0 do plano-mestre v2: o ritmo nunca fica preso no profundo quando a leitura de ociosidade falha, e o disco do
// sistema no Linux é achado pelo nome que o /proc/diskstats usa (NVMe, LVM/criptografia, disco inteiro sem partição).
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  console.warn(w);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const { rootDiskName } = require('../electron/deep-run.cjs');

const T0 = new Date(2026, 11, 4, 15, 0, 0).getTime();

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-fase0-'));
  const clock = { t: T0 };
  const opened = createMemory({ dir, now: () => clock.t });
  const env = { idle: 0, logs: [] };
  const cortex = Cortex.createCortex({
    memory: opened,
    platform: 'win32',
    sample: async () => ({ tempC: 50, onBattery: false, cpuLoad: 5 }),
    restorePoint: async () => ({ ok: true, created: true, note: 'criado' }),
    rhythm: createRhythm(),
    now: () => clock.t,
    idleSec: () => { if (env.idle instanceof Error) throw env.idle; return env.idle; },
    gameInForeground: async () => false,
    onBattery: () => false,
    busy: () => false,
    bench: async () => 100,
    quiet: async () => ({ ok: true }),
    labRun: async () => ({ status: 'completed', arms: [], combos: [], combination: null, adopted: null }),
    labCancel: () => {},
    emit: () => {},
    log: (entry) => env.logs.push(entry)
  });
  // Windows não apaga um banco SQLite aberto (EPERM): para o Cortex, fecha a memória de verdade e, se o arquivo ainda
  // estiver preso por um instante, apagar a pasta tenta de novo.
  const close = () => {
    try { cortex.stop?.(); } catch { /* já parado */ }
    try { opened.memory?.close(); } catch { /* já fechada */ } // createMemory devolve { ok, memory }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { cortex, env, close };
}

async function goDeep(t) {
  t.env.idle = 700;
  await t.cortex.checkRhythm();
  await t.cortex.checkRhythm();
  assert.equal(t.cortex.rhythm().state, 'profundo');
}

test('ritmo: leitura de ociosidade que lança no profundo derruba para o leve (não prende o trabalho pesado)', async () => {
  const t = setup();
  try {
    await goDeep(t);
    t.env.idle = new Error('powerMonitor indisponível');
    const r = await t.cortex.checkRhythm();
    assert.equal(r.state, 'leve');
    assert.equal(t.cortex.rhythm().state, 'leve');
  } finally { t.close(); }
});

test('ritmo: leitura que devolve lixo (NaN, negativo) também vale como pessoa presente', async () => {
  for (const bad of [Number.NaN, -5, undefined]) {
    const t = setup();
    try {
      await goDeep(t);
      t.env.idle = bad;
      await t.cortex.checkRhythm();
      assert.equal(t.cortex.rhythm().state, 'leve', String(bad));
    } finally { t.close(); }
  }
});

/** fs falso: links de /dev e /sys/class/block como num Linux de verdade. */
function fakeFs({ links = {}, partitions = [] } = {}) {
  return {
    realpath: async (p) => { if (p in links) return links[p]; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); },
    readFile: async (p) => { if (partitions.includes(p)) return '2\n'; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); }
  };
}
const mounts = (dev) => `proc /proc proc rw 0 0\n${dev} / ext4 rw,relatime 0 0\n/dev/sda1 /boot vfat rw 0 0\n`;

test('disco do sistema (Linux): partição NVMe vira o disco pelo /sys', async () => {
  const fsx = fakeFs({
    links: { '/dev/nvme0n1p2': '/dev/nvme0n1p2', '/sys/class/block/nvme0n1p2': '/sys/devices/pci0000:00/0000:00:1d.0/0000:3d:00.0/nvme/nvme0/nvme0n1/nvme0n1p2' },
    partitions: ['/sys/devices/pci0000:00/0000:00:1d.0/0000:3d:00.0/nvme/nvme0/nvme0n1/nvme0n1p2/partition']
  });
  assert.equal(await rootDiskName(fsx, mounts('/dev/nvme0n1p2')), 'nvme0n1');
});

test('disco do sistema (Linux): LVM/criptografia vira o dm-N, que tem linha própria no diskstats', async () => {
  const fsx = fakeFs({ links: { '/dev/mapper/fedora-root': '/dev/dm-0', '/sys/class/block/dm-0': '/sys/devices/virtual/block/dm-0' } });
  assert.equal(await rootDiskName(fsx, mounts('/dev/mapper/fedora-root')), 'dm-0');
});

test('disco do sistema (Linux): disco inteiro sem partição não perde o número do nome', async () => {
  const fsx = fakeFs({ links: { '/dev/nvme0n1': '/dev/nvme0n1', '/sys/class/block/nvme0n1': '/sys/devices/x/nvme/nvme0/nvme0n1' } });
  assert.equal(await rootDiskName(fsx, mounts('/dev/nvme0n1')), 'nvme0n1');
});

test('disco do sistema (Linux): sem /sys cai no corte pelo nome; raiz que não é disco não vira nome nenhum', async () => {
  const none = fakeFs();
  assert.equal(await rootDiskName(none, mounts('/dev/sda2')), 'sda');
  assert.equal(await rootDiskName(none, mounts('/dev/nvme1n1p3')), 'nvme1n1');
  assert.equal(await rootDiskName(none, mounts('/dev/mmcblk0p2')), 'mmcblk0');
  assert.equal(await rootDiskName(none, mounts('/dev/vda1')), 'vda');
  assert.equal(await rootDiskName(none, 'overlay / overlay rw 0 0\n'), '');
  assert.equal(await rootDiskName(none, ''), '');
});
