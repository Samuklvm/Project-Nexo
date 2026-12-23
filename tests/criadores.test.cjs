/* O espaço de quem cria e programa (0.11.21, itens 4, 6, 8, 29 e 30), com pastas de verdade: electron/criacao/. */
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { protegido } = require('../electron/criacao/nunca-apagar.cjs');
const { createCachesDeEdicao, discoDe } = require('../electron/criacao/caches-de-edicao.cjs');
const { createCachesPesados } = require('../electron/criacao/caches-pesados.cjs');
const { createCompilacaoLinux } = require('../electron/criacao/compilacao-linux.cjs');
const { createSentinela } = require('../electron/criacao/sentinela.cjs');
const { createImunidade } = require('../electron/imunidade.cjs');
const Atlas = require('../src/atlas.js');

const DIA = 86400000;
const base = fsSync.realpathSync.native( // no Windows, o nome curto da pasta temporária vira o comprido
  fsSync.mkdtempSync(path.join(os.tmpdir(), 'nexo-criadores-')));
after(() => fsSync.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
let casas = 0;
const casa = () => { const pasta = path.join(base, `casa${casas += 1}`); fsSync.mkdirSync(pasta); return pasta; };
async function criar(arquivo, bytes = 10) { await fs.mkdir(path.dirname(arquivo), { recursive: true }); await fs.writeFile(arquivo, Buffer.alloc(bytes)); return arquivo; }
const existe = (arquivo) => fsSync.existsSync(arquivo);

/** O relógio anda para a frente em vez de voltar a data dos arquivos: a de criação ninguém consegue mudar. */
function edicao(home, { platform = 'win32', nomes = [], discos = [{ raiz: base, livre: 1e9, uso: 0.9 }], dias = 100, outros = {} } = {}) {
  return createCachesDeEdicao({ fs: outros.fs || fs, path, platform, home, env: { APPDATA: path.join(home, 'roaming'), LOCALAPPDATA: path.join(home, 'local') }, discos: async () => discos, abertos: async () => nomes, agora: () => Date.now() + dias * DIA });
}

test('nunca apagar: todo cache de shader que o Nexo conhece, nos dois sistemas, e os projetos', () => {
  for (const platform of ['win32', 'linux']) {
    const pastas = createImunidade({ platform, home: base, env: {} }).shaderDirs();
    assert.ok(pastas.length >= 4);
    for (const [, nome, pasta] of pastas) assert.equal(protegido(path.join(pasta, 'a', 'b.bin')), 'shader', nome);
  }
  assert.equal(protegido('C:\\Users\\voce\\AppData\\Local\\D3DSCache\\x\\y.idx'), 'shader');
  assert.equal(protegido('/tmp/corte final.PRPROJ'), 'projeto');
  assert.equal(protegido('/tmp/instalador.log'), null);
});

test('edição: só sai o que é cache, está parado e tem a terminação certa', async () => {
  const home = casa();
  const comum = path.join(home, 'roaming', 'Adobe', 'Common');
  const velho = await criar(path.join(comum, 'Media Cache Files', 'a 48000.cfa'), 100);
  const fundo = await criar(path.join(comum, 'Peak Files', 'sub', 'b.pek'), 50);
  const outro = await criar(path.join(comum, 'Media Cache Files', 'anotações.txt'));
  const video = await criar(path.join(comum, 'Media Cache Files', 'original.mov'));
  const shader = await criar(path.join(comum, 'Media Cache', 'DXCache', 'c.cfa'));
  const fora = await criar(path.join(home, 'Videos', 'd.cfa'));

  const novo = edicao(home, { dias: 10 });
  assert.equal((await novo.ver())[0].parados.arquivos, 0);
  assert.deepEqual(await novo.limpar('adobe'), { ok: true, arquivos: 0, bytes: 0 });

  const parado = edicao(home);
  const [visto] = await parado.ver();
  assert.deepEqual([visto.id, visto.arquivos, visto.bytes, visto.parados, visto.aberto], ['adobe', 2, 150, { arquivos: 2, bytes: 150 }, false]);
  assert.equal(visto.exemplos[0].nome, 'a 48000.cfa', 'o maior aparece primeiro');
  assert.equal(visto.lugares[0].uso, 0.9);
  assert.deepEqual(await parado.limpar('adobe'), { ok: true, arquivos: 2, bytes: 150 });
  assert.deepEqual([velho, fundo, outro, video, shader, fora].map(existe), [false, false, true, true, true, true]);
});

test('edição: com o programa aberto, ou sem saber, nada é apagado', async () => {
  const home = casa();
  const arquivo = await criar(path.join(home, 'roaming', 'Adobe', 'Common', 'Media Cache Files', 'a.pek'));
  assert.deepEqual(await edicao(home, { nomes: ['explorer', 'adobe premiere pro'] }).limpar('adobe'), { ok: false, motivo: 'aberto' });
  assert.deepEqual(await edicao(home, { nomes: null }).limpar('adobe'), { ok: false, motivo: 'nao-sei' });
  assert.deepEqual(await edicao(home).limpar('../..'), { ok: false, motivo: 'desconhecido' });
  const dois = edicao(home, { nomes: ['afterfx'] });
  assert.deepEqual((await Promise.all([dois.limpar('adobe'), dois.limpar('adobe')])).map((r) => r.motivo), ['aberto', 'ocupado']);
  assert.ok(existe(arquivo));
});

test('edição: atalho para outra pasta não é seguido, e o arquivo usado no meio da limpeza fica', async (t) => {
  const home = casa();
  const cache = path.join(home, 'CacheClip');
  const longe = await criar(path.join(home, 'longe', 'z.dvcc'));
  const usado = await criar(path.join(cache, 'usado.dvcc'));
  const velho = await criar(path.join(cache, 'velho.dvcc'));
  try { fsSync.symlinkSync(path.dirname(longe), path.join(cache, 'atalho'), 'junction'); } catch { t.diagnostic('sem permissão para criar atalho'); }
  let vezes = 0;
  // Na segunda olhada, logo antes de apagar, o arquivo acabou de ser usado.
  const mexido = { ...fs, lstat: async (alvo) => { const s = await fs.lstat(alvo); if (alvo === usado && (vezes += 1) > 1) s.atimeMs = Date.now() + 100 * DIA; return s; } };
  assert.equal((await edicao(home, { platform: 'linux', outros: { fs: mexido } }).limpar('resolve')).arquivos, 1);
  assert.deepEqual([longe, usado, velho].map(existe), [true, true, false]);
});

test('disco: vale a raiz mais comprida que contém a pasta', () => {
  const lista = [{ raiz: '/' }, { raiz: '/mnt/video' }];
  assert.equal(discoDe(path.posix, '/mnt/video/CacheClip', lista).raiz, '/mnt/video');
  assert.equal(discoDe(path.posix, '/mnt/video2/x', lista).raiz, '/');
  assert.equal(discoDe(path.win32, 'D:\\CacheClip', [{ raiz: 'C:\\' }, { raiz: 'D:\\' }]).raiz, 'D:\\');
  assert.equal(discoDe(path.win32, 'E:\\x', [{ raiz: 'C:\\' }]), null);
});

/** Um arquivo que diz ter o tamanho pedido, sem gastar o disco. */
const deMentira = (bytes) => ({ ...fs, lstat: async (alvo) => Object.assign(await fs.lstat(alvo), { size: bytes }) });
const pesados = (home, { env = {}, platform = 'linux', bytes = 1e9, livre = 100e9 } = {}) => createCachesPesados({
  fs: deMentira(bytes), path, platform, home, env, discos: async () => [{ raiz: base, livre: 1e9, uso: 0.9 }, { raiz: path.join(path.parse(base).root, 'outro'), livre, uso: 0.1 }]
}).ver();

test('caches pesados: mede, diz a variável e monta o comando só quando há outro disco com espaço', async () => {
  const home = casa();
  await criar(path.join(home, '.npm', '_cacache', 'x'));
  await criar(path.join(home, '.cargo', 'registry', 'y'));
  await criar(path.join(home, '.cargo', 'registry', 'z'));
  const vistos = await pesados(home);
  assert.deepEqual(vistos.map((c) => [c.id, c.bytes, c.inteira, c.parcial]), [['cargo', 2e9, true, false], ['npm', 1e9, false, false]]);
  const destino = path.join(path.parse(base).root, 'outro', 'caches', 'npm');
  assert.equal(vistos[1].comando, `echo 'export npm_config_cache="${destino}"' >> ~/.profile`);
  assert.equal((await pesados(home, { livre: 10e9 }))[1].comando, null);
  assert.deepEqual(await pesados(home, { bytes: 1e6 }), [], 'cache pequeno não aparece');
});

test('caches pesados: o que a pessoa já mudou é medido no lugar novo, e o MAVEN_OPTS dela não é sobrescrito', async () => {
  const home = casa();
  const novo = path.join(home, 'novo');
  await criar(path.join(novo, 'x'));
  await criar(path.join(home, '.m2', 'repository', 'x'));
  const [npm, maven] = await pesados(home, { env: { npm_config_cache: novo, MAVEN_OPTS: '-Xmx2g' } });
  assert.deepEqual([npm.id, npm.pasta, npm.mudada, npm.comando], ['npm', novo, true, null]);
  assert.deepEqual([maven.id, maven.mudada, maven.comando], ['maven', false, null]);
  await criar(path.join(home, '.nuget', 'packages', 'x'));
  const windows = await pesados(home, { platform: 'win32', env: { LOCALAPPDATA: path.join(home, 'nada') } });
  assert.match(windows.find((c) => c.id === 'nuget').comando, /^setx NUGET_PACKAGES ".+nuget"$/);
  assert.match(windows.find((c) => c.id === 'maven').comando, /^setx MAVEN_OPTS "-Dmaven\.repo\.local=.+maven"$/);
});

const GB = 1048576; // em kB, como o /proc/meminfo
const compilar = ({ tem = ['gcc'], espera = 30, livre = 16 * GB, tmp = true } = {}) => createCompilacaoLinux({
  tem: async (nome) => tem.includes(nome),
  fs: { readFile: async (arquivo) => ({
    '/proc/pressure/io': espera === null ? '' : `some avg10=0.00 avg60=1.00 avg300=${espera} total=1\nfull avg10=0.00 avg60=0.00 avg300=99.00 total=1\n`,
    '/proc/meminfo': `MemTotal: ${32 * GB} kB\nMemAvailable:   ${livre} kB\n`, '/proc/mounts': `/dev/sda1 / ext4 rw 0 0\n${tmp ? 'tmpfs /tmp tmpfs rw 0 0\n' : ''}tmpfs /dev/shm tmpfs rw 0 0\n`
  })[arquivo] }
}).ver();

test('compilar no Linux: memória só com o disco segurando e RAM sobrando', async () => {
  assert.equal(await compilar({ tem: [] }), null, 'sem compilador, o assunto não aparece');
  assert.deepEqual(await compilar(), { cache: null, sugerir: 'ccache', disco: 'segura', espera: 30, tmpfs: { pasta: '/tmp', livre: 8 * GB * 1024 } });
  assert.equal((await compilar({ tmp: false })).tmpfs.pasta, '/dev/shm');
  assert.deepEqual([(await compilar({ livre: 4 * GB })).tmpfs, (await compilar({ espera: 2 })).tmpfs], [null, null]);
  assert.deepEqual([(await compilar({ espera: 2 })).disco, (await compilar({ espera: null })).disco], ['calmo', null]);
  assert.deepEqual([(await compilar({ tem: ['cargo'] })).sugerir, (await compilar({ tem: ['gcc', 'kache'] })).cache, (await compilar({ tem: ['gcc', 'kache'] })).sugerir], ['sccache', 'kache', null]);
});

test('sentinela: avisa do disco cheio do editor que abriu, uma vez por dia', async () => {
  const avisos = [];
  const dito = new Set();
  let uso = 0.95;
  const s = createSentinela({
    lugares: async () => [{ id: 'resolve', disco: { raiz: 'D:\\', uso, livre: 5e9 } }, { id: 'adobe', disco: { raiz: 'C:\\', uso: 0.5, livre: 1 } }, { id: 'resolve', disco: null }],
    primeiraVezHoje: async (chave) => !dito.has(chave) && Boolean(dito.add(chave)), avisar: (aviso) => avisos.push(aviso)
  });
  await s.abriu({ name: 'Blender' });
  await s.abriu({ name: 'Premiere Pro' });
  assert.equal(avisos.length, 0);
  await s.abriu({ name: 'DaVinci Resolve' });
  await s.abriu({ name: 'DaVinci Resolve' });
  assert.deepEqual(avisos, [{ programa: 'DaVinci Resolve', disco: 'D:\\', uso: 0.95, livre: 5e9 }]);
  uso = 0.8; dito.clear();
  assert.equal(await s.abriu({ name: 'DaVinci Resolve' }), null);
});

test('Atlas: diz quantos codificadores a placa tem, pela tabela da NVIDIA', () => {
  const ler = (name) => Atlas.evaluateFacts({ platform: 'win32', displays: [{ name, current: 60 }] }).nvenc?.text || '';
  for (const placa of ['NVIDIA GeForce RTX 4070 Ti SUPER', 'NVIDIA GeForce RTX 4080 Laptop GPU', 'NVIDIA GeForce RTX 5070 Ti', 'NVIDIA GeForce RTX 4090']) assert.match(ler(placa), / 2 codificadores/, placa);
  assert.match(ler('NVIDIA GeForce RTX 5090 Laptop GPU'), / 3 codificadores/);
  for (const placa of ['NVIDIA GeForce RTX 4070 SUPER', 'NVIDIA GeForce RTX 5070 Ti Laptop GPU', 'NVIDIA GeForce RTX 4060 Ti', 'AMD Radeon RX 7900 XTX', 'NVIDIA GeForce RTX 5060 Ti']) assert.equal(ler(placa), '', placa);
});

test('a tela pede confirmação com a lista antes de apagar', () => {
  const tela = fsSync.readFileSync(path.join(__dirname, '..', 'src', 'view-criadores.js'), 'utf8');
  assert.ok(tela.indexOf('Nexo.confirm') > 0 && tela.indexOf('Nexo.confirm') < tela.indexOf('bridge.cleanCreatorCache'));
});
