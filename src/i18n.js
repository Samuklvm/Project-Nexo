/* global document */
/*
 * Idiomas da interface (0.11.17, fatia 17.2): o motor. Os textos moram em locales/<idioma>/<namespace>.json; o pt-BR é
 * a fonte única (os outros 9 vêm do npm run i18n:sync). Na tela, só o idioma ativo (mais en e pt-BR de reserva) fica
 * na memória; no Node (testes e processo principal), cada idioma é lido do disco quando alguém pede.
 *
 * Garantias: troca atômica (carrega tudo do idioma novo antes de trocar, nunca uma tela meio traduzida), reserva
 * ativo -> en -> pt-BR -> texto de reserva, plural pelo Intl.PluralRules (sufixos _zero, _one, _two, _few, _many,
 * _other), números e datas pelo Intl do idioma ativo, e o evento nexo:locale-changed para as telas abertas se
 * redesenharem (o nexo:language-changed antigo continua saindo junto).
 */
(function (root, factory) {
  const i18n = factory();
  if (typeof module === 'object' && module.exports) module.exports = i18n;
  else {
    root.NexoI18n = i18n;
    i18n.init(document);
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANGUAGES = ['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh-CN', 'ru'];
  const NAMES = { 'pt-BR': 'Português (Brasil)', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', ja: '日本語', ko: '한국어', 'zh-CN': '简体中文', ru: 'Русский' };
  const NAMESPACES = ['common', 'settings', 'cortex', 'lab', 'imunidade', 'system'];
  const DEFAULT = 'pt-BR';
  const FALLBACK = 'en';
  const AUTO = 'auto';
  const KEY = 'nexo.ui.language';
  const CACHE = 'nexo.ui.messages.v1:';
  const tables = {}; // idioma -> { chave: texto }
  // Na prévia do navegador, os arquivos ficam ao lado de src/ (a página pode estar em outra pasta, como dev/).
  const BASE = (() => { try { return new URL('../locales/', document.currentScript.src).href; } catch { return 'locales/'; } })();
  let locale = DEFAULT;
  let versao = 0; // sobe a cada troca concluída: quem guarda texto montado sabe que envelheceu
  let doc = null;
  let pending = null;
  let stale = null; // a tabela que veio da cópia local e ainda precisa da versão do disco
  const supported = (value) => LANGUAGES.includes(value);
  const inNode = typeof window === 'undefined' && typeof process === 'object' && Boolean(process.versions && process.versions.node);
  const store = () => { if (inNode && !doc) return null; try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

  /** Um código qualquer (do sistema, do navegador) para um dos 10: pt-* vira pt-BR, zh-* vira zh-CN, o resto cai no en. */
  function resolve(code) {
    const raw = String(code || '').trim();
    if (supported(raw)) return raw;
    const base = raw.toLowerCase().split(/[-_]/)[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'zh') return 'zh-CN';
    return LANGUAGES.find((l) => l === base) || FALLBACK;
  }

  /** Junta os namespaces de um idioma numa tabela só (as chaves já levam o domínio: "settings.title"). */
  function merge(bundle) {
    const out = {};
    for (const ns of NAMESPACES) {
      const part = bundle && bundle[ns];
      if (!part || typeof part !== 'object') continue;
      for (const [k, v] of Object.entries(part)) if (typeof v === 'string') out[k] = v;
    }
    return out;
  }

  /** No Node, lê os 6 arquivos de um idioma direto do disco. */
  function readFromDisk(code) {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '..', 'locales', code);
    const bundle = {};
    for (const ns of NAMESPACES) {
      const file = path.join(dir, `${ns}.json`);
      if (fs.existsSync(file)) bundle[ns] = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    return merge(bundle);
  }
  // Cada idioma só é lido quando alguém pede: o processo principal usa um ou dois, não os dez.
  if (inNode) {
    for (const code of LANGUAGES) {
      Object.defineProperty(tables, code, { configurable: true, enumerable: true, get() {
        const table = readFromDisk(code);
        Object.defineProperty(tables, code, { configurable: true, enumerable: true, writable: true, value: table });
        return table;
      } });
    }
  }

  /** Na tela: pela ponte do app (i18n:load) ou, na prévia do navegador, pelos arquivos. */
  async function fetchBundle(code) {
    const bridge = doc && doc.defaultView && doc.defaultView.nexoDesktop;
    if (bridge && typeof bridge.i18nLoad === 'function') return merge(await bridge.i18nLoad(code));
    const parts = await Promise.all(NAMESPACES.map((ns) => fetch(`${BASE}${code}/${ns}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))));
    return merge(Object.fromEntries(NAMESPACES.map((ns, i) => [ns, parts[i]])));
  }
  async function loadLocale(code) {
    if (!supported(code)) throw new RangeError(`Idioma não suportado: ${code}`);
    if (!tables[code] || stale === code) { tables[code] = await fetchBundle(code); if (stale === code) stale = null; }
    return tables[code];
  }

  // No Linux, um texto que cita coisa do Windows pode ter a versão própria em "chave_linux" (mesmo arquivo de idioma).
  const onLinux = () => !inNode && Boolean(doc && doc.body && doc.body.dataset && doc.body.dataset.platform === 'linux');
  const lookup = (key) => {
    const linux = onLinux();
    for (const code of [locale, FALLBACK, DEFAULT]) {
      const table = tables[code];
      const value = table && ((linux && table[`${key}_linux`]) || table[key]);
      if (value) return value;
    }
    return null;
  };
  const fill = (text, vars) => (vars ? String(text).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : all)) : text);

  /** t(chave, reserva) ou t(chave, variáveis, reserva). */
  function t(key, a, b) {
    const vars = a && typeof a === 'object' ? a : null;
    const fallback = vars ? b : a;
    const found = lookup(key);
    return fill(found == null ? (fallback === undefined ? key : fallback) : found, vars);
  }
  /** Plural de verdade: chave_one, chave_few, chave_other… (russo tem 3 formas; CJK, uma). */
  function tp(key, count, vars, fallback) {
    let rule = 'other';
    // Em português se diz "0 erros" e "1,5 dias"; a regra do Intl daria o singular para os dois.
    try { rule = locale === 'pt-BR' ? (Number(count) === 1 ? 'one' : 'other') : new Intl.PluralRules(locale).select(Number(count)); } catch { /* sem Intl: other */ }
    const all = { count, ...(vars || {}) };
    for (const k of [Number(count) === 0 ? `${key}_zero` : null, `${key}_${rule}`, `${key}_other`, key]) {
      if (k && lookup(k) != null) return t(k, all);
    }
    return fill(fallback === undefined ? key : fallback, all);
  }
  /** Tabela de textos refeita sozinha quando o idioma muda. `molde`: [] quando é uma lista (Array.isArray continua certo). */
  function porIdioma(montar, molde = {}) {
    let [feita, tabela] = [-1, null];
    const atual = () => { if (feita !== versao) { tabela = montar(); feita = versao; } return tabela; };
    return new Proxy(molde, {
      get: (_, chave) => atual()[chave],
      has: (_, chave) => chave in atual(),
      ownKeys: () => Reflect.ownKeys(atual()),
      getOwnPropertyDescriptor: (alvo, chave) => {
        const dono = Object.getOwnPropertyDescriptor(atual(), chave);
        return dono && { ...dono, configurable: Object.getOwnPropertyDescriptor(alvo, chave)?.configurable ?? true };
      }
    });
  }
  const fmtList = (items, type = 'conjunction') => new Intl.ListFormat(locale, { type }).format(items.map(String));
  const lowerFirst = (s) => (!s || locale === 'de' || /^(?:.\p{Lu}|Windows|Resizable|Ryzen|Intel|Wi-Fi)/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1)); // título no meio da frase; sigla, nome próprio e alemão ficam
  const fmtNumber = (n, opts) => new Intl.NumberFormat(locale, opts).format(n);
  const fmtPercent = (n, digits = 0) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: digits }).format(n);
  const fmtDate = (ts, opts = { dateStyle: 'short', timeStyle: 'short' }) => new Intl.DateTimeFormat(locale, opts).format(new Date(ts));
  /** Tamanho em bytes no formato do idioma ("1,5 GB", "1.5 GB"). */
  function fmtBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '--';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let [value, unit] = [bytes, 0];
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    const digits = unit === 0 ? 0 : 1;
    return `${fmtNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[unit]}`;
  }
  function fmtRelative(ms, style = 'long') {
    const steps = [['second', 1000, 60], ['minute', 60000, 60], ['hour', 3600000, 24], ['day', 86400000, 30], ['month', 2592000000, 12], ['year', 31536000000, Infinity]];
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style });
    for (const [unit, size, limit] of steps) {
      const v = Math.round(ms / size);
      if (Math.abs(v) < limit) return rtf.format(v, unit);
    }
    return rtf.format(Math.round(ms / 31536000000), 'year');
  }

  // O último texto que este arquivo escreveu em cada elemento: se mudou, a tela assumiu o texto e a troca não passa por cima.
  const written = new WeakMap();
  function applyText(element) {
    const key = element.dataset.i18n;
    const last = written.get(element);
    if (last && last.key === key && element.textContent !== last.text) return;
    element.textContent = t(key, element.textContent);
    written.set(element, { key, text: element.textContent });
  }

  /** Atualiza os atributos traduzidos (textContent: nunca HTML) e o lang da página. */
  function apply(target = doc) {
    if (!target) return;
    for (const element of target.querySelectorAll('[data-i18n]')) applyText(element);
    for (const element of target.querySelectorAll('[data-i18n-placeholder]')) element.setAttribute('placeholder', t(element.dataset.i18nPlaceholder, element.getAttribute('placeholder') || ''));
    for (const element of target.querySelectorAll('[data-i18n-aria-label]')) element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel, element.getAttribute('aria-label') || ''));
    for (const element of target.querySelectorAll('[data-i18n-title]')) element.setAttribute('title', t(element.dataset.i18nTitle, element.getAttribute('title') || ''));
  }

  /** Troca já carregada: o ponteiro muda de uma vez, a página inteira é refeita e as telas abertas ouvem o evento. */
  function commit(code, choice) {
    locale = code;
    versao += 1;
    const s = store();
    if (s) {
      s.setItem(KEY, choice || code);
      try { s.setItem(CACHE + code, JSON.stringify(tables[code])); } catch { /* sem espaço: carrega de novo na abertura */ }
    }
    if (!doc) return locale;
    if (doc.documentElement) doc.documentElement.lang = code;
    apply(doc);
    const control = doc.getElementById('ui-language');
    if (control) control.value = choice || code;
    const bridge = doc.defaultView && doc.defaultView.nexoDesktop;
    try { bridge?.i18nSetLocale?.(code); } catch { /* bandeja e Cortex ficam no idioma anterior até a próxima troca */ }
    if (typeof CustomEvent === 'function' && doc.dispatchEvent) {
      doc.dispatchEvent(new CustomEvent('nexo:locale-changed', { detail: { locale: code, name: NAMES[code] } }));
      doc.dispatchEvent(new CustomEvent('nexo:language-changed', { detail: { locale: code } }));
    }
    return locale;
  }
  const systemLocale = () => resolve((doc && doc.defaultView && doc.defaultView.navigator && doc.defaultView.navigator.language) || FALLBACK);

  /** Troca atômica: o idioma novo, o en e o pt-BR carregados antes; "auto" segue o idioma do sistema. */
  async function setLocale(value) {
    const code = value === AUTO ? systemLocale() : value;
    if (!supported(code)) throw new RangeError(`Idioma não suportado: ${value}`);
    const job = Promise.all([loadLocale(code), loadLocale(FALLBACK), loadLocale(DEFAULT)]).then(() => (pending === job ? commit(code, value) : locale));
    pending = job;
    return job;
  }
  /** Compatível com o motor antigo: troca na hora quando o idioma já está carregado (sempre, no Node). */
  function setLanguage(value) {
    const code = value === AUTO ? systemLocale() : value;
    if (!supported(code)) throw new RangeError(`Idioma não suportado: ${value}`);
    if (tables[code]) { pending = null; return commit(code, value); }
    setLocale(value).catch(() => {});
    return locale;
  }

  function init(documentRef) {
    doc = documentRef;
    const s = store();
    const saved = s ? s.getItem(KEY) : null;
    const installed = documentRef.defaultView?.nexoDesktop?.installedUiLanguage;
    const choice = supported(saved) || saved === AUTO ? saved : supported(installed) ? installed : DEFAULT;
    if (!supported(saved) && saved !== AUTO && supported(installed) && s) s.setItem(KEY, choice);
    const code = choice === AUTO ? systemLocale() : choice;
    // Sem piscar na abertura: a última tabela usada volta da cópia local e a do disco chega logo depois.
    if (!tables[code] && s) { try { const cached = JSON.parse(s.getItem(CACHE + code) || 'null'); if (cached && typeof cached === 'object') { tables[code] = cached; stale = code; } } catch { /* cópia estragada: carrega do disco */ } }
    locale = tables[code] ? code : DEFAULT;
    if (documentRef.documentElement) documentRef.documentElement.lang = locale;
    apply(doc);
    const control = documentRef.getElementById('ui-language');
    if (control) {
      control.value = choice;
      control.addEventListener('change', () => { setLocale(control.value).catch(() => { control.value = locale; }); });
    }
    if (!inNode) setLocale(choice).catch(() => {});
  }

  /** As tabelas carregadas (no Node, as 10), no formato antigo MESSAGES[idioma][chave]. */
  const MESSAGES = new Proxy({}, { get: (_o, code) => tables[code], has: (_o, code) => Boolean(tables[code]), ownKeys: () => Object.keys(tables), getOwnPropertyDescriptor: (_o, code) => (tables[code] ? { enumerable: true, configurable: true, value: tables[code] } : undefined) });

  return {
    LANGUAGES, NAMES, NAMESPACES, DEFAULT, FALLBACK, AUTO, MESSAGES, supported, resolve, merge, t, tp, apply, applyDom: apply,
    setLanguage, setLocale, loadLocale, init, porIdioma, lowerFirst, fmtList, fmtNumber, fmtPercent, fmtBytes, fmtDate, fmtRelative,
    get locale() { return locale; }, get localeName() { return NAMES[locale]; }
  };
});
