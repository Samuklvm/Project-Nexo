/*
 * Processo principal · idioma (0.11.17, fatia 17.2): a tela pede os textos de um idioma (i18n:load) e avisa a troca
 * (i18n:set-locale). A escolha fica em nexo-settings.json (uiLanguage), a bandeja é refeita na hora e o Cortex/IA
 * passam a responder no idioma da interface. Sem escolha salva: o idioma do instalador; sem ele, o do sistema.
 */
const { app } = require('electron');
const path = require('path');
const { createMainI18n, resolveLocale, LANGUAGES } = require('../i18n-main.cjs');
const Narrate = require('../../src/cortex/narrate.js');
const Textos = require('../../src/i18n.js'); // o mesmo motor da tela: os módulos sem `nx` (Raio-X, otimizador) leem daqui
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const { registerIpcHandler } = nx;
  const i18n = createMainI18n({ dir: path.join(__dirname, '..', '..', 'locales') });
  /** Texto do processo principal (bandeja, notificações, diálogos) no idioma ativo. */
  const tr = (key, vars, fallback) => i18n.t(key, vars, fallback);

  /** Na abertura, depois de ler os ajustes: escolha salva, senão a do instalador, senão a do sistema. */
  function iniciarIdioma() {
    const saved = nx.settings?.uiLanguage;
    const code = LANGUAGES.includes(saved) ? saved : resolveLocale(nx.installUiLanguage || app.getLocale?.() || 'pt-BR');
    i18n.setLocale(code);
    Textos.setLanguage(code);
    return code;
  }
  registerIpcHandler('i18n:load', async (_event, code) => i18n.bundle(String(code || '').slice(0, 10)));
  registerIpcHandler('i18n:set-locale', async (_event, code) => {
    const value = String(code || '').slice(0, 10);
    if (!LANGUAGES.includes(value)) throw new Error(t('idioma.idiomaNaoSuportado'));
    const changed = i18n.setLocale(value);
    Textos.setLanguage(value);
    if (nx.settings && nx.settings.uiLanguage !== value) await nx.applySettings({ uiLanguage: value });
    else if (changed) nx.applyTray?.();
    return { ok: true, locale: i18n.locale };
  });
  /**
   * Os pensamentos do Cortex ficam guardados em português; fora dele, a frase é recontada no idioma da tela a partir
   * do passo neutro (o mesmo que o narrador usou). Passo que o narrador não conhece mantém o texto guardado.
   */
  const recontar = (text, step) => (i18n.locale === 'pt-BR' || !step || !Narrate.kinds.includes(step.type) ? text
    : Narrate.say(step, { t: (key, vars, pt) => i18n.t(key, vars, pt, 'cortex'), locale: i18n.locale }));
  const narrarLista = (items) => (Array.isArray(items) ? items.map((it) => (it && it.pensamentoStep ? { ...it, pensamento: recontar(it.pensamento, it.pensamentoStep) } : it)) : items);
  const narrarDetalhe = (d) => (d && Array.isArray(d.pensamentos) ? { ...d, pensamentos: d.pensamentos.map((p) => ({ ...p, text: recontar(p.text, p.step) })) } : d);
  /** O mesmo para a Caixa de Vidro: o evento chega com o passo e entra na linha do tempo já no idioma da tela. */
  const narrarEvento = (e) => (e && e.passo ? { ...e, texto: recontar(e.texto, e.passo) } : e);
  Object.assign(nx, { i18nMain: i18n, iniciarIdioma, narrarDetalhe, narrarEvento, narrarLista, tr });
};
