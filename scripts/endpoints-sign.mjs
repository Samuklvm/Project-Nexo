#!/usr/bin/env node
/*
 * Assina o endpoints.json que o site publica (electron/sync/endpoints.cjs confere no app).
 *
 *   ENDPOINTS_SIGNING_KEY="$(cat chave.pem)" node scripts/endpoints-sign.mjs --api https://nexo-api.exemplo.workers.dev [--dias 90] [--saida endpoints.json]
 *
 * A chave privada vem só da variável de ambiente (segredo do GitHub Actions ou do terminal); nunca de um arquivo do Git.
 * --kid: qual das chaves de electron/sync/endpoints-keys.json (padrão: a mais nova).
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { signManifest, verifyManifest, pinnedKeys } = require('../electron/sync/endpoints.cjs');

/** Ordem por unidade de código (igual em qualquer idioma do sistema: a mesma do servidor e da assinatura). */
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const args = process.argv.slice(2);
const option = (name, fallback = null) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const api = args.flatMap((value, i) => (args[i - 1] === '--api' ? [value] : []));
const days = Math.max(1, Math.min(365, Number(option('dias', 90)) || 90));
const keys = pinnedKeys();
const kid = option('kid', Object.keys(keys).sort(byCodeUnit).pop());
const pem = process.env.ENDPOINTS_SIGNING_KEY;

if (!pem || !/BEGIN PRIVATE KEY/.test(pem)) { console.error('Faltou ENDPOINTS_SIGNING_KEY (a chave privada em PEM).'); process.exit(1); }
if (!api.length) { console.error('Diga pelo menos um --api https://...'); process.exit(1); }
if (!keys[kid]) { console.error(`Chave ${kid} não está em electron/sync/endpoints-keys.json.`); process.exit(1); }

const now = Date.now();
const doc = signManifest({ v: 1, issued: now, expires: now + days * 86400000, api }, pem, kid);
verifyManifest(doc, keys, { now }); // confere com a pública antes de gravar (chave errada não sai)
const out = option('saida', 'endpoints.json');
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
console.log(`Assinado com ${kid}: ${out} (vale ${days} dias, ${api.length} servidor(es)).`);
