/*
 * O que as leituras da Imunidade usam em comum: parte de electron/imunidade.cjs (0.11.21).
 */
'use strict';

const num = (v, min = -Infinity, max = Infinity) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const text = (v, max = 80) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, max) : null);
const list = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
/** Identificador curto (o número de série não sai daqui). */
function hashLite(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

module.exports = { hashLite, list, num, text };
