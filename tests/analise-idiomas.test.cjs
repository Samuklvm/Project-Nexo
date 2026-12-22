/*
 * Análise profunda e base de peças em qualquer idioma (item 41, parte 3): as frases nascem de locales, e trocar o
 * idioma não muda nenhum achado, gravidade, passo do plano nem peça reconhecida.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { H, D, baseInventory, harness } = require('./deep-analysis.comum.cjs');
const { comIdiomaFalso } = require('./idioma-falso.cjs');

const agora = Date.parse('2026-11-11T12:00:00Z');
function laudo() {
  const profile = H.identify(baseInventory({ bios: { version: 'F20', date: '2022-08-01' } }), { now: agora });
  const findings = D.buildFindings({
    profile, now: agora, facts: { hags: 1, gameMode: 0, historical: 1 },
    health: { events: { bugcheck: { count: 2 }, tdr: { count: 3 }, disk: { count: 4 }, lowMemory: { count: 1 } }, wheaIds: [{ id: 18, count: 2 }], rebootPending: { update: true }, fastStartup: 1, lastBoot: '2026-10-20T10:00:00Z' }
  });
  return { findings, plano: D.plan(profile, findings), historia: JSON.stringify(D.narrative(profile, findings)), pecas: H.traits(profile), linhas: H.factLines(profile) };
}

test('achados, plano e gravidade são os mesmos em qualquer idioma; só a frase muda', () => {
  const pt = laudo();
  const outro = comIdiomaFalso(laudo);
  const decide = (r) => [r.findings.map((f) => [f.id, f.area, f.severity, f.confidence]), r.plano.map((p) => [p.id, p.kind]), r.linhas.map((l) => l.node)];
  assert.ok(pt.findings.length > 8);
  assert.deepEqual(decide(outro), decide(pt));
  for (const f of outro.findings) assert.match(f.title, /‹cortex\.(da|hw)\./, f.id);
  for (const etapa of D.STAGES) assert.doesNotMatch(etapa.label, /‹/, 'de volta ao português');
});

test('nenhuma palavra em português sobra no laudo de outro idioma', () => {
  const { findings, plano, historia, pecas, linhas } = comIdiomaFalso(laudo);
  const texto = JSON.stringify([findings, plano, historia, pecas, linhas], (chave, valor) => (['id', 'area', 'severity', 'confidence', 'kind', 'node', 'knobs', 'settings', 'goto', 'key', 'fix', 'suspect'].includes(chave) ? undefined : valor)).replace(/‹[^›]*›/g, '');
  const sobra = texto.match(/[^",]*(?:[ãõçáéíóúâêô]|\b(?:de|da|do|em|com|sem|para|não|placa|memória|rede|disco)\b)[^",]*/gi) || [];
  assert.deepEqual(sobra, []);
});

test('a verificação inteira roda em outro idioma e chega ao mesmo resultado', async () => {
  const rodar = async () => { const h = harness(); const r = await h.analysis.run(); return { r, acoes: h.emitted.map((e) => e.action).filter(Boolean) }; };
  const pt = await rodar();
  const outro = await comIdiomaFalso(rodar);
  assert.deepEqual(outro.r.findings.map((f) => [f.id, f.severity]), pt.r.findings.map((f) => [f.id, f.severity]));
  assert.equal(outro.r.score, pt.r.score);
  assert.ok(outro.acoes.every((a) => /‹|medindo a rede…|^$/.test(a)), outro.acoes.find((a) => !/‹/.test(a)));
});

test('datas de um dia não escorregam com o fuso', () => {
  const profile = H.identify(baseInventory({ cpu: { name: 'AMD Ryzen 7 7800X3D 8-Core Processor', cores: 8, threads: 16 }, board: { manufacturer: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING X670E-PLUS' }, bios: { version: '0805', date: '2023-02-01' } }), { now: agora });
  const bios = D.buildFindings({ profile, health: { events: {} }, now: agora }).find((f) => f.id === 'am5-bios');
  assert.match(bios.detail || bios.why || JSON.stringify(bios), /01\/02\/2023/);
});

test('peças: em outro idioma só os campos de texto mudam (fabricante, geração e soquete decidem regras)', () => {
  const cpus = ['AMD Ryzen 7 5700X3D 8-Core Processor', '12th Gen Intel(R) Core(TM) i7-12700H', 'Intel(R) Core(TM) i7-3930K CPU', 'Intel(R) Xeon(R) CPU E5-2670 v3', 'Intel(R) Core(TM) Ultra 7 258V', 'Snapdragon(R) X 12-core X1E80100', 'AMD FX-8350'];
  const gpus = ['NVIDIA GeForce RTX 4060', 'AMD Radeon RX 6600', 'Intel(R) Arc(TM) A750', 'Intel(R) Arc(TM) Graphics', 'Intel(R) Iris(R) Xe Graphics', 'Intel(R) UHD Graphics 770', 'Microsoft Basic Display Adapter', 'AMD Radeon(TM) Graphics'];
  const placas = ['ROG STRIX B550-F GAMING', 'PRIME Z790-P WIFI', 'X99-A'];
  const ler = () => [...cpus.map((name) => H.decodeCpu({ name, cores: 8, threads: 16 })), ...gpus.map((name) => H.decodeGpu({ name })), ...placas.map((p) => H.decodeChipset(p))];
  const TEXTO = new Set(['generationLabel', 'notes', 'note', 'cpus', 'pcie', 'ddr', 'features', 'family', 'architecture']);
  const pt = ler();
  comIdiomaFalso(ler).forEach((peca, i) => { for (const campo of Object.keys(pt[i])) if (!TEXTO.has(campo)) assert.deepEqual(peca[campo], pt[i][campo], `${pt[i].name || pt[i].id}: ${campo}`); });
});
