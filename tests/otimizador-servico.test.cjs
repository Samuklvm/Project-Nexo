/* v0.11.18, item 59: o lote do "Otimizar este PC" pelo serviço do Nexo (electron/broker/otimizador.cjs). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { comBroker } = require('../electron/broker/broker-client.cjs');
const { TWEAKS } = require('../electron/system-scan.cjs');

const DE_SISTEMA = TWEAKS.find((tweak) => tweak.entries.every((entry) => entry.hive === 'HKLM'));
const RAIO_X = { id: DE_SISTEMA.id, values: DE_SISTEMA.options[0].values };
const PRIORIDADE = { id: 'c1', kind: 'priority', exe: 'jogo.exe', value: 3, revert: false };
const INICIO = { id: 'c2', kind: 'startup', source: 'machine-run', name: 'App', value: '030000000000000000000000', revert: false };
const QOS = { id: 'c3', kind: 'qos', exe: 'jogo.exe', on: true, nla: null, revert: false };
const LOTE = { restorePoint: true, description: 'Nexo - antes de otimizar', changes: [PRIORIDADE, INICIO, QOS], registry: [RAIO_X] };

const recusar = () => { throw Object.assign(new Error('não'), { enviado: true, recusado: true }); };
const sumir = () => { throw Object.assign(new Error('sem resposta'), { enviado: true }); };
const TUDO_CERTO = {
  'restore-point': () => ({ ok: true, created: true, note: '' }),
  'registry-set': () => ({ ok: true, steps: 1, failed: [] }),
  'optimizer-set': ({ changes }) => ({ ok: true, done: changes.map((c) => c.id), failed: [] })
};
const UAC_CERTO = async (task, args) => ({ declined: false, code: 0, result: { ok: true, note: '', failed: [], done: args.changes.map((c) => c.id), restore: args.restorePoint ? { ok: true, created: true } : null } });

function montar({ respostas = {}, verbos = Object.keys(TUDO_CERTO), uac = UAC_CERTO } = {}) {
  const pedidos = [];
  const janelas = [];
  const servico = { ...TUDO_CERTO, ...respostas };
  const broker = { status: async () => ({ ligado: verbos.length > 0, verbos }), pedir: async (verb, args) => { pedidos.push({ verb, args }); return servico[verb](args); } };
  const elevar = comBroker({ broker, elevate: async (task, args) => { janelas.push({ task, args }); return uac(task, args); } });
  return { pedidos, janelas, otimizar: (args = LOTE) => elevar('optimizer-batch', args) };
}

test('o ponto vem primeiro, depois Raio-X e otimizador; só a prioridade de rede pede a permissão do Windows', async () => {
  const { pedidos, janelas, otimizar } = montar();
  const r = await otimizar();
  assert.deepEqual(pedidos.map((p) => p.verb), ['restore-point', 'registry-set', 'optimizer-set']);
  assert.deepEqual(pedidos[2].args.changes, [{ id: 'c1', kind: 'priority', exe: 'jogo.exe', value: 3 }, { id: 'c2', kind: 'startup', source: 'machine-run', name: 'App', value: INICIO.value }]);
  assert.equal(janelas.length, 1);
  assert.deepEqual(janelas[0].args, { ...LOTE, restorePoint: false, changes: [QOS], registry: [] });
  assert.deepEqual(r, { declined: false, code: 0, via: 'servico', result: { ok: true, note: '', failed: [], done: ['c1', 'c2', 'c3'], restore: { ok: true, created: true, note: '' } } });
});

test('sem nada que só o UAC faça, nenhuma janela abre', async () => {
  const { janelas, otimizar } = montar();
  const r = await otimizar({ ...LOTE, changes: [PRIORIDADE] });
  assert.equal(janelas.length, 0);
  assert.deepEqual(r.result.done, ['c1']);
});

test('sem o serviço, ou com um que não conhece o otimizador, o lote segue inteiro pelo UAC', async () => {
  for (const verbos of [[], ['registry-set', 'restore-point']]) {
    const { pedidos, janelas, otimizar } = montar({ verbos });
    await otimizar();
    assert.equal(pedidos.length, 0);
    assert.deepEqual(janelas, [{ task: 'optimizer-batch', args: LOTE }]);
  }
  // O ponto de restauração vem antes das mudanças: recusado pelo serviço, o lote inteiro vai para o caminho de sempre.
  const { pedidos, janelas, otimizar } = montar({ respostas: { 'restore-point': recusar } });
  await otimizar();
  assert.equal(pedidos.length, 1);
  assert.equal(janelas[0].args, LOTE);
});

test('o que o serviço recusou vai junto numa janela só; o que ficou sem resposta não se repete', async () => {
  const recusado = montar({ respostas: { 'registry-set': recusar, 'optimizer-set': recusar } });
  assert.deepEqual((await recusado.otimizar()).result.done, ['c1', 'c2', 'c3']);
  assert.equal(recusado.janelas.length, 1);
  assert.deepEqual(recusado.janelas[0].args, { ...LOTE, restorePoint: false });

  const incerto = montar({ respostas: { 'registry-set': sumir, 'optimizer-set': sumir } });
  const r = await incerto.otimizar();
  assert.deepEqual(incerto.janelas[0].args.changes, [QOS]);
  assert.deepEqual(incerto.janelas[0].args.registry, []);
  assert.deepEqual(r.result.failed, [RAIO_X.id, 'c1', 'c2']);
  assert.deepEqual(r.result.done, ['c3']);
});

test('permissão recusada para a sobra: o que o serviço fez continua feito', async () => {
  for (const uac of [async () => ({ declined: true, code: 1223, result: null }), async () => { throw new Error('quebrou'); }]) {
    const { otimizar } = montar({ uac });
    const r = await otimizar();
    assert.equal(r.result.ok, true);
    assert.deepEqual(r.result.done, ['c1', 'c2']);
    assert.deepEqual(r.result.failed, ['c3']);
    assert.equal(r.result.restore.created, true);
  }
});

test('passo que falha no serviço volta em failed; mudança fora do catálogo nem sai do app', async () => {
  const { pedidos, janelas, otimizar } = montar({ respostas: { 'optimizer-set': () => ({ ok: true, done: ['c1'], failed: ['c2'] }) } });
  assert.deepEqual((await otimizar()).result.failed, ['c2']);
  pedidos.length = 0;
  janelas.length = 0;
  await assert.rejects(otimizar({ ...LOTE, changes: [{ ...PRIORIDADE, exe: 'explorer.exe' }] }), /não é um jogo/);
  await assert.rejects(otimizar({ ...LOTE, registry: [{ id: 'inventado', values: [1] }] }), /fora do catálogo/);
  assert.equal(pedidos.length + janelas.length, 0);
});

test('PC com regras de rede de outra pessoa, ou de empresa: a prioridade do jogo não mexe em nada, e desfazer continua valendo', async (t) => {
  const { createOptimizerSystem } = require('../electron/optimizer-system.cjs');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-qos-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }));
  const jogo = { name: 'Jogo', exe: 'C:\\Jogos\\jogo.exe', exeName: 'jogo.exe' };
  for (const alheia of [true, false]) {
    const { janelas, otimizar } = montar({ verbos: [] });
    const sistema = createOptimizerSystem({ platform: 'win32', fs: fs.promises, path, run: async () => ({ code: 0, stdout: '' }), elevate: (_tarefa, args) => otimizar(args),
      runPowerShell: async () => ({ code: 0, stdout: JSON.stringify({ gpu: null, priority: null, qos: false, nla: '', alheia }) }),
      systemScan: { scan: async () => null, apply: async () => ({}) }, storeFile: path.join(pasta, 'otimizacoes.json') });
    const { records: [feito] } = await sistema.execute([{ stepId: 'jogo-qos', kind: 'qos', exe: 'jogo.exe' }], { game: jogo });
    assert.equal(feito.ok, !alheia);
    assert.equal(janelas.length, alheia ? 0 : 1);
    if (alheia) { assert.match(feito.error, /não são do Nexo/); continue; }
    await sistema.execute([feito], { revert: true });
    assert.deepEqual(janelas[1].args.changes[0], { id: feito.id, kind: 'qos', exe: 'jogo.exe', on: false, nla: null, revert: true });
  }
});
