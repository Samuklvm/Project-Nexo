/* v0.11.18, item 59: o que a tela sem administrador lê pelo serviço de ajustes (electron/broker/leituras.cjs). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { comSaude, createLeituras } = require('../electron/broker/leituras.cjs');
const { comBroker } = require('../electron/broker/broker-client.cjs');
const { createImunidade, PAUSE_SCRIPT, UNPAUSE_SCRIPT, WINDOWS_SCRIPT } = require('../electron/imunidade.cjs');
const BootGuard = require('../electron/boot-guard.cjs');
const { parseInventory } = require('../electron/deep-scan.cjs');
const { TWEAKS } = require('../electron/system-scan.cjs');

const HORA = 3600000;
const DESPEJO = { arquivo: '122226-1.dmp', at: 1766400000000, quando: 1766399000000, bugcheck: 0x116, params: ['0xffffa001', '0x0', '0x0', '0x0'], modulos: [{ nome: 'nvlddmkm.sys', hits: 3 }] };

/** Um serviço que responde pelo mapa { verbo: resultado | função }, e anota o que recebeu. */
function servico(respostas) {
  const pedidos = [];
  const pedir = async (verb, args) => {
    pedidos.push([verb, args]);
    const r = typeof respostas[verb] === 'function' ? respostas[verb](args) : respostas[verb];
    if (!r) throw new Error('sem resposta');
    return r;
  };
  return { pedidos, broker: { pedir } };
}
const imunidade = (t, extra) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'leituras-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  return createImunidade({ platform: 'win32', userData, ...extra });
};

test('sem serviço, ou com ele mudo, cada leitura devolve null e não lança', async () => {
  for (const leituras of [createLeituras({ broker: null }), createLeituras(servico({})), createLeituras(servico({ health: { ok: false } }))]) {
    assert.equal(await leituras.saude(), null);
    assert.equal(await leituras.bitlocker(), null);
    assert.equal(await leituras.telasAzuis(), null);
    assert.equal(await leituras.adiarUpdate(2), null);
    assert.equal(await leituras.desfazerUpdate(), false);
  }
});

test('a saúde é lida uma vez para quem pede junto, e uma falha não fica guardada', async () => {
  const s = servico({ health: { ok: true, discos: [], bitlocker: { protection: 'On' } } });
  const leituras = createLeituras(s);
  await Promise.all([leituras.saude(), leituras.bitlocker(), leituras.saude()]);
  assert.equal(s.pedidos.length, 1);
  let vezes = 0;
  const instavel = createLeituras(servico({ health: () => { vezes += 1; return vezes > 1 ? { ok: true, discos: [] } : null; } }));
  assert.equal(await instavel.saude(), null);
  assert.ok(await instavel.saude());
});

test('tela azul vinda do serviço: só passa o que tem a forma certa', async () => {
  const ruins = [{ ...DESPEJO, arquivo: '..\\x.dmp' }, { ...DESPEJO, bugcheck: -1 }, { ...DESPEJO, at: 'ontem' }, null, 'x'];
  const torto = { ...DESPEJO, params: ['0x1', '<b>'], modulos: [{ nome: 'a.sys', hits: 1 }, { nome: '<img>.sys', hits: 1 }, { nome: 'b.txt', hits: 1 }], memoria: 'segredo' };
  const lidas = await createLeituras(servico({ 'crash-dumps': { ok: true, despejos: [DESPEJO, ...ruins, torto] } })).telasAzuis();
  assert.deepEqual(lidas, [DESPEJO, { ...DESPEJO, params: ['0x1'], modulos: [{ nome: 'a.sys', hits: 1 }] }]);
});

test('Imunidade sem administrador: o SSD e as telas azuis vêm do serviço; com administrador, não', async (t) => {
  const contadores = { wear: 7, temp: 41, poh: 900, readErr: 0, writeErr: 0 };
  const s = servico({ health: { ok: true, discos: [{ n: 1, contadores, err: '5' }] }, 'crash-dumps': { ok: true, despejos: [DESPEJO] } });
  const montar = (admin, readDir) => imunidade(t, {
    leituras: createLeituras(s), readDir,
    run: async (script) => (script === WINDOWS_SCRIPT ? { admin, nvme: { n: 1, model: 'SSD', serial: 'ABC', err: 'admin' } } : null)
  });
  const negado = async () => { throw Object.assign(new Error('negado'), { code: 'EPERM' }); };
  const r = await montar(false, negado).scan();
  assert.equal(r.nvme[0].nome, 'SSD');
  assert.equal(r.nvme[0].log.used, 7);
  assert.equal(r.nvme[0].log.tempC, 41);
  assert.deepEqual(r.dumps, [DESPEJO]);
  s.pedidos.length = 0;
  const comAdmin = await montar(true, async () => []).scan();
  assert.deepEqual([comAdmin.nvme[0].log, comAdmin.dumps, s.pedidos], [null, [], []]);
});

test('adiar o Windows Update: pelo serviço, e cada adiamento é desfeito por onde começou', async (t) => {
  const agora = Date.UTC(2026, 11, 22, 10);
  const scripts = [];
  const run = async (script) => { scripts.push(script); return { ok: true, before: {}, until: new Date(agora + HORA).toISOString() }; };
  const s = servico({ 'update-pause': ({ hours }) => ({ ok: true, until: new Date(agora + hours * HORA).toISOString() }), 'update-resume': { ok: true } });
  const peloServico = imunidade(t, { run, now: () => agora, leituras: createLeituras(s) });
  assert.deepEqual(await peloServico.adiar(3), { ok: true, ate: agora + 3 * HORA });
  assert.deepEqual(await peloServico.desfazer(), { ok: true });
  assert.deepEqual([s.pedidos.map(([verb]) => verb), scripts], [['update-pause', 'update-resume'], []]);

  // O serviço apareceu depois de um adiamento feito pelo script: o "antes" está na tela, então o script termina.
  const leituras = { adiarUpdate: async () => null, desfazerUpdate: async () => false };
  const peloScript = imunidade(t, { run, now: () => agora, leituras });
  assert.equal((await peloScript.adiar(1)).ok, true);
  Object.assign(leituras, createLeituras(s));
  await peloScript.adiar(1);
  assert.equal((await peloScript.desfazer()).ok, true);
  assert.deepEqual(scripts, [PAUSE_SCRIPT, PAUSE_SCRIPT, UNPAUSE_SCRIPT]);

  // O contrário: o serviço adiou e sumiu. O script não sabe o "antes", então nada é gravado por cima.
  const sumiu = imunidade(t, { run, now: () => agora, leituras: Object.assign(leituras, createLeituras(s)) });
  await sumiu.adiar(2);
  Object.assign(leituras, createLeituras({ broker: null }));
  assert.equal((await sumiu.adiar(2)).ok, false);
  assert.equal((await sumiu.desfazer()).ok, false);
  assert.equal(scripts.length, 3);
});

test('análise profunda: os contadores que faltam no inventário vêm do serviço, pelo número do disco', () => {
  const inventario = JSON.stringify({ disks: [{ n: '0', model: 'A', wear: 3 }, { n: '1', model: 'B' }, { model: 'C' }] });
  const saude = { discos: [{ n: 0, contadores: { wear: 90, temp: 30, poh: 10, readErr: 0 } }, { n: 1, contadores: null }] };
  const { disks } = parseInventory(inventario, saude);
  assert.deepEqual(disks.map((d) => [d.model, d.wear, d.tempC, d.powerOnHours]), [['A', 3, 30, 10], ['B', null, null, null], ['C', null, null, null]]);
  assert.equal(parseInventory(inventario).disks[0].tempC, null);
  assert.deepEqual(comSaude(undefined, saude, () => ({})), []);
});

test('guarda do reinício: o BitLocker vem do serviço só quando o Windows não mostrou', async () => {
  const conferir = (lido, bitlocker) => BootGuard.check({ runPowerShell: async () => ({ stdout: JSON.stringify(lido) }), changes: [{ id: TWEAKS[0].id }], tweaks: TWEAKS, platform: 'win32', bitlocker });
  const doServico = async () => ({ protection: 'On', volume: 'FullyEncrypted' });
  assert.equal((await conferir({ secureBoot: true, protection: null }, doServico)).bitlocker, 'ativo');
  assert.equal((await conferir({ secureBoot: true, protection: 'Off', volume: 'FullyDecrypted' }, doServico)).bitlocker, 'desligado');
  assert.equal((await conferir({ secureBoot: true, protection: null }, async () => null)).bitlocker, 'desconhecido');
});

test('acesso ao FPS: o serviço recebe só a ação, nunca a conta', async () => {
  const s = servico({ 'fps-access': { ok: true, changed: true } });
  const elevar = comBroker({ broker: s.broker, elevate: async () => { throw new Error('caiu no UAC'); } });
  const r = await elevar('perf-log-users', { action: 'add', sid: 'S-1-5-21-1-2-3-1001' });
  assert.deepEqual(r.result, { ok: true, changed: true, note: '' });
  assert.deepEqual(s.pedidos, [['fps-access', { action: 'add' }]]);
});
