/* Placa de vídeo motor por motor (0.11.21, item 10) e Dev Drive (item 5): a leitura e o que ela vira. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Scan = require('../electron/deep-scan/leitura.cjs');
const { OBSERVE_SCRIPT } = require('../electron/deep-scan/scripts-windows.cjs');
const { createDevDrive, doColetor } = require('../electron/criacao/dev-drive.cjs');
const Deep = require('../src/deep-analysis.js');

const PROCS = new Map([[2, { name: 'jogo.exe', path: 'C:\\Jogos\\jogo.exe', window: true }], [3, { name: 'chrome.exe', path: null, window: true }], [4, { name: 'obs64.exe', path: null, window: true }]]);
const motor = (tipo, id, ...donos) => ({ id, tipo, uso: donos.reduce((s, [, uso]) => s + uso, 0), donos: donos.map(([pid, uso]) => ({ pid, uso })) });
const linha = (i, motores) => Scan.parseObserveLine(JSON.stringify({ kind: 'tick', i, t: 1e12 + i * 3000, procs: [{ pid: 2, cpu: 20, io: 0, mem: 1e9 }], gpu: [], motores, cpu: {}, mem: {}, disk: {}, sys: {} }));
/** Quatro leituras (a primeira é descartada) e os achados da placa. */
function achados(...leituras) {
  const ticks = [linha(0, []), ...leituras.map((motores, i) => linha(i + 1, motores))];
  const observation = Deep.summarizeObservation({ ticks, procs: PROCS, match: (exe) => (/jogo/.test(exe) ? { name: 'Hollow Knight' } : null) });
  return Deep.buildFindings({ profile: { disks: [] }, observation }).filter((f) => f.id.startsWith('placa-'));
}
const vezes = (motores) => [motores, motores, motores];

test('3D no limite: aponta quem disputa com o jogo, nunca o jogo', () => {
  const [f] = achados(...vezes([motor('3D', 'luid_1_eng_0', [2, 70], [3, 27])]));
  assert.equal(f.id, 'placa-disputa');
  assert.match(f.title, /Chrome/i);
  assert.match(f.detail, /Hollow Knight/);
  assert.equal(f.evidence.length, 2);
  assert.deepEqual(achados(...vezes([motor('3D', 'a', [2, 97], [3, 3])])), [], 'só o jogo no limite é o normal');
  assert.deepEqual(achados(...vezes([motor('3D', 'a', [2, 50], [3, 20])])), [], 'com folga, ninguém disputa');
  assert.deepEqual(achados(...vezes([motor('3D', 'a', [3, 60], [4, 38])])), [], 'sem jogo, não há o que disputar');
});

test('dois motores com a metade cada um não viram um no limite, e um pico só não conta', () => {
  assert.deepEqual(achados(...vezes([motor('Copy', 'eng_1', [2, 55]), motor('Copy', 'eng_2', [2, 55])])), []);
  assert.deepEqual(achados([motor('Copy', 'eng_1', [2, 100])], [], []), []);
});

test('compressão de vídeo e cópia no limite', () => {
  for (const tipo of ['VideoEncode', 'Video Codec 0']) assert.deepEqual(achados(...vezes([motor(tipo, 'e', [4, 96])])).map((f) => f.id), ['placa-video-cheio'], tipo);
  assert.deepEqual(achados(...vezes([motor('VideoDecode', 'd', [3, 99])])), []);
  const [copia] = achados(...vezes([motor('Copy', 'c', [2, 85])]));
  assert.deepEqual([copia.id, copia.severity], ['placa-copia-cheia', 'baixa']);
});

test('leitura: linha estragada não derruba nem inventa', () => {
  assert.deepEqual(linha(1, 'x').motores, []);
  assert.deepEqual(linha(1, [{ tipo: '3D' }, null, { id: 'a', tipo: '3D', uso: 'NaN', donos: [{ pid: -1, uso: 5 }] }]).motores, [{ id: 'a', tipo: '3D', uso: 0, donos: [] }]);
  assert.match(OBSERVE_SCRIPT, /motores = \$motores/);
});

const volume = (letra, marcas, tamanho = 60e9) => ({ letra, formato: 'ReFS', tamanho, marcas, erro: null });
const pc = ({ volumes = [volume('C', 0), volume('D', 0x6000)], lido = { modo: '1', versao: '4.18.24090.11', tempoReal: true, empresa: false }, ram = 16 * 1073741824, build = 26100 } = {}) => {
  const pedidos = [];
  const d = createDevDrive({ coletor: async () => JSON.stringify(volumes), powershell: async (script) => { pedidos.push(script); return JSON.stringify(lido); }, ram, build });
  return d.ver().then((r) => ({ ...r, pedidos: pedidos.length }));
};

test('Dev Drive: quais são, se têm confiança e como está o antivírus', async () => {
  assert.deepEqual(await pc(), { drives: [{ letra: 'D', tamanho: 60e9, confiavel: true }], empresa: false, cabe: true, defender: { rapido: true, antigo: false }, pedidos: 1 });
  assert.equal((await pc({ volumes: [volume('D', 0x2000)] })).drives[0].confiavel, false);
  assert.deepEqual((await pc({ lido: { modo: 'Disabled', versao: '4.18.2302.9', tempoReal: true, empresa: true } })).defender, { rapido: false, antigo: true });
  assert.equal((await pc({ lido: { modo: '1', versao: '4.18.2303.8', tempoReal: false } })).defender.rapido, null, 'com outro antivírus, o modo do Defender não diz nada');
  assert.deepEqual((await pc({ lido: null })).defender, { rapido: null, antigo: false });
});

test('Dev Drive: sem nenhum, não acorda o antivírus; PC pequeno ou Windows 10 não recebe a sugestão', async () => {
  const sem = await pc({ volumes: [volume('C', 0)] });
  assert.deepEqual([sem.drives, sem.cabe, sem.pedidos], [[], true, 0]);
  assert.deepEqual([(await pc({ ram: 4e9 })).cabe, (await pc({ build: 19045 })).cabe], [false, false]);
  assert.deepEqual(doColetor(JSON.stringify([{ letra: 'C', marcas: null, erro: 1 }])), [], 'Windows 10 não conhece a pergunta');
  assert.equal(doColetor('erro'), null);
  assert.equal(await createDevDrive({ coletor: async () => { throw new Error('sem coletor'); }, powershell: async () => '', ram: 1, build: 1 }).ver(), null);
});
