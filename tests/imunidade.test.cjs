'use strict';
/* Fase 3: Imunidade (NVMe, tela azul, drivers, cache de shader, freio, deriva térmica, emboscadas do Windows Update). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../src/cortex/imunidade.js');
const { parseKernelDump, parseWindows, createImunidade, PAUSE_SCRIPT, UNPAUSE_SCRIPT, WINDOWS_SCRIPT } = require('../electron/imunidade.cjs');
const { joined } = require('./helpers/fontes.cjs');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const DAY = 86400000;

function healthLog({ critical = 0, tempK = 310, spare = 100, thr = 10, used = 5, written = 1000000, poh = 100, unsafe = 2, cycles = 50, media = 0 } = {}) {
  const b = Buffer.alloc(512);
  b[0] = critical; b.writeUInt16LE(tempK, 1); b[3] = spare; b[4] = thr; b[5] = used;
  b.writeBigUInt64LE(BigInt(written), 48); b.writeBigUInt64LE(BigInt(cycles), 112); b.writeBigUInt64LE(BigInt(poh), 128);
  b.writeBigUInt64LE(BigInt(unsafe), 144); b.writeBigUInt64LE(BigInt(media), 160); b.writeUInt16LE(tempK + 3, 200);
  return b;
}

test('NVMe: lê os 512 bytes do registro de saúde e explica', () => {
  const log = I.nvmeLog(healthLog({ used: 23, written: 52000000 }));
  assert.equal(log.used, 23);
  assert.equal(log.tempC, 37);
  assert.deepEqual(log.sensores, [40]);
  assert.equal(log.unitsWritten, 52000000);
  const r = I.nvme(log);
  assert.equal(r.estado, 'ok');
  assert.equal(r.vida, 77);
  assert.equal(r.tbEscritos, 26.6);
  assert.equal(I.nvmeLog(Buffer.alloc(100)), null);
  const ruim = I.nvme(I.nvmeLog(healthLog({ critical: 0x08 | 0x04, used: 101, media: 12 })));
  assert.equal(ruim.estado, 'critico');
  assert.ok(ruim.itens.some((i) => /só de leitura/.test(i.texto)));
  assert.ok(ruim.itens.some((i) => /vida útil/.test(i.texto)));
});

test('NVMe: previsão de desgaste pela tendência (WMI também serve)', () => {
  const now = Date.UTC(2026, 11, 9);
  const hist = [{ at: now - 60 * DAY, used: 40 }, { at: now - 30 * DAY, used: 50 }];
  const r = I.nvme({ fonte: 'wmi', used: 60 }, hist, now);
  assert.equal(r.fonte, 'wmi');
  assert.equal(r.previsao.dias, 120);
  assert.ok(r.itens.some((i) => /chega a 100%/.test(i.texto)));
  assert.equal(I.previsaoDesgaste([{ at: now - DAY, used: 1 }], 2, now), null, 'sem 14 dias, não chuta');
});

test('tela azul: lê o cabeçalho e acha o driver na pilha do despejo pequeno', () => {
  const buf = Buffer.alloc(0x4000);
  buf.write('PAGEDU64', 0, 'latin1');
  buf.writeUInt32LE(0x116, 0x38);
  buf.writeBigUInt64LE(0xffffa001n, 0x40);
  buf.writeUInt32LE(4, 0xf98);
  const T = 0x2000;
  buf.writeUInt32LE(0x3000, T + 0x28); buf.writeUInt32LE(0x40, T + 0x2c);
  buf.writeUInt32LE(0x2100, T + 0x30); buf.writeUInt32LE(2, T + 0x34);
  buf.writeUInt32LE(0x2800, T + 0x38); buf.writeUInt32LE(0x200, T + 0x3c);
  const name = (o, s) => { buf.writeUInt32LE(s.length, o); buf.write(s, o + 4, 'utf16le'); };
  name(0x2800, 'nvlddmkm.sys'); name(0x2840, 'ntoskrnl.exe');
  const entry = (i, nameOff, base, size) => { const e = 0x2100 + i * 0xa0; buf.writeUInt32LE(nameOff, e); buf.writeBigUInt64LE(base, e + 0x38); buf.writeUInt32LE(size, e + 0x48); };
  entry(0, 0x2800, 0xfffff80012340000n, 0x100000);
  entry(1, 0x2840, 0xfffff80000000000n, 0x1000000);
  [0xfffff80012340100n, 0x1234n, 0xfffff80012350000n, 0xfffff80000001000n, 0xfffff80012341000n, 0xfffff80000002000n, 0n, 7n].forEach((v, i) => buf.writeBigUInt64LE(v, 0x3000 + i * 8));
  const d = parseKernelDump(buf);
  assert.equal(d.bits, 64);
  assert.equal(d.bugcheck, 0x116);
  assert.equal(d.tipo, 4);
  assert.deepEqual(d.modulos, [{ nome: 'nvlddmkm.sys', hits: 3 }, { nome: 'ntoskrnl.exe', hits: 2 }]);
  assert.equal(parseKernelDump(Buffer.from('MDMP' + ' '.repeat(5000))), null, 'despejo de programa não é tela azul');
  // Lista de drivers quebrada: fica só o código de parada.
  buf.writeUInt32LE(5000, T + 0x34);
  assert.deepEqual(parseKernelDump(buf).modulos, []);
});

test('autópsia: suspeito em palavras, padrão repetido e WHEA aponta hardware', () => {
  const t = Date.UTC(2026, 11, 1);
  const r = I.autopsia([
    { at: t, bugcheck: 0x116, modulos: [{ nome: 'ntoskrnl.exe', hits: 9 }, { nome: 'nvlddmkm.sys', hits: 3 }] },
    { at: t - 5 * DAY, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 2 }] }
  ], { whea: [], tdr: [] });
  assert.equal(r.casos[0].suspeito, 'nvlddmkm.sys', 'o kernel não é suspeito');
  assert.equal(r.casos[0].nome, 'VIDEO_TDR_FAILURE');
  assert.equal(r.casos[0].dono, 'driver de vídeo da NVIDIA');
  assert.equal(r.padrao, 'nvlddmkm.sys');
  const hw = I.autopsia([{ at: t, bugcheck: 0xd1, modulos: [] }], { whea: [{ at: t - 3 * 60000, id: 19 }] });
  assert.equal(hw.casos[0].area, 'hardware');
  assert.equal(hw.estado, 'critico');
  const tdr = I.autopsia([{ at: t, bugcheck: 0x117 }], { tdr: [{ at: t - 60000, driver: 'amdkmdag' }] });
  assert.equal(tdr.casos[0].suspeito, 'amdkmdag');
  assert.equal(I.autopsia([], {}).estado, 'ok');
});

test('drivers: vulnerável conhecido, assinatura, HVCI e, no Linux, as letras do tainted', () => {
  const w = I.drivers({ platform: 'win32', drivers: [{ nome: 'WinRing0x64.sys', status: 'Valid' }, { nome: 'foo.sys', status: 'NotSigned' }, { nome: 'ok.sys', status: 'Valid' }],
    hvci: { configured: true, running: false }, blocklist: false });
  assert.equal(w.estado, 'critico');
  assert.deepEqual(w.vulneraveis, ['WinRing0x64.sys']);
  assert.deepEqual(w.semAssinatura, ['foo.sys']);
  assert.ok(w.itens.some((i) => /HVCI\) está ligada na política, mas não está rodando/.test(i.texto)));
  const limpo = I.drivers({ platform: 'win32', drivers: [{ nome: 'a.sys', status: 'Valid' }], hvci: { configured: true, running: true }, blocklist: true });
  assert.equal(limpo.estado, 'ok');
  assert.deepEqual(I.taintLetras(1 + 4096 + 8192).map((l) => l.letra), ['P', 'O', 'E']);
  const lx = I.drivers({ platform: 'linux', tainted: { valor: 16, modulos: [] } });
  assert.equal(lx.estado, 'critico');
  assert.ok(lx.itens[0].texto.includes('MCE'));
  assert.equal(I.drivers({ platform: 'linux', tainted: { valor: 0 } }).estado, 'ok');
});

test('oráculo do cache de shader: carência de 5 aberturas e nada de limpar com jogo aberto', () => {
  const caches = [{ id: 'nv-dx', nome: 'NVIDIA DXCache', bytes: 2e9, arquivos: 100 }];
  const novo = I.shader(caches, { driverMudouEm: Date.now() - DAY, aberturasDesde: 2 });
  assert.equal(novo.carencia, true);
  assert.equal(novo.faltam, 3);
  assert.equal(novo.podeLimpar, false);
  assert.equal(novo.caches[0].estado, 'carencia');
  const depois = I.shader(caches, { driverMudouEm: Date.now() - 9 * DAY, aberturasDesde: 6 });
  assert.equal(depois.podeLimpar, true);
  assert.equal(I.shader(caches, { driverMudouEm: Date.now() - 9 * DAY, aberturasDesde: 6, jogoAberto: true }).podeLimpar, false);
  assert.equal(I.shader(caches, { discoLivreGB: 4 }).estado, 'atencao');
  assert.equal(I.shader(caches, {}).podeLimpar, false, 'sem saber das aberturas, não libera');
});

test('desembaralhador de throttling: calor x energia x firmware', () => {
  const m = (o) => Array.from({ length: 5 }, () => ({ cpu: 90, cpuClockRatio: 0.7, ...o }));
  assert.equal(I.freio(m({ cpuTemp: 95 })).cpu.causa, 'calor');
  assert.equal(I.freio(m({ cpuTemp: 68 })).cpu.causa, 'energia');
  assert.equal(I.freio(m({ cpuTemp: 70 }), { firmware37: 4 }).cpu.causa, 'firmware');
  const g = I.freio(Array.from({ length: 5 }, () => ({ gpu: 99, gpuClockRatio: 0.7, gpuLimits: { power: true, thermal: false } })));
  assert.equal(g.gpu.causa, 'energia');
  assert.match(g.itens[0].texto, /LIMITE DE ENERGIA/);
  assert.equal(I.freio([]).estado, 'ok');
});

test('deriva térmica: mesma carga, mais calor ao longo das semanas', () => {
  const linhas = (base) => Array.from({ length: 40 }, (_, i) => ({ cpu: 40 + i, cpuTemp: base + (40 + i) * 0.3 }));
  const c = I.calorDia(linhas(50));
  assert.equal(c.cpu80, 74);
  const dias = Array.from({ length: 30 }, (_, i) => ({ dia: new Date(Date.UTC(2026, 9, 1) + i * DAY).toISOString().slice(0, 10), cpu80: 70 + i * 0.25 }));
  const d = I.deriva(dias);
  assert.ok(d.cpu.total >= 7);
  assert.equal(d.estado, 'atencao');
  assert.equal(I.deriva(dias.slice(0, 5)).cpu, null, 'pouca história não vira alarme');
});

test('emboscadas: tarefa do Windows Update nas próximas 2 h numa hora de jogo', () => {
  const agora = new Date(2026, 11, 9, 20, 0).getTime();
  const habito = Array(168).fill(10);
  const hora = new Date(agora + 30 * 60000);
  habito[hora.getDay() * 24 + hora.getHours()] = 80;
  const r = I.emboscadas({ tarefas: [{ nome: 'Schedule Scan', proxima: agora + 30 * 60000 }], servicing: { reinicioPendente: true } }, habito, agora);
  assert.equal(r.aviso.tipo, 'em-breve');
  assert.match(r.aviso.texto, /30 minutos, num horário em que você costuma jogar/);
  assert.ok(r.itens.some((i) => /reinício/.test(i.texto)));
  const fora = Array(168).fill(5);
  assert.equal(I.emboscadas({ tarefas: [{ nome: 'x', proxima: agora + 30 * 60000 }] }, fora, agora).aviso, null, 'fora da hora de jogo, não incomoda');
  assert.equal(I.emboscadas({ tarefas: [{ nome: 'x', proxima: agora + 30 * 60000 }], pausadoAte: agora + 3600000 }, habito, agora).aviso, null);
  assert.equal(I.emboscadas({ servicing: { trabalhando: true } }, null, agora).aviso.tipo, 'agora');
});

test('avisos para o portão: só atenção e urgente', () => {
  const av = I.avisos({ nvme: [{ id: 'a', estado: 'critico', itens: [{ nivel: 'critico', texto: 'x' }] }], drivers: { estado: 'ok', itens: [] }, emboscadas: { aviso: { texto: 'y' } } });
  assert.deepEqual(av.map((a) => [a.id, a.tipo]), [['imunidade:nvme:a', 'critico'], ['imunidade:emboscada', 'manutencao']]);
});

test('coleta: saneamento (só nome de arquivo sai), histórico de desgaste e carência do driver', async () => {
  const p = parseWindows({ admin: true, nvme: { n: 1, model: 'X', serial: ' S1 ', hex: 'zz', wmi: { wear: 4 } }, drivers: [{ n: 'C:\\Windows\\System32\\drivers\\a.sys', s: 'Valid' }, { n: '<bad>', s: 'x' }],
    whea: [{ t: 5, id: 19 }], blocklist: 1, certPadding: '1', pause: '2026-12-09T10:00:00Z', tasks: [{ n: 'T', next: 9 }] });
  assert.equal(p.nvme[0].hex, null);
  assert.equal(p.drivers.length, 1);
  assert.equal(p.drivers[0].nome, 'a.sys');
  assert.equal(p.blocklist, true);
  assert.equal(p.certPadding, true);
  assert.equal(p.pausadoAte, Date.parse('2026-12-09T10:00:00Z'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imu-'));
  let t = Date.UTC(2026, 11, 1);
  let ver = '1.0';
  const hex = healthLog({ used: 10 }).toString('hex');
  const run = async (script) => (script === WINDOWS_SCRIPT ? { admin: true, nvme: [{ n: 0, model: 'SSD', serial: 'ABC', hex }], gpus: [{ name: 'GPU', ver }], drivers: [] } : null);
  const make = () => createImunidade({ platform: 'win32', userData: dir, run, now: () => t, readDir: async () => { throw new Error('x'); }, gameSessionsSince: () => 3 });
  let imu = make();
  let r = await imu.scan();
  assert.equal(r.nvme[0].log.used, 10);
  assert.equal(r.driverMudouEm, null, 'a primeira versão vista não começa carência');
  assert.ok(!JSON.stringify(r).includes('ABC'), 'o número de série não sai');
  t += 2 * DAY; ver = '2.0';
  imu = make();
  r = await imu.scan();
  assert.equal(r.driverMudouEm, t);
  assert.equal(r.aberturasDesde, 3);
  assert.equal(r.nvme[0].historico.length, 1, 'um ponto por dia, guardado entre aberturas');
  assert.deepEqual(await imu.limparShader('d3d', { pode: false }), { ok: false, reason: 'O oráculo do cache de shader não libera a limpeza agora.' });
  assert.equal((await imu.limparShader('../etc', { pode: true })).ok, false);
});

test('ações do Windows Update: adiar guarda o antes; desfazer devolve', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imu-'));
  const calls = [];
  const run = async (script, env) => {
    calls.push({ script, env });
    if (script === PAUSE_SCRIPT) return { ok: true, before: { PauseUpdatesExpiryTime: '2026-12-01T00:00:00Z', Evil: 'x' }, until: '2026-12-09T12:00:00Z' };
    if (script === UNPAUSE_SCRIPT) return { ok: true };
    return null;
  };
  const imu = createImunidade({ platform: 'win32', userData: dir, run, now: () => Date.UTC(2026, 11, 9, 10) });
  const a = await imu.adiar(99);
  assert.equal(a.ok, true);
  assert.equal(calls[0].env.NEXO_HOURS, '8', 'no máximo 8 horas');
  assert.deepEqual(imu._state().pausa.antes, { PauseUpdatesExpiryTime: '2026-12-01T00:00:00Z' });
  assert.equal((await imu.desfazer()).ok, true);
  assert.equal(JSON.parse(calls[1].env.NEXO_BEFORE).PauseUpdatesExpiryTime, '2026-12-01T00:00:00Z');
  assert.equal(imu._state().pausa, null);
  assert.doesNotMatch(PAUSE_SCRIPT + UNPAUSE_SCRIPT, /Stop-Service|Set-Service|NoAutoUpdate|Disable/i, 'nunca desliga o Windows Update');
});

test('costura: IPC, ponte, sala Saúde, portão do Cortex e scripts', () => {
  const main = joined('main.cjs');
  for (const ch of ['imunidade:scan', 'imunidade:adiar', 'imunidade:desfazer', 'imunidade:limpar-shader']) assert.match(main, new RegExp(`registerIpcHandler\\('${ch}'`));
  assert.match(main, /Imunidade\.shader\(data\.shaders/, 'o oráculo roda de novo no processo principal');
  const preload = read('preload.cjs');
  assert.match(preload, /imunidadeScan: \(options\) => call\('imunidade:scan'/);
  const html = read('index.html');
  assert.match(html, /id="cx-imunidade"/);
  assert.ok(html.indexOf('src/cortex/imunidade.js') < html.indexOf('src/view-imunidade.js'));
  assert.match(joined('src/view-cortex.js'), /NexoImunidadeView\?\.avisos/);
  assert.match(read('src/store.js'), /calorDias\(\)/);
  assert.match(read('dev/mock-bridge.js'), /imunidadeScan: async/);
  assert.doesNotMatch(read('src/view-imunidade.js'), /PathName|\\\\Windows\\\\/, 'caminhos não chegam na tela');
});
