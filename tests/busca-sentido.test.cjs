'use strict';
// Busca por sentido (0.11.19, fatia 19.1f): vetores na memória, fusão com o FTS5, motor em thread, download e tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { createMemory } = require('../src/cortex/memory.cjs');
const { DIM, cosseno, quantizar, rrf } = require('../src/cortex/memory/vetores.cjs');
const { createEmbeddings, JUNTAR_MS, LOTE, RAM_LIVRE_MIN } = require('../electron/ia/embeddings.cjs');
const { CATALOGO, createModelo } = require('../electron/ia/embeddings/modelo.cjs');
const { createMotor } = require('../electron/ia/embeddings/motor.cjs');
const Tela = require('../src/views/ia/busca-sentido.js');

const RAIZ = path.join(__dirname, '..');
const MODELO = 'falso';
const pastas = [];
function pasta() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-sentido-')); pastas.push(d); return d; }
test.after(() => { for (const d of pastas) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

/** Um "modelo" de mentira: palavras do mesmo assunto apontam para o mesmo lado. */
const ASSUNTOS = [['fps', 'quadros', 'engasgo', 'engasgando', 'travada'], ['temperatura', 'calor', 'quente', 'esquentando'], ['disco', 'ssd', 'espaço']];
function vetorFalso(texto) {
  const v = new Float32Array(384);
  for (const palavra of texto.toLowerCase().match(/\p{L}+/gu) || []) ASSUNTOS.forEach((grupo, i) => { if (grupo.includes(palavra)) v[i * 7] += 1; });
  return quantizar(v);
}
function abrir() {
  const r = createMemory({ dir: pasta() });
  assert.equal(r.ok, true);
  return r.memory;
}
const TEXTOS = [
  'Os quadros caíram porque o navegador ficou aberto.',
  'A temperatura do processador passou de 90 graus.',
  'Sobrou pouco no disco depois da atualização.',
  'O pagefile.sys cresceu para 12 GB.'
];
function comVetores(memory) {
  const ids = TEXTOS.map((texto) => memory.record('lembranca', { data: { texto } }));
  memory.guardarVetores({ modelo: MODELO, itens: memory.vetoresPendentes({ modelo: MODELO }).map((i) => ({ id: i.id, v: vetorFalso(i.texto) })) });
  return ids;
}

test('quantizar: 256 números de 1 byte, o mesmo rumo; vetor curto, zerado ou quebrado não vale', () => {
  const bruto = Float32Array.from({ length: 384 }, (_, i) => Math.sin(i));
  const v = quantizar(bruto);
  assert.equal(v.length, DIM);
  assert.ok(cosseno(v, bruto.slice(0, DIM)) > 0.999);
  assert.equal(quantizar(new Float32Array(100)), null);
  assert.equal(quantizar(new Float32Array(384)), null);
  assert.equal(quantizar(new Float32Array(384).fill(NaN)), null);
});

test('RRF (k = 60): quem está nas duas listas passa na frente de quem lidera uma só', () => {
  const notas = rrf([[1, 2, 3], [9, 2, 8]]);
  assert.equal([...notas.keys()][0], 2);
  assert.ok(Math.abs(notas.get(2) - 2 / 62) < 1e-12);
  assert.ok(Math.abs(notas.get(1) - 1 / 61) < 1e-12);
  assert.deepEqual([...rrf([[1, 2], [3, 4]], [0.5, 1]).keys()], [3, 4, 1, 2], 'com metade do peso, a palavra solta fica atrás do sentido');
});

test('memória: pendentes, vetores e a busca que acha a ideia sem a mesma palavra', () => {
  const memory = abrir();
  const [quadros, , , pagefile] = comVetores(memory);
  assert.deepEqual(memory.vetoresPendentes({ modelo: MODELO }), [], 'tudo em dia, até o texto que não virou vetor');
  assert.equal(memory.vetoresPendentes({ modelo: 'outro' }).length, 4, 'trocar de modelo refaz tudo');

  const pergunta = 'meu jogo está engasgando';
  assert.equal(memory.buscar(pergunta).some((r) => r.id === quadros), false, 'só por palavra, não acha');
  const achados = memory.buscar(pergunta, { vetor: vetorFalso(pergunta), modelo: MODELO });
  assert.equal(achados[0].id, quadros);
  assert.ok(achados[0].rank > 0);
  assert.equal(memory.buscar('pagefile.sys', { vetor: vetorFalso('disco'), modelo: MODELO }).some((r) => r.id === pagefile), true, 'o termo técnico continua sendo achado pela palavra');
  assert.deepEqual(memory.buscar(pergunta, { vetor: vetorFalso(pergunta), modelo: MODELO, kinds: ['reflexao'] }), [], 'o filtro de tipo vale para as duas');
  assert.equal(memory.buscar('quadros', { vetor: new Int8Array(3), modelo: MODELO })[0].id, quadros, 'vetor torto: segue por palavra');
  memory.close();
});

test('memória: vetor de registro que não existe não entra, e a memória eterna continua intocável', () => {
  const memory = abrir();
  assert.equal(memory.guardarVetores({ modelo: MODELO, itens: [{ id: 999, v: vetorFalso('fps') }] }), 0);
  assert.equal(memory.guardarVetores({ modelo: MODELO, itens: [{ id: 'x', v: vetorFalso('fps') }, null] }), 0);
  const id = memory.record('lembranca', { data: { texto: 'a' } });
  assert.throws(() => memory._db.prepare('DELETE FROM registros WHERE id=?').run(id), /memoria eterna/);
  memory.close();
});

function ligar({ memory, vivo = true, gerar = async (textos) => textos.map(vetorFalso), podeTrabalhar = async () => true, instalado = true, ...resto }) {
  const motor = { gerar, vivo: () => vivo, parar: async () => null };
  const cortex = () => ({ vetoresPendentes: async (p) => memory.vetoresPendentes(p), guardarVetores: async (p) => memory.guardarVetores(p) });
  return createEmbeddings({ modelo: { id: MODELO, instalado: () => instalado }, motor, cortex, podeTrabalhar, ...resto });
}

test('segundo plano: 8 textos por vez, e nada com jogo aberto, na bateria ou sem o modelo', async () => {
  const memory = abrir();
  for (let i = 0; i < LOTE + 2; i += 1) memory.record('lembranca', { data: { texto: `fps ${i}` } });
  assert.equal(await ligar({ memory, podeTrabalhar: async () => false }).rodada(), 0);
  assert.equal(await ligar({ memory, instalado: false }).rodada(), 0);
  const e = ligar({ memory });
  assert.deepEqual([await e.rodada(), await e.rodada(), await e.rodada()], [LOTE, 2, 0]);
  memory.close();
});

test('segundo plano: um texto sozinho espera companhia até 1 h; sem RAM livre o modelo nem abre', async () => {
  const memory = abrir();
  let agora = 0;
  for (let i = 0; i < LOTE; i += 1) memory.record('lembranca', { data: { texto: `fps ${i}` } });
  const e = ligar({ memory, vivo: false, now: () => agora });
  assert.equal(await e.rodada(), LOTE);
  memory.record('lembranca', { data: { texto: 'disco' } });
  agora = JUNTAR_MS - 1;
  assert.equal(await e.rodada(), 0);
  agora = JUNTAR_MS;
  assert.equal(await e.rodada(), 1);
  const aperto = { memory, memoriaLivre: () => RAM_LIVRE_MIN - 1 };
  assert.deepEqual(await ligar({ ...aperto, vivo: false }).daPergunta('fps'), {});
  assert.equal((await ligar(aperto).daPergunta('fps')).modelo, MODELO, 'já aberto: usar não gasta mais');
  memory.close();
});

test('pergunta: motor lento ou quebrado nunca segura a Conversa', async () => {
  const falhas = [];
  const bom = ligar({ memory: null });
  assert.equal((await bom.daPergunta('caiu o fps')).modelo, MODELO);
  assert.deepEqual(await bom.daPergunta('   '), {});
  assert.deepEqual(await ligar({ memory: null, instalado: false }).daPergunta('fps'), {});
  assert.deepEqual(await ligar({ memory: null, esperaMs: 10, gerar: () => new Promise(() => {}) }).daPergunta('fps'), {});
  let tentativas = 0;
  const ruim = ligar({ memory: null, log: (etapa) => falhas.push(etapa), gerar: async () => { tentativas += 1; throw new Error('sem memória'); } });
  for (let i = 0; i < 5; i += 1) assert.deepEqual(await ruim.daPergunta('fps'), {});
  assert.equal(tentativas, 3, 'depois de 3 falhas seguidas ele desiste até o app abrir de novo');
  assert.deepEqual(falhas, ['pergunta', 'pergunta', 'pergunta']);
});

test('motor de verdade: o ONNX Runtime roda na thread, e a thread sai quando fica parada', async () => {
  const dir = path.join(__dirname, 'fixtures', 'embeddings');
  const motor = createMotor({
    arquivos: () => ({ modelo: path.join(dir, 'model.onnx'), tokenizer: path.join(dir, 'tokenizer.json') }), ociosoMs: 30,
    criarWorker: (dados) => new Worker(path.join(RAIZ, 'electron', 'workers', 'embeddings.cjs'), { workerData: dados })
  });
  const [a, b, c, nada] = await motor.gerar(['engasgo e travada', 'queda de fps', 'temperatura quente', '...']);
  assert.ok(cosseno(a, b) > cosseno(a, c) + 0.3);
  assert.equal(nada, null);
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  assert.equal(motor.vivo(), false);
  const quebrado = createMotor({ arquivos: () => ({ modelo: 'nao-existe', tokenizer: 'nao-existe' }), criarWorker: (dados) => new Worker(path.join(RAIZ, 'electron', 'workers', 'embeddings.cjs'), { workerData: dados }) });
  await assert.rejects(quebrado.gerar(['oi']), /ENOENT/);
  await quebrado.parar();
});

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const CONTEUDO = { 'a.json': Buffer.from('{"a":1}'), 'b.onnx': Buffer.from('pesos do modelo') };
const catalogo = () => ({ id: 'm1', nome: 'm', arquivos: Object.entries(CONTEUDO).map(([nome, b], i) => ({ papel: i ? 'modelo' : 'tokenizer', nome, url: `https://exemplo.invalid/${nome}`, bytes: b.length, sha256: sha(b) })) });
/** Servidor de mentira: aceita Range; `corta` derruba a conexão no meio uma vez; `troca` muda um byte. */
function servidor({ corta = null, troca = null } = {}) {
  const pedidos = [];
  let cortou = false;
  return {
    pedidos,
    fetch: async (url, init = {}) => {
      const nome = url.split('/').at(-1);
      const desde = Number(/bytes=(\d+)-/.exec(init.headers?.Range || '')?.[1] || 0);
      pedidos.push([nome, desde]);
      let dados = CONTEUDO[nome].subarray(desde);
      if (troca === nome) { dados = Buffer.from(dados); dados[0] ^= 1; }
      const cai = corta === nome && !cortou;
      cortou = cortou || cai;
      return { ok: true, status: desde ? 206 : 200, body: (async function* pedacos() { if (cai) { yield dados.subarray(0, 4); throw new Error('caiu'); } yield dados; }()) };
    }
  };
}

test('download: queda guarda o pedaço, a volta continua dele e só o SHA-256 certo vira o modelo', async () => {
  const dir = pasta();
  const s = servidor({ corta: 'b.onnx' });
  const m = createModelo({ dir, fetch: s.fetch, catalogo: catalogo() });
  const caiu = await m.baixar();
  assert.deepEqual([caiu.instalado, caiu.erro], [false, 'rede']);
  assert.ok(caiu.pct > 0 && caiu.pct < 100);
  const chegou = await m.baixar();
  assert.deepEqual([chegou.instalado, chegou.erro, chegou.pct], [true, null, 100]);
  assert.deepEqual(s.pedidos, [['a.json', 0], ['b.onnx', 0], ['b.onnx', 4]]);
  assert.equal(fs.readFileSync(m.arquivos().modelo, 'utf8'), 'pesos do modelo');
  assert.equal((await m.remover()).instalado, false);
  assert.equal(fs.existsSync(path.join(dir, 'm1')), false);
});

test('download: um byte diferente apaga o arquivo; pausar não é erro', async () => {
  const m = createModelo({ dir: pasta(), fetch: servidor({ troca: 'a.json' }).fetch, catalogo: catalogo() });
  const e = await m.baixar();
  assert.deepEqual([e.instalado, e.erro, e.pct], [false, 'hash', 0]);
  const preso = createModelo({ dir: pasta(), catalogo: catalogo(), fetch: (_url, { signal }) => new Promise((_ok, falha) => { signal.addEventListener('abort', () => falha(new Error('abortado'))); }) });
  void preso.baixar();
  assert.equal(preso.estado().baixando, true);
  const p = await preso.cancelar();
  assert.deepEqual([p.baixando, p.erro], [false, null]);
});

test('o catálogo é preso a uma versão, por HTTPS, com SHA-256 de cada arquivo', () => {
  for (const a of CATALOGO.arquivos) {
    assert.match(a.url, /^https:\/\/huggingface\.co\/[\w/-]+\/resolve\/[0-9a-f]{40}\//);
    assert.match(a.sha256, /^[0-9a-f]{64}$/);
  }
});

test('Ajustes: baixar, acompanhar, erro e remover', () => {
  const t = (chave, vars) => `${chave}${vars ? JSON.stringify(vars) : ''}`;
  const tamanho = (n) => `${n} B`;
  const html = (e) => Tela.render(e, t, tamanho);
  assert.match(html({ bytes: 10, pct: 0 }), /data-sentido="baixar">settings\.sentido\.baixar/);
  assert.match(html({ bytes: 10, pct: 30, erro: 'rede' }), /settings\.sentido\.erro\.rede.*settings\.sentido\.continuar/s);
  assert.match(html({ baixando: true, pct: 42 }), /aria-valuenow="42".*data-sentido="cancelar"/s);
  assert.match(html({ instalado: true, bytes: 10 }), /data-sentido="remover"/);
  assert.doesNotMatch(html({ erro: '<b>' }), /<b>/);
});

test('o pacote leva só o que o motor usa, fora do app.asar', () => {
  const { build } = require('../package.json');
  for (const p of ['node_modules/onnxruntime-web/**', 'node_modules/onnxruntime-common/**', 'node_modules/@huggingface/tokenizers/**']) assert.ok(build.asarUnpack.includes(p), p);
  assert.ok(build.files.some((f) => f.startsWith('!node_modules/onnxruntime-web/dist/!(ort.node.min.js|')));
});
