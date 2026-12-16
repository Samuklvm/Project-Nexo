/*
 * Sync 2.0: manifesto assinado de endereços, endpoints.json (item 67). Os endereços do servidor do Nexo podem mudar
 * (outra conta da Cloudflare, outro domínio, um espelho) sem lançar versão nova: o app baixa um manifesto de uma CDN
 * estática grátis (o site) e só aceita se a assinatura bater com uma das chaves públicas que vêm dentro do app.
 *
 *  - Assinatura ECDSA P-384 com SHA-384 (formato IEEE P1363, base64url) sobre o JSON canônico do manifesto.
 *    P-384 em vez de P-256: é a curva que o aviso de criptografia de dez/2026 pede até o ML-DSA chegar ao Electron.
 *  - Recusa manifesto vencido, sem https, ou mais velho que o último aceito (ninguém "volta" o app para um endereço
 *    antigo reenviando um manifesto velho).
 *  - Sem manifesto válido: vale o endereço que veio na build (config/server.json). Nada quebra.
 */
'use strict';
const crypto = require('node:crypto');
const { canonical } = require('./store.cjs');

const SOURCES = ['https://nexodevicecare.vercel.app/endpoints.json', 'https://raw.githubusercontent.com/Samuklvm/site-project-nexo/main/endpoints.json'];
const MAX_BYTES = 64 * 1024;
const KID_RE = /^[a-z0-9-]{3,40}$/;

const httpsOnly = (list) => (Array.isArray(list) ? list : []).filter((url) => { try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && (u.pathname === '/' || u.pathname === ''); } catch { return false; } }).map((url) => new URL(url).origin);

/** Confere um manifesto { manifest, kid, sig }. keys: { kid: PEM }. Devolve o manifesto limpo ou lança com o motivo. */
function verifyManifest(doc, keys, { now = Date.now(), minIssued = 0 } = {}) {
  if (!doc || typeof doc !== 'object' || !doc.manifest || typeof doc.sig !== 'string' || !KID_RE.test(String(doc.kid || ''))) throw new Error('manifesto sem assinatura');
  const pem = keys[doc.kid];
  if (!pem) throw new Error(`chave ${doc.kid} desconhecida`);
  const ok = crypto.verify('sha384', Buffer.from(canonical(doc.manifest), 'utf8'), { key: pem, dsaEncoding: 'ieee-p1363' }, Buffer.from(doc.sig, 'base64url'));
  if (!ok) throw new Error('assinatura não confere');
  const m = doc.manifest;
  if (m.v !== 1) throw new Error('versão do manifesto desconhecida');
  if (!Number.isFinite(m.issued) || !Number.isFinite(m.expires) || m.expires <= now) throw new Error('manifesto vencido');
  if (m.issued > now + 24 * 3600 * 1000) throw new Error('manifesto do futuro');
  if (m.issued < minIssued) throw new Error('manifesto mais velho que o último aceito');
  const api = httpsOnly(m.api);
  if (!api.length) throw new Error('manifesto sem servidor https');
  return { issued: m.issued, expires: m.expires, api, kid: doc.kid };
}

/** Assina (usado por scripts/endpoints-sign.mjs e pelos testes). */
function signManifest(manifest, privatePem, kid) {
  return { manifest, kid, sig: crypto.sign('sha384', Buffer.from(canonical(manifest), 'utf8'), { key: privatePem, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}

/**
 * Busca o manifesto (fontes em ordem), confere e guarda o último aceito em `file`. Devolve { api, from } — `from`:
 * 'manifesto', 'guardado' ou 'build'.
 */
async function resolveEndpoints({ fs, file, keys, fetch, fallback, now = Date.now, sources = SOURCES }) {
  let saved = null;
  try { saved = verifyManifest(JSON.parse(await fs.readFile(file, 'utf8')), keys, { now: now() }); } catch { saved = null; }
  for (const url of sources) {
    try {
      // eslint-disable-next-line no-await-in-loop -- uma fonte por vez, na ordem
      const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;
      // eslint-disable-next-line no-await-in-loop
      const text = await response.text();
      if (text.length > MAX_BYTES) continue;
      const doc = JSON.parse(text);
      const fresh = verifyManifest(doc, keys, { now: now(), minIssued: saved?.issued || 0 });
      // eslint-disable-next-line no-await-in-loop
      await fs.writeFile(file, JSON.stringify(doc)).catch(() => {});
      return { api: fresh.api, from: 'manifesto', issued: fresh.issued };
    } catch { /* próxima fonte */ }
  }
  if (saved) return { api: saved.api, from: 'guardado', issued: saved.issued };
  return { api: fallback ? [fallback] : [], from: 'build', issued: null };
}

/** Chaves públicas que vêm no app (electron/sync/endpoints-keys.json). */
function pinnedKeys() {
  try { const data = require('./endpoints-keys.json'); return Object.fromEntries(Object.entries(data.keys || {}).filter(([kid, pem]) => KID_RE.test(kid) && /BEGIN PUBLIC KEY/.test(String(pem)))); } catch { return {}; }
}

module.exports = { SOURCES, verifyManifest, signManifest, resolveEndpoints, pinnedKeys };
