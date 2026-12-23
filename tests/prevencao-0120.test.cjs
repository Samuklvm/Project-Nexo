/*
 * O que piorou no PC (v0.11.20, fatia 20.2, itens 35 a 38): a conexão da placa de vídeo, o mapa das portas USB, os
 * caches de shader que passam do tamanho no Linux e o selo "Forja fria".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createConexaoPlaca } = require('../electron/conexao-placa.cjs');
const { createGpuSysfs } = require('../electron/linux/gpu-sysfs.cjs');
const { createCacheLinux } = require('../electron/imunidade/cache-linux.cjs');
const { createForja } = require('../electron/imunidade/forja.cjs');
const { createImunidade } = require('../electron/imunidade.cjs');
const { sessaoDoJogo } = require('../src/cortex/ciclos/comum.cjs');
const { sessionResumo } = require('../src/cortex/salas.cjs');
const Imunidade = require('../src/cortex/imunidade.js');
const Deep = require('../src/deep-analysis.js');

const GIB = 1024 ** 3;
const DIA = 86400000;
const MIN = 60000;

/** Um disco de mentira: { '/caminho/arquivo': texto | { size, mtimeMs, texto } }. */
function disco(arquivos, atalhos = {}) {
  const some = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  const tudo = Object.keys(arquivos);
  return {
    readFile: async (p) => { const a = arquivos[p] ?? some(); return typeof a === 'string' ? a : a.texto ?? ''; },
    stat: async (p) => { const a = arquivos[p] ?? some(); return typeof a === 'string' ? { size: a.length, mtimeMs: 0 } : { size: a.size, mtimeMs: a.mtimeMs ?? 0 }; },
    realpath: async (p) => atalhos[p] ?? p,
    async readdir(p, opcoes) {
      const nomes = [...new Set(tudo.filter((f) => f.startsWith(`${p}/`)).map((f) => f.slice(p.length + 1).split('/')[0]))];
      if (!nomes.length) some();
      return opcoes?.withFileTypes ? nomes.map((name) => ({ name, isFile: () => `${p}/${name}` in arquivos, isDirectory: () => !(`${p}/${name}` in arquivos) })) : nomes;
    }
  };
}

/* ---------------- 35. A conexão da placa ---------------- */
function placaVigiada(guardado = null) {
  let agora = 1e12;
  const gravado = [];
  const vigia = createConexaoPlaca({ carregar: () => guardado, guardar: (p) => gravado.push(structuredClone(p)), now: () => agora });
  const ler = (gen, largura, extra = {}) => { agora += MIN; vigia.anotar([{ modelo: 'RTX', gen, largura, uso: 95, clock: 2500, clockMax: 2700, ...extra }]); };
  return { vigia, ler, gravado, passar: (ms) => { agora += ms; } };
}

test('a placa que já foi x16 e fica em x8 trabalhando vira aviso; em repouso, não', () => {
  const { vigia, ler } = placaVigiada();
  ler(4, 16);
  for (let i = 0; i < 40; i++) ler(1, 16, { uso: 3 });
  for (let i = 0; i < 40; i++) ler(1, 16, { clock: 300 });
  assert.equal(vigia.estado()[0].agora, null, 'repouso e clock baixo não contam');
  for (let i = 0; i < 19; i++) ler(4, 8);
  assert.equal(vigia.estado()[0].agora, null, 'ainda não confirmou');
  ler(4, 8);
  assert.deepEqual(vigia.estado(), [{ modelo: 'RTX', melhor: { gen: 4, largura: 16 }, agora: { gen: 4, largura: 8 } }]);
  assert.match(Imunidade.conexao(vigia.estado()).itens[0].texto, /já usou PCIe 4\.0 x16 e agora fica em PCIe 4\.0 x8.*SSD novo/);
  ler(4, 16);
  assert.equal(vigia.estado()[0].agora, null, 'voltou ao normal');
});

test('leituras rápidas demais não confirmam; um mês depois, o novo valor é o normal; a memória volta do disco', () => {
  const { vigia, ler, passar, gravado } = placaVigiada({ RTX: { melhor: { gen: 5, largura: 16 }, vista: 1, agora: null } });
  for (let i = 0; i < 30; i++) { passar(-MIN + 1000); ler(4, 16); }
  assert.equal(vigia.estado()[0].agora, null, '30 leituras em 30 segundos');
  passar(10 * MIN);
  ler(4, 16);
  assert.deepEqual(vigia.estado()[0].agora, { gen: 4, largura: 16 });
  assert.match(Imunidade.conexao(vigia.estado()).itens[0].texto, /PCIe 5\.0 x16 e agora fica em PCIe 4\.0 x16.*BIOS/);
  passar(31 * DIA);
  ler(4, 16);
  assert.deepEqual(vigia.estado(), [{ modelo: 'RTX', melhor: { gen: 4, largura: 16 }, agora: null }]);
  assert.deepEqual(Object.keys(gravado.at(-1)), ['RTX']);
  assert.ok(gravado.length < 15, `não grava a cada leitura (${gravado.length})`);
});

test('leitura sem número não muda nada, e o aviso chega ao portão do Cortex', () => {
  const { vigia, ler } = placaVigiada();
  ler(null, 16); ler(4, null); ler(4, 16, { modelo: null }); ler(4, 16, { uso: null }); ler(99, 16);
  vigia.anotar(null);
  assert.deepEqual(vigia.estado(), []);
  const conexao = Imunidade.conexao([{ modelo: 'RTX', melhor: { gen: 4, largura: 16 }, agora: { gen: 3, largura: 16 } }]);
  assert.deepEqual(Imunidade.avisos({ conexao }).map((a) => a.id), ['imunidade:conexao']);
  assert.deepEqual(Imunidade.avisos({ conexao: Imunidade.conexao([{ modelo: 'RTX', melhor: { gen: 4, largura: 16 }, agora: null }]) }), []);
});

test('AMD no Linux: a conexão lida é a do encaixe, não a da ponte de dentro da placa', async () => {
  const raiz = '/sys/devices/pci0000:00/0000:00:01.1';
  const fora = `${raiz}/0000:01:00.0`;
  const gpu = `${fora}/0000:02:00.0/0000:03:00.0`;
  const conta = { vendor: '0x1002\n' };
  const no = (pasta, campos) => Object.fromEntries(Object.entries(campos).map(([k, v]) => [`${pasta}/${k}`, v]));
  const arquivos = {
    ...no(raiz, { vendor: '0x1022\n', class: '0x060400\n', current_link_speed: '32.0 GT/s PCIe\n', current_link_width: '16\n' }),
    ...no(fora, { ...conta, class: '0x060400\n', current_link_speed: '8.0 GT/s PCIe\n', current_link_width: '8\n' }),
    ...no(`${fora}/0000:02:00.0`, { ...conta, class: '0x060400\n', current_link_speed: '16.0 GT/s PCIe\n', current_link_width: '16\n' }),
    ...no('/sys/class/drm/card0/device', { ...conta, gpu_busy_percent: '97\n', mem_info_vram_total: '17163091968\n', 'power/runtime_status': 'active\n' })
  };
  const sys = disco(arquivos, { '/sys/class/drm/card0/device': gpu });
  const lida = await createGpuSysfs({ fs: sys, path: path.posix }).conexao();
  assert.deepEqual([lida.gen, lida.largura, lida.uso], [3, 8, 97]);
  arquivos['/sys/class/drm/card0/device/power/runtime_status'] = 'suspended\n';
  assert.equal(await createGpuSysfs({ fs: sys, path: path.posix }).conexao(), null, 'placa dormindo não é acordada');
  assert.equal(await createGpuSysfs({ fs: disco({}), path: path.posix }).conexao(), null);
});

/* ---------------- 36. O mapa das portas ---------------- */
test('o mapa junta por grupo, põe quem está no hub embaixo dele e diz onde o mouse rápido fica melhor', () => {
  const ap = (id, extra) => ({ id, pai: null, controlador: 0, porta: id, nome: `A${id}`, hub: false, tipos: [], hz: null, ...extra });
  const usb = { controladores: 3, aparelhos: [ap(5, { tipos: ['mouse'], hz: 8000 }), ap(2, { hub: true }), ap(3, { pai: 2, tipos: ['disco'] }), ap(4, { controlador: 1, tipos: ['camera'] })] };
  const grupos = Deep.gruposUsb(usb);
  assert.deepEqual(grupos.map((g) => [g.n, g.estado]), [[1, 'mouse'], [2, 'pesado'], [3, 'livre']]);
  assert.deepEqual(grupos[0].itens.map((i) => [i.nome, i.rapido, i.filhos.map((f) => f.nome)]), [['A2', false, ['A3']], ['A5', true, []]]);
  assert.deepEqual(grupos[2].itens, []);
  const comum = Deep.gruposUsb({ controladores: 1, aparelhos: [ap(1, { tipos: ['mouse'], hz: 1000 })] });
  assert.equal(comum[0].estado, null, 'sem aparelho rápido, nenhum grupo é melhor que outro');
  assert.deepEqual(Deep.gruposUsb(null), []);
});

/* ---------------- 37. Os caches que passam do tamanho ---------------- */
const APPS = '/jogos/steamapps';
const junto = (appid, size) => ({ [`${APPS}/shadercache/${appid}/nvidiav1/GLCache/placa/driver/steamapp_merged_shader_cache.bin`]: { size } });
const criarCache = (arquivos, extra = {}) => {
  const d = disco(arquivos);
  return createCacheLinux({ readDir: d.readdir, readFile: d.readFile, stat: d.stat, home: '/casa', now: () => Date.parse('2026-12-23T12:00:00'),
    jogos: () => [{ appid: '10', nome: 'Um', steamapps: APPS }, { appid: '20', nome: 'Dois', steamapps: APPS }, { appid: '30', nome: 'Tres', steamapps: APPS }], raizSteam: () => '/steam', ...extra });
};

test('cache da Steam acima de 4 GiB, chave trocada no registro e cache do driver cheio', async () => {
  const registro = ['[2026-12-22 10:00:00] Mismatching key! Entry 1/900.', '[2026-12-01 10:00:00] Mismatching key! Entry 2/900.', '[2026-12-22 10:00:01] Tudo certo'].join('\n');
  const lido = await criarCache({ ...junto(10, 5 * GIB), ...junto(20, 1000), '/steam/logs/shader_log.txt': { texto: registro, size: 200, mtimeMs: Date.parse('2026-12-22T10:00:01') } }).problemas(0.95 * GIB);
  assert.deepEqual(lido.juntos.map((j) => [j.nome, j.bytes]), [['Um', 5 * GIB], ['Dois', 1000]]);
  assert.equal(lido.trocas, 1, 'só a da última semana');
  const r = Imunidade.shader([], { steam: lido });
  assert.equal(r.estado, 'atencao');
  assert.match(r.itens[0].texto, /cache de shader de Um na Steam chegou a 5,0 GB/);
  assert.match(r.itens[1].texto, /driver NVIDIA está com 1,0 GB, perto do limite de 1,0 GB/);
  assert.deepEqual(Imunidade.avisos({ shader: r }).map((a) => a.id), ['imunidade:shader']);
});

test('limite maior escolhido pela pessoa, registro velho e cache pequeno não viram aviso', async () => {
  const velho = { texto: 'Mismatching key!', size: 20, mtimeMs: Date.parse('2026-11-01T00:00:00') };
  const calmo = await criarCache({ ...junto(10, GIB), '/steam/logs/shader_log.txt': velho }, { env: { __GL_SHADER_DISK_CACHE_SIZE: String(10 * GIB) } }).problemas(2 * GIB);
  assert.deepEqual([calmo.trocas, calmo.nvidia.limite], [0, 10 * GIB]);
  const r = Imunidade.shader([], { steam: calmo, discoLivreGB: 3 });
  assert.equal(r.estourou, false, 'disco cheio não conta como cache quebrado');
  assert.deepEqual(Imunidade.avisos({ shader: r }), []);
  const vazio = await criarCache({}, { jogos: () => [], raizSteam: () => null }).problemas(undefined);
  assert.deepEqual(vazio, { juntos: [], trocas: 0, nvidia: null });
  assert.equal(Imunidade.shader([], { steam: vazio }).itens.length, 1);
  assert.match(Imunidade.shader([], { steam: { juntos: [], trocas: 3, nvidia: null } }).itens[0].texto, /3 shaders trocados/);
  assert.equal(Imunidade.shader([], { steam: { juntos: [{ nome: 'Um', bytes: 3.8 * GIB }], trocas: 0, nvidia: null } }).itens[0].nivel, 'info');
});

test('a versão do driver e a do Proton saem de arquivos, sem abrir programa', async () => {
  const nvidia = 'NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  590.44.01  Release Build  (dvs-builder)';
  assert.equal(await criarCache({ '/proc/driver/nvidia/version': nvidia, '/usr/lib64/libgallium-25.2.8.so': 'x' }).driver(), 'nvidia 590.44.01');
  assert.equal(await criarCache({ '/usr/lib64/libGL.so': 'x', '/usr/lib64/libgallium-25.2.8-1.fc43.so': 'x' }).driver(), 'mesa 25.2.8-1.fc43');
  assert.equal(await criarCache({}).driver(), null);
  assert.deepEqual(await criarCache({ [`${APPS}/compatdata/10/version`]: 'GE-Proton10-25\n' }).protons(), { 10: 'GE-Proton10-25' });
});

/* ---------------- 38. Forja fria ---------------- */
test('o selo aparece depois do driver ou do Proton novo e some na terceira partida', async () => {
  let agora = 100 * DIA;
  const s = { driver: { versao: '1', desde: null } };
  let sessoes = 0;
  let salvou = 0;
  const pedidos = [];
  const forja = createForja({ estado: () => s, salvar: () => { salvou += 1; }, sessoesDoJogo: async (desde, jogo) => { pedidos.push([desde, jogo.id]); return sessoes; }, now: () => agora });
  forja.notarProtons({ 10: 'A' });
  forja.notarProtons({ 10: 'A' });
  assert.equal(salvou, 1, 'nada novo, nada gravado');
  const jogo = { id: 'steam-10', nome: 'Um' };
  assert.equal(await forja.selo(jogo), null, 'a primeira versão vista não é troca');

  forja.notarProtons({ 10: 'B' });
  assert.deepEqual(await forja.selo(jogo), { motivo: 'proton', feitas: 0, total: 3 });
  assert.equal(await forja.selo({ id: 'steam-20', nome: 'Dois' }), null, 'o Proton é de cada jogo');
  agora += DIA;
  s.driver = { versao: '2', desde: agora };
  sessoes = 2;
  assert.deepEqual(await forja.selo({ id: 'epic-x', nome: 'Outro' }), { motivo: 'driver', feitas: 2, total: 3 });
  assert.deepEqual(pedidos.at(-1), [agora, 'epic-x']);
  sessoes = 3;
  assert.equal(await forja.selo(jogo), null);
  sessoes = null;
  assert.equal(await forja.selo(jogo), null, 'sem o Cortex, não inventa');
  sessoes = 0;
  agora += 31 * DIA;
  assert.equal(await forja.selo(jogo), null, 'não fica para sempre em quem não grava partidas');
});

test('no Linux a leitura inteira junta driver, Proton e caches, e o cache da Steam nunca é apagado', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'forja-'));
  const arquivos = { '/proc/driver/nvidia/version': 'Kernel Module  590.44.01  x', ...junto(10, 5 * GIB), [`${APPS}/compatdata/10/version`]: '9.0-1' };
  const d = disco(arquivos);
  let agora = 200 * DIA;
  const imu = createImunidade({ platform: 'linux', userData: pasta, home: '/casa', readDir: d.readdir, readFile: d.readFile, stat: d.stat, now: () => agora, unlink: async () => assert.fail('apagou'),
    gameSessionsSince: async () => 1, jogosSteam: () => [{ appid: '10', nome: 'Um', steamapps: APPS }], conexao: () => [{ modelo: 'AMD', melhor: { gen: 4, largura: 16 }, agora: null }] });
  const antes = await imu.scan();
  assert.deepEqual([antes.driverMudouEm, antes.steam.juntos.length, antes.conexao.length], [null, 1, 1]);
  arquivos['/proc/driver/nvidia/version'] = 'Kernel Module  595.10  x';
  agora += DIA;
  const depois = await imu.scan({ force: true });
  assert.deepEqual([depois.driverMudouEm, depois.aberturasDesde], [agora, 1]);
  assert.deepEqual(await imu.forja({ id: 'steam-10', nome: 'Um' }), { motivo: 'driver', feitas: 1, total: 3 });
  assert.equal((await imu.limparShader('steam', { pode: true })).ok, false);
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('a partida é contada pelo jogo certo, e o selo fica guardado com a sessão', () => {
  const data = { game: 'Um', resumo: { gameId: 'steam-10' } };
  assert.equal(sessaoDoJogo(data), true);
  assert.equal(sessaoDoJogo(data, { id: 'steam-10', nome: '' }), true);
  assert.equal(sessaoDoJogo(data, { id: 'steam-20', nome: 'um' }), true, 'o nome também vale');
  assert.equal(sessaoDoJogo(data, { id: '', nome: 'Dois' }), false);
  assert.equal(sessaoDoJogo({ game: null }, { id: 'x' }), false);
  assert.equal(sessaoDoJogo(null), false);
  const registro = { id: 's1', report: { meta: {} }, forja: { motivo: 'driver', feitas: 1, total: 3 } };
  assert.deepEqual(sessionResumo(registro).forja, registro.forja);
  assert.equal('forja' in sessionResumo({ ...registro, forja: null }), false);
});
