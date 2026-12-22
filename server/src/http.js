/*
 * Peças comuns do servidor do Nexo: constantes, erro HTTP, respostas (JSON e página), leitura do corpo e papéis do painel.
 * Ficam aqui para que cada grupo de rotas (src/routes/*.js) importe só o que usa.
 */
import { LIMITS } from './validate.js';

export const DAY = 24 * 3600 * 1000;
export const SESSION_DAYS = 365;
export const ADMIN_LINK_MS = 60 * 1000;
export const ADMIN_SESSION_MS = 8 * 3600 * 1000;
export const SERVER_VERSION = '1.0.0';

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()'
};
export const PANEL_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra } });
}
export function page(body, type, status = 200, extra = {}) {
  return new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': PANEL_CSP, ...SECURITY_HEADERS, ...extra } });
}

export async function readJson(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > LIMITS.body) throw new HttpError(413, 'Pedido grande demais.');
  const raw = await request.text();
  if (raw.length > LIMITS.body) throw new HttpError(413, 'Pedido grande demais.');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new HttpError(400, 'JSON inválido.'); }
}

/** Bytes do corpo, puro ou Gzip (Content-Encoding), com teto depois de descomprimir (contra bomba de zip). */
export async function readBytes(request, { max, tooBig = 'Pedido grande demais.' }) {
  if (Number(request.headers.get('content-length') || 0) > max) throw new HttpError(413, tooBig);
  let stream = request.body;
  if (!stream) return new Uint8Array(0);
  if (/gzip/i.test(request.headers.get('content-encoding') || '')) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      // eslint-disable-next-line no-await-in-loop -- leitura em pedaços, com teto
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) throw new HttpError(413, tooBig);
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Corpo estragado (Gzip não confere).');
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  return bytes;
}

export const adminEmails = (env) => String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map((item) => item.trim()).filter(Boolean);
// Partes sem ponto separadas por ponto: sem sobreposição entre os trechos, a checagem é linear (sem retrocesso).
export const EMAIL = /^[^\s@]{1,64}@[^\s@.]{1,63}(?:\.[^\s@.]{1,63}){1,8}$/;
export const ROLES = { dono: 'Dono', colaborador: 'Colaborador', leitura: 'Leitura' };
/** O que cada papel pode fazer no painel (owner/maintainer/viewer do plano 2.0 = dono/colaborador/leitura). */
export const CAN = {
  dono: new Set(['ver', 'emails', 'status', 'equipe', 'chaves', 'flags', 'canario', 'auditoria']),
  colaborador: new Set(['ver', 'emails', 'status', 'flags', 'canario']),
  leitura: new Set(['ver'])
};
