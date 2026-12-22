/*
 * Otimizador, laboratório, diagnóstico de rede e relatório de sessão em qualquer idioma (item 41, parte 4): trocar o
 * idioma muda só a frase; o que o Nexo escolhe, grava e mede é o mesmo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Opt = require('../src/optimizer.js');
const Lab = require('../src/lab.js');
const Session = require('../src/session.js');
const Actions = require('../electron/optimizer-actions.cjs');
const Elevate = require('../electron/elevate.cjs');
const { analyze } = require('../electron/net-doctor.cjs');
const { interpret } = require('../electron/system-scan.cjs');
const { comIdiomaFalso } = require('./idioma-falso.cjs');

const GB = 1024 ** 3;
const PC = {
  kind: 'desktop', os: { platform: 'win32', build: 26100 }, cpu: { vendor: 'AMD', model: 'Ryzen 7 5700X3D', cores: 8 }, memory: { totalBytes: 32 * GB },
  gpus: [{ name: 'GeForce RTX 4070', discrete: true }], disks: [{ kind: 'nvme', system: true }], displays: [{ vrr: true }]
};
/** O plano inteiro, com a leitura do Registro refeita no idioma ativo (as opções dela também são traduzidas). */
function plano() {
  const scan = interpret({ 'gamedvr#0': 1, 'gamedvr#1': 1, 'deliveryopt#0': null, 'powerthrottling#0': null, 'lastaccess#0': 0x80000002, 'hags#0': 1, 'directx#0': null, 'sysresp#0': 20, 'netthrottle#0': 10 });
  const findings = [{ id: 'gravacao-fundo', severity: 'baixa' }, { id: 'gpu-hags', severity: 'baixa' }, { id: 'wifi-24', severity: 'baixa' }];
  return Opt.buildPlan({
    report: { profile: PC, findings, observation: { background: [] }, plan: [] }, scan, nicTweaks: Actions.NIC_TWEAKS, sensors: true, power: { active: Opt.POWER_SAVER },
    startup: [{ source: 'user-run', name: 'Steam', exe: 'steam.exe', enabled: true }],
    nics: [{ guid: '{11111111-2222-3333-4444-555555555555}', name: 'Realtek PCIe GbE', media: 'ethernet', props: [{ keyword: '*EEE', value: '1', valid: ['0', '1'] }] }],
    game: { name: 'Roblox', exe: 'C:\\Jogos\\RobloxPlayerBeta.exe', exeName: 'RobloxPlayerBeta.exe' }
  });
}

test('o plano do otimizador escolhe e grava o mesmo em qualquer idioma', () => {
  const decide = (p) => p.steps.map((s) => [s.id, s.kind, s.category, s.method, s.selected, s.admin === true, JSON.stringify(s.change || null, (k, v) => (/label$/i.test(k) ? undefined : v))]);
  const pt = plano();
  const outro = comIdiomaFalso(plano);
  assert.ok(pt.steps.length > 8);
  assert.deepEqual(decide(outro), decide(pt));
  for (const passo of outro.steps.filter((s) => s.kind !== 'startup')) assert.match(passo.title, /‹/, passo.id);
});

test('o espaço do laboratório acompanha a troca de idioma sem mudar valor nenhum', () => {
  const valores = () => Lab.SPACE.map((k) => [k.id, k.values, k.risk]);
  const pt = valores();
  comIdiomaFalso(() => {
    assert.deepEqual(valores(), pt);
    for (const knob of Lab.SPACE) assert.match(knob.label, /‹/, knob.id);
    assert.match(Lab.verdictText('piorou'), /‹/);
  });
  assert.doesNotMatch(Lab.SPACE[0].label, /‹/);
});

test('rede: mesmos achados e correções; nenhum pedaço em português sobra', () => {
  const dns = (server, medianMs, extra = {}) => ({ server, medianMs, failures: 0, tries: 6, freshMs: medianMs * 2, ...extra });
  const medido = () => analyze({
    platform: 'win32', info: { adapter: { name: 'E', description: 'NIC', linkSpeed: '100 Mbps', media: '802.3', bps: 1e8 }, autoDetect: true },
    dnsSystem: [dns('192.168.0.1', 420, { failures: 2 })], dnsPublic: { cloudflare: dns('1.1.1.1', 15), google: dns('8.8.8.8', 30) },
    lookup: { ok: false, ms: 9 }, ipv4: { ok: true, ms: 140 }, hasIpv6: true, ipv6: { ok: false }, proxy: { ok: true, server: 'p:80', ms: 5 }, proxyLookup: { ms: 3000, result: 'DIRECT' },
    http: [{ url: 'https://x.test/', ok: true, dnsMs: 10, connectMs: 25, tlsMs: 900, firstByteMs: 1600, totalMs: 1700 }]
  });
  const pt = medido();
  const outro = comIdiomaFalso(medido);
  assert.deepEqual(outro.checks.map((c) => [c.id, c.level, c.fix]), pt.checks.map((c) => [c.id, c.level, c.fix]));
  assert.deepEqual(outro.fixes.map((f) => f.id), pt.fixes.map((f) => f.id));
  const sobra = [outro.summary, ...outro.checks.flatMap((c) => [c.title, c.detail]), ...outro.fixes.map((f) => f.label)].join('|').replace(/‹[^›]*›/g, '');
  assert.match(sobra, /^[|\s]*$/);
  assert.match(pt.summary, /^Achamos \d problemas e \d avisos\.$/);
});

test('sessão: os achados e o que limitou não dependem do idioma', () => {
  const inicio = 1_700_000_000_000;
  const samples = Array.from({ length: 300 }, (_, i) => ({ t: inicio + i * 1000, cpu: 92, maxCore: 99, gpu: 40, mem: 95, temp: 93, clockRatio: 0.6 }));
  const probes = Array.from({ length: 60 }, (_, i) => ({ t: inicio + i * 5000, fg: { name: 'GameX', isGame: true }, cpu: [{ name: 'Outro', cpu: 18 }], gpu: [] }));
  const relato = () => Session.analyze({ startedAt: inicio, endedAt: inicio + 300000, samples, probes, hasGpuSensor: true });
  const pt = relato();
  const outro = comIdiomaFalso(relato);
  assert.ok(pt.findings.length > 2);
  assert.deepEqual(outro.findings.map((f) => [f.id, f.severity, f.confidence]), pt.findings.map((f) => [f.id, f.severity, f.confidence]));
  assert.equal(outro.bottleneck?.verdict, pt.bottleneck?.verdict);
});

test('texto traduzido não sai das aspas do script com administrador (o francês usa ’, que o PowerShell lê como aspas)', () => {
  assert.equal(Actions.psQuote("l’outil d'essai"), "'l’’outil d''essai'");
  comIdiomaFalso(() => {
    const corpo = Elevate.restorePointCore('Nexo');
    assert.match(corpo, /\$r\.note = '‹system\.elevado\.pontoNaoCriado›'/);
  });
});
