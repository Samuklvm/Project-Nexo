const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Scan = require('../electron/system-scan.cjs');
const Reinicio = require('../src/cortex/reinicio.cjs');
const BootGuard = require('../electron/boot-guard.cjs');
const { joined } = require('./helpers/fontes.cjs');

/** Leitura simulada do Raio-X: tudo no padrão do Windows. */
const scanItems = () => Scan.interpret(Object.fromEntries(Scan.TWEAKS.flatMap((tweak) => tweak.entries.map((entry, index) => [`${tweak.id}#${index}`, entry.def ?? (entry.kind === 'power' ? 0 : null)])))).items;

test('teste com reinício preparado: um grupo por vez, alternando serviços → rede → placa de vídeo', () => {
  const items = scanItems();
  const first = Reinicio.pick(items);
  assert.equal(first.group, 'servicos');
  assert.ok(first.changes.length >= 1 && first.changes.length <= 4);
  assert.ok(first.changes.every((c) => c.reboot === 'reiniciar'));
  const second = Reinicio.pick(items, { last: 'servicos' });
  assert.equal(second.group, 'rede');
  const third = Reinicio.pick(items, { last: 'rede', maxRisk: 'moderado' });
  assert.equal(third.group, 'video');
  assert.ok(third.changes.every((c) => Reinicio.VIDEO.includes(c.id)));
});

test('serviços só de Automático para Manual (nada desativado); risco e testados de fora', () => {
  const items = scanItems();
  const plan = Reinicio.pick(items, { maxRisk: 'alto', max: 4 });
  for (const change of plan.changes) { assert.deepEqual(change.before, [2]); assert.deepEqual(change.after, [3]); }
  const low = Reinicio.pick(items, { maxRisk: 'baixo' });
  assert.ok(low.changes.every((c) => c.risk === 'baixo'));
  const tested = Reinicio.testedIds([{ changes: plan.changes }]);
  const next = Reinicio.pick(items, { maxRisk: 'alto', tested });
  assert.ok(next.changes.every((c) => !tested.includes(c.id)));
  assert.equal(Reinicio.optionFor({ group: 'servicos', values: [4], options: [{ values: [3], kind: 'alternativa' }] }), null, 'serviço desativado: não mexe');
  assert.equal(Reinicio.pick([], {}), null);
  const sysmain = items.find((item) => item.id === 'sysmain');
  assert.deepEqual([sysmain.values, Reinicio.optionFor(sysmain)], [[2], null], 'a compressão de memória roda dentro dele: nunca entra num teste');
});

test('guarda pré-voo: lê BitLocker e Secure Boot e bloqueia qualquer ajuste que toque no boot', async () => {
  assert.deepEqual(BootGuard.interpret({ secureBoot: true, protection: 'On', volume: 'FullyEncrypted' }), { secureBoot: 'ativo', bitlocker: 'ativo' });
  assert.deepEqual(BootGuard.interpret({ secureBoot: false, protection: 'Off', volume: 'FullyDecrypted' }), { secureBoot: 'desligado', bitlocker: 'desligado' });
  assert.equal(BootGuard.interpret({ protection: 'Off', volume: 'FullyEncrypted' }).bitlocker, 'suspenso');
  assert.equal(BootGuard.interpret(null).secureBoot, 'desconhecido');
  const run = async () => ({ code: 0, stdout: JSON.stringify({ secureBoot: true, protection: 'On', volume: 'FullyEncrypted' }) });
  const ok = await BootGuard.check({ runPowerShell: run, changes: [{ id: 'hags' }], tweaks: Scan.TWEAKS, platform: 'win32' });
  assert.equal(ok.ok, true);
  assert.equal(ok.bitlocker, 'ativo');
  assert.equal(ok.bcd, 'nunca-gravado');
  const boot = await BootGuard.check({ runPowerShell: run, changes: [{ id: 'x' }], tweaks: [{ id: 'x', entries: [{ key: 'SYSTEM\\CurrentControlSet\\Control\\BootStatusPolicy', name: 'v' }] }], platform: 'win32' });
  assert.equal(boot.ok, false);
  assert.equal((await BootGuard.check({ runPowerShell: run, changes: [{ id: 'nao-existe' }], tweaks: Scan.TWEAKS, platform: 'win32' })).ok, false, 'fora do catálogo bloqueia');
  assert.equal(BootGuard.touchesBoot(Scan.TWEAKS.map((t) => ({ id: t.id })), Scan.TWEAKS), false, 'nenhum ajuste do Raio-X toca no boot');
  assert.ok(!/bcdedit\s+\/set|bcdedit\.exe/i.test(BootGuard.SCRIPT), 'a guarda só lê');
});

test('fiação: o início do teste passa pela guarda e o Cortex só prepara (quem começa é a pessoa)', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /const guard = await BootGuard\.check\(\{ runPowerShell: runPowerShellCode, changes, tweaks: SCAN_TWEAKS, bitlocker: nx\.leituras\.bitlocker \}\);\n\s*if \(!guard\.ok\) throw new Error\(guard\.motivo\);/);
  assert.ok(main.includes("registerIpcHandler('cortex:reboot-plan'"));
  const view = joined('src/view-cortex.js').replace(/\r\n/g, '\n');
  assert.ok(view.includes('Nexo.composeRebootTest('), 'o botão só monta o teste; a confirmação é da tela do teste');
  assert.ok(!/rebootStart\(/.test(view));
});
