/*
 * O miolo do npm run i18n:sync (0.11.17, fatia 17.2), sem rede: lê os idiomas, acha o que mudou no pt-BR por hash,
 * confere a tradução (mesmas chaves, mesmos {placeholders}, mesmas tags) e grava. A tradução em si vem de fora
 * (scripts/i18n-sync.mjs, com uma API grátis), nunca do Claude: o pt-BR é a fonte única.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SOURCE = 'pt-BR';
const TARGETS = ['en', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru'];
const NAMESPACES = ['common', 'settings', 'cortex', 'lab', 'imunidade', 'system'];
const NAMES = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', ja: 'Japanese', ko: 'Korean', 'zh-CN': 'Simplified Chinese', ru: 'Russian' };

const hashOf = (text) => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16);
const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tags = (text) => [...String(text).matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi)].map((m) => m[1].toLowerCase()).sort();
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw new Error(`${file}: ${e.message}`); }
}
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); };

/** Lê locales/: { [idioma]: { [namespace]: { chave: texto } } }, hashes e glossário. */
function load(dir) {
  const read = (lang) => Object.fromEntries(NAMESPACES.map((ns) => [ns, readJson(path.join(dir, lang, `${ns}.json`), {})]));
  return {
    source: read(SOURCE),
    targets: Object.fromEntries(TARGETS.map((lang) => [lang, read(lang)])),
    hashes: readJson(path.join(dir, '.hashes.json'), {}),
    glossary: readJson(path.join(dir, 'glossary.json'), { protected: [], terms: {} })
  };
}

/** Uma tradução vale se tem as mesmas variáveis e tags do pt-BR e não está vazia. */
function validTranslation(source, translated) {
  if (typeof translated !== 'string' || !translated.trim()) return false;
  return sameList(placeholders(source), placeholders(translated)) && sameList(tags(source), tags(translated));
}

/**
 * O plano: por idioma, as chaves a traduzir (novas, ou o pt-BR mudou desde o último sync, ou a tradução está
 * quebrada) e as órfãs (sumiram do pt-BR). -> { [idioma]: { traduzir: [{ ns, key, text }], orfas: [{ ns, key }] } }
 */
function plan(state) {
  const out = {};
  for (const lang of TARGETS) {
    const traduzir = []; const orfas = [];
    for (const ns of NAMESPACES) {
      const src = state.source[ns] || {}; const dst = (state.targets[lang] || {})[ns] || {};
      for (const [key, text] of Object.entries(src)) {
        const changed = state.hashes[key] !== hashOf(text);
        if (changed || !validTranslation(text, dst[key])) traduzir.push({ ns, key, text });
      }
      for (const key of Object.keys(dst)) if (!Object.hasOwn(src, key)) orfas.push({ ns, key });
    }
    out[lang] = { traduzir, orfas };
  }
  return out;
}
const pending = (p) => Object.values(p).reduce((n, x) => n + x.traduzir.length + x.orfas.length, 0);

/** O pedido para a IA: só o diff, JSON estrito, com o glossário (termos intocáveis e nomes oficiais). */
function prompt(lang, items, glossary) {
  const terms = Object.entries(glossary.terms || {}).map(([pt, byLang]) => (byLang && byLang[lang] ? `"${pt}" -> "${byLang[lang]}"` : null)).filter(Boolean);
  const system = [
    `You translate the user interface of Nexo Device Care (a free PC care app for gamers) from Brazilian Portuguese to ${NAMES[lang]}.`,
    'Return ONLY a JSON object with exactly the same keys. Keep every {placeholder} exactly as written, keep HTML tags, keep punctuation style and a friendly, short tone.',
    `Never translate these terms: ${(glossary.protected || []).join(', ') || 'Nexo, Cortex'}.`,
    terms.length ? `Use these official translations: ${terms.join('; ')}.` : ''
  ].filter(Boolean).join('\n');
  const user = JSON.stringify(Object.fromEntries(items.map((i) => [i.key, i.text])), null, 1);
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** Lê a resposta da IA (com ou sem cerca de código) e guarda só as chaves pedidas que passam na conferência. */
function accept(items, raw) {
  let parsed = null;
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { parsed = JSON.parse(text); } catch { return { ok: {}, falhas: items.map((i) => i.key) }; }
  const ok = {}; const falhas = [];
  for (const i of items) {
    if (parsed && validTranslation(i.text, parsed[i.key])) ok[i.key] = parsed[i.key];
    else falhas.push(i.key);
  }
  return { ok, falhas };
}

/** Grava um idioma na ordem das chaves do pt-BR (sem as órfãs). */
function writeLang(dir, state, lang, translated) {
  for (const ns of NAMESPACES) {
    const src = state.source[ns] || {}; const dst = (state.targets[lang] || {})[ns] || {};
    const next = {};
    for (const key of Object.keys(src)) {
      const v = Object.hasOwn(translated, key) ? translated[key] : dst[key];
      if (typeof v === 'string') next[key] = v;
    }
    writeJson(path.join(dir, lang, `${ns}.json`), next);
  }
}

/** Depois do sync: o hash do pt-BR fica gravado só para as chaves já válidas nos 9 idiomas. */
function writeHashes(dir, state) {
  const fresh = load(dir);
  const out = {};
  for (const ns of NAMESPACES) {
    for (const [key, text] of Object.entries(state.source[ns] || {})) {
      if (TARGETS.every((lang) => validTranslation(text, fresh.targets[lang][ns][key]))) out[key] = hashOf(text);
    }
  }
  writeJson(path.join(dir, '.hashes.json'), Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]])));
  return out;
}

module.exports = { SOURCE, TARGETS, NAMESPACES, hashOf, placeholders, tags, validTranslation, load, plan, pending, prompt, accept, writeLang, writeHashes };
