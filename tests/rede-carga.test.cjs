/*
 * O teste da internet cheia (0.11.20, item 66): as contas do IETF, o que a pessoa lê, e a medida inteira contra um servidor
 * local que imita a fila do roteador. A fila de verdade (tc do Linux) e a Cloudflare ficam em .github/workflows/rede.yml.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCarga } = require('../electron/net/carga.cjs');
const { checagem, estavel, limite, nivel, resumir, rpm, subida, textos } = require('../electron/net/rpm.cjs');
const { analyze } = require('../electron/net-doctor.cjs');
const { abrir } = require('../dev/rede/servidor.cjs');
const I18n = require('../src/i18n.js');

const sonda = (ms) => ({ tcp: ms, tls: ms, http: ms, ping: ms });
const medida = (parada, download, envio) => ({ at: Date.now(), bytes: 1, parada: { ping: parada }, download: { ping: download, mbps: 100, rpm: 500 }, envio: { ping: envio, mbps: 20.5, rpm: 400 } });

test('RPM: média das conexões novas e das cheias, sem as 5% piores', () => {
  assert.equal(rpm({ novas: [sonda(60)], mesmas: [60] }), 1000);
  assert.equal(rpm({ novas: [sonda(60)], mesmas: [30] }), 1500);
  assert.equal(rpm({ novas: Array(19).fill(sonda(60)).concat(sonda(9000)), mesmas: Array(20).fill(60) }), 1000, 'uma perdida em vinte não muda');
  assert.equal(rpm({ novas: [{ tcp: 60, tls: null, http: 60 }], mesmas: [60] }), 1000, 'sem criptografia, conta só o que houve');
  assert.equal(rpm({ novas: [], mesmas: [60] }), null);
  assert.equal(rpm(), null);
});

test('estável só com quatro passos iguais; o resumo olha os quatro últimos', () => {
  assert.equal(estavel([100, 100, 100]), false);
  assert.equal(estavel([1, 100, 101, 99, 100]), true);
  assert.equal(estavel([100, 200, 100, 200]), false);
  const passo = (bytes, ms) => ({ bytes, ms: 1000, novas: [sonda(ms)], mesmas: [ms] });
  const r = resumir([passo(1, 900), ...Array(4).fill(passo(12.5e6, 60))]);
  assert.deepEqual([r.mbps, r.ping, r.rpm, r.confianca], [100, 60, 1000, 'alta']);
  assert.equal(resumir([60, 20, 60, 20].map((ms) => passo(12.5e6, ms))).confianca, 'media', 'vazão firme, ping mudando');
  assert.deepEqual([resumir([]).mbps, resumir([]).ping, resumir([]).rpm], [0, null, null]);
});

test('o nível sai de quanto o ping sobe no pior sentido', () => {
  assert.equal(subida(medida(10, 25, 90)), 80);
  assert.equal(subida(medida(20, 15, 18)), 0, 'nunca negativo');
  assert.equal(subida({ parada: { ping: null }, download: null }), null);
  assert.equal(subida(null ?? undefined), null);
  assert.deepEqual([medida(10, 12, 14), medida(10, 60, 14), medida(10, 60, 400)].map(nivel), ['ok', 'aviso', 'problema']);
  assert.equal(limite(100), 90);
  assert.equal(limite(0.4), 1);
});

test('o conselho leva o limite para o roteador, e o diagnóstico repete a medida só por uma semana', () => {
  const i18n = { t: I18n.t, fmtNumber: I18n.fmtNumber };
  const ruim = textos(medida(10, 200, 400), i18n);
  assert.match(ruim.conselho, /90 Mbps de download e 18 Mbps de envio/);
  assert.match(ruim.medido, /10 ms .* 200 ms .* 400 ms/);
  assert.equal(textos(medida(10, 12, 14), i18n).conselho, null);
  assert.equal(textos({ at: 1, parada: { ping: null } }, i18n).nivel, null);
  assert.equal(checagem(medida(10, 200, 400), i18n).level, 'problema');
  assert.equal(checagem({ ...medida(10, 200, 400), at: Date.now() - 8 * 86400000 }, i18n), null);
  assert.equal(checagem(null, i18n), null);
  const r = analyze({ platform: 'win32', info: {}, dnsSystem: [], dnsPublic: {}, carga: medida(10, 12, 60) });
  assert.deepEqual(r.checks.filter((c) => c.id === 'carga').map((c) => c.level), ['aviso']);
  assert.ok(!analyze({ platform: 'win32', info: {}, dnsSystem: [], dnsPublic: {} }).checks.some((c) => c.id === 'carga'));
});

test('a medida inteira: vê a fila crescer, acerta a vazão e gasta pouco com sondas', async (t) => {
  const servidor = await abrir({ mbps: 80, ping: 12, cheio: 140 });
  t.after(() => servidor.fechar());
  const passos = [];
  const r = await createCarga({ passoMs: 250 })({ base: servidor.base, aoPasso: (p) => passos.push(p.sentido) });
  assert.ok(r.parada.ping >= 10 && r.parada.ping < 60, `parada ${r.parada.ping}`);
  for (const lado of ['download', 'envio']) assert.ok(r[lado].ping >= 130 && r[lado].rpm < 800, `${lado} ${JSON.stringify(r[lado])}`);
  assert.ok(r.download.mbps > 40 && r.download.mbps < 100, `download ${r.download.mbps}`);
  assert.equal(nivel(r), 'problema');
  assert.deepEqual([...new Set(passos)], ['parada', 'download', 'envio']);
  assert.ok(r.download.conexoes <= 16 && r.envio.conexoes <= 16);
  assert.equal(r.bytes, r.download.bytes + r.envio.bytes);
});

test('o teto de dados corta o teste, e parar, recusa e falta de internet viram erro claro', async (t) => {
  const solto = await abrir();
  const recusa = await abrir({ recusar: 429 });
  t.after(() => Promise.all([solto.fechar(), recusa.fechar()]));
  const r = await createCarga({ passoMs: 200, teto: { download: 20e6, envio: 10e6 }, pedaco: 5e6 })({ base: solto.base });
  assert.ok(r.download.bytes >= 20e6 && r.download.bytes < 400e6, `${r.download.bytes}`);
  await assert.rejects(createCarga({ passoMs: 200 })({ base: recusa.base }), /resposta-429/);
  await assert.rejects(createCarga({ passoMs: 200 })({ base: 'http://127.0.0.1:9' }), /ECONNREFUSED/);
  const parar = new AbortController();
  const andando = createCarga({ passoMs: 200 })({ base: solto.base, sinal: parar.signal });
  setTimeout(() => parar.abort(), 150);
  await assert.rejects(andando, /parado/);
});

test('fiação: só a pedido, com confirmação, fora de jogo e do laboratório', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const ipc = ler('electron/ipc/rede-carga.cjs');
  assert.match(ipc, /labState\.running/);
  assert.match(ipc, /emJogo\?\.\(\) === true/);
  const tela = ler('src/view-net-carga.js');
  assert.ok(tela.indexOf('Nexo.confirm') < tela.indexOf('bridge.loadTestNetwork()'));
  // O diagnóstico, a análise profunda e a IA leem a última medida, mas nenhum deles começa o teste.
  for (const f of ['electron/net-doctor.cjs', 'electron/ipc/analise.cjs', 'electron/ia-tools/montar.cjs']) assert.doesNotMatch(ler(f), /createCarga|net:carga'/);
  assert.ok(JSON.parse(ler('package.json')).build.asarUnpack.includes('electron/net/**'), 'o processo de trabalho acha a medida fora do asar');
});
