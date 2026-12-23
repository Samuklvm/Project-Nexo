'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Scan = require('../electron/system-scan.cjs');
const { createEnergia } = require('../electron/windows/energia.cjs');
const { DISCO, EQUILIBRADO, USB, planosDeMentira } = require('./helpers/planos-de-mentira.cjs');

/** Um Raio-X ligado ao Windows de mentira; `semColetor` faz tudo passar pelo powercfg. */
function abrir({ semColetor = false, ...resto } = {}) {
  const win = planosDeMentira();
  let guardado = null;
  const raioX = Scan.createSystemScan({
    platform: 'win32', runPowerShell: async () => ({ code: 0, stdout: '{}' }),
    run: async (file, args) => (file === 'powercfg' ? win.powercfg(args) : { code: 0, stdout: '' }),
    nativo: semColetor ? null : win.nativo, elevate: async () => { throw new Error('energia não pede UAC'); },
    guardaDoPlano: { ler: () => guardado, gravar: (v) => { guardado = v; } }, ...resto
  });
  return { win, raioX };
}

for (const semColetor of [false, true]) {
  test(`o plano da pessoa nunca é editado (${semColetor ? 'powercfg' : 'coletor'})`, async () => {
    const { win, raioX } = abrir({ semColetor });
    const lido = await raioX.scan();
    const get = (id) => lido.items.find((item) => item.id === id);
    assert.equal(get('usbsuspend').current, 'Ativada (padrão)');
    assert.deepEqual(get('waketimers').options.map((o) => o.values[0]), [0, 1], 'só o que o PC aceita');
    assert.equal(get('diskidle').current, 'Depois de 20 min (padrão)');
    assert.equal(get('usb3lpm').available, false, 'configuração que não existe no plano');
    assert.equal(get('usbsuspend').admin, false);

    assert.equal((await raioX.apply([{ id: 'usbsuspend', values: [0] }, { id: 'diskidle', values: [0] }])).ok, true);
    const copia = win.estado.ativo;
    assert.notEqual(copia, EQUILIBRADO);
    assert.equal(win.plano().name, 'Nexo — Ajustado (Equilibrado)');
    assert.deepEqual([win.plano().valores[USB].ac, win.plano().valores[DISCO].ac], [0, 0]);
    assert.deepEqual([win.plano(EQUILIBRADO).valores[USB].ac, win.plano(EQUILIBRADO).valores[DISCO].ac], [1, 1200]);

    // Desfazer uma parte continua na cópia; desfazer tudo volta ao plano de antes, sem apagar a cópia.
    await raioX.apply([{ id: 'usbsuspend', values: [1], revert: true }]);
    assert.equal(win.estado.ativo, copia);
    await raioX.apply([{ id: 'diskidle', values: [1200], revert: true }]);
    assert.equal(win.estado.ativo, EQUILIBRADO);

    // Na próxima vez, a mesma cópia volta, com o que a pessoa mudou no plano dela nesse meio-tempo.
    Object.assign(win.plano(EQUILIBRADO).valores[DISCO], { ac: 300, dc: 60 });
    await raioX.apply([{ id: 'usbsuspend', values: [0] }]);
    assert.equal(win.estado.ativo, copia);
    assert.equal(win.estado.planos.size, 2);
    assert.deepEqual({ ...win.plano().valores[DISCO], min: 0, max: 0 }, { ac: 300, dc: 60, min: 0, max: 0 });
  });
}

test('nada a mudar não cria plano; um lote é um pedido só; recusa do Windows aparece', async () => {
  const { win, raioX } = abrir();
  await raioX.apply([{ id: 'usbsuspend', values: [1] }]);
  assert.equal(win.estado.planos.size, 1);
  win.estado.recusar.add(USB);
  win.estado.pedidos.length = 0;
  const feito = await raioX.apply([{ id: 'usbsuspend', values: [0] }, { id: 'diskidle', values: [0] }]);
  assert.deepEqual(feito.failed, ['usbsuspend']);
  assert.equal(win.estado.pedidos.filter(([verbo]) => verbo === 'gravar').length, 1);
  assert.equal(win.plano().valores[DISCO].ac, 0);
});

test('com o plano de um jogo valendo, ou com a política da empresa, nada muda e o motivo aparece', async () => {
  const jogando = abrir({ perfilValendo: () => true });
  await assert.rejects(jogando.raioX.apply([{ id: 'usbsuspend', values: [0] }]), /Feche o jogo/);
  assert.equal(jogando.win.estado.planos.size, 1);
  const { win, raioX } = abrir();
  win.estado.erro = 'politica';
  await assert.rejects(raioX.apply([{ id: 'usbsuspend', values: [0] }]), /empresa ou escola/);
  assert.equal(win.estado.pedidos.some(([verbo]) => verbo === '/setactive'), false, 'o powercfg não contorna a política');
});

test('coletor mudo, ausente ou com resposta quebrada: o powercfg faz o mesmo', async () => {
  for (const nativo of [async () => ({ code: 1, stdout: '' }), async () => ({ code: 0, stdout: 'x' }), async () => { throw new Error('sumiu'); }, async () => ({ code: 0, stdout: '{"erro":"codigo-5"}' })]) {
    const win = planosDeMentira();
    const energia = createEnergia({ nativo, powercfg: async (args) => { const r = await win.powercfg(args); if (r.code) throw new Error('recusou'); return r.stdout; } });
    const copia = await energia.copiar(await energia.ativo(), 'Nexo — Ajustado (x)', 'x');
    const [sub, ajuste] = USB.split('/');
    assert.deepEqual(await energia.gravar(copia, [{ sub, ajuste, ac: 0, dc: 0 }]), []);
    await energia.ativar(copia);
    assert.equal(await energia.ativo(), copia);
    const lido = (await energia.ler(copia))[USB];
    assert.deepEqual([lido.ac, lido.dc, lido.indexes], [0, 0, [0, 1]]);
  }
});

test('travas do coletor: só plano do Nexo, e a política é conferida antes de gravar e de ativar', () => {
  const cs = fs.readFileSync(path.join(__dirname, '..', 'sensor-host', 'PlanoDeEnergia.cs'), 'utf8').replace(/\r\n/g, '\n');
  const gravar = cs.slice(cs.indexOf('List<string> Gravar('), cs.indexOf('Entender(string valor)'));
  assert.ok(gravar.indexOf('throw new Recusa("alheio")') < gravar.indexOf('PowerWriteACValueIndex'));
  assert.ok(gravar.indexOf('PowerSettingAccessCheck(NaTomada') < gravar.indexOf('PowerWriteACValueIndex'));
  assert.match(cs, /PowerSettingAccessCheck\(EscolherPlano, 0\)\);\n\s+Conferir\(PowerSetActiveScheme/);
});
