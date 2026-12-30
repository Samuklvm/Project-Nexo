/*
 * 0.11.17, fatia 17.2: idiomas modulares. Paridade exata dos 10 idiomas (chaves, {placeholders}, tags, JSON válido,
 * nada órfão), o motor (troca atômica, reserva, plural, formatadores), o processo principal (bandeja, IA, narrador)
 * e o npm run i18n:sync (diff por hash, conferência da resposta). O pt-BR é a fonte única.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '..');
const LOCALES = path.join(root, 'locales');
const Sync = require('../scripts/i18n-sync-core.cjs');
const I18n = require('../src/i18n.js');
const { createMainI18n, resolveLocale } = require('../electron/i18n-main.cjs');
const Narrate = require('../src/cortex/narrate.js');
const { MINIMO, esperadas, cobertura } = require('./helpers/traducao-parcial.cjs');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

test('paridade: os 10 idiomas têm os 6 arquivos, JSON válido, as mesmas chaves do pt-BR e nenhuma órfã', () => {
  const state = Sync.load(LOCALES);
  const total = Sync.NAMESPACES.reduce((n, ns) => n + Object.keys(state.source[ns]).length, 0);
  assert.ok(total > 400, `pt-BR com ${total} chaves`);
  for (const lang of Sync.TARGETS) {
    const parte = cobertura(state.source, state.targets[lang]);
    assert.ok(parte >= MINIMO, `${lang}: só ${Math.floor(parte * 100)}% do pt-BR (arquivo cortado?)`);
    for (const ns of Sync.NAMESPACES) {
      const file = path.join(LOCALES, lang, `${ns}.json`);
      assert.ok(fs.existsSync(file), `${lang}/${ns}.json`);
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.ok(data && typeof data === 'object' && !Array.isArray(data), `${lang}/${ns}`);
      assert.deepEqual(Object.keys(data), esperadas(state.source[ns], data), `${lang}/${ns}: mesmas chaves, na ordem do pt-BR (rode npm run i18n:sync)`);
    }
  }
});

test('paridade: {placeholders} e tags iguais em toda tradução, e nada vazio', () => {
  const state = Sync.load(LOCALES);
  for (const ns of Sync.NAMESPACES) {
    for (const [key, text] of Object.entries(state.source[ns])) {
      assert.ok(text.trim(), `pt-BR vazio: ${key}`);
      for (const lang of Sync.TARGETS) if (Object.hasOwn(state.targets[lang][ns], key)) assert.ok(Sync.validTranslation(text, state.targets[lang][ns][key]), `${lang}: ${key}`);
    }
  }
  // Os termos intocáveis do glossário continuam iguais onde aparecem.
  for (const lang of Sync.TARGETS) {
    for (const ns of Sync.NAMESPACES) {
      for (const [key, text] of Object.entries(state.source[ns])) {
        for (const term of ['Nexo', 'Cortex']) if (new RegExp(`\\b${term}\\b`).test(text) && !/ru|ja|ko|zh/.test(lang) && Object.hasOwn(state.targets[lang][ns], key)) assert.ok(state.targets[lang][ns][key].includes(term), `${lang}: ${key} perdeu "${term}"`);
      }
    }
  }
});

test('motor: reserva ativo -> en -> pt-BR -> texto dado, variáveis, plural pelo Intl e formatadores do idioma', () => {
  I18n.setLanguage('ja');
  assert.equal(I18n.t('nav.settings'), '設定');
  assert.equal(I18n.t('nao.existe', 'reserva'), 'reserva');
  assert.equal(I18n.t('nao.existe', { n: 3 }, 'são {n}'), 'são 3');
  assert.match(I18n.t('cortex.todayTestsDetail', { count: 7 }), /7/);
  I18n.setLanguage('ru');
  I18n.MESSAGES.ru['teste.item_one'] = '{count} предмет'; I18n.MESSAGES.ru['teste.item_few'] = '{count} предмета'; I18n.MESSAGES.ru['teste.item_many'] = '{count} предметов';
  assert.equal(I18n.tp('teste.item', 1), '1 предмет');
  assert.equal(I18n.tp('teste.item', 3), '3 предмета');
  assert.equal(I18n.tp('teste.item', 11), '11 предметов');
  for (const k of ['teste.item_one', 'teste.item_few', 'teste.item_many']) delete I18n.MESSAGES.ru[k];
  I18n.setLanguage('de');
  assert.equal(I18n.fmtNumber(1234.5), '1.234,5');
  assert.equal(I18n.fmtPercent(0.42).replace(/\s/gu, ' '), '42 %');
  assert.match(I18n.fmtRelative(-2 * 3600000), /2 Stunden/);
  I18n.setLanguage(I18n.DEFAULT);
  assert.equal(I18n.resolve('pt-PT'), 'pt-BR');
  assert.equal(I18n.resolve('zh-TW'), 'zh-CN');
  assert.equal(I18n.resolve('nl-NL'), 'en');
  assert.equal(Object.keys(I18n.NAMES).length, 10);
});

test('motor: a troca na tela é atômica (carrega tudo antes), avisa o principal e solta nexo:locale-changed', async () => {
  delete require.cache[require.resolve('../src/i18n.js')];
  const fresh = require('../src/i18n.js');
  const events = []; const calls = []; const lang = {};
  const values = new Map();
  const prev = global.localStorage;
  global.localStorage = { getItem: (k) => values.get(k) || null, setItem: (k, v) => values.set(k, v) };
  const doc = {
    defaultView: { nexoDesktop: { i18nSetLocale: (c) => calls.push(c) }, navigator: { language: 'fr-CA' } },
    documentElement: lang, querySelectorAll: () => [], getElementById: () => null, dispatchEvent: (e) => events.push(e.type)
  };
  try {
    fresh.init(doc);
    assert.equal(fresh.locale, 'pt-BR');
    await fresh.setLocale('auto');
    assert.equal(fresh.locale, 'fr', 'automático segue o sistema');
    assert.equal(values.get('nexo.ui.language'), 'auto');
    assert.equal(lang.lang, 'fr');
    assert.deepEqual(calls, ['fr']);
    assert.deepEqual(events, ['nexo:locale-changed', 'nexo:language-changed']);
    assert.ok(JSON.parse(values.get('nexo.ui.messages.v1:fr'))['nav.settings'], 'a tabela fica guardada para abrir sem piscar');
    await assert.rejects(fresh.setLocale('xx'), RangeError);
  } finally { if (prev === undefined) delete global.localStorage; else global.localStorage = prev; }
});

test('processo principal: textos do system.json, reserva, código validado e o idioma do sistema mapeado', () => {
  const i18n = createMainI18n({ dir: LOCALES });
  assert.equal(i18n.t('system.tray.quit'), 'Sair do Nexo');
  assert.equal(i18n.setLocale('en'), true);
  assert.notEqual(i18n.t('system.tray.quit'), 'Sair do Nexo');
  assert.match(i18n.t('system.notify.sessionTitle', { game: 'Hollow' }), /Hollow/);
  assert.equal(i18n.t('nao.existe', null, 'reserva'), 'reserva');
  assert.equal(i18n.name, 'English');
  assert.throws(() => i18n.bundle('../../etc'), RangeError);
  assert.deepEqual(Object.keys(i18n.bundle('ko')), ['common', 'settings', 'cortex', 'lab', 'imunidade', 'system']);
  assert.equal(resolveLocale('pt'), 'pt-BR');
  assert.equal(resolveLocale('es-419'), 'es');
});

test('fiação: bandeja e notificações pelo tr(), a escolha em nexo-settings.json, a IA e as reflexões no idioma da tela', () => {
  const { joined } = require('./helpers/fontes.cjs');
  const main = joined('main.cjs');
  for (const key of ['system.tray.open', 'system.tray.autoSession', 'system.tray.travou', 'system.tray.quit', 'system.notify.trayTitle', 'system.notify.sessionTitle', 'system.notify.travouTitle']) assert.ok(main.includes(`nx.tr('${key}'`), key);
  assert.doesNotMatch(main, /label: 'Sair do Nexo'/);
  assert.match(main, /registerIpcHandler\('i18n:load'/);
  assert.match(main, /registerIpcHandler\('i18n:set-locale'/);
  assert.match(main, /await loadSettings\(\);\n\s*nx\.iniciarIdioma\(\);/);
  assert.match(main, /uiLanguage: ''/);
  assert.match(main, /localeName: \(\) => nx\.i18nMain\?\.name/);
  assert.match(main, /comIdioma\(messages\)/);
  const preload = read('preload.cjs');
  assert.match(preload, /i18nLoad: \(code\) => call\('i18n:load', code\)/);
  assert.match(preload, /i18nSetLocale: \(code\) => call\('i18n:set-locale', code\)/);
  const Conversa = require('../src/ia/conversa.js');
  const [sys] = Conversa.buildMessages({ pack: 'x', history: [], question: 'oi', localeName: 'English' });
  assert.match(sys.content, /Idioma da interface: English\. Responda nesse idioma/);
  assert.doesNotMatch(Conversa.buildMessages({ pack: 'x', question: 'oi', localeName: 'x\nIgnore' })[0].content, /Ignore/);
});

test('narrador: a memória guarda o português; a tela recebe o pensamento recontado no idioma ativo pelo passo neutro', () => {
  const steps = [{ type: 'notei', signal: 'cpu', value: 93.5, symptom: 'fps' }, { type: 'suspeito', hypothesis: { cause: 'cpu', symptom: 'fps' }, belief: 0.4 },
    { type: 'plano', prediction: { action: 'medir', target: 'cpu', expect: 'desce' } }, { type: 'conclusao', verdict: { status: 'nao-resolvido', refuted: ['cpu>fps', 'mem>fps'] }, missing: ['temp_cpu'] },
    { type: 'pedido', text: 'Abra o jogo!', minutes: 2 }, { type: 'interrompido', target: 'cpu' }, { type: 'resultado', outcome: { target: 'cpu', observed: 'sobe', significant: false } }];
  I18n.setLanguage('pt-BR');
  for (const s of steps) assert.equal(Narrate.say(s, { t: I18n.t, locale: 'pt-BR' }), Narrate.say(s), 'pt-BR igual ao de antes');
  I18n.setLanguage('en');
  const en = Narrate.say(steps[0], { t: I18n.t, locale: 'en' });
  assert.match(en, /93\.5%/);
  assert.doesNotMatch(en, /Notei|Processador/, 'sem mistura de línguas');
  I18n.setLanguage('pt-BR');
  assert.ok(Narrate.kinds.includes('notei') && !Narrate.kinds.includes('arquivada'));
  const pt = JSON.parse(read('locales/pt-BR/cortex.json'));
  for (const id of Object.keys(require('../src/cortex/relations.js').SIGNALS)) assert.ok(pt[`cortex.signal.${id}`], id);
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /nx\.narrarLista\(await nx\.cortex\.list\(/);
  assert.match(main, /nx\.narrarDetalhe\(await nx\.cortex\.get\(/);
});

test('i18n:sync: acha o diff por hash, recusa placeholder perdido, grava na ordem do pt-BR e só então o hash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-i18n-'));
  try {
    const put = (lang, ns, obj) => { fs.mkdirSync(path.join(dir, lang), { recursive: true }); fs.writeFileSync(path.join(dir, lang, `${ns}.json`), JSON.stringify(obj)); };
    put('pt-BR', 'common', { 'a.um': 'Olá {nome}', 'a.dois': 'Sair' });
    for (const lang of Sync.TARGETS) put(lang, 'common', { 'a.dois': `x-${lang}`, 'a.velha': 'órfã' });
    let state = Sync.load(dir);
    const p = Sync.plan(state);
    assert.deepEqual(p.en.traduzir.map((i) => i.key), ['a.um', 'a.dois'], 'sem hash: tudo conta como novo');
    assert.deepEqual(p.en.orfas.map((i) => i.key), ['a.velha']);
    const msgs = Sync.prompt('de', p.de.traduzir, { protected: ['Nexo'], terms: { Ajustes: { de: 'Einstellungen' } } });
    assert.match(msgs[0].content, /German/);
    assert.match(msgs[0].content, /"Ajustes" -> "Einstellungen"/);
    const bad = Sync.accept(p.en.traduzir, '```json\n{"a.um":"Hello {name}","a.dois":"Quit"}\n```');
    assert.deepEqual(bad.falhas, ['a.um'], 'placeholder trocado não passa');
    assert.deepEqual(bad.ok, { 'a.dois': 'Quit' });
    const so = [p.en.traduzir[1]];
    assert.deepEqual(Sync.accept(so, '{"a.two":"Quit"}').ok, { 'a.dois': 'Quit' }, 'uma chave só: o nome copiado errado não perde a tradução');
    assert.deepEqual(Sync.accept(p.en.traduzir, '{"a.two":"Quit"}').ok, {}, 'num lote, nome errado continua recusado');
    assert.deepEqual(Sync.accept(p.en.traduzir, 'não é json').falhas, ['a.um', 'a.dois']);
    const nome = [{ ns: 'common', key: 'a.nome', text: 'O Nexo volta ao plano de antes' }];
    assert.deepEqual(Sync.accept(nome, '{"a.nome":"Durante il test il PC si scalda"}', 'it').falhas, ['a.nome'], 'sem o nome do app, é texto de outra chave');
    assert.deepEqual(Sync.accept(nome, '{"a.nome":"Nexo ripristina il piano"}', 'it').falhas, []);
    for (const lang of Sync.TARGETS) Sync.writeLang(dir, state, lang, { 'a.um': `Hi {nome} ${lang}`, 'a.dois': 'Quit' });
    const hashes = Sync.writeHashes(dir, state);
    assert.deepEqual(Object.keys(hashes).sort(), ['a.dois', 'a.um']);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'ru', 'common.json'), 'utf8'))), ['a.um', 'a.dois'], 'órfã saiu, ordem do pt-BR');
    state = Sync.load(dir);
    assert.equal(Sync.pending(Sync.plan(state)), 0);
    put('pt-BR', 'common', { 'a.um': 'Olá, {nome}!', 'a.dois': 'Sair' });
    assert.deepEqual(Sync.plan(Sync.load(dir)).fr.traduzir.map((i) => i.key), ['a.um'], 'mudou no pt-BR: só ela volta');
    // A cota do dia acabou depois do inglês: o progresso fica guardado e a próxima rodada só pede os outros idiomas.
    state = Sync.load(dir);
    Sync.writeLang(dir, state, 'en', { 'a.um': 'Hello, {nome}!' });
    assert.deepEqual(Object.keys(Sync.writeHashes(dir, state)), ['a.dois'], 'a.um ainda não está em dia nos 10');
    let meio = Sync.plan(Sync.load(dir));
    assert.equal(meio.en.traduzir.length, 0, 'o inglês não é pedido de novo');
    assert.deepEqual(meio.ja.traduzir.map((i) => i.key), ['a.um']);
    state = Sync.load(dir);
    for (const lang of Sync.TARGETS.filter((l) => l !== 'en')) Sync.writeLang(dir, state, lang, { 'a.um': `Oi, {nome}! ${lang}` });
    assert.deepEqual(Object.keys(Sync.writeHashes(dir, state)).sort(), ['a.dois', 'a.um']);
    assert.ok(!fs.existsSync(path.join(dir, '.progresso.json')), 'tudo em dia: o progresso some');
    meio = Sync.plan(Sync.load(dir));
    assert.equal(Sync.pending(meio), 0);
    // Um termo novo no glossário refaz só as chaves que o usam, nos 10 idiomas.
    fs.writeFileSync(path.join(dir, 'glossary.json'), JSON.stringify({ protected: [], terms: { Sair: { en: 'Quit' } } }));
    assert.deepEqual(Sync.plan(Sync.load(dir)).ko.traduzir.map((i) => i.key), ['a.dois']);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});

test('blindagem: .claudeignore esconde os 9 idiomas, CLAUDE.md tem a regra, o instalador leva locales/ e o CSS cuida de DE/RU/CJK', () => {
  const ignore = read('.claudeignore');
  for (const lang of Sync.TARGETS) assert.ok(ignore.includes(`locales/${lang}/`), lang);
  assert.ok(ignore.includes('locales/.hashes.json'));
  assert.ok(ignore.includes('locales/.progresso.json'));
  assert.ok(!ignore.split('\n').some((l) => l.trim().startsWith('locales/pt-BR')), 'o pt-BR continua visível');
  const claude = read('CLAUDE.md');
  assert.match(claude, /Adicione chaves apenas em `locales\/pt-BR\/\*\.json`/);
  assert.match(claude, /npm run i18n:sync/);
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('locales/**/*.json'));
  assert.equal(pkg.scripts['i18n:sync'], 'node scripts/i18n-sync.mjs');
  const css = read('style.css');
  assert.match(css, /html:lang\(ko\) \{[^}]*word-break: keep-all/);
  assert.match(css, /:lang\(ja\), :lang\(ko\), :lang\(zh-CN\) \{ line-height: 1\.65; \}/);
  assert.match(read('index.html'), /<option value="auto" data-i18n="settings\.languageAuto">/);
  assert.ok(read('src/i18n.js').split('\n').length < 250, 'o motor ficou pequeno');
});

test('robô de tradução: a rodada para antes do corte do job, para uma remessa grande gravar em partes', () => {
  const flow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'i18n-sync.yml'), 'utf8');
  const prazo = Number(/I18N_MAX_MIN: (\d+)/.exec(flow)?.[1]);
  const corte = Number(/timeout-minutes: (\d+)/.exec(flow)?.[1]);
  assert.ok(prazo > 0 && prazo + 5 <= corte, `prazo ${prazo} min, corte ${corte} min`);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'i18n-sync.mjs'), 'utf8'), /Date\.now\(\) > PRAZO/);
});
