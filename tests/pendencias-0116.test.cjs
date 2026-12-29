'use strict';
/*
 * 0.11.16, pendências do Cortex (itens 35 a 48 do plano): cada teste diz o item que cobre.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('../src/i18n.js');
const LabSystem = require('../electron/lab-system.cjs');
const DiskBusy = require('../electron/disk-busy.cjs');

const read = (f) => require('./helpers/fontes.cjs').joined(f); // antigos monólitos: as partes juntas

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
  const main = joined('main.cjs');
  assert.match(main, /diskBusy: labDiskBusy, onBattery/);
  assert.match(main, /runPowerShell: runPowerShellCode, diskBusy: labDiskBusy/);
  assert.match(read('electron/lab-linux.cjs'), /quiet: \(\) => quietCheck\(\{ cpuLoad, diskBusy, sleep \}\)/);
});

/* ---------- 36: "Quem está usando mais agora" sem travar o Nexo ---------- */
const Top = require('../electron/top-processes.cjs');

test('36: o PowerShell só lê números crus em prioridade baixa (sem Group-Object, Sort-Object nem JSON)', () => {
  assert.match(Top.SCRIPT, /PriorityClass = 'BelowNormal'/);
  assert.doesNotMatch(Top.SCRIPT, /Group-Object|Sort-Object|ConvertTo-Json|Get-Process/);
  assert.match(joined('main.cjs'), /return winTopProcesses\(\);/);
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

/* ---------- 37: o Nexo se recupera quando o processo de vídeo cai ---------- */

test('37: processo de vídeo caído → redesenha a janela (ou recarrega se a tela caiu junto)', () => {
  const main = joined('main.cjs');
  assert.match(main, /details\?\.type === 'GPU' && details\?\.reason !== 'clean-exit'\) setTimeout\(recoverAfterGpuCrash, 1500\)/);
  const fn = main.slice(main.indexOf('function recoverAfterGpuCrash'), main.indexOf("app.on('child-process-gone'"));
  assert.match(fn, /isCrashed\(\)\) \{[^}]*reload\(\)/);
  assert.match(fn, /invalidate\(\)/);
});

test('37: a carga da placa da análise profunda vem em lotes curtos e para se o contexto cair', () => {
  const deep = read('src/view-deep.js');
  assert.match(deep, /const LOTE_MS = 120;/);
  assert.match(deep, /performance\.now\(\) - started > LOTE_MS && passes > 1\) passes -= 1/);
  assert.match(deep, /addEventListener\('webglcontextlost'/);
  assert.match(deep, /gl\.isContextLost\(\)/);
});

/* ---------- 38 e 39: correlações nas diferenças, com atraso em minutos ---------- */
const Rel = require('../src/cortex/relations.js');

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MINUTO = 60000;
const T_BASE = Date.UTC(2026, 11, 1);

test('38: duas séries lentas que só sobem juntas (tendência comum) não viram relação', () => {
  const rand = seeded(5);
  const rows = Array.from({ length: 400 }, (_, i) => ({ t: T_BASE + i * MINUTO, mem: 20 + i * 0.15 + rand() * 4, disk: 10 + i * 0.12 + rand() * 4 }));
  assert.deepEqual(Rel.mineCorrelations(rows, []), []);
});

test('39: buracos e linha duplicada não deslocam o atraso (contado em minutos)', () => {
  const rand = seeded(11);
  const gpu = Array.from({ length: 400 }, () => rand() * 100);
  let rows = gpu.map((g, i) => ({ t: T_BASE + i * MINUTO, gpu: g, temp: (i >= 2 ? 0.9 * gpu[i - 2] : 50) + (rand() - 0.5) * 20 }));
  rows = rows.filter((_, i) => i % 10 !== 5); // um minuto sem leitura a cada 10 (contando linhas, o atraso escorregava)
  rows.splice(150, 0, { ...rows[150] }); // o mesmo minuto gravado duas vezes
  const e = Rel.mineCorrelations(rows, []).find((x) => x.from === 'gpu' && x.to === 'temp');
  assert.ok(e, 'achou gpu→temp');
  assert.equal(e.lag, 2);
  assert.ok(e.weight >= 0.9, `r=${e.weight} (contando linhas dava ~0,75)`);
});

/* ---------- 40: catálogo de ajustes que falha uma vez não fica "alto" para sempre ---------- */
const vm = require('node:vm');
const { joined } = require('./helpers/fontes.cjs');

test('40: sem catálogo vale "alto" só por enquanto; um minuto depois o catálogo é lido de novo', () => {
  const clock = { t: 1000 };
  const sandbox = { Date: { now: () => clock.t } };
  sandbox.self = sandbox;
  vm.runInNewContext(read('src/cortex/planner.js'), sandbox);
  const P = sandbox.NexoPlanner;
  assert.equal(P.knobRisk('ajuste:minstate'), 'alto', 'catálogo ainda não carregou');
  sandbox.NexoLabSpace = require('../src/lab-space.js');
  clock.t += 30000;
  assert.equal(P.knobRisk('ajuste:minstate'), 'alto', 'antes de um minuto não tenta de novo');
  clock.t += 31000;
  assert.equal(P.knobRisk('ajuste:minstate'), 'baixo', 'leu o catálogo de novo');
  assert.equal(P.knobRisk('ajuste:nao-existe'), 'alto', 'fora do catálogo continua alto');
});

/* ---------- 41: transições curtas respeitam "reduzir movimento" ---------- */

test('41: com "reduzir movimento", toda transição e animação do Cortex fica instantânea', () => {
  const css = read('cortex.css');
  const block = css.slice(css.indexOf('item 41'));
  assert.match(block, /\[data-view-panel="cortex"\] \*::before, \[data-view-panel="cortex"\] \*::after \{/);
  assert.match(block, /transition-duration: 0\.01ms !important/);
  assert.match(block, /animation-iteration-count: 1 !important/);
  const before = css.slice(0, css.indexOf('item 41'));
  const media = before.lastIndexOf('@media (prefers-reduced-motion: reduce) {\n');
  assert.ok(media > 0 && !before.slice(media).includes('\n}\n'), 'dentro do bloco de menos movimento');
});

/* ---------- 42: setas do teclado nas salas e no pacto (roving tabindex) ---------- */

test('42: pacto e modos do extremo com roving tabindex; salas já andam com as setas', () => {
  const v = joined('src/view-cortex.js');
  assert.match(v, /function roving\(host, selector\)/);
  assert.match(v, /roving\(host, '\.cx-pact'\);/);
  assert.match(v, /roving\(host\.querySelector\('\.cx-ext-modos'\), '\[role="radio"\]'\);/);
  assert.match(v, /closest\?\.\('\.cx-pact, \.cx-ext-modos \[role="radio"\]'\)/);
  assert.match(v, /for \(const b of all\) b\.tabIndex = b === next \? 0 : -1;/);
  assert.doesNotMatch(v, /<strong>\$\{pact\.title\}<\/strong><p>/, 'sem <p> dentro do botão');
  assert.match(v, /tabEl\?\.setAttribute\('tabindex', on \? '0' : '-1'\)/, 'abas das salas');
});

/* ---------- 43: erro do ambiente do Cortex vai para o registro ---------- */

test('43: o catch do ambientStep avisa no console vigiado (vira registro) em vez de engolir', () => {
  const v = joined('src/view-cortex.js');
  const at = v.indexOf('ambientStep(t, dt);');
  const block = v.slice(at, at + 400);
  assert.match(block, /catch \(error\) \{/);
  assert.match(block, /console\.warn\('\[Cortex\] evento de ambiente falhou:'/);
  assert.match(read('src/core.js'), /\['warn', 'aviso'\]/, 'console.warn da tela vai para o registro');
});

/* ---------- 48: teste do laboratório não corre junto com benchmark, análise profunda ou reinício ---------- */

test('48: o lab do Cortex confere lab, benchmark, análise profunda, reinício e otimização antes de começar', () => {
  const main = joined('main.cjs');
  const fn = main.slice(main.indexOf('function cortexLabBlocker('), main.indexOf('async function cortexLabRun'));
  // Roda a função de verdade com cada trava ligada sozinha (pega promessa tratada como booleano, que a leitura do texto não pega).
  const build = (state, deep = false, bench = state === 'bench' ? {} : null, opt = { running: state === 'opt' }) => new Function('labState', 'activeBench', 'deepAnalysis', 'optState', 'nx', `${fn}; return cortexLabBlocker;`)(
    { running: state === 'lab' }, bench, { isRunning: () => deep }, opt, { activeBench: bench, optState: opt, tr: I18n.t, silencio: { agora: () => state === 'silencio' } }); // nx: o estado dividido entre as partes do principal
  assert.equal(build('nada')(false), null, 'nada rodando: pode começar');
  assert.equal(build('nada')(Promise.resolve(false)), null, 'promessa não pode contar como reinício ativo');
  assert.match(build('nada')(true), /reinício/);
  assert.match(build('lab')(false), /laboratório/);
  assert.match(build('bench')(false), /desempenho/);
  assert.match(build('nada', true)(false), /análise profunda/);
  assert.match(build('opt')(false), /otimização/);
  assert.match(build('silencio')(false), /silêncio/);
  assert.equal(build('silencio')(false, true), null, 'com a pessoa ali, o teste que ela pediu roda');
  const run = main.slice(main.indexOf('async function cortexLabRun'), main.indexOf('labState.signal = { cancelled: false };', main.indexOf('async function cortexLabRun')));
  assert.match(run, /semCusto: true, motivo: 'ocupado'/, 'bloqueio passageiro: tenta de novo depois');
  assert.match(run, /const rebooting = await rebootTest\.active\(\)[^\n]*\n\s*const blocker = cortexLabBlocker\(rebooting, options\?\.presente === true\);/, 'reinício lido com await antes da conferência');
  assert.match(run, /if \(blocker\) throw[^\n]*\n\s*labState\.running = true;/, 'confere e marca no mesmo passo');
});
