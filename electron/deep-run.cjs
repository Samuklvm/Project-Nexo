/*
 * Orquestra a verificação completa em 10 etapas, com no mínimo 10 minutos (MIN_TOTAL_MS). Cada etapa examina de verdade:
 * peças, teste de estabilidade da memória, placa de vídeo sob carga, gravação no disco, drivers, 30 dias de eventos,
 * um minuto medindo a rede, o que roda por trás, o teste de carga do processador e, no fim, as pistas cruzadas para
 * achar a causa provável. A cada passo emite um retrato do progresso para a tela desenhar a constelação.
 * Nada é alterado no PC: os testes gravam só arquivos temporários do próprio app (apagados no fim) e nada é encerrado.
 * O relatório e o histórico ficam só neste PC (analise-profunda.json na pasta de dados do app).
 */
const Hardware = require('../src/hardware-kb.js');
const Deep = require('../src/deep-analysis.js');
const Scan = require('./deep-scan.cjs');

const HISTORY_LIMIT = 20;
// Durações dos testes da verificação completa (cada etapa tem também o seu tempo mínimo em Deep.STAGES).
const MEMTEST_MS = 100000;
const GPU_STRESS_MS = 45000;
const LOAD_MULTI_MS = 75000;
const LOAD_SINGLE_MS = 15000;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, Math.max(0, ms)); });

// As partes de createDeepAnalysis (electron/deep-run/), instaladas na ordem do código original.
const PARTES = [require('./deep-run/contexto.cjs'), require('./deep-run/etapas.cjs')];

function createDeepAnalysis(deps) {
  const ctx = {}; // as partes (electron/deep-run/) leem e escrevem aqui
  Object.assign(ctx, {
    Deep, GPU_STRESS_MS, HISTORY_LIMIT, Hardware, LOAD_MULTI_MS, LOAD_SINGLE_MS, MEMTEST_MS, Scan, deps,
    publicHealth, publicProfile, publicTests, wait
  });
  PARTES.forEach((instalar) => instalar(ctx)); // contexto, etapas
  const { cancel, quiet, run, snapshot, store } = ctx;

  return { run, cancel, isRunning: () => Boolean(ctx.current), status: () => (ctx.current ? snapshot(ctx.current) : null), last: async () => (await quiet(store?.load()))?.last || null };
}

/** O que vai para a tela: sem nada que não seja da peça (nenhum caminho, nenhum nome de usuário). */
function publicProfile(profile) {
  return { ...profile, memory: { ...profile.memory, modules: (profile.memory?.modules || []).map(({ slot, bank, channel, capacityBytes, maker, part, type, configured, rated, ratedSource, cl, jedec, formFactor }) => ({ slot, bank, channel, capacityBytes, maker, part, type, configured, rated, ratedSource, cl, jedec, formFactor })) } };
}
function publicHealth(health) {
  if (!health) return null;
  const { platform, events, wheaIds, tdrDrivers, crashes, rebootPending, fastStartup, lastBoot, problemDevices, failedUnits, journalReadable, swap, bugCodes, powerLoss } = health;
  return { platform, events, wheaIds, tdrDrivers, crashes, rebootPending, fastStartup, lastBoot, problemDevices, failedUnits, journalReadable, swap, bugCodes, powerLoss };
}
/** Resultados dos testes que vão para a tela (e para a página de Drivers): sem caminhos, só medidas e nomes. */
function publicTests(tests) {
  const drivers = tests.drivers ? Object.fromEntries(Object.entries(tests.drivers.groups).map(([key, list]) => [key, list.slice(0, 12).map(({ name, provider, version, date, ids, ageDays, generic }) => ({ name, provider, version, date, ids, ageDays, generic }))])) : null;
  return {
    memtest: tests.memtest ? { testedMB: tests.memtest.testedMB, passes: tests.memtest.passes, errors: tests.memtest.errors, bandwidthMBs: tests.memtest.bandwidthMBs } : null,
    gpuStress: tests.gpuStress || null, diskTest: tests.diskTest ? { sizeMB: tests.diskTest.sizeMB, seqWriteMBs: tests.diskTest.seqWriteMBs, latency: tests.diskTest.latency, jogoMBs: tests.diskTest.caminho?.jogo?.mbs ?? null } : null,
    drivers, network: tests.network ? { gateway: tests.network.gateway || null, internet: tests.network.internet || null, checks: (tests.network.doctor?.checks || []).map(({ id, level, title }) => ({ id, level, title })) } : null,
    during: tests.during || null
  };
}

/**
 * O disco do sistema como o /proc/diskstats chama: partição vira o disco (sda2 → sda, nvme0n1p2 → nvme0n1, mmcblk0p2
 * → mmcblk0); volume do LVM/criptografia (/dev/mapper/x) vira o dm-N dele, que tem linha própria no diskstats.
 * Sem /sys (ou sem achar), cai no corte pelo nome, que já acerta os casos comuns.
 */
async function rootDiskName(fs, mounts) {
  const dev = String((String(mounts || '').split('\n').find((line) => line.split(' ')[1] === '/') || '').split(' ')[0] || '');
  if (!dev.startsWith('/dev/')) return ''; // overlay, zfs, rede: não é um disco que o diskstats mostre
  const byName = (name) => name.replace(/^(nvme\d+n\d+|mmcblk\d+)p\d+$/, '$1').replace(/^((?:[shv]|xv)d[a-z]+)\d+$/, '$1');
  let name = dev.slice('/dev/'.length);
  try { name = String(await fs.realpath(dev)).split('/').pop() || name; } catch { /* sem o nó em /dev: fica o nome do mounts */ }
  try {
    const sys = String(await fs.realpath(`/sys/class/block/${name}`));
    const partition = await fs.readFile(`${sys}/partition`, 'utf8').then(() => true, () => false);
    return partition ? sys.split('/').slice(-2, -1)[0] || byName(name) : name;
  } catch {
    return byName(name);
  }
}

/** Linha do /proc/stat e afins para a observação no Linux. */
function createLinuxSystemReader({ fs }) {
  let previousFaults = null;
  let previousDisk = null;
  let rootDev = null; // o disco do sistema não muda com o app aberto: descobre uma vez
  return async function read() {
    const [stat, meminfo, vmstat, diskstats, mounts] = await Promise.all(['/proc/stat', '/proc/meminfo', '/proc/vmstat', '/proc/diskstats', '/proc/mounts'].map((file) => fs.readFile(file, 'utf8').catch(() => '')));
    const cpuLine = stat.split('\n').find((line) => line.startsWith('cpu '));
    const values = cpuLine ? cpuLine.trim().split(/\s+/).slice(1).map(Number) : [];
    const cpu = values.length >= 7 ? { total: values.slice(0, 8).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0), idle: values[3] + values[4], irq: values[5], softirq: values[6] } : null;
    const availKB = Number((meminfo.match(/MemAvailable:\s*(\d+)/) || [])[1]);
    const faults = Number((vmstat.match(/^pgmajfault\s+(\d+)/m) || [])[1]);
    const at = Date.now();
    let majorFaults = null;
    if (previousFaults && Number.isFinite(faults)) majorFaults = Math.max(0, (faults - previousFaults.value) / Math.max(0.5, (at - previousFaults.at) / 1000));
    if (Number.isFinite(faults)) previousFaults = { value: faults, at };
    if (rootDev === null && mounts) rootDev = await rootDiskName(fs, mounts).catch(() => '');
    const diskLine = diskstats.split('\n').map((line) => line.trim().split(/\s+/)).find((parts) => parts[2] === rootDev);
    let diskBusy = null;
    if (diskLine) {
      const ioTicks = Number(diskLine[12]);
      if (previousDisk && Number.isFinite(ioTicks)) diskBusy = Math.min(100, Math.max(0, ((ioTicks - previousDisk.value) / Math.max(1, at - previousDisk.at)) * 100));
      if (Number.isFinite(ioTicks)) previousDisk = { value: ioTicks, at };
    }
    const psi = {};
    for (const kind of ['cpu', 'memory', 'io']) {
      const text = await fs.readFile(`/proc/pressure/${kind}`, 'utf8').catch(() => '');
      const some = text.match(/some avg10=([\d.]+)/);
      psi[kind] = some ? Number(some[1]) : null;
    }
    return { cpu, availMB: Number.isFinite(availKB) ? availKB / 1024 : null, majorFaults, diskBusy, psi };
  };
}

module.exports = { createDeepAnalysis, createLinuxSystemReader, rootDiskName, publicProfile, publicHealth, publicTests, HISTORY_LIMIT, MEMTEST_MS, GPU_STRESS_MS };
