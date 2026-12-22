/*
 * Thread da busca por sentido: roda o modelo de embeddings com o ONNX Runtime em WebAssembly (um núcleo só, sem DLL
 * nativa). Recebe { id, textos } e responde { id, vetores: [Float32Array] }: média dos tokens, já normalizada.
 */
'use strict';

const fs = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');

const TOKENS_MAX = 512;

async function abrir({ modelo, tokenizer }) {
  const ort = require('onnxruntime-web');
  const { Tokenizer } = require('@huggingface/tokenizers');
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const palavras = new Tokenizer(JSON.parse(fs.readFileSync(tokenizer, 'utf8')), {});
  const sessao = await ort.InferenceSession.create(fs.readFileSync(modelo), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return { ort, palavras, sessao };
}

function media(dados, tokens, dim) {
  const v = new Float32Array(dim);
  for (let i = 0; i < tokens; i += 1) for (let j = 0; j < dim; j += 1) v[j] += dados[i * dim + j];
  let norma = 0;
  for (let j = 0; j < dim; j += 1) norma += v[j] * v[j];
  norma = Math.sqrt(norma) || 1;
  for (let j = 0; j < dim; j += 1) v[j] /= norma;
  return v;
}

async function vetorDe({ ort, palavras, sessao }, texto) {
  const ids = palavras.encode(texto).ids.filter(Number.isInteger).slice(0, TOKENS_MAX);
  if (!ids.length) return new Float32Array(0); // nada que o modelo conheça
  const forma = [1, ids.length];
  const inteiros = (lista) => new ort.Tensor('int64', BigInt64Array.from(lista, BigInt), forma);
  const entradas = { input_ids: inteiros(ids), attention_mask: inteiros(ids.map(() => 1)), token_type_ids: inteiros(ids.map(() => 0)) };
  const saida = await sessao.run(Object.fromEntries(sessao.inputNames.map((nome) => [nome, entradas[nome]])));
  const r = saida[sessao.outputNames[0]];
  const dim = r.dims.at(-1);
  return media(r.data, r.dims.length === 3 ? ids.length : 1, dim); // 2 dimensões: o modelo já fez a média
}

let motor = null;
let fila = Promise.resolve();
parentPort.on('message', ({ id, textos }) => {
  fila = fila.then(async () => {
    try {
      motor ??= await abrir(workerData.arquivos);
      const vetores = [];
      for (const texto of textos) vetores.push(await vetorDe(motor, String(texto)));
      parentPort.postMessage({ id, vetores });
    } catch (e) { parentPort.postMessage({ id, erro: String(e?.message || e).slice(0, 300) }); }
  });
});
