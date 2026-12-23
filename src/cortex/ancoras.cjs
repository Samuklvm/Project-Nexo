/*
 * Cortex · as âncoras (v0.11.20, fatia 20.3): cada dado que vai para a IA leva um endereço, e cada frase que volta tem
 * de apontar para um deles.
 *
 *   [ev:sensor:3]   uma medida ou uma conta feita com as medidas
 *   [ev:mem:1820]   um registro ou evento da memória, pelo número dele
 *   [ev:etw:903]    um evento do sistema
 *   [ev:pc:5]       uma linha do que o Cortex já sabe deste PC
 *
 * Quem põe os endereços é o Nexo. Um texto medido que traga um endereço escrito dentro (o nome de um programa, por
 * exemplo) perde esse pedaço antes de sair. Na volta, sem perguntar a IA nenhuma:
 *  - endereço que não existe derruba a frase;
 *  - número que não está na linha citada procura a linha certa; se não há nenhuma, a frase cai;
 *  - 61 ms não vale como prova de 61 µs;
 *  - frase sem número e sem endereço fica, mas marcada como sem evidência deste PC.
 * Puro.
 */
'use strict';

const TIPOS = 'sensor|mem|etw|pc';
const SEM = 'sem_evidencia_local';
const MARCA = new RegExp(`\\bev:(?:${TIPOS}):\\d{1,12}\\b`, 'g');
const COLCHETE = /\[([^\][]{1,200})\]/g;
const LINHA = new RegExp(`^\\s*(?:[-*]\\s)?\\[(ev:(?:${TIPOS}):\\d{1,12})\\]\\s(.+)$`);
const FONTES_MAX = 4;
const EM_COMUM = 2; // palavras que ligam uma frase sem número à linha de onde ela saiu

const PEDIDO = `Cada dado tem um endereço entre colchetes. Termine cada frase com o endereço do dado de onde ela saiu, copiado igual, assim: [ev:sensor:1]. Se a frase não sai de nenhum dado, termine com [${SEM}].`;

/** O texto sem os endereços, do jeito que a pessoa lê. */
function semMarcas(texto) {
  return String(texto ?? '')
    .replace(COLCHETE, (tudo, dentro) => (dentro.includes('ev:') || dentro.includes(SEM) ? '' : tudo))
    .replace(MARCA, '').replaceAll(SEM, '').replace(/\([\s,;]{0,20}\)/g, '')
    .replace(/ {2,}/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
}

/** linhas: textos, ou { ev: 'mem:1820', t: texto } quando o dado já tem número próprio. -> as linhas com endereço */
function ancorar(linhas, tipo = 'sensor') {
  let n = 0;
  return linhas.map((l) => {
    const texto = semMarcas(typeof l === 'string' ? l : l.t).replace(/\s+/g, ' ');
    if (typeof l === 'string') n += 1;
    return `[ev:${typeof l === 'string' ? `${tipo}:${n}` : l.ev}] ${texto}`;
  });
}

/** Os endereços de um pedido -> Map(endereço -> linha). Só as mensagens que o Nexo montou. */
function lerAncoras(mensagens) {
  const out = new Map();
  for (const m of mensagens || []) {
    if (m.role !== 'user') continue;
    for (const linha of String(m.content).split('\n')) {
      const x = LINHA.exec(linha);
      if (x && !out.has(x[1])) out.set(x[1], x[2]);
    }
  }
  return out;
}

// ---------- números e unidades ----------

const NUMERO = /\d+(?:[.,]\d+)?/g;
const numeros = (texto) => (semMarcas(texto).match(NUMERO) || []).map((n) => n.replace(',', '.'));
const bate = (n, valores) => { const casas = (n.split('.')[1] || '').length; return valores.some((v) => Number(v.toFixed(casas)) === Number(n)); };
/** Todo número da resposta está nos dados? (arredondado também vale: 61,4 dito como 61) */
function numerosConferem(resposta, fonte) {
  const tem = numeros(fonte).map(Number);
  return numeros(resposta).every((n) => bate(n, tem));
}

const MEDIDA = /(?<![\d.,])(\d{1,12}(?:[.,]\d{1,6})?)\s?(µs|μs|us|ms|segundos?|s|minutos?|min|KB|MB|GB|TB|MHz|GHz)(?![\p{L}\d])/giu;
const IGUAIS = Object.freeze({ 'μs': 'µs', us: 'µs', segundo: 's', segundos: 's', minuto: 'min', minutos: 'min' });
const FAMILIA = Object.freeze({ 'µs': 'tempo', ms: 'tempo', s: 'tempo', min: 'tempo', kb: 'tamanho', mb: 'tamanho', gb: 'tamanho', tb: 'tamanho', mhz: 'relogio', ghz: 'relogio' });
const medidas = (texto) => [...semMarcas(texto).matchAll(MEDIDA)].map(([, n, u]) => { const un = u.toLowerCase(); return { n: n.replace(',', '.'), un: IGUAIS[un] || un }; });
/** O mesmo número com a unidade trocada (ms por µs, MB por GB) não confere. */
function unidadesConferem(resposta, fonte) {
  const tem = medidas(fonte);
  return medidas(resposta).every(({ n, un }) => {
    const parecidas = tem.filter((m) => FAMILIA[m.un] === FAMILIA[un] && bate(n, [Number(m.n)]));
    return !parecidas.length || parecidas.some((m) => m.un === un);
  });
}

// ---------- a volta ----------

/** As frases, cada uma com os endereços que vieram depois do ponto dela. */
function frasesDe(texto) {
  const out = [];
  for (const pedaco of String(texto || '').split(/(?<=[.!?;])\s+|(?<=[。！？])|\n+/)) {
    let resto = pedaco.trim();
    while (out.length) {
      const m = /^\[([^\][]{1,200})\][.;]?\s*/.exec(resto);
      if (!m || !(m[1].includes('ev:') || m[1].includes(SEM))) break;
      out[out.length - 1] += ` ${m[0].trim()}`;
      resto = resto.slice(m[0].length);
    }
    if (resto) out.push(resto);
  }
  return out;
}

const palavras = (s) => new Set(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}]{5,}/gu) || []);
/** A linha com mais palavras em comum com uma frase que não citou nada nem tem número. */
function porPalavras(frase, ancoras) {
  const dela = palavras(frase);
  let melhor = null;
  for (const [id, linha] of ancoras) {
    const n = [...palavras(linha)].filter((p) => dela.has(p)).length;
    if (n >= EM_COMUM && n > (melhor?.n || 0)) melhor = { id, n };
  }
  return melhor ? [melhor.id] : [];
}
/** As linhas que têm os números da frase. null: algum deles não está em lugar nenhum. */
function porNumeros(frase, ancoras, resto) {
  const ids = new Set();
  const noResto = numeros(resto).map(Number);
  for (const n of numeros(frase)) {
    const dona = [...ancoras].find(([, linha]) => bate(n, numeros(linha).map(Number)));
    if (dona) ids.add(dona[0]);
    else if (!bate(n, noResto)) return null;
  }
  return [...ids];
}

function conferirFrase(frase, ancoras, resto) {
  const limpa = semMarcas(frase);
  const citadas = [...new Set(frase.match(MARCA) || [])];
  const reais = citadas.filter((id) => ancoras.has(id));
  if (citadas.length && !reais.length) return { limpa, motivo: 'fonte' };
  const textoDas = (ids) => ids.map((id) => ancoras.get(id)).join('\n');
  let fontes = reais;
  if (!numerosConferem(limpa, textoDas(reais))) {
    fontes = porNumeros(limpa, ancoras, resto);
    if (!fontes) return { limpa, motivo: 'telemetria' };
    fontes = [...new Set([...reais, ...fontes])];
  } else if (!reais.length && !frase.includes(SEM)) fontes = porPalavras(limpa, ancoras);
  if (!unidadesConferem(limpa, textoDas(fontes))) return { limpa, motivo: 'unidade' };
  return { limpa, fontes: fontes.slice(0, FONTES_MAX) };
}

/**
 * resto: o que mais havia no pedido (a pergunta), onde um número também pode ter sido lido.
 * -> { texto, marcado, fontes: [endereços], semEvidencia, cortes: [{ texto, motivo }] }
 * marcado: o texto com os endereços certos, para quem ainda vai conferir. semEvidencia: nenhuma frase achou de onde veio.
 */
function conferir(texto, ancoras, { resto = '' } = {}) {
  const ficam = [];
  const cortes = [];
  for (const frase of frasesDe(texto)) {
    const r = conferirFrase(frase, ancoras, resto);
    if (!/[\p{L}\d]/u.test(r.limpa)) continue;
    if (r.motivo) cortes.push({ texto: r.limpa.slice(0, 200), motivo: r.motivo });
    else ficam.push(r);
  }
  const fontes = [...new Set(ficam.flatMap((r) => r.fontes))];
  return {
    texto: ficam.map((r) => r.limpa).join(' '),
    marcado: ficam.map((r) => `${r.limpa} ${r.fontes.length ? r.fontes.map((id) => `[${id}]`).join('') : `[${SEM}]`}`).join(' '),
    fontes, semEvidencia: ficam.length > 0 && !fontes.length, cortes
  };
}

module.exports = { PEDIDO, SEM, ancorar, conferir, frasesDe, lerAncoras, numerosConferem, semMarcas, unidadesConferem };
