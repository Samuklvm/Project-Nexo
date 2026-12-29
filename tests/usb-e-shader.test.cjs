/* O aparelho USB travado e o fim da limpeza do cache de shader (0.11.21, A8): electron/heal/ e as regras da sala Saúde. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I18n = require('../src/i18n.js');
const Imunidade = require('../src/cortex/imunidade.js');
const { comBroker } = require('../electron/broker/broker-client.cjs');
const { createShaderHeal } = require('../electron/heal/gpu-shader-heal.cjs');
const { createUsb, reiniciarUsbBody } = require('../electron/heal/usb-reset.cjs');
const { createImunidade } = require('../electron/imunidade.cjs');

const ausente = async () => { throw Object.assign(new Error('sem serviço'), { ausente: true }); };

test('USB travado: reinicia pelo serviço do Nexo, sem dizer qual aparelho, com a permissão como reserva', async () => {
  const reiniciar = (pedir, uac = null) => createUsb({ elevate: comBroker({ broker: { pedir }, elevate: uac }) }).reiniciar();
  const servico = (tentados, voltaram) => async (verb, args) => { assert.deepEqual([verb, args], ['usb-reset', {}]); return { ok: true, tentados, voltaram }; };
  assert.deepEqual(await reiniciar(servico(1, 1)), { ok: true });
  assert.deepEqual(await reiniciar(servico(0, 0)), { ok: true }, 'já tinha voltado sozinho');
  assert.deepEqual(await reiniciar(servico(2, 1)), { ok: false, motivo: 'parte' });
  assert.deepEqual(await reiniciar(servico(1, 0)), { ok: false, motivo: 'continua' });
  assert.deepEqual(await reiniciar(ausente, async () => ({ declined: true, code: 1223, result: null })), { ok: false, motivo: 'recusou' });
  assert.deepEqual(await reiniciar(ausente, async () => ({ declined: false, code: 1, result: null })), { ok: false, motivo: 'falhou' });
  const ler = (coletor) => createUsb({ coletor }).ler();
  assert.deepEqual(await ler(async (args) => { assert.deepEqual(args, ['--usb-stuck']); return '[]'; }), []);
  assert.equal(await ler(async () => ''), null);
});

test('USB travado: teclado, mouse e disco ficam de fora nos dois caminhos', () => {
  const doColetor = fs.readFileSync(path.join(__dirname, '..', 'sensor-host', 'UsbTravado.cs'), 'utf8');
  for (const guid of ['4d36e96b', '4d36e96f', '745a17a0', '4d36e967', '4d36e97b']) assert.match(doColetor, new RegExp(guid));
  for (const nome of ['Keyboard', 'Mouse', 'HIDClass', 'DiskDrive', 'SCSIAdapter']) assert.match(reiniciarUsbBody(), new RegExp(`'${nome}'`));
  for (const servico of ['USBSTOR', 'UASPStor', 'HidUsb']) { assert.match(doColetor, new RegExp(`"${servico}"`)); assert.match(reiniciarUsbBody(), new RegExp(`'${servico}'`)); }
});

test('sala Saúde: cada aparelho travado diz o que fazer, e o Cortex avisa', () => {
  const r = Imunidade.usb([{ nome: 'Webcam C920', pode: true }, { nome: null, pode: false }]);
  assert.deepEqual([r.estado, r.pode], ['atencao', true]);
  assert.match(r.itens[0].texto, /^Webcam C920:.*Reiniciar só ele/);
  assert.match(r.itens[1].texto, /^Um aparelho USB:.*Tire da porta/);
  assert.equal(Imunidade.usb([{ nome: 'Teclado', pode: false }]).pode, false);
  assert.deepEqual([Imunidade.usb([]), Imunidade.usb(null)], [null, null]);
  assert.deepEqual(Imunidade.niveis(Imunidade.avisos({ usb: r })), { usb: 1 });
  for (const motivo of ['voltou', 'parte', 'continua', 'recusou', 'falhou']) assert.notEqual(I18n.t(`imunidade.usb.resultado.${motivo}`), `imunidade.usb.resultado.${motivo}`);
});

test('cache de shader: o que estava em uso sai quando o Nexo abre de novo, e o cache novo fica', async () => {
  const casa = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nexo-shader-'));
  try {
    const cache = path.join(casa, 'D3DSCache');
    fs.mkdirSync(cache);
    const arquivo = (nome, quando) => { fs.writeFileSync(path.join(cache, nome), 'x'); fs.utimesSync(path.join(cache, nome), quando / 1000, quando / 1000); };
    const pedidoEm = Date.UTC(2026, 11, 20);
    let agora = pedidoEm; let jogo = false; let guardado = null;
    const presos = new Set(['preso.bin']);
    const imunidade = createImunidade({
      platform: 'win32', userData: casa, env: { LOCALAPPDATA: casa }, home: casa, run: async () => null, gameRunning: () => jogo,
      unlink: async (p) => { if (presos.has(path.basename(p))) throw Object.assign(new Error('em uso'), { code: 'EBUSY' }); await fs.promises.unlink(p); }
    });
    assert.ok(imunidade.shaderDirs().some(([id, , pasta]) => id === 'd3d' && pasta === cache));
    const shader = createShaderHeal({ apagar: imunidade.limparShader, guardado: () => guardado, guardar: (v) => { guardado = v; }, now: () => agora });
    arquivo('solto.bin', pedidoEm - 5000); arquivo('preso.bin', pedidoEm - 5000);
    assert.deepEqual(await shader.terminar(true), { apagados: 0, faltam: 0 }, 'sem pedido, nada é apagado');
    assert.equal(fs.readdirSync(cache).length, 2);

    assert.equal((await shader.limpar('d3d', false)).ok, false);
    assert.deepEqual(guardado, {}, 'recusado pelo oráculo, não fica para depois');
    const feito = await shader.limpar('d3d', true);
    assert.deepEqual([feito.apagados, feito.presos, guardado], [1, 1, { d3d: pedidoEm }]);

    agora += 86400000; presos.clear(); arquivo('novo.bin', agora - 1000);
    jogo = true; assert.deepEqual(await shader.terminar(true), { apagados: 0, faltam: 1 });
    jogo = false; assert.deepEqual(await shader.terminar(false), { apagados: 0, faltam: 1 }, 'o oráculo manda também aqui');
    assert.deepEqual(await shader.terminar(true), { apagados: 1, faltam: 0 });
    assert.deepEqual([fs.readdirSync(cache), guardado], [['novo.bin'], {}]);

    guardado = { d3d: agora }; agora += 15 * 86400000;
    assert.deepEqual([await shader.terminar(true), fs.readdirSync(cache)], [{ apagados: 0, faltam: 0 }, ['novo.bin']], 'depois de duas semanas, o que está preso está em uso');
  } finally { fs.rmSync(casa, { recursive: true, force: true, maxRetries: 5 }); }
});

test('cache de shader: a placa que travou depois do driver novo só vira conselho quando já dá para limpar', () => {
  const caches = [{ id: 'd3d', nome: 'DirectX', bytes: 1e9, arquivos: 9 }];
  const textos = (extra) => Imunidade.shader(caches, { driverMudouEm: 1000, aberturasDesde: 5, tdr: [{ at: 2000 }, { at: 500 }], ...extra }).itens.map((i) => i.texto).join('\n');
  assert.match(textos(), /parou de responder 1 vez desde o driver novo/);
  assert.doesNotMatch(textos({ aberturasDesde: 2 }), /parou de responder/, 'na carência, o cache fica protegido');
  assert.doesNotMatch(textos({ driverMudouEm: null }), /parou de responder/);
  assert.doesNotMatch(textos({ tdr: [] }), /parou de responder/);
});
