/* global document, window, localStorage, showToast */
/*
 * Aviso de tradução incompleta (0.11.18). O pt-BR é a fonte; quando faltam chaves no idioma escolhido, a tela usa o
 * inglês ou o português no lugar, e a pessoa merece saber por quê. A conta sai das próprias tabelas carregadas: quando
 * a tradução termina, o aviso some sozinho, sem número guardado para envelhecer.
 * Fica em Ajustes, debaixo do idioma, e aparece uma vez na tela por idioma (volta só se a pessoa trocar para outro).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.NexoI18nParcial = api;
    api.ligar(document, root.NexoI18n);
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VISTO = 'nexo.ui.languagePartial';

  /** → a parte já traduzida (0 a 0,99), ou null quando não falta nada (ou o idioma é a própria fonte). */
  function traduzido(i18n, idioma = i18n.locale) {
    if (idioma === i18n.DEFAULT) return null;
    const [fonte, destino] = [i18n.MESSAGES[i18n.DEFAULT], i18n.MESSAGES[idioma]];
    if (!fonte || !destino) return null;
    const chaves = Object.keys(fonte);
    const prontas = chaves.filter((chave) => destino[chave]).length;
    // Para baixo: com uma chave faltando, nunca diz 100%.
    return prontas < chaves.length ? Math.floor((prontas / chaves.length) * 100) / 100 : null;
  }
  const frase = (i18n, parte) => i18n.t('settings.languagePartial', { percent: i18n.fmtPercent(parte) });

  function jaAvisou(idioma) {
    try {
      if (localStorage.getItem(VISTO) === idioma) return true;
      localStorage.setItem(VISTO, idioma);
    } catch { /* sem armazenamento: avisa de novo na próxima abertura */ }
    return false;
  }

  function mostrar(doc, i18n) {
    const linha = doc.getElementById('ui-language-partial');
    const parte = traduzido(i18n);
    if (linha) {
      linha.hidden = parte === null;
      linha.textContent = parte === null ? '' : frase(i18n, parte);
    }
    if (parte !== null && typeof showToast === 'function' && !jaAvisou(i18n.locale)) showToast(frase(i18n, parte));
  }

  /** O evento sai quando o idioma, o inglês e o português já estão carregados (na abertura e a cada troca). */
  function ligar(doc, i18n) {
    if (i18n) doc.addEventListener('nexo:locale-changed', () => mostrar(doc, i18n));
  }
  return { traduzido, mostrar, ligar };
});
