/*
 * Um modelo de IA cabe na placa de vídeo? (v0.11.20, fatia 20.4, item 61). Puro: recebe a ficha do modelo e a memória da
 * placa, devolve com quais opções ele deve ser aberto.
 *
 *   total = 1,03 × (pesos + memória da conversa) + 0,075 GB + área de cálculo
 *   e tem de caber no que está livre, deixando 1,5 GB da placa para o Windows e o resto do PC.
 *
 *  - Não coube? Cede nesta ordem, do que menos se nota ao que mais se nota: a área de cálculo (num_batch), o tamanho da
 *    conversa (num_ctx, nunca abaixo do que a pergunta precisa) e, por fim, camadas para o processador (num_gpu).
 *  - Quando a conta é folgada demais para o tipo do modelo, a divisão das camadas fica com o programa de IA.
 *  - É uma estimativa feita antes de abrir. Sem a ficha ou sem saber a memória da placa, não inventa: quem decide é o
 *    próprio programa de IA.
 */
'use strict';

const GB = 1073741824;
const MARGEM = 1.5 * GB;
const FIXO = 0.075 * GB;
const FOLGA = 1.03;
const LOTES = Object.freeze([512, 256, 128]);
const PASSO = 1024; // a conversa cresce de 1.024 em 1.024 tokens
const CONVERSA_MIN = 4096;
const CONVERSA_BOA = 8192;
const PALAVRAS = 150000; // tamanho do vocabulário quando a ficha não diz
const BYTES_POR_NUMERO = 2; // a memória da conversa em f16, o padrão do Ollama

const positivo = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** A ficha do modelo pela resposta de /api/show do Ollama e o tamanho dele no disco. null: falta o que a conta precisa. */
function lerFicha(show, tamanho) {
  const info = show?.model_info || {};
  const de = (nome) => info[`${info['general.architecture']}.${nome}`];
  const camadas = positivo(de('block_count'));
  const largura = positivo(de('embedding_length'));
  const cabecas = positivo(de('attention.head_count'));
  const pesos = positivo(tamanho);
  if (!camadas || !largura || !pesos || !(cabecas || positivo(de('attention.key_length')))) return null;
  const chave = positivo(de('attention.key_length')) || largura / cabecas;
  const valor = positivo(de('attention.value_length')) || chave;
  const kv = de('attention.head_count_kv');
  const lista = Array.isArray(kv) ? kv.map(positivo) : null; // alguns modelos mudam de camada para camada
  const somaKv = lista?.length ? lista.reduce((a, b) => a + b, 0) * (camadas / lista.length) : camadas * (positivo(kv) || cabecas);
  if (!somaKv) return null;
  return {
    pesos, camadas, largura, palavras: positivo(de('vocab_size')) || info['tokenizer.ggml.tokens']?.length || PALAVRAS,
    porToken: somaKv * (chave + valor) * BYTES_POR_NUMERO, conversaMax: positivo(de('context_length')) || Infinity,
    // Modelos que só guardam o fim da conversa em parte das camadas gastam menos do que esta conta diz.
    folgada: positivo(de('attention.sliding_window')) > 0
  };
}

/** Quantos tokens a conversa precisa: a pergunta, a resposta e uma sobra, arredondado para cima. */
const conversaPara = (tokens) => Math.max(CONVERSA_MIN, Math.ceil(positivo(tokens) / PASSO) * PASSO);

const calculo = (f, lote) => lote * (f.palavras + 8 * f.largura) * 4;
const precisa = (f, conversa, lote) => FOLGA * (f.pesos + conversa * f.porToken) + FIXO + calculo(f, lote);

/**
 * placa: { total, livre } em bytes (o que o próprio modelo já ocupa conta como livre) · tokens: pergunta + resposta
 * -> { opcoes: { num_ctx, num_batch, num_gpu? }, usa, tem, camadas, naPlaca, cedeu: ['lote'|'conversa'|'camadas'], folgada } ou null
 */
function planejar({ ficha, placa, tokens }) {
  if (!ficha || !positivo(placa?.total)) return null;
  const tem = Math.max(0, Math.min(placa.total - MARGEM, Number.isFinite(placa.livre) ? placa.livre : Infinity));
  const minimo = Math.min(conversaPara(tokens), ficha.conversaMax);
  const boa = Math.min(Math.max(minimo, CONVERSA_BOA), ficha.conversaMax);
  const cedeu = [];
  let lote = LOTES[0];
  let conversa = boa;
  for (const menor of LOTES.slice(1)) if (precisa(ficha, conversa, lote) > tem) lote = menor;
  if (lote < LOTES[0]) cedeu.push('lote');
  while (precisa(ficha, conversa, lote) > tem && conversa > minimo) conversa = Math.max(minimo, conversa - PASSO);
  if (conversa < boa) cedeu.push('conversa');
  let naPlaca = ficha.camadas;
  if (precisa(ficha, conversa, lote) > tem) {
    // Cada camada leva os pesos dela e a parte dela da memória da conversa.
    const porCamada = FOLGA * (ficha.pesos + conversa * ficha.porToken) / ficha.camadas;
    naPlaca = Math.max(0, Math.min(ficha.camadas - 1, Math.floor((tem - FIXO - calculo(ficha, lote)) / porCamada)));
    cedeu.push('camadas');
  }
  const parte = naPlaca / ficha.camadas;
  const usa = naPlaca ? FOLGA * parte * (ficha.pesos + conversa * ficha.porToken) + FIXO + calculo(ficha, lote) : 0;
  return {
    opcoes: { num_ctx: conversa, num_batch: lote, ...(naPlaca < ficha.camadas && !ficha.folgada ? { num_gpu: naPlaca } : {}) },
    usa: Math.round(usa), tem: Math.round(tem), camadas: ficha.camadas, naPlaca, cedeu, folgada: ficha.folgada
  };
}

module.exports = { CONVERSA_MIN, GB, MARGEM, conversaPara, lerFicha, planejar };
