'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Voz = require('../scripts/voice-lint.cjs');
const Sync = require('../scripts/i18n-sync-core.cjs');
const I18n = require('../src/i18n.js');

test('voz: os 10 idiomas estão limpos de frase feita e de texto que fala como IA', () => {
  assert.deepEqual(Voz.conferir(path.join(__dirname, '..', 'locales')), []);
});

test('voz: há regras dos dois tipos para cada idioma do app, e elas pegam', () => {
  assert.deepEqual(Object.keys(Voz.REGRAS).toSorted(), [...I18n.LANGUAGES].toSorted());
  const RUINS = {
    'pt-BR': ['Desbloqueie todo o potencial do seu PC', 'Como um modelo de linguagem, não sei'], en: ['Unlock the full potential of your PC', 'As an AI, I cannot say'],
    es: ['Desbloquea todo el potencial de tu PC', 'Espero que esto te ayude'], fr: ['Une technologie révolutionnaire', "En tant qu'IA, je ne sais pas"],
    de: ['Ein nahtloses Erlebnis', 'Als KI, kann ich das nicht'], it: ['Tecnologia all\'avanguardia', 'Ottima domanda!'], ja: ['最先端の技術', '言語モデルとして回答します'],
    ko: ['최첨단 기술', '언어 모델로서 답합니다'], 'zh-CN': ['释放电脑的全部潜力', '作为一个AI，我不知道'], ru: ['Революционная технология', 'Надеюсь, это поможет']
  };
  for (const [lang, [cliche, meta]] of Object.entries(RUINS)) {
    assert.ok(Voz.acusar(lang, cliche).some((x) => x.tipo === 'cliche'), `${lang}: ${cliche}`);
    assert.ok(Voz.acusar(lang, meta).some((x) => x.tipo === 'meta'), `${lang}: ${meta}`);
  }
  assert.deepEqual(Voz.acusar('pt-BR', 'A memória está cheia.'), []);
});

test('voz: o robô recusa a tradução que caiu na lista e pede de novo a que já estava guardada', () => {
  const items = [{ ns: 'common', key: 'a.um', text: 'Deixa o PC rápido' }];
  assert.deepEqual(Sync.accept(items, '{"a.um":"Supercharge your PC"}', 'en').falhas, ['a.um']);
  assert.deepEqual(Sync.accept(items, '{"a.um":"Makes your PC fast"}', 'en').ok, { 'a.um': 'Makes your PC fast' });
  const state = { source: { common: { 'a.um': 'Deixa o PC rápido' } }, targets: { en: { common: { 'a.um': 'Supercharge your PC' } } }, hashes: { 'a.um': Sync.hashOf('Deixa o PC rápido') }, glossary: { protected: [], terms: {} } };
  assert.equal(Sync.plan(state).en.traduzir.length, 1);
});
