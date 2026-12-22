/*
 * Idiomas no processo principal (0.11.17, fatia 17.2): a bandeja, as notificações nativas e os diálogos leem só o
 * locales/<idioma> do idioma ativo (system.json primeiro; en e pt-BR de reserva). A tela pede os textos de um idioma pela
 * ponte (i18n:load) e avisa quando troca (i18n:set-locale): a bandeja é refeita na hora e o Cortex/IA sabem o idioma.
 */
const fs = require('node:fs');
const path = require('node:path');

const LANGUAGES = ['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru'];
const NAMES = { 'pt-BR': 'Português (Brasil)', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', ja: '日本語', ko: '한국어', 'zh-CN': '简体中文', ru: 'Русский' };
const NAMESPACES = ['common', 'settings', 'cortex', 'lab', 'imunidade', 'system'];
const DEFAULT = 'pt-BR';
const FALLBACK = 'en';

/** Qualquer código (app.getLocale(), o do instalador) para um dos 10: pt-* vira pt-BR, zh-* vira zh-CN, o resto, en. */
function resolveLocale(code) {
  const raw = String(code || '').trim();
  if (LANGUAGES.includes(raw)) return raw;
  const base = raw.toLowerCase().split(/[-_]/)[0];
  if (base === 'pt') return 'pt-BR';
  if (base === 'zh') return 'zh-CN';
  return LANGUAGES.find((l) => l === base) || FALLBACK;
}

/**
 * createMainI18n({ dir, read? }) -> { locale, setLocale(code), t(key, vars?, fallback?), bundle(code), name }
 * dir: a pasta locales/. Arquivo ilegível vira tabela vazia (o texto de reserva aparece; nada quebra).
 */
function createMainI18n({ dir, read = (file) => fs.readFileSync(file, 'utf8') } = {}) {
  const cache = new Map(); // "idioma/namespace" -> objeto
  const part = (code, ns) => {
    const id = `${code}/${ns}`;
    if (!cache.has(id)) {
      let value = {};
      try { const parsed = JSON.parse(read(path.join(dir, code, `${ns}.json`))); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed; } catch { /* sem o arquivo: reserva */ }
      cache.set(id, value);
    }
    return cache.get(id);
  };
  let locale = DEFAULT;

  /** Os 6 namespaces de um idioma, para a tela (só os 10 códigos conhecidos; nada de caminho vindo de fora). */
  function bundle(code) {
    if (!LANGUAGES.includes(code)) throw new RangeError('Idioma não suportado.');
    return Object.fromEntries(NAMESPACES.map((ns) => [ns, part(code, ns)]));
  }
  /** Texto do idioma ativo (reserva en, pt-BR, e por fim o texto dado). ns: onde procurar primeiro (system); os outros arquivos vêm depois. */
  function t(key, vars, fallback, ns = 'system') {
    let text = null;
    const ordem = [...new Set([NAMESPACES.includes(ns) ? ns : 'system', ...NAMESPACES])];
    for (const code of [locale, FALLBACK, DEFAULT]) {
      const onde = ordem.find((nome) => typeof part(code, nome)[key] === 'string' && part(code, nome)[key]);
      if (onde) { text = part(code, onde)[key]; break; }
    }
    if (text == null) text = fallback === undefined ? key : fallback;
    return vars ? String(text).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : all)) : text;
  }
  function setLocale(code) {
    if (!LANGUAGES.includes(code)) return false;
    const changed = code !== locale;
    locale = code;
    return changed;
  }
  return { bundle, t, setLocale, get locale() { return locale; }, get name() { return NAMES[locale]; } };
}

module.exports = { LANGUAGES, NAMES, NAMESPACES, DEFAULT, FALLBACK, resolveLocale, createMainI18n };
