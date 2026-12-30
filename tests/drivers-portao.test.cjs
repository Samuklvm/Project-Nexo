/*
 * Antes de instalar um driver (v0.11.21, item 60): a lista pública de drivers perigosos, comparada pela impressão digital, e a
 * chave do BitLocker. O trecho da lista é real (loldrivers.io, 18/12/2026), só com menos campos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { resumirPerigosos } = require('../electron/workers/drivers.cjs');
const { createPerigosos, ENDERECO } = require('../electron/drivers/perigosos.cjs');
const { createPortao } = require('../electron/drivers/portao.cjs');
const { createDriverDownloads } = require('../electron/driver-download.cjs');
const I = require('../src/cortex/imunidade.js');

const AFD = 'ebf6be42d39fd5d9361afa43479f883ff8eba97d72f313ece289f78cb51c22f2';
const RUIM = '090d409f86430e078694e621ad0bd5e458d32aa727f0eb99bda3961577df8d49';
const RUIM_AUTH = '77cb09dc2fc3c56f3b12ad03a85cedbe3a8e0bb876dadfd76a1fb6c57602817b';
const SEM_CONFERIR = '7fd788358585e0b863328475898bb4400ed8d478466d1b7f5cc0252671456cc8';
const LISTA = [
  { Verified: 'TRUE', Category: 'vulnerable driver', Tags: ['afd.sys'], KnownVulnerableSamples: [{ SHA256: AFD, Authentihash: { SHA256: 'a490a57a8f57ae27571629197bb652b0f4c84f9414d09bf6cfe2ee1b175101b4' } }] },
  { Verified: 'TRUE', Category: 'malicious', Tags: ['driver_090d409f.sys'], KnownVulnerableSamples: [{ SHA256: RUIM.toUpperCase(), Authentihash: { SHA256: RUIM_AUTH } }] },
  { Verified: 'FALSE', Category: 'vulnerable driver', Tags: ['bandai.sys'], KnownVulnerableSamples: [{ Authentihash: { SHA256: SEM_CONFERIR } }] },
  { Verified: 'TRUE', Category: 'vulnerable driver', Tags: ['sem-amostra.sys'], KnownVulnerableSamples: [] }
];
const SEU = '0'.repeat(64);

async function bancada({ sys = [], respostas = null } = {}) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-portao-'));
  const pedidos = [];
  const lidos = [];
  let hora = Date.UTC(2026, 11, 29);
  let motivo = '';
  const baixar = async (pedido) => { pedidos.push(pedido); const r = respostas ? respostas.shift() : { status: 200, bytes: LISTA, etag: 'W/"1"' }; if (!r) throw new Error('sem internet'); return r; };
  const novo = () => createPerigosos({
    baixar, resumir: async (bytes) => resumirPerigosos(bytes), coletor: async (args) => { lidos.push(args); return JSON.stringify(sys); },
    fs, path, pasta: () => pasta, now: () => hora, porque: async () => motivo
  });
  return { perigosos: novo(), novo, pasta, pedidos, lidos, passar: (ms) => { hora += ms; }, motivo: (m) => { motivo = m; }, fim: () => fs.rm(pasta, { recursive: true, force: true, maxRetries: 5 }) };
}

test('resumo: guarda só as impressões digitais das entradas conferidas pela lista', () => {
  const r = resumirPerigosos(LISTA);
  assert.deepEqual(r.drivers, [['afd.sys', false], ['driver_090d409f.sys', true]]);
  assert.equal(r.impressoes[RUIM], 1, 'maiúscula ou minúscula, é a mesma');
  assert.equal(r.impressoes[RUIM_AUTH], 1);
  assert.equal(r.impressoes[SEM_CONFERIR], undefined);
  assert.throws(() => resumirPerigosos([]), /vazia/);
  assert.throws(() => resumirPerigosos({ erro: 1 }), /formato/);
});

test('o nome nunca decide: o afd.sys do seu Windows não é o afd.sys da lista', async () => {
  const b = await bancada();
  assert.deepEqual(await b.perigosos.conferir([{ nome: 'afd.sys', sha256: SEU, authentihash: null }]), []);
  assert.deepEqual(await b.perigosos.conferir([{ nome: 'outro.sys', sha256: AFD }, { nome: 'renomeado.sys', sha256: SEU, authentihash: RUIM_AUTH.toUpperCase() }]),
    [{ nome: 'outro.sys', driver: 'afd.sys', malicioso: false }, { nome: 'renomeado.sys', driver: 'driver_090d409f.sys', malicioso: true }]);
  await b.fim();
});

test('a lista é pedida uma vez por dia, só volta se mudou, e vale a guardada sem internet ou com internet medida', async () => {
  const b = await bancada({ respostas: [{ status: 200, bytes: LISTA, etag: 'W/"1"' }, { status: 304 }] });
  const olhar = (p = b.perigosos) => p.conferir([{ nome: 'x.sys', sha256: RUIM }]);
  assert.equal((await Promise.all([olhar(), olhar()])).flat().length, 2);
  assert.deepEqual(b.pedidos, [{ endereco: ENDERECO, etag: null }], 'dois ao mesmo tempo: um pedido');
  assert.equal((await olhar(b.novo())).length, 1, 'outra abertura do app lê do disco');
  assert.equal(b.pedidos.length, 1);
  b.passar(25 * 3600e3);
  await olhar();
  assert.equal(b.pedidos[1].etag, 'W/"1"');
  b.passar(25 * 3600e3);
  b.motivo('medida');
  assert.equal((await olhar()).length, 1);
  assert.equal(b.pedidos.length, 2, 'internet medida: não pede');
  b.motivo('');
  assert.equal((await olhar()).length, 1, 'sem internet: vale a de ontem');
  await olhar();
  assert.equal(b.pedidos.length, 3, 'falhou agora: espera antes de tentar de novo');
  await b.fim();
});

test('sem lista nenhuma, ou sem conseguir ler os drivers, a resposta é "não sei", nunca "está limpo"', async () => {
  const semRede = await bancada({ respostas: [], sys: [{ nome: 'x.sys', sha256: RUIM }] });
  assert.equal(await semRede.perigosos.emUso(), null);
  const semLeitura = await bancada({ sys: [] });
  assert.equal(await semLeitura.perigosos.emUso(), null);
  const comTudo = await bancada({ sys: [{ nome: 'x.sys', sha256: RUIM }] });
  assert.equal((await comTudo.perigosos.emUso()).length, 1);
  assert.deepEqual(comTudo.lidos, [['--sys']]);
  await Promise.all([semRede.fim(), semLeitura.fim(), comTudo.fim()]);
});

function portaoDe({ pasta, achados = [], estado = 'ativo', classe = 'HDC', rodar = async () => ({ code: 0 }) }) {
  const chamadas = [];
  const portao = createPortao({
    fs, path, pasta: () => pasta, ferramenta: (nome) => nome, rodar: async (...args) => { chamadas.push(args); return rodar(...args); },
    perigosos: { doPacote: async () => achados }, pnp: { ler: async () => [{ nome: 'Controlador', classe }, { nome: 'Som', classe: 'MEDIA' }] },
    cartao: (id) => (id === 'sumiu' ? null : { nome: id }), pecasDe: (item) => [item.nome], bitlocker: async () => estado
  });
  return { portao, chamadas };
}

test('pacote: abre só os .sys numa pasta temporária, que some no fim, com ou sem achado', async () => {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-pacote-'));
  const achado = { nome: 'ruim.sys', driver: 'ruim.sys', malicioso: true };
  const { portao, chamadas } = portaoDe({ pasta, achados: [achado] });
  assert.deepEqual(await portao.pacote('C:\\d\\a.zip', 'zip'), achado);
  assert.deepEqual(await portao.pacote('C:\\d\\a.cab', 'cab'), achado);
  assert.deepEqual(chamadas.map((c) => c[0]), ['tar', 'expand']);
  assert.ok(chamadas[1][1].includes('-F:*.sys'));
  assert.deepEqual(await fs.readdir(pasta), []);
  const quebrado = portaoDe({ pasta, rodar: async () => { throw new Error('ENOENT'); } });
  assert.equal(await quebrado.portao.pacote('a.zip', 'zip'), null);
  assert.deepEqual(await fs.readdir(pasta), []);
  await fs.rm(pasta, { recursive: true, force: true });
});

test('chave do BitLocker: só nas peças do início do PC, e "não deu para saber" também pergunta', async () => {
  const pede = async (id, opcoes) => portaoDe({ pasta: os.tmpdir(), ...opcoes }).portao.precisaDaChave(id);
  assert.equal(await pede('Controlador'), true);
  assert.equal(await pede('Controlador', { estado: 'desconhecido' }), true);
  assert.equal(await pede('Controlador', { estado: 'desligado' }), false);
  assert.equal(await pede('Controlador', { classe: 'Firmware' }), true);
  assert.equal(await pede('Som'), false);
  assert.equal(await pede('sumiu'), false);
});

test('download: pacote com driver da lista é apagado e nunca chega a "pronto"', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-baixar-'));
  const corpo = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(200, 1)]);
  const baixar = async (portao) => {
    const eventos = [];
    const request = async () => ({ status: 200, headers: { 'content-length': String(corpo.length) }, body: (async function* partes() { yield corpo; })(), abort() {} });
    const d = createDriverDownloads({ request, fs, path, crypto: require('node:crypto'), dir, runPowerShell: async () => null, elevate: async () => ({}), emit: (_canal, estado) => eventos.push(estado), portao });
    await d.start('x', { url: 'https://download.lenovo.com/a.zip', fileName: 'a.zip', kind: 'zip', signers: ['Lenovo'], domains: ['lenovo.com'], size: corpo.length }, {});
    for (let i = 0; i < 200 && !['error', 'ready'].includes(eventos.at(-1)?.phase); i += 1) await new Promise((ok) => setTimeout(ok, 10));
    return eventos.at(-1);
  };
  const ruim = await baixar({ pacote: async () => ({ nome: 'ruim.sys' }) });
  assert.equal(ruim.phase, 'error');
  assert.equal(ruim.error, 'danger');
  assert.deepEqual((await fs.readdir(dir)).filter((nome) => /\.(zip|part)$/.test(nome)), []);
  assert.equal((await baixar({ pacote: async () => null })).phase, 'ready');
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('Imunidade: a impressão digital é crítica; só o nome, sem a lista, é um "talvez"', () => {
  const ler = (drivers, comLista) => I.drivers({ platform: 'win32', drivers, comLista, hvci: { configured: true, running: true }, blocklist: true });
  const naLista = ler([{ nome: 'WinRing0x64.sys', status: 'Valid', perigo: { driver: 'winring0.sys', malicioso: false } }], true);
  assert.equal(naLista.estado, 'critico');
  assert.deepEqual(naLista.vulneraveis, ['WinRing0x64.sys']);
  const corrigido = ler([{ nome: 'WinRing0x64.sys', status: 'Valid' }], true);
  assert.equal(corrigido.estado, 'ok', 'a lista abriu e este arquivo não está nela');
  const semLista = ler([{ nome: 'WinRing0x64.sys', status: 'Valid' }], false);
  assert.equal(semLista.estado, 'atencao');
  assert.match(semLista.itens[0].texto, /não consegui conferir/);
  assert.match(ler([{ nome: 'a.sys', status: 'Valid' }], false).itens.map((i) => i.texto).join(' '), /não abriu agora/);
  assert.match(ler([{ nome: 'x.sys', status: 'Valid', perigo: { driver: 'x', malicioso: true } }], true).itens[0].texto, /atacar PCs/);
});

test('selos do topo: só o que deu para ler, e uma leitura só do BitLocker', async () => {
  const ler = (estado, hvci) => portaoDe({ pasta: os.tmpdir(), estado }).portao.selos({ hvci, malha: true });
  assert.deepEqual(await ler('ativo', async () => true), { hvci: true, bitlocker: true, malha: true });
  assert.deepEqual(await ler('desligado', async () => false), { hvci: false, bitlocker: false, malha: true });
  assert.deepEqual(await ler('desconhecido', async () => { throw new Error('sem resposta'); }), { malha: true });
});
