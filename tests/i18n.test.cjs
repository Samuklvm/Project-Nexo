const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const i18n = require('../src/i18n.js');
const { parcial, esperadas } = require('./helpers/traducao-parcial.cjs');

test('all supported locales define the same shell and navigation messages', () => {
  for (const locale of i18n.LANGUAGES) {
    assert.deepEqual(Object.keys(i18n.MESSAGES[locale]).sort(), esperadas(i18n.MESSAGES[i18n.DEFAULT], i18n.MESSAGES[locale]).sort(), locale);
    for (const key of ['app.nav', 'app.search', 'app.searchCommands', 'app.installUpdate', 'window.controls', 'window.minimize', 'window.maximize', 'window.close']) {
      assert.ok(i18n.MESSAGES[locale][key].trim(), `${locale}: ${key} is empty`);
    }
  }
});

test('every translated attribute used by the app exists in every supported locale', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const keys = [...html.matchAll(/\bdata-i18n(?:-(?:placeholder|aria-label|title))?="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(keys.length > 0);
  for (const locale of i18n.LANGUAGES) {
    for (const key of keys) {
      assert.ok(i18n.MESSAGES[i18n.DEFAULT][key]?.trim(), `pt-BR: ${key}`);
      if (!parcial() || Object.hasOwn(i18n.MESSAGES[locale], key)) assert.ok(i18n.MESSAGES[locale][key]?.trim(), `${locale}: ${key}`);
    }
  }
});

test('the app and installer expose the same ten interface languages', () => {
  const installerHtml = fs.readFileSync(path.join(__dirname, '..', 'installer-launcher', 'index.html'), 'utf8');
  const options = [...installerHtml.matchAll(/<option value="([^"]+)">/g)].map((match) => match[1]);
  assert.deepEqual(options.sort(), [...i18n.LANGUAGES].sort());
});

test('language changes update translated title attributes', () => {
  i18n.setLanguage('ja');
  const titleElement = {
    dataset: { i18nTitle: 'window.close' },
    title: 'Fechar',
    getAttribute(name) { return name === 'title' ? this.title : null; },
    setAttribute(name, value) { if (name === 'title') this.title = value; }
  };
  const target = { querySelectorAll(selector) { return selector === '[data-i18n-title]' ? [titleElement] : []; } };

  i18n.apply(target);

  assert.equal(titleElement.title, '閉じる');
  i18n.setLanguage(i18n.DEFAULT);
});

test('screen translations preserve dynamic placeholders in every locale', () => {
  const keys = [
    'home.factorCpu', 'home.factorMemory', 'home.factorDisk', 'home.factorDiskForecast_other',
    'home.factorTemp', 'home.factorThrottle_other', 'home.factorSlow_other', 'home.factorUptime_other',
    'home.heaviest', 'home.averagePeak', 'home.since', 'home.insightConfidence', 'home.insightVotes',
    'features.more', 'features.pinAria', 'features.unpinAria',
    'insight.cpu.summary.lead', 'insight.cpu.evidence.now', 'insight.cpu.evidence.expected', 'insight.cpu.evidence.lead',
    'insight.memory.evidence.usage', 'insight.memory.evidence.lead', 'insight.disk.evidence.usage', 'insight.disk.evidence.forecast_other', 'insight.disk.evidence.cleanup',
    'insight.throttle.evidence.count_other', 'insight.throttle.evidence.clock', 'insight.culprit.title', 'insight.culprit.evidence',
    'insight.habit.title', 'insight.habit.evidence', 'insight.uptime.evidence', 'insight.power.summary', 'insight.power.evidence',
    'insight.session.evidence.count',
    'analysis.learningStatus', 'analysis.memoryDays', 'analysis.memoryDaysPlural', 'analysis.coverageHigh'
  ];
  const placeholders = (message) => [...message.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort();

  for (const key of keys) {
    const expected = placeholders(i18n.MESSAGES[i18n.DEFAULT][key]);
    assert.ok(expected.length > 0, `${key} should contain dynamic values`);
    for (const locale of i18n.LANGUAGES) {
      if (parcial() && !Object.hasOwn(i18n.MESSAGES[locale], key)) continue;
      assert.deepEqual(placeholders(i18n.MESSAGES[locale][key]), expected, `${locale}: ${key}`);
    }
  }
});

test('Jogos: loja, origem da capa, horas e porcentagem saem da tradução, e nome que o Nexo não conhece passa direto', () => {
  const window = { NexoI18n: i18n };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'library', 'textos.js'), 'utf8'), { window });
  const { storeName, coverName, hours, percent } = window.NexoLibraryText;
  assert.equal(storeName({ source: 'manual', sourceLabel: 'x' }), i18n.t('library.lojaManual'));
  assert.equal(storeName({ source: 'steam', sourceLabel: 'Steam' }), 'Steam');
  assert.equal(coverName({}), i18n.t('library.capaGerada'));
  assert.equal(coverName({ coverSource: 'outra' }), 'outra');
  // Cada origem de capa que o processo principal escreve tem tradução.
  const electron = ['games.cjs', 'covers.cjs'].map((file) => fs.readFileSync(path.join(__dirname, '..', 'electron', file), 'utf8')).join('\n');
  const origens = new Set([...electron.matchAll(/'((?:capa|arte) oficial[^']*|sua imagem)'/g)].map((match) => match[1]));
  assert.ok(origens.size >= 7);
  const textos = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'library', 'textos.js'), 'utf8');
  for (const origem of origens) assert.ok(textos.includes(`'${origem}': 'library.`), `sem tradução: ${origem}`);
  assert.equal(hours(null), null);
  assert.equal(hours(45), i18n.t('library.minutos', { n: 45 }));
  assert.equal(hours(90), i18n.t('library.horas', { n: i18n.fmtNumber(1.5) }));
  assert.equal(percent(4.2), i18n.fmtNumber(0.042, { style: 'percent', maximumFractionDigits: 1 }));
});
