/* v0.11.21, item 16: como a placa chama o processador. As contas do app, o lote pelo serviço, a volta byte a byte e quem confirma. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const Irq = require('../electron/windows/irq-msix.cjs');
const Actions = require('../electron/optimizer-actions.cjs');
const { comBroker } = require('../electron/broker/broker-client.cjs');
const { createOptimizerSystem } = require('../electron/optimizer-system.cjs');
const Journal = require('../src/journal.js');

const PLACA = 'PCI\\VEN_10DE&DEV_2684&SUBSYS_16F110DE&REV_A1\\4&2283F625&0&0019';
const REDE = 'PCI\\VEN_10EC&DEV_8168\\1';
const aparelho = (mais) => ({ id: PLACA, nome: 'RTX 4070', tipo: 'video', aceitaMensagem: true, porMensagem: false, politica: null, nucleos: null, ...mais });
const doColetor = (aparelhos, nucleos = 'FCFF000000000000') => Irq.doColetor(JSON.stringify({ aparelhos, nucleos }));

test('o que o coletor leu: só placa de vídeo, rede e som, com nome limpo', () => {
  const { aparelhos, nucleos } = doColetor([aparelho({ nome: ' RTX\n4070 ' }), aparelho({ tipo: 'disco' }), aparelho({ id: 'USB\\VID_1&PID_2\\3' }), aparelho({ tipo: 'som', porMensagem: null })], 'FF');
  assert.deepEqual(aparelhos.map((a) => [a.nome, a.tipo, a.porMensagem]), [['RTX 4070', 'video', false], ['RTX 4070', 'som', null]]);
  assert.equal(nucleos, null, 'uma máscara que não tem 8 bytes não vale');
  assert.deepEqual(Irq.doColetor('quebrado'), { aparelhos: [], nucleos: null });
});

test('só oferece quando a placa sabe usar mensagem e não está usando; núcleos já escolhidos ficam', () => {
  const tem = (mais, nucleos) => Irq.sugestoes(doColetor([aparelho(mais)], nucleos)).map((s) => s.what);
  assert.deepEqual(tem({}), ['msi', 'nucleos']);
  assert.deepEqual(tem({ porMensagem: true }), ['nucleos']);
  assert.deepEqual(tem({ porMensagem: null }), ['nucleos'], 'o Windows não disse: não se mexe');
  assert.deepEqual(tem({ aceitaMensagem: false }), ['nucleos']);
  assert.deepEqual(tem({ tipo: 'rede' }), ['msi']);
  assert.deepEqual(tem({ politica: 4 }), ['msi']);
  assert.deepEqual(tem({ nucleos: 'FF0F' }), ['msi']);
  assert.deepEqual(tem({}, null), ['msi'], 'processador sem núcleo para separar');
  assert.deepEqual(tem({ nome: '' }), []);
});

test('a mudança: aparelho e parte da lista, e a volta só com os valores conhecidos', () => {
  const base = { id: 'c1', kind: 'irq', device: PLACA, what: 'msi' };
  const back = { keys: 1, values: { MSISupported: { type: 4, hex: '00000000' } } };
  assert.deepEqual(Actions.validateChange(base), { ...base, revert: false });
  assert.deepEqual(Actions.validateChange({ ...base, revert: true, back }), { ...base, back, revert: true });
  assert.equal(Actions.validateChange({ ...base, back }).back, undefined, 'só a volta leva valores');
  assert.ok(Actions.needsElevation(base));
  for (const ruim of [{ device: 'USB\\VID_046D&PID_C08B\\1' }, { device: `${PLACA}\\Device Parameters` }, { device: `${PLACA}\n` }, { what: 'prioridade' }, { what: 'toString' }]) assert.throws(() => Actions.validateChange({ ...base, ...ruim }));
  const voltas = [undefined, true, { keys: 3, values: back.values }, { keys: 1, values: {} }, { keys: 1, values: { DevicePriority: null } }, { keys: 1, values: { MSISupported: null, DevicePriority: null } },
    { keys: 1, values: { MSISupported: { type: 4, hex: '0' } } }, { keys: 1, values: { MSISupported: { type: 12, hex: '00' } } }];
  for (const volta of voltas) assert.throws(() => Actions.validateChange({ ...base, revert: true, back: volta }), /irq-volta/);
});

/** Um serviço de mentira com o Registro dentro: guarda, por aparelho e parte, os valores com tipo e bytes. */
function servico({ registro = {}, verbos = ['optimizer-set', 'restore-point', 'irq-guard'], ponto = { ok: true, created: true, note: '' }, recusa = false, estado = { boots: 0, waiting: [], returned: [] } } = {}) {
  const pedidos = [];
  const chave = (c) => `${c.device}|${c.what}`;
  const nada = (what) => ({ keys: 0, values: Object.fromEntries(Irq.NOMES[what].map((nome) => [nome, null])) });
  const broker = {
    status: async () => ({ ligado: verbos.length > 0, verbos }),
    pedir: async (verb, args) => {
      pedidos.push([verb, args]);
      if (verb === 'restore-point') return ponto;
      if (verb === 'irq-guard') return { ok: true, ...structuredClone(estado) };
      if (recusa) throw Object.assign(new Error('não'), { enviado: true, recusado: true });
      const backups = {};
      for (const c of args.changes) {
        if (!c.back) backups[c.id] = structuredClone(registro[chave(c)] || nada(c.what));
        registro[chave(c)] = c.back || { keys: 2, values: { MSISupported: { type: 4, hex: '01000000' } } };
      }
      return { ok: true, done: args.changes.map((c) => c.id), failed: [], ...(Object.keys(backups).length ? { backups } : {}) };
    }
  };
  return { broker, pedidos, registro };
}
function otimizador(t, broker) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-irq-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }));
  const janelas = [];
  const elevate = comBroker({ broker, elevate: async (task, args) => { janelas.push(args); return { declined: false, code: 0, result: { ok: true, failed: [], done: args.changes.map((c) => c.id), restore: { ok: true, created: true } } }; } });
  const sistema = createOptimizerSystem({ platform: 'win32', fs: fs.promises, path, runPowerShell: async () => ({ code: 0, stdout: '{}' }), run: async () => ({ code: 0, stdout: '' }), elevate,
    systemScan: { scan: async () => null, apply: async () => ({}) }, storeFile: path.join(pasta, 'otimizacoes.json') });
  return { janelas, sistema };
}
const MUDANCA = { kind: 'irq', device: PLACA, what: 'msi' };

test('ida e volta: o serviço devolve o valor de antes byte a byte, pelo registro e pela linha do Diário', async (t) => {
  for (const antes of [{ keys: 2, values: { MSISupported: { type: 4, hex: '00000000' } } }, { keys: 1, values: { MSISupported: null } }, { keys: 2, values: { MSISupported: { type: 3, hex: 'DEAD01' } } }]) {
    const nexo = servico({ registro: { [`${PLACA}|msi`]: structuredClone(antes) } });
    const { sistema, janelas } = otimizador(t, nexo.broker);
    const { records } = await sistema.execute([MUDANCA], { restorePoint: true });
    assert.deepEqual([records.length, records[0].ok, records[0].before], [1, true, antes]);
    assert.notDeepEqual(nexo.registro[`${PLACA}|msi`], antes);
    const run = { id: 'opt-1', at: 1, records: records.map((r) => ({ ...r, title: 'RTX 4070 por mensagem', risk: 'moderado', reboot: 'reiniciar' })) };
    await sistema.saveRun(run);

    let guardado = null;
    const diario = Journal.create({ get: () => guardado, set: (v) => { guardado = JSON.parse(JSON.stringify(v)); } });
    diario.recordPlacas(run.id, run.records.map((r) => ({ ...r, antes: Irq.noDiario(r.target.what, r.before) })), 'teste');
    const [linha] = diario.list();
    const valor = antes.values.MSISupported;
    assert.deepEqual([linha.previousRawValue, linha.previousRegType], valor ? [{ enc: 'hex', data: valor.hex.toLowerCase() }, valor.type === 4 ? 'REG_DWORD' : 'REG_BINARY'] : [null, 'AUSENTE']);
    assert.equal(diario.canRevert(linha).ok, true);

    await sistema.revertRun(linha.before.runId, [linha.before.recordId]);
    assert.deepEqual(nexo.registro[`${PLACA}|msi`], antes);
    assert.equal((await sistema.loadStore()).runs[0].records[0].undone, true);
    assert.equal(diario.placasVoltaram('outra', null, 'x'), 0);
    assert.equal(diario.placasVoltaram(run.id, [linha.before.recordId], 'voltou'), 1);
    assert.deepEqual([diario.list()[0].status, diario.placasVoltaram(run.id, null, 'x')], ['reverted', 0]);
    assert.equal(janelas.length, 0);
  }
});

test('sem o serviço, sem ponto de restauração ou recusada, a placa não muda e nunca vai para a permissão do Windows', async (t) => {
  const PRIORIDADE = { id: 'c9', kind: 'priority', exe: 'jogo.exe', value: 3 };
  const casos = { 'sem serviço': { verbos: [] }, 'serviço antigo': { verbos: ['registry-set'] }, 'sem ponto': { ponto: { ok: false, created: false, note: 'desligado' } }, recusada: { recusa: true } };
  for (const [nome, opcoes] of Object.entries(casos)) {
    const nexo = servico(opcoes);
    const { sistema, janelas } = otimizador(t, nexo.broker);
    const { records } = await sistema.execute([MUDANCA], { restorePoint: true });
    assert.deepEqual([records[0].ok, records[0].before, janelas.length], [false, null, 0], nome);
    assert.deepEqual(nexo.registro, {}, nome);
    assert.match(records[0].error, /serviço/i, nome);
  }
  const nexo = servico({ verbos: [] });
  const janelas = [];
  const elevar = comBroker({ broker: nexo.broker, elevate: async (_task, args) => { janelas.push(args.changes); return { declined: false, code: 0, result: { ok: true, done: ['c9'], failed: [] } }; } });
  const { result } = await elevar('optimizer-batch', { changes: [PRIORIDADE, { id: 'c1', ...MUDANCA }], registry: [] });
  assert.deepEqual([janelas.map((l) => l.map((c) => c.id)), result.done, result.failed], [[['c9']], ['c9'], ['c1']], 'o resto do lote segue sozinho');
});

/** electron/ipc/interrupcoes.cjs num Windows de mentira: `ocioso` diz há quantos segundos ninguém mexe, e o minuto passa na hora. */
function abrir(t, { estado, runs = [], ocioso = () => 5, verbos, leitura = { code: 0, stdout: '' } }) {
  const nexo = servico({ estado, verbos });
  const salvos = [];
  const voltas = [];
  const nx = {
    broker: nexo.broker, crumb() {}, coletor: 'x.exe', runCode: async () => leitura, adiados: { voltouSozinho: (run, records) => voltas.push([run, records.map((r) => r.id)]) },
    optimizerSystem: { loadStore: async () => ({ runs }), saveRun: async (run) => salvos.push(run.id) }
  };
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  const original = Module._load;
  let olhadas = 0;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? { app: { whenReady: () => new Promise(() => {}) }, powerMonitor: { getSystemIdleTime: () => ocioso(olhadas += 1) } } : original(pedido, ...resto));
  try {
    delete require.cache[require.resolve('../electron/ipc/interrupcoes.cjs')];
    require('../electron/ipc/interrupcoes.cjs')(nx);
  } finally { Module._load = original; Object.defineProperty(process, 'platform', plataforma); }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const minutos = async (n) => { for (let i = 0; i < n; i += 1) { t.mock.timers.tick(60000); await new Promise(setImmediate); } }; // eslint-disable-line no-await-in-loop
  return { minutos, nx, salvos, voltas, acoes: () => nexo.pedidos.filter(([verb]) => verb === 'irq-guard').map(([, { action }]) => action) };
}
const ESPERA = { device: PLACA, what: 'msi' };
const registro = (mais) => ({ id: 'r1', kind: 'irq', ok: true, target: { device: PLACA.toLowerCase(), what: 'msi' }, ...mais });
const umaRodada = (mais) => [{ id: 'opt-1', records: [registro(mais)] }];

test('depois do reinício, só cinco minutos com alguém no PC confirmam a mudança', async (t) => {
  const estado = { boots: 1, waiting: [ESPERA], returned: [] };
  const usando = abrir(t, { estado, runs: umaRodada() });
  await usando.nx.interrupcoes.olhar();
  await usando.minutos(3);
  assert.deepEqual(usando.acoes(), ['status']);
  await usando.minutos(1);
  assert.deepEqual(usando.acoes(), ['status', 'confirm']);
  await usando.minutos(5);
  assert.equal(usando.acoes().length, 2, 'confirma uma vez');
});

test('sem ninguém na frente do PC, sem reinício ou com uma mudança que o Nexo não conhece, nada é confirmado', async (t) => {
  const estado = { boots: 1, waiting: [ESPERA], returned: [] };
  const casos = { 'tela preta': { estado, runs: umaRodada(), ocioso: () => 900 }, 'antes do reinício': { estado: { ...estado, boots: 0 }, runs: umaRodada() }, desconhecida: { estado, runs: [] },
    'já desfeita': { estado, runs: umaRodada({ undone: true }) }, 'outra parte': { estado, runs: umaRodada({ target: { device: PLACA, what: 'nucleos' } }) } };
  for (const [nome, caso] of Object.entries(casos)) {
    const pc = abrir(t, caso);
    await pc.nx.interrupcoes.olhar();
    await pc.minutos(30);
    assert.deepEqual(pc.acoes(), ['status'], nome);
    t.mock.timers.reset();
  }
});

test('o que o serviço devolveu sozinho sai do registro, vira cartão e só depois é dado como visto', async (t) => {
  const runs = [{ id: 'velha', records: [registro({ undone: true })] }, ...umaRodada()];
  const pc = abrir(t, { estado: { boots: 2, waiting: [], returned: [ESPERA] }, runs });
  await pc.nx.interrupcoes.olhar();
  assert.deepEqual([pc.acoes(), pc.salvos, pc.voltas], [['status', 'seen'], ['opt-1'], [['opt-1', ['r1']]]]);
  assert.equal(runs[1].records[0].undone, true);
});

test('a oferta depende do serviço que devolve sozinho', async (t) => {
  const leitura = { code: 0, stdout: JSON.stringify({ aparelhos: [aparelho(), aparelho({ id: REDE, nome: 'Realtek', tipo: 'rede' })], nucleos: null }) };
  const com = abrir(t, { leitura });
  assert.deepEqual((await com.nx.interrupcoes.sugestoes()).map((s) => [s.nome, s.what]), [['RTX 4070', 'msi'], ['Realtek', 'msi']]);
  t.mock.timers.reset();
  assert.deepEqual(await abrir(t, { leitura, verbos: ['optimizer-set'] }).nx.interrupcoes.sugestoes(), []);
  t.mock.timers.reset();
  assert.deepEqual(await abrir(t, { leitura: { code: 1, stdout: '' } }).nx.interrupcoes.sugestoes(), []);
});
