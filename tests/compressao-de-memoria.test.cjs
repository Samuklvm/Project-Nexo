/* A compressão de memória do Windows fica ligada (0.11.21, item 11): o Nexo avisa quando ela está fora e nunca a desliga. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { H, D, Scan, baseInventory } = require('./deep-analysis.comum.cjs');
const Opt = require('../src/optimizer.js');
const Actions = require('../electron/optimizer-actions.cjs');
const { interpret } = require('../electron/system-scan.cjs');

const agora = Date.parse('2026-12-23T12:00:00Z');
const analisar = (lido, build = 26100) => {
  const profile = H.identify(baseInventory(), { now: agora });
  profile.os = { ...profile.os, platform: 'win32', build };
  const findings = D.buildFindings({ profile, health: Scan.parseHealth(JSON.stringify({ events: {}, ...lido })), now: agora });
  return { profile, findings, ids: findings.map((f) => f.id).filter((id) => /sysmain|compressao/.test(id)) };
};

test('SysMain fora do automático ou compressão desligada vira aviso; ligado ou sem leitura, silêncio', () => {
  assert.deepEqual(analisar({ sysmain: 4, compression: false }).ids, ['mem-sysmain-desligado'], 'um aviso só');
  assert.deepEqual(analisar({ sysmain: 3 }).ids, ['mem-sysmain-desligado'], 'o manual, que o Nexo já sugeriu testar, também não começa sozinho');
  assert.deepEqual(analisar({ sysmain: 2, compression: false }).ids, ['mem-sem-compressao']);
  assert.deepEqual(analisar({ sysmain: 2, compression: true }).ids, []);
  assert.deepEqual(analisar({ sysmain: 2, compression: null }).ids, [], 'sem resposta do Windows não há aviso');
  assert.deepEqual(analisar({}).ids, []);
  assert.deepEqual(analisar({ sysmain: 4 }, 19045).ids, [], 'no Windows 10 a compressão não depende dele');
});

test('o plano religa, e em nenhum PC sugere desligar', () => {
  const plano = (lido, valor) => { const { profile, findings } = analisar(lido); return Opt.buildPlan({ report: { profile, findings }, scan: interpret({ 'sysmain#0': valor }) }); };
  const passo = (p, id) => p.steps.find((s) => s.id === id);
  const religar = passo(plano({ sysmain: 4 }, 4), 'raiox-sysmain');
  assert.deepEqual([religar.change.values, religar.selected, religar.method, religar.evidence], [[2], true, 'reiniciar', 'medido']);
  const comprimir = passo(plano({ sysmain: 2, compression: false }, 2), 'sistema-compressao');
  assert.deepEqual([comprimir.change, comprimir.admin, comprimir.selected], [{ kind: 'compressao', ligada: true }, true, true]);
  const saudavel = plano({ sysmain: 2, compression: true }, 2);
  assert.doesNotMatch(JSON.stringify(saudavel.steps.map((s) => [s.id, s.change])), /sysmain|compressao/);
});

test('o pedido só aceita ligar; desligar, apenas para desfazer', () => {
  const pedido = { id: 'c1', kind: 'compressao' };
  assert.deepEqual(Actions.validateChange({ ...pedido, ligada: true, resto: 1 }), { ...pedido, ligada: true, revert: false });
  assert.throws(() => Actions.validateChange({ ...pedido, ligada: false }));
  assert.throws(() => Actions.validateChange({ ...pedido, ligada: 'true', revert: true }));
  const volta = Actions.validateChange({ ...pedido, ligada: false, revert: true });
  assert.equal(Actions.needsElevation(volta), true);
  assert.match(Actions.batchStep(volta), /Disable-MMAgent -MemoryCompression/);
});
