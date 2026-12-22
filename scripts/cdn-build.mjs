#!/usr/bin/env node
/*
 * Monta a pasta que vai para a CDN (.github/workflows/cdn.yml): lê as listas do servidor, confere a forma de cada uma e
 * grava em --saida, com o arquivo _headers da Cloudflare. Lista que não veio, ou veio estranha, derruba o fluxo: a CDN
 * continua com a de antes, em vez de publicar uma lista vazia por engano.
 *
 *   node scripts/cdn-build.mjs --saida cdn [--servidor https://...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BYTES = 2 * 1024 * 1024;

/** O que cada lista precisa ter para ser publicada. */
export const LISTAS = {
  'flags.json': (doc) => doc?.v === 1 && Array.isArray(doc.flags) && doc.flags.every((flag) => typeof flag?.key === 'string' && typeof flag.enabled === 'boolean' && Number.isInteger(flag.rollout)),
  'biblioteca.json': (doc) => doc?.v === 1 && Array.isArray(doc.revogados) && Array.isArray(doc.itens) && doc.itens.every((item) => /^[0-9a-f]{64}$/.test(item?.hash) && item.protocolo && item.hw)
};

/** Sem cache no navegador nem na borda além da conferência por ETag; qualquer site pode ler (é público). */
export const HEADERS = '/*\n  Cache-Control: public, max-age=0, must-revalidate\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n';

export async function montar({ servidor, saida, fetchImpl = fetch }) {
  const textos = {};
  for (const [nome, serve] of Object.entries(LISTAS)) {
    // eslint-disable-next-line no-await-in-loop -- duas listas, uma depois da outra
    const response = await fetchImpl(`${servidor}/v1/cdn/${nome}`, { headers: { accept: 'application/json', 'user-agent': 'NexoCDN' }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${nome}: o servidor respondeu ${response.status}`);
    // eslint-disable-next-line no-await-in-loop -- idem
    const texto = await response.text();
    if (texto.length > MAX_BYTES || !serve(JSON.parse(texto))) throw new Error(`${nome}: lista fora do formato`);
    textos[nome] = texto;
  }
  mkdirSync(saida, { recursive: true });
  for (const [nome, texto] of Object.entries(textos)) writeFileSync(path.join(saida, nome), texto);
  writeFileSync(path.join(saida, '_headers'), HEADERS);
  return textos;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
  const servidor = option('servidor', JSON.parse(readFileSync(path.join(ROOT, 'config', 'server.json'), 'utf8')).url);
  const textos = await montar({ servidor, saida: path.resolve(option('saida', 'cdn')) });
  for (const [nome, texto] of Object.entries(textos)) console.log(`${nome}: ${texto.length} bytes`);
}
