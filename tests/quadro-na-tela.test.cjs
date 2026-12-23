/* 0.11.20, fatia 20.2 parte 6b (itens 34, 39, 40, 43 a 45, 48 e 49): o quadro, do jogo até a tela. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Tela = require('../src/tela.js');
const Fps = require('../src/fps.js');
const Ritmo = require('../src/ritmo-da-sonda.js');
const Session = require('../src/session.js');
const { criarCaixaPreta } = require('../src/cortex/caixapreta.js');
const { doIncidente } = require('../src/cortex/quadro.cjs');
const { sinais } = require('../src/cortex/marcas.cjs');
const { createBlocos, lista, temDoisBlocos } = require('../electron/detect/blocos.cjs');
const { createFtpm, dataDaBios, tpmDaAmd } = require('../electron/windows/ftpm.cjs');
const { createFpsRunner } = require('../electron/fps-runner.cjs');
const { normalizeProbe, createLinuxProbe, PROBE_SCRIPT } = require('../electron/probe.cjs');

const ler = (arquivo) => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8').replace(/\r\n/g, '\n');
const JOGO = 'Aurora';
const ids = (lista_) => lista_.map((a) => a.id);

test('48: a régua do quadro ruim é o monitor; em 60 Hz nada muda', () => {
  assert.deepEqual(Tela.limites(60), { engasgoMs: 30, olhoMs: 40, travadaMs: 250 });
  assert.deepEqual(Tela.limites(null), Tela.limites(60));
  assert.deepEqual(Tela.limites(50), Tela.limites(60));
  const rapido = Tela.limites(240);
  assert.equal(rapido.engasgoMs, 12.5);
  assert.equal(rapido.travadaMs, 80);
  assert.deepEqual(Tela.limites(1000), Tela.limites(360));
  const conta = (hz) => { const a = Fps.createAccumulator({ hz }); for (let i = 0; i < 1000; i += 1) a.push({ ms: i % 100 ? 4 : 16 }); return a.summary().stutterCount; };
  assert.equal(conta(60), 0);
  assert.equal(conta(240), 10);
});

test('48: a Caixa-Preta percebe sozinha um quadro de 100 ms em 240 Hz, mas não num jogo a 30 FPS', () => {
  const travou = (hz, fps) => {
    let agora = 1e6;
    const caixa = criarCaixaPreta({ now: () => agora, hz: () => hz });
    caixa.sonda({ fg: { isGame: true } });
    for (let i = 0; i < 20; i += 1) { agora += 1000; caixa.fps({ fps, worstMs: 1500 / fps }); }
    agora += 1000;
    return caixa.fps({ fps, worstMs: 100 })?.motivo ?? null;
  };
  assert.equal(travou(240, 200), 'travadinha');
  assert.equal(travou(60, 60), null);
  assert.equal(travou(240, 30), null);
});

test('44: o PresentMode diz se o quadro foi direto ou passou pelo Windows', () => {
  assert.equal(Tela.caminho('Hardware: Independent Flip'), 'direto');
  assert.equal(Tela.caminho('Hardware Composed: Independent Flip'), 'direto');
  assert.equal(Tela.caminho('Composed: Flip'), 'composto');
  assert.equal(Tela.caminho('Composed: Copy with GPU GDI'), 'composto');
  assert.equal(Tela.caminho('Other'), null);
  assert.equal(Tela.caminho(undefined), null);
  const parser = Fps.createFrameParser();
  parser.push('Application,ProcessID,PresentMode,MsBetweenPresents');
  const conta = Fps.createAccumulator();
  for (let i = 0; i < 20; i += 1) conta.push(parser.push(`jogo.exe,10,${i < 15 ? 'Composed: Flip' : 'Hardware: Independent Flip'},16`));
  assert.deepEqual(conta.summary().tela, { composto: 0.75 });
  const sem = Fps.createAccumulator();
  for (let i = 0; i < 20; i += 1) sem.push({ ms: 16 });
  assert.equal('tela' in sem.summary(), false, 'sem a coluna, não inventa');
});

test('44: o quadro ruim que saiu do caminho direto vira marca da travada', async () => {
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  const filho = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: null, kill() {} });
  let recebido = null;
  const runner = createFpsRunner({ platform: 'win32', spawnFn: () => filho, emit: (canal, p) => { if (canal === 'fps:update') recebido ||= p; }, hz: () => 144 });
  runner.start({ exe: 'PresentMon.exe', pid: 100 });
  filho.stdout.write('Application,ProcessID,PresentMode,FrameTime,CPUBusy,GPUBusy\n');
  for (let i = 0; i < 60; i += 1) filho.stdout.write(`jogo.exe,100,${i === 50 ? 'Composed: Flip,90' : 'Hardware: Independent Flip,7'},2,3\n`);
  await new Promise((ok) => { setTimeout(ok, 1100); });
  await runner.stop();
  assert.equal(recebido.quadro.desviou, true);
  assert.ok(recebido.composto > 0 && recebido.composto < 0.1);
  const marcas = doIncidente({ quadroMs: 90, quadro: recebido.quadro });
  assert.ok(marcas.some((m) => m.tipo === 'desvio'));
  assert.match(sinais(marcas).find((s) => s.id === 'desvio').texto, /caminho direto/);
});

test('45: sobreposições empilhadas, sem acusar quem só está aberto', () => {
  assert.deepEqual(Tela.sobreposicoes(['RTSS.exe', 'Discord', 'discord', 'chrome']), [{ nome: 'RivaTuner (RTSS)', certo: true }, { nome: 'Discord', certo: false }]);
  assert.equal(Tela.empilhadas(Tela.sobreposicoes(['rtss', 'discord'])), false);
  assert.equal(Tela.empilhadas(Tela.sobreposicoes(['rtss', 'gameoverlayui'])), true);
  assert.equal(Tela.empilhadas(Tela.sobreposicoes(['rtss', 'discord', 'amdrsserv'])), true);
  assert.deepEqual(normalizeProbe({ fg: null, camadas: ['RTSS', 'C:\\x', 'overwolf'] }).camadas, ['rtss', 'overwolf']);
  const coletor = ler('sensor-host/Amostrador.cs');
  for (const nome of Tela.PROCESSOS_POR_CIMA) {
    assert.ok(coletor.includes(`"${nome}"`), `o coletor não conhece ${nome}`);
    assert.ok(PROBE_SCRIPT.includes(`'${nome}'`));
  }
});

/** Uma partida: fps por segundo por função, com o jogo fora da frente nos trechos dados. */
function partida({ fora = [], fps, piorMs = () => 8, composto = () => 0, s = 300, extra = () => ({}) }) {
  const samples = Array.from({ length: s }, (_, i) => ({ t: i * 1000, cpu: 30, maxCore: 50, mem: 40, fps: fps(i), piorMs: piorMs(i), composto: composto(i), ...extra(i) }));
  const probes = Array.from({ length: s / 4 }, (_, i) => ({ t: i * 4000, fg: { name: fora.some(([a, b]) => i * 4 >= a && i * 4 < b) ? 'chrome' : JOGO, isGame: true }, cpu: [], gpu: [], camadas: [] }));
  return { samples, probes };
}

test('49: voltou pior do Alt+Tab, sem contar os 10 s em que o jogo se acomoda', () => {
  const caiu = partida({ fora: [[100, 120]], fps: (i) => (i < 120 ? 140 : 90) });
  const [ida] = Tela.voltas({ ...caiu, jogo: JOGO });
  assert.equal(ida.caiu, true);
  assert.equal(ida.antes.fps, 140);
  assert.equal(ida.depois.fps, 90);
  const acomodou = partida({ fora: [[100, 120]], fps: (i) => (i >= 120 && i < 129 ? 30 : 140) });
  assert.equal(Tela.voltas({ ...acomodou, jogo: JOGO })[0].caiu, false);
  const curta = partida({ fora: [[10, 20]], fps: () => 140 });
  assert.deepEqual(Tela.voltas({ ...curta, jogo: JOGO }), [], 'dez segundos antes não bastam para comparar');
  assert.deepEqual(Tela.voltas({ ...caiu, jogo: null }), []);
});

test('49: um Alt+Tab só é suspeita; perder o caminho direto ou repetir é aviso', () => {
  const achado = (p) => Tela.achados({ ...p, jogo: JOGO }).find((a) => a.id === 'alt-tab');
  const uma = achado(partida({ fora: [[100, 120]], fps: (i) => (i < 120 ? 140 : 90) }));
  assert.equal(uma.severity, 'info');
  assert.equal(uma.limits.length, 1);
  const caminho = achado(partida({ fora: [[100, 120]], fps: (i) => (i < 120 ? 140 : 90), composto: (i) => (i < 120 ? 0 : 1) }));
  assert.equal(caminho.severity, 'warn');
  const duas = achado(partida({ fora: [[100, 120], [200, 212]], fps: (i) => [140, 110, 80][Number(i >= 120) + Number(i >= 212)] }));
  assert.equal(duas.severity, 'warn');
  assert.equal(achado(partida({ fora: [[100, 120]], fps: () => 140 })), undefined);
  const engasgou = achado(partida({ fora: [[100, 120]], fps: () => 140, piorMs: (i) => (i < 120 ? 10 : 45) }));
  assert.match(engasgou.evidence.join(' '), /10 ms para 45 ms/);
});

test('43: os dois blocos do Ryzen, pelo Linux e pelo modelo', () => {
  assert.deepEqual(lista('0-2,16-17\n'), [0, 1, 2, 16, 17]);
  for (const nome of ['AMD Ryzen 9 7950X3D 16-Core Processor', 'AMD Ryzen 9 5900X 12-Core Processor', 'AMD Ryzen 9 9955HX3D']) assert.ok(temDoisBlocos(nome), nome);
  for (const nome of ['AMD Ryzen 7 7800X3D 8-Core Processor', 'AMD Ryzen 9 5900HX with Radeon Graphics', 'AMD Ryzen AI 9 HX 370', 'Intel(R) Core(TM) i9-14900K']) assert.ok(!temDoisBlocos(nome), nome);
  const pc = (nome, n) => () => Array.from({ length: n }, () => ({ model: nome }));
  const uso = (n, onde) => Array.from({ length: n }, (_, i) => (onde(i) ? 60 : 0));
  const win = createBlocos({ platform: 'win32', cpus: pc('AMD Ryzen 9 7950X3D 16-Core Processor', 32) });
  assert.deepEqual(win.ler(uso(32, (i) => i < 6)), { espalhado: false, foraDoCache: false });
  assert.deepEqual(win.ler(uso(32, (i) => i >= 16 && i < 22)), { espalhado: false, foraDoCache: true });
  assert.deepEqual(win.ler(uso(32, (i) => i % 16 < 3)), { espalhado: true, foraDoCache: false });
  assert.equal(win.ler(uso(32, () => true)), null, 'não caberia num bloco só: espalhar é o certo');
  assert.equal(win.ler(uso(32, () => false)), null);
  const linux = createBlocos({ platform: 'linux', cpus: pc('AMD Ryzen 9 7900X3D 12-Core Processor', 24),
    readFile: (arquivo) => { const n = Number(/cpu(\d+)/.exec(arquivo)[1]) % 12; const [tamanho, nucleos] = n < 6 ? ['32768K', '0-5,12-17'] : ['98304K', '6-11,18-23']; return arquivo.endsWith('size') ? tamanho : nucleos; } });
  assert.deepEqual(linux.ler(uso(24, (i) => i < 4)), { espalhado: false, foraDoCache: true }, 'no Linux, quem diz onde está o cache é o tamanho');
  const comum = createBlocos({ platform: 'win32', cpus: pc('AMD Ryzen 9 5950X 16-Core Processor', 32) });
  assert.equal(comum.ler(uso(32, (i) => i >= 16 && i < 22)).foraDoCache, null);
  assert.equal(createBlocos({ platform: 'win32', cpus: pc('Intel(R) Core(TM) i7-12700K', 20) }).ler(uso(20, () => true)), null);
});

test('43 a 49: tudo chega ao relatório da sessão, e sem jogo nada é dito', () => {
  const p = partida({ fps: () => 140, extra: () => ({ blocos: { espalhado: true, foraDoCache: true } }) });
  p.probes.forEach((probe) => { probe.camadas = ['rtss', 'gameoverlayui']; });
  const fps = { avgFps: 140, p1LowFps: 60, p01LowFps: 30, stutterCount: 9, tela: { composto: 0.9 }, frameMs: {} };
  const base = { startedAt: 0, endedAt: 300000, ...p, fps, refreshHz: 144 };
  const achou = ids(Session.analyze(base).findings);
  for (const id of ['bloco-sem-cache', 'sobreposicoes', 'tela-composta']) assert.ok(achou.includes(id), id);
  assert.ok(!achou.includes('dois-blocos'), 'o bloco errado já conta a história');
  const semJogo = Session.analyze({ ...base, probes: p.probes.map((x) => ({ ...x, fg: { name: 'chrome', isGame: false } })) });
  for (const id of ['bloco-sem-cache', 'sobreposicoes', 'tela-composta', 'alt-tab']) assert.ok(!ids(semJogo.findings).includes(id), id);
});

test('40: a sonda que pesa olha menos vezes e volta quando alivia; um pico só não muda nada', () => {
  const ritmo = Ritmo.createRitmo();
  assert.equal(ritmo.anotar(1.2), 4);
  for (let i = 0; i < 20; i += 1) ritmo.anotar(0.1);
  assert.equal(ritmo.segundos(), 4);
  for (let i = 0; i < 40; i += 1) ritmo.anotar(1.5);
  assert.equal(ritmo.segundos(), 10);
  for (let i = 0; i < 40; i += 1) ritmo.anotar(0.05);
  assert.equal(ritmo.segundos(), 4);
  assert.equal(ritmo.anotar(Number.NaN), 4);
  assert.ok(Math.max(...Ritmo.PASSOS) * 2000 <= require('../src/cortex/caixapreta.js').CONGELOU_MS, 'duas leituras perdidas ainda não são congelamento');
});

test('40: o coletor e o PowerShell seguem a mesma regra', () => {
  const cs = ler('sensor-host/Ritmo.cs');
  assert.ok(cs.includes(`Teto = ${Ritmo.TETO}, Folga = ${Ritmo.FOLGA}, Peso = ${Ritmo.PESO}`));
  assert.ok(cs.includes(`Passos = [${Ritmo.PASSOS.join(', ')}]`));
  assert.ok(PROBE_SCRIPT.includes(`$passos = @(${Ritmo.PASSOS.join(', ')})`));
  assert.ok(PROBE_SCRIPT.includes(`$media -gt ${Ritmo.TETO}`));
  assert.match(PROBE_SCRIPT, /Start-Sleep -Seconds \$passos\[\$passo\]/);
});

test('40: no Linux, a sonda cara também espaça as leituras', async () => {
  let gasto = 0;
  const sonda = createLinuxProbe({ linux: { foreground: async () => null, processSample: async () => new Map([[5, { pid: 5, name: 'rtss', ticks: 1 }]]) },
    emit: (s) => { lidas.push(s); }, custo: (antes) => (antes ? { user: 9e6, system: 0 } : { user: gasto += 1, system: 0 }) });
  const lidas = [];
  const original = global.setInterval;
  const ritmos = [];
  global.setInterval = (fn, ms) => { ritmos.push(ms); return original(fn, 5); };
  try { sonda.start(); await new Promise((ok) => { setTimeout(ok, 60); }); } finally { global.setInterval = original; sonda.stop(); }
  assert.equal(ritmos[0], 4000);
  assert.ok(ritmos.length > 1 && ritmos.at(-1) > 4000, String(ritmos));
  assert.deepEqual(lidas[0].camadas, ['rtss']);
});

test('39: a BIOS antiga com o TPM da AMD é suspeita; o que o Windows não diz fica como "não sei"', async () => {
  const REG = '\r\nHKEY_LOCAL_MACHINE\\HARDWARE\\DESCRIPTION\\System\\BIOS\r\n    BIOSReleaseDate    REG_SZ    07/14/2021\r\n';
  const TPM = '\r\n-TPM Present: True\r\n-TPM Version: 2.0\r\n-TPM Manufacturer ID: AMD\r\n';
  assert.equal(dataDaBios(REG), '2021-07-14');
  assert.equal(tpmDaAmd(TPM), true);
  assert.equal(tpmDaAmd('-ID do Fabricante do TPM: INTC\r\n'), false);
  assert.equal(tpmDaAmd('Acesso negado'), null);
  const pc = (cpu, reg, tpm) => { const pedidos = []; const f = createFtpm({ cpu: () => cpu, run: async (exe) => { pedidos.push(exe); if (tpm === null && /tpmtool/.test(exe)) throw new Error('ENOENT'); return { stdout: /reg/.test(exe) ? reg : tpm }; } }); return { f, pedidos }; };
  const ruim = pc('AMD Ryzen 7 5800X 8-Core Processor', REG, TPM);
  assert.deepEqual(await ruim.f.ler(), { suspeito: true, bios: '2021-07-14' });
  await ruim.f.ler();
  assert.equal(ruim.pedidos.length, 2, 'pergunta uma vez por abertura');
  assert.equal((await pc('AMD Ryzen 7 5800X 8-Core Processor', REG, null).f.ler()).suspeito, null);
  assert.equal((await pc('AMD Ryzen 7 5800X 8-Core Processor', REG.replace('2021', '2023'), TPM).f.ler()).suspeito, false);
  for (const cpu of ['Intel(R) Core(TM) i7-12700K', 'AMD Ryzen 7 7800X3D 8-Core Processor']) {
    const outro = pc(cpu, REG, TPM);
    assert.equal((await outro.f.ler()).suspeito, false);
    assert.equal(outro.pedidos.length, 0);
  }
});

test('39: o achado avisa do BitLocker, e a marca do TPM ocupa o lugar da pausa sem dono', () => {
  const Deep = require('../src/deep-analysis.js');
  const profile = { kind: 'desktop', cpu: { vendor: 'AMD', family: 'Ryzen 7', model: '5800X' }, board: { bios: { date: '2021-07-14' } } };
  const achado = Deep.buildFindings({ profile, health: { events: {}, ftpm: { suspeito: true, bios: '2021-07-14' } }, now: Date.parse('2026-12-23') }).find((f) => f.id === 'ftpm-engasgo');
  assert.match(achado.action.how, /BitLocker/);
  assert.match(achado.action.how, /1207/);
  const sem = Deep.buildFindings({ profile, health: { events: {}, ftpm: { suspeito: null, bios: null } }, now: Date.parse('2026-12-23') });
  assert.ok(!sem.some((f) => f.id === 'ftpm-engasgo'));
  const marca = (tipo) => ({ tipo, vezes: 1, valor: 120, quem: null, comum: false });
  assert.deepEqual(ids(sinais([marca('pc-parou'), marca('ftpm')])), ['ftpm']);
});
