#!/usr/bin/env node
/*
 * Monta a pasta que vai para a CDN (.github/workflows/cdn.yml): lê as listas do servidor, confere a forma de cada uma e
 * grava em --saida, com o arquivo _headers da Cloudflare. Lista que não veio, ou veio estranha, derruba o fluxo: a CDN
 * continua com a de antes, em vez de publicar uma lista vazia por engano.
 *
 * O catálogo de IAs (ai-catalog.json, 0.11.19, item 54) vem do OpenRouter, não do servidor do Nexo. Se ele não responder,
 * fica o que já estava publicado (--anterior): uma falha lá fora não pode segurar as flags.
 *
 *   node scripts/cdn-build.mjs --saida cdn [--anterior pasta] [--servidor https://...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Catalogo from '../electron/ia/catalogo.cjs';
import Cdn from '../electron/runtime/cdn.cjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BYTES = 2 * 1024 * 1024;
const CATALOGO = 'ai-catalog.json';
/** Ajustes com problema conhecido em cada versão do Windows: a lista mora no repositório e muda por PR. */
const AVISOS = 'avisos-windows.json';
/** Menos que isto é resposta pela metade: o OpenRouter lista centenas de modelos. */
const MIN_MODELOS = 50;

/** O que cada lista precisa ter para ser publicada. */
export const LISTAS = {
  'flags.json': (doc) => doc?.v === 1 && Array.isArray(doc.flags) && doc.flags.every((flag) => typeof flag?.key === 'string' && typeof flag.enabled === 'boolean' && Number.isInteger(flag.rollout)),
  'biblioteca.json': (doc) => doc?.v === 1 && Array.isArray(doc.revogados) && Array.isArray(doc.itens) && doc.itens.every((item) => /^[0-9a-f]{64}$/.test(item?.hash) && item.protocolo && item.hw),
  'drivers.json': Cdn.LISTAS['drivers.json']
};

/** Sem cache no navegador nem na borda além da conferência por ETag; qualquer site pode ler (é público). */
export const HEADERS = '/*\n  Cache-Control: public, max-age=0, must-revalidate\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n';

/** O catálogo de agora em texto, ou null se a leitura não veio inteira. A ordem fixa mantém a ETag quando nada muda. */
export async function catalogo({ fetchImpl = fetch, agora = Date.now() } = {}) {
  try {
    const { lista, completo } = await Catalogo.lerOpenRouter(async (caminho) => {
      const response = await fetchImpl(`${Catalogo.API}${caminho}`, { headers: { accept: 'application/json', 'user-agent': 'NexoCDN' }, signal: AbortSignal.timeout(30000) });
      return response.ok ? response.json() : null;
    });
    if (!completo || lista.length < MIN_MODELOS) return null;
    lista.sort((a, b) => Number(a.id > b.id) - Number(a.id < b.id));
    const texto = JSON.stringify({ v: 1, em: Catalogo.janelaDe(agora), openrouter: lista });
    return texto.length <= MAX_BYTES ? texto : null;
  } catch { return null; }
}

/** O catálogo que já estava publicado, se ainda tem a forma certa. */
function catalogoDeAntes(anterior) {
  try {
    const texto = readFileSync(path.join(anterior, CATALOGO), 'utf8');
    return Catalogo.formato(JSON.parse(texto)) ? texto : null;
  } catch { return null; }
}

export async function montar({ servidor, saida, anterior = null, fetchImpl = fetch, agora = Date.now() }) {
  const textos = {};
  for (const [nome, serve] of Object.entries(LISTAS)) {
    // eslint-disable-next-line no-await-in-loop -- poucas listas, uma depois da outra
    const response = await fetchImpl(`${servidor}/v1/cdn/${nome}`, { headers: { accept: 'application/json', 'user-agent': 'NexoCDN' }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${nome}: o servidor respondeu ${response.status}`);
    // eslint-disable-next-line no-await-in-loop -- idem
    const texto = await response.text();
    if (texto.length > MAX_BYTES || !serve(JSON.parse(texto))) throw new Error(`${nome}: lista fora do formato`);
    textos[nome] = texto;
  }
  const avisos = readFileSync(path.join(ROOT, 'config', AVISOS), 'utf8');
  if (!Cdn.LISTAS[AVISOS](JSON.parse(avisos))) throw new Error(`${AVISOS}: lista fora do formato`);
  textos[AVISOS] = avisos;
  const ias = await catalogo({ fetchImpl, agora }) || (anterior && catalogoDeAntes(anterior));
  if (ias) textos[CATALOGO] = ias;
  mkdirSync(saida, { recursive: true });
  for (const [nome, texto] of Object.entries(textos)) writeFileSync(path.join(saida, nome), texto);
  writeFileSync(path.join(saida, '_headers'), HEADERS);
  return textos;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
  const servidor = option('servidor', JSON.parse(readFileSync(path.join(ROOT, 'config', 'server.json'), 'utf8')).url);
  const textos = await montar({ servidor, saida: path.resolve(option('saida', 'cdn')), anterior: option('anterior', null) });
  for (const [nome, texto] of Object.entries(textos)) console.log(`${nome}: ${texto.length} bytes`);
  if (!textos[CATALOGO]) console.log('::warning::O OpenRouter não respondeu e ainda não há catálogo de IAs publicado.');
}
