/* v0.11.18, item 60: a cópia rápida de antes de mudar (electron/snapshots/). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Registro = require('../electron/snapshots/registro.cjs');
const { createCopias } = require('../electron/snapshots/copias.cjs');
const { createSystemScan, TWEAKS } = require('../electron/system-scan.cjs');
const { createOptimizerSystem } = require('../electron/optimizer-system.cjs');

const SAIDA = '\r\nHKEY_CURRENT_USER\\Software\\X\r\n    Nome Com Espaço    REG_SZ    a  b\r\n    Numero    REG_DWORD    0x80000002\r\n    Bytes    REG_BINARY    0300AB\r\n    Caminho    REG_EXPAND_SZ    %TEMP%\r\n    Vazio    REG_SZ    \r\n    Lista    REG_MULTI_SZ    a\\0b\r\n\r\nHKEY_CURRENT_USER\\Software\\X\\Filha\r\n';
const lerTexto = async (arquivo) => (await fs.readFile(arquivo)).toString('utf16le');

async function pasta(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-copias-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('lerReg: tipos, nome com espaço, ausente e tipo que não dá para devolver', () => {
  assert.deepEqual(Registro.lerReg(SAIDA, 'nome com espaço'), { type: 'sz', value: 'a  b' });
  assert.deepEqual(Registro.lerReg(SAIDA, 'Numero'), { type: 'dword', value: 0x80000002 });
  assert.deepEqual(Registro.lerReg(SAIDA, 'Bytes'), { type: 'bin', value: '0300AB' });
  assert.deepEqual(Registro.lerReg(SAIDA, 'Caminho'), { type: 'expand', value: '%TEMP%' });
  assert.deepEqual(Registro.lerReg(SAIDA, 'Vazio'), { type: 'sz', value: '' });
  assert.equal(Registro.lerReg(SAIDA, 'Nada'), null);
  assert.equal(Registro.lerReg(SAIDA, 'Lista'), undefined);
});

test('texto: o .reg devolve cada tipo, apaga só o que não existia e se recusa a adivinhar', () => {
  const base = { hive: 'HKCU', key: 'Software\\X' };
  const reg = Registro.texto([
    { ...base, name: 'A', type: 'dword', value: 0x80000002 }, { ...base, name: 'B', type: 'sz', value: 'C:\\j "x"' },
    { ...base, name: 'C', type: 'bin', value: '0300AB' }, { ...base, name: 'D', type: 'expand', value: '%A' },
    { ...base, name: 'E', type: 'dword', value: null }, { ...base, name: 'A', type: 'dword', value: 9 },
    { hive: 'HKLM', key: 'SYSTEM\\Y', name: 'F', type: 'dword', value: 1 }
  ]);
  assert.equal(reg, ['Windows Registry Editor Version 5.00', '', '[HKEY_CURRENT_USER\\Software\\X]', '"A"=dword:80000002', '"B"="C:\\\\j \\"x\\""',
    '"C"=hex:03,00,ab', '"D"=hex(2):25,00,41,00,00,00', '"E"=-', '', '[HKEY_LOCAL_MACHINE\\SYSTEM\\Y]', '"F"=dword:00000001', '', ''].join('\r\n'));
  assert.throws(() => Registro.texto([{ ...base, name: 'A', type: 'dword', value: undefined }]), /sem leitura/);
  assert.throws(() => Registro.texto([{ ...base, name: 'A', type: 'sz', value: 'x\r\n[HKEY_LOCAL_MACHINE\\Z]' }]), /quebra de linha/);
});

test('guardar: lê uma vez por chave, escreve a pasta inteira e lista', async (t) => {
  const dir = await pasta(t);
  const pedidos = [];
  const run = async (file, args) => {
    pedidos.push([file, ...args].join(' '));
    if (args[0] === '/getactivescheme') return { code: 0, stdout: 'GUID: 381B4222-f694-41f0-9685-ff5bb260df2e  (Equilibrado)' };
    if (args[0] === '/export') { await fs.writeFile(args[1], 'pow'); return { code: 0, stdout: '' }; }
    return args[1] === 'HKCU\\Software\\X' ? { code: 0, stdout: SAIDA } : { code: 1, stdout: '' };
  };
  const copias = createCopias({ fs, path, dir, run, textos: ({ reg, pow }) => `reg ${reg} pow ${pow}` });
  const feita = await copias.guardar({ origem: 'raio-x', plano: true, valores: [
    { hive: 'HKCU', key: 'Software\\X', name: 'Numero', type: 'dword' }, { hive: 'HKCU', key: 'Software\\X', name: 'Nada', type: 'dword' },
    { hive: 'HKLM', key: 'SYSTEM\\Y', name: 'F', type: 'dword' }
  ] });
  assert.equal(pedidos.filter((p) => p.startsWith('reg ')).length, 2);
  assert.deepEqual([...feita.arquivos].sort(), ['LEIA-ME.txt', 'antes.reg', 'copia.json', 'plano.pow']);
  const reg = await lerTexto(path.join(dir, feita.id, 'antes.reg'));
  assert.equal(reg.charCodeAt(0), 0xfeff);
  assert.match(reg, /"Numero"=dword:80000002\r\n"Nada"=-/);
  assert.match(reg, /\[HKEY_LOCAL_MACHINE\\SYSTEM\\Y\]\r\n"F"=-/);
  assert.match(await fs.readFile(path.join(dir, feita.id, 'LEIA-ME.txt'), 'utf8'), /reg true pow true/);
  assert.deepEqual((await copias.listar()).map(({ origem, itens }) => ({ origem, itens })), [{ origem: 'raio-x', itens: 3 }]);
  assert.equal(await copias.guardar({ origem: 'nada' }), null);
});

test('guardar: leitura travada respeita o prazo; usa a última leitura e nunca inventa "não existia"', async (t) => {
  const dir = await pasta(t);
  const avisos = [];
  const copias = createCopias({ fs, path, dir, run: () => new Promise(() => {}), registrar: (x) => avisos.push(x), prazoMs: 60 });
  const inicio = Date.now();
  const feita = await copias.guardar({ origem: 'raio-x', plano: true, valores: [
    { hive: 'HKCU', key: 'Software\\X', name: 'Visto', type: 'dword', visto: 7 }, { hive: 'HKCU', key: 'Software\\X', name: 'Nunca', type: 'dword' }
  ] });
  assert.ok(Date.now() - inicio < 2000);
  const reg = await lerTexto(path.join(dir, feita.id, 'antes.reg'));
  assert.match(reg, /"Visto"=dword:00000007/);
  assert.doesNotMatch(reg, /Nunca/);
  const json = JSON.parse(await fs.readFile(path.join(dir, feita.id, 'copia.json'), 'utf8'));
  assert.deepEqual(json.naoLidos, [{ hive: 'HKCU', key: 'Software\\X', name: 'Nunca' }]);
  assert.deepEqual(json.plano, { guid: null, arquivo: false });
  assert.match(avisos[0], /1 de 2 valores/);
});

test('guardar: reg.exe que não rodou não vira "a chave não existe"', async (t) => {
  const dir = await pasta(t);
  const copias = createCopias({ fs, path, dir, run: async () => ({ code: 1, stdout: '', rodou: false }) });
  const feita = await copias.guardar({ origem: 'rede', valores: Registro.daRede('desligar-proxy') });
  assert.ok(!feita.arquivos.includes('antes.reg'));
});

test('guardar: pasta que não abre só avisa, e as cópias velhas saem', async (t) => {
  const dir = await pasta(t);
  const avisos = [];
  const ruim = createCopias({ fs: { ...fs, mkdir: async () => { throw new Error('disco cheio'); } }, path, dir, run: async () => ({ code: 1 }), registrar: (x) => avisos.push(x) });
  assert.equal(await ruim.guardar({ origem: 'rede', outros: [{ tipo: 'dns' }] }), null);
  assert.match(avisos[0], /disco cheio/);
  let agora = Date.UTC(2026, 11, 21);
  const copias = createCopias({ fs, path, dir, run: async () => ({ code: 1 }), now: () => agora, manter: 2 });
  await fs.mkdir(path.join(dir, 'minha-pasta'));
  for (let i = 0; i < 4; i += 1) { agora += 1000; await copias.guardar({ origem: 'rede', outros: [{ tipo: 'dns' }] }); } // eslint-disable-line no-await-in-loop -- em ordem
  for (let i = 0; i < 50 && (await fs.readdir(dir)).length > 3; i += 1) await new Promise((r) => { setTimeout(r, 10); }); // eslint-disable-line no-await-in-loop -- espera a poda
  assert.deepEqual((await fs.readdir(dir)).sort(), ['20261221-000003-000-rede', '20261221-000004-000-rede', 'minha-pasta']);
});

const DO_USUARIO = TWEAKS.find((tweak) => tweak.entries.every((e) => e.hive === 'HKCU'));

test('Raio-X: a cópia vem antes da primeira escrita; no lote do otimizador, quem copia é ele', async () => {
  const ordem = [];
  const scan = createSystemScan({ platform: 'win32', runPowerShell: async () => ({ code: 0, stdout: '{}' }), elevate: async () => ({}),
    run: async (file, args) => { ordem.push(`${file} ${args[0]}`); return { code: 0, stdout: '' }; }, copiar: async (pedido) => { ordem.push('copia'); ordem.pedido = pedido; } });
  await scan.scan();
  ordem.length = 0;
  const change = { id: DO_USUARIO.id, values: DO_USUARIO.options[0].values };
  await scan.apply([change]);
  assert.equal(ordem[0], 'copia');
  assert.ok(ordem[1].startsWith('reg '));
  assert.equal(ordem.pedido.origem, 'raio-x');
  assert.deepEqual(ordem.pedido.valores.map((v) => [v.name, v.value, v.visto]), DO_USUARIO.entries.map((e) => [e.name, undefined, null]));
  ordem.length = 0;
  await scan.apply([change], { deferElevation: true });
  assert.ok(!ordem.includes('copia'));
});

test('otimizador: registros viram valores do registro, do plano e "outros"; ao desfazer, lê de novo', () => {
  const Actions = require('../electron/optimizer-actions.cjs');
  const registros = [
    { kind: 'scan', target: { id: DO_USUARIO.id }, before: DO_USUARIO.entries.map(() => null) },
    { kind: 'startup', target: { source: Object.keys(Actions.STARTUP_SOURCES).find((s) => s !== 'packaged'), name: 'App' }, before: null },
    { kind: 'gpu-pref', target: { exe: 'C:\\j\\jogo.exe' }, before: 'GpuPreference=1;' },
    { kind: 'priority', target: { exe: 'jogo.exe' }, before: null },
    { kind: 'nic', target: { guid: 'g', keyword: '*EEE' }, before: '1' }
  ];
  const { valores, outros } = Registro.deRegistros(registros);
  assert.ok(valores.some((v) => v.name === 'C:\\j\\jogo.exe' && v.value === 'GpuPreference=1;'));
  assert.ok(valores.some((v) => v.hive === 'HKLM' && v.key.endsWith('jogo.exe\\PerfOptions') && v.value === null));
  assert.deepEqual(outros, [{ tipo: 'nic', alvo: { guid: 'g', keyword: '*EEE' }, antes: '1' }]);
  Registro.texto(valores);
  assert.ok(Registro.deRegistros(registros, { reler: true }).valores.every((v) => v.value === undefined && v.visto !== undefined));
});

test('otimizador: copia o lote antes de mexer', async () => {
  const ordem = [];
  const otimizador = createOptimizerSystem({ platform: 'win32', fs, path, runPowerShell: async () => ({ code: 0, stdout: '{}' }), run: async () => ({ code: 0, stdout: '' }),
    elevate: async () => ({ result: { ok: true, done: [], failed: [] } }), systemScan: { scan: async () => null, apply: async () => ({}) }, storeFile: '/nada',
    powerPlans: async () => [{ guid: '381b4222-f694-41f0-9685-ff5bb260df2e' }], setPowerPlan: async () => { ordem.push('mudou'); }, copiar: async (p) => { ordem.push(`copia ${p.origem} ${p.plano}`); } });
  await otimizador.execute([{ kind: 'power-plan', guid: '381b4222-f694-41f0-9685-ff5bb260df2e' }]);
  assert.deepEqual(ordem, ['copia otimizador true', 'mudou']);
});

test('quem muda o sistema fora do Raio-X também copia antes', async () => {
  const ler = (arquivo) => fs.readFile(path.join(__dirname, '..', arquivo), 'utf8');
  const energia = await ler('electron/ipc/manutencao.cjs');
  assert.ok(energia.indexOf("origem: 'energia'") > 0 && energia.indexOf("origem: 'energia'") < energia.indexOf("'/setactive', target.guid"));
  const rede = await ler('electron/ipc/reinicio.cjs');
  assert.ok(rede.indexOf('valores: daRede(id)') < rede.indexOf("elevate('net-ipv6'"));
  const dns = await ler('electron/ipc/dns.cjs');
  const copias = [...dns.matchAll(/await guardar\(/g)].map((m) => m.index);
  assert.equal(copias.length, 2); // a reserva e a troca pedida pela pessoa
  assert.ok(copias[0] < dns.indexOf('servers: servidores(), doh: true') && copias[1] < dns.indexOf("elevate('net-dns', { ifIndex: before.ifIndex"));
});
