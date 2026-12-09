'use strict';
/*
 * 0.11.16, pendências do Cortex (itens 35 a 48 do plano): cada teste diz o item que cobre.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const LabSystem = require('../electron/lab-system.cjs');
const DiskBusy = require('../electron/disk-busy.cjs');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

/* ---------- 35: a referência de PC parado olha o disco ---------- */

test('35: quiet() reprova com o disco ocupado mesmo com o processador calmo, e espera ele sossegar', async () => {
  const disks = [95, 90, 12];
  let sleeps = 0;
  const r = await LabSystem.quietCheck({ cpuLoad: async () => 5, diskBusy: async () => disks.shift(), sleep: async () => { sleeps += 1; } });
  assert.deepEqual([r.ok, r.disk, sleeps], [true, 12, 2]);
  const busy = await LabSystem.quietCheck({ cpuLoad: async () => 5, diskBusy: async () => 99, sleep: async () => {} });
  assert.deepEqual([busy.ok, busy.motivo], [false, 'disco']);
});

test('35: disco ilegível não segura a medição; processador ocupado nem lê o disco', async () => {
  const semDisco = await LabSystem.quietCheck({ cpuLoad: async () => 5, diskBusy: async () => null, sleep: async () => {} });
  assert.equal(semDisco.ok, true);
  const semFuncao = await LabSystem.quietCheck({ cpuLoad: async () => 5, diskBusy: null, sleep: async () => {} });
  assert.equal(semFuncao.ok, true);
  let leu = 0;
  const cpu = await LabSystem.quietCheck({ cpuLoad: async () => 80, diskBusy: async () => { leu += 1; return 0; }, sleep: async () => {} });
  assert.deepEqual([cpu.ok, cpu.motivo, leu], [false, 'processador', 0]);
});

test('35: /proc/diskstats vira % do disco inteiro mais ocupado (partição não conta)', () => {
  const line = (name, ticks) => `   8       0 ${name} 100 0 2000 50 30 0 400 20 0 ${ticks} 70 0 0 0 0`;
  const before = [line('sda', 1000), line('sda1', 1000), line('nvme0n1', 5000), line('loop0', 0)].join('\n');
  const after = [line('sda', 1300), line('sda1', 1900), line('nvme0n1', 5100), line('loop0', 999)].join('\n');
  assert.equal(DiskBusy.busyFromDiskstats(before, after, 1000), 30);
  assert.equal(DiskBusy.busyFromDiskstats(before, after, 0), null);
  assert.equal(DiskBusy.busyFromDiskstats('', after, 1000), null);
  assert.ok(!DiskBusy.ioTicks(after).has('sda1'));
});

test('35: o script do Windows usa contadores brutos (sem nome traduzido) e o lab dos dois sistemas olha o disco', () => {
  assert.match(DiskBusy.WIN_SCRIPT, /Win32_PerfRawData_PerfDisk_PhysicalDisk/);
  assert.doesNotMatch(DiskBusy.WIN_SCRIPT, /Get-Counter|typeperf/);
  const main = read('main.cjs');
  assert.match(main, /diskBusy: labDiskBusy, onBattery/);
  assert.match(main, /runPowerShell: runPowerShellCode, diskBusy: labDiskBusy/);
  assert.match(read('electron/lab-linux.cjs'), /quiet: \(\) => quietCheck\(\{ cpuLoad, diskBusy, sleep \}\)/);
});

/* ---------- 36: "Quem está usando mais agora" sem travar o Nexo ---------- */
const Top = require('../electron/top-processes.cjs');

test('36: o PowerShell só lê números crus em prioridade baixa (sem Group-Object, Sort-Object nem JSON)', () => {
  assert.match(Top.SCRIPT, /PriorityClass = 'BelowNormal'/);
  assert.doesNotMatch(Top.SCRIPT, /Group-Object|Sort-Object|ConvertTo-Json|Get-Process/);
  assert.match(read('main.cjs'), /return winTopProcesses\(\);/);
});

test('36: a conta sai aqui: % por processo, soma por programa e a mesma forma de antes', () => {
  const text = ['@1000\t4', '10\tchrome\t1000\t1400\t300', '11\tchrome\t500\t900\t200', '12\tgame\t0\t2000\t1000', '13\tSystem\t-1\t-1\t50', 'lixo'].join('\r\n');
  const r = Top.parse(text, 10000);
  assert.deepEqual(r.byCpu.map((p) => [p.name, p.cpuPercent]).slice(0, 3), [['game', 50], ['chrome', 10], ['chrome', 10]]);
  assert.deepEqual(r.programsByCpu[1], { processId: 0, name: 'chrome', count: 2, cpuPercent: 20, memoryBytes: 500, memoryPercent: 5 });
  assert.equal(r.byMemory[0].name, 'game');
  assert.equal(r.byMemory[0].memoryPercent, 10);
  assert.equal(r.byCpu.find((p) => p.name === 'System').cpuPercent, 0, 'processo protegido: sem leitura, 0 %');
  assert.deepEqual(Top.parse('', 0), { byCpu: [], byMemory: [], programsByCpu: [], programsByMemory: [] });
});

test('36: pedidos ao mesmo tempo dividem uma leitura e uma leitura recente é reaproveitada', async () => {
  let runs = 0;
  let t = 0;
  const top = Top.createTopProcesses({ run: async () => { runs += 1; return '@1000\t1\n1\ta\t0\t10\t5'; }, now: () => t });
  const [a, b] = await Promise.all([top(), top()]);
  assert.equal(runs, 1);
  assert.equal(a, b);
  t = 2000; await top(); assert.equal(runs, 1);
  t = 4000; await top(); assert.equal(runs, 2);
  const falha = Top.createTopProcesses({ run: async () => { throw new Error('x'); } });
  await assert.rejects(falha());
  await assert.rejects(falha(), 'depois de falhar, tenta de novo (não fica preso)');
});
