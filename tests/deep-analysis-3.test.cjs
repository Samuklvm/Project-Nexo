/*
 * Análise profunda: a base de conhecimento das peças (src/hardware-kb.js), as leituras do sistema
 * (electron/deep-scan.cjs), as regras dos achados (src/deep-analysis.js) e a orquestração com o mínimo de 60 s
 * (electron/deep-run.cjs), num relógio virtual.
 */
// Parte 3 de 3 de deep-analysis.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { H, D, Scan, GB, baseInventory, harness, cortexOver, waitUntil } = require('./deep-analysis.comum.cjs');

test('verificação completa: com a memória errando, não manda ligar o XMP, e o resumo não repete os sintomas da causa', () => {
  const now = Date.parse('2026-11-11T12:00:00Z');
  const profile = H.identify(baseInventory({ memory: { modules: [
    { capacity: 8 * GB, speed: 2133, configured: 2133, part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_A2' },
    { capacity: 8 * GB, speed: 2133, configured: 2133, part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_B2' }], slots: 4 } }), { now });
  assert.ok(D.buildFindings({ profile, now }).some((item) => item.id === 'mem-xmp'), 'sem erro: sugere ligar o perfil');
  const health = Scan.parseHealth(JSON.stringify({ events: { bugcheck: { count: 3 } }, bugCodes: [{ code: '0x0000001a', count: 3 }] }));
  const findings = D.buildFindings({ profile, health, memtest: { testedMB: 2048, passes: 9, errors: 5 }, now });
  assert.ok(!findings.some((item) => item.id === 'mem-xmp'), 'com erro: nada de ligar o XMP');
  const story = D.narrative(profile, findings);
  assert.match(story.verdict, /^Causa mais provável dos problemas: memória instável/);
  assert.doesNotMatch(story.verdict, /telas azuis|errou no teste/, 'os sintomas já estão na causa');
});

test('m-9: a verificação que o Cortex fez sozinho fica marcada no relatório (a tela diz "Feita pelo Cortex")', async () => {
  const { analysis } = harness();
  const report = await analysis.run({ origem: 'cortex' });
  assert.equal(report.origem, 'cortex');
  const mine = await analysis.run();
  assert.equal(mine.origem, 'pessoa');
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'view-deep.js'), 'utf8'), /report\.origem === 'cortex' \? 'Feita pelo Cortex com o PC parado'/);
});

test('R-1: o teste de carga da própria verificação não conta como "ocupado" para a vigia do Cortex (createBusy real)', { timeout: 60000 }, async () => {
  process.removeAllListeners('warning');
  process.on('warning', (w) => { if (!(w && w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message))) console.warn(w); });
  const { createBusy } = require('../electron/cortex-host.cjs');
  const slot = { bench: null };
  let analysis = null; let sawOwnBench = 0; let benches = 0;
  const realBusy = createBusy({ labRunning: () => false, optRunning: () => false, benchActive: () => Boolean(slot.bench), benchOwner: () => (slot.bench ? slot.bench.owner : null), deepRunning: () => analysis.isRunning(), rebootActive: async () => false });
  const busy = async (opts) => { if (slot.bench) sawOwnBench += 1; return realBusy(opts); };
  const h = harness({ overrides: ({ sleep }) => ({
    // Como o runCpuBench do main.cjs chamado pela análise: liga o teste em andamento com o dono 'deep'.
    bench: async (mode, ms) => { slot.bench = { owner: 'deep' }; benches += 1; try { const seen = sawOwnBench; await waitUntil(() => sawOwnBench > seen); await sleep(ms); return { mopsPerSec: mode === 'multi' ? 900 : 150, threads: 11 }; } finally { slot.bench = null; } }
  }) });
  analysis = h.analysis;
  const cx = cortexOver(analysis, busy, () => analysis.cancel());
  try {
    await cx.cortex.checkRhythm(); await cx.cortex.checkRhythm();
    await cx.cortex.tick();
    assert.ok(benches >= 1 && sawOwnBench >= 1, 'a vigia olhou durante a etapa de carga');
    assert.equal(cx.memory.events({ kind: 'analise-profunda' }).length, 1, 'a verificação chegou ao fim');
    assert.equal(cx.memory.list('pensamento', { limit: 100 }).filter((r) => r.data.step && r.data.step.type === 'pausa').length, 0);
  } finally { cx.close(); }
});

test('R-1: um teste de desempenho que a pessoa (ou outra função) começou corta a verificação do Cortex', { timeout: 60000 }, async () => {
  const { createBusy } = require('../electron/cortex-host.cjs');
  const slot = { bench: null };
  let analysis = null; let cancelled = false;
  const busy = createBusy({ labRunning: () => false, optRunning: () => false, benchActive: () => Boolean(slot.bench), benchOwner: () => (slot.bench ? slot.bench.owner : null), deepRunning: () => analysis.isRunning(), rebootActive: async () => false });
  const h = harness({ overrides: () => ({
    memtest: async () => { slot.bench = { owner: null }; await waitUntil(() => cancelled); slot.bench = null; return null; }
  }) });
  analysis = h.analysis;
  const cx = cortexOver(analysis, busy, () => { cancelled = true; analysis.cancel(); });
  try {
    await cx.cortex.checkRhythm(); await cx.cortex.checkRhythm();
    await cx.cortex.tick();
    assert.equal(cancelled, true);
    assert.equal(cx.memory.events({ kind: 'analise-profunda' }).length, 0);
    const pause = cx.memory.list('pensamento', { limit: 100 }).find((r) => r.data.step && r.data.step.type === 'pausa');
    assert.equal(pause.data.step.motivo, 'ocupado');
    await waitUntil(() => !slot.bench); // o teste da pessoa termina
    assert.equal(await busy({ ignoreDeep: true }), false, 'sem teste em andamento, livre');
    slot.bench = { owner: 'deep' };
    assert.equal(await busy({ ignoreDeep: true }), false);
    assert.equal(await busy(), true, 'para quem não é a vigia, o teste da análise ocupa o PC');
  } finally { cx.close(); }
});
