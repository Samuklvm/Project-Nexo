/*
 * Janela de Novidades (repaginada depois da 0.11.17): só monta o HTML. Quem abre, fecha e decide quando mostrar é o
 * src/view-novidades.js. Fica separado para o teste montar a janela no Node com qualquer nota, até as quebradas.
 *
 * Blindagem: normalizar() aceita qualquer coisa e devolve uma nota válida (ou null). Seção sem item some, tom
 * desconhecido vira "new", texto vira string. Se mesmo assim montar() falhar, reserva() mostra um cartão simples
 * com o link das notas no GitHub, para a janela nunca abrir vazia nem sumir.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NexoNovidadesJanela = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TONS = ['new', 'up', 'fix'];
  const RESERVA = {
    'novidades.version': 'Versão {version}', 'novidades.versions': 'Versões',
    'novidades.tone.new': 'Novo', 'novidades.tone.up': 'Melhor', 'novidades.tone.fix': 'Corrigido',
    'novidades.count.new': '{count} novidades', 'novidades.count.up': '{count} melhorias', 'novidades.count.fix': '{count} correções',
    'novidades.older': 'Anterior', 'novidades.newer': 'Mais nova', 'novidades.position': '{index} de {total}',
    'novidades.close': 'Fechar', 'novidades.ok': 'Bora!', 'novidades.fallbackTitle': 'Novidades da versão {version}',
    'novidades.fallbackText': 'As notas desta versão não abriram direito aqui. Elas estão completas no GitHub.',
    'novidades.fallbackLink': 'Ver as notas no GitHub'
  };

  const texto = (valor, max = 400) => (typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim().slice(0, max) : '');
  const escapar = (valor) => String(valor).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  /** Um emoji (ou símbolo curto) por vez: nada de HTML vindo das notas. */
  const emoji = (valor, reserva) => escapar(texto(valor, 16) || reserva);

  /** Tradutor com reserva em português (a janela abre mesmo se o i18n ainda não carregou). */
  function tradutor(i18n) {
    const t = (chave, vars) => {
      const reserva = RESERVA[chave] || chave;
      // t(chave, reserva) ou t(chave, variáveis, reserva): passar null como variáveis viraria a reserva (e a tela mostrava "null").
      try { const dito = i18n?.t ? (vars ? i18n.t(chave, vars, reserva) : i18n.t(chave, reserva)) : null; return typeof dito === 'string' && dito && dito !== chave ? preencher(dito, vars) : preencher(reserva, vars); } catch { return preencher(reserva, vars); }
    };
    const tp = (chave, count) => {
      try { const dito = i18n?.tp ? i18n.tp(chave, count, null, RESERVA[chave]) : null; if (typeof dito === 'string' && dito && !dito.startsWith(chave)) return preencher(dito, { count }); } catch { /* reserva abaixo */ }
      return preencher(RESERVA[chave] || chave, { count });
    };
    return { t, tp };
  }
  const preencher = (frase, vars) => (vars ? String(frase).replace(/\{(\w+)\}/g, (all, nome) => (Object.hasOwn(vars, nome) ? String(vars[nome]) : all)) : frase);

  /** Nota de qualquer formato -> nota válida, ou null se nem versão tiver. */
  function normalizar(entrada) {
    if (!entrada || typeof entrada !== 'object') return null;
    const version = texto(entrada.version, 24);
    if (!version) return null;
    const secoes = (Array.isArray(entrada.sections) ? entrada.sections : []).map((parte) => {
      if (!parte || typeof parte !== 'object') return null;
      const items = (Array.isArray(parte.items) ? parte.items : [])
        .filter((it) => it && typeof it === 'object')
        .map((it) => ({ emoji: texto(it.emoji, 16), title: texto(it.title, 160), text: texto(it.text, 600) }))
        .filter((it) => it.title || it.text);
      return items.length ? { emoji: texto(parte.emoji, 16), title: texto(parte.title, 120), tone: TONS.includes(parte.tone) ? parte.tone : 'new', items } : null;
    }).filter(Boolean);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(texto(entrada.date, 10)) ? texto(entrada.date, 10) : '';
    return { version, date, emoji: texto(entrada.emoji, 16), title: texto(entrada.title, 160) || version, tagline: texto(entrada.tagline, 400), sections: secoes };
  }

  /** Quantos itens de cada tom a versão tem (o resumo do topo). */
  function resumo(nota) {
    const conta = { new: 0, up: 0, fix: 0 };
    for (const parte of nota?.sections || []) conta[parte.tone] += parte.items.length;
    return conta;
  }

  function data(iso, locale) {
    if (!iso) return '';
    try { return new Date(`${iso}T12:00:00`).toLocaleDateString(locale || 'pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return iso; }
  }

  /** Trilho lateral com as versões (só aparece em janela larga; nas estreitas, as setas do rodapé). */
  function trilho(lista, indice, t, locale) {
    const botoes = lista.map((nota, i) => `<li><button type="button" data-nv-ir="${i}"${i === indice ? ' aria-current="true"' : ''}><span class="nv-rail-ver">${escapar(nota.version)}</span><small>${escapar(data(nota.date, locale))}</small></button></li>`).join('');
    return `<nav class="nv-rail" aria-label="${escapar(t('novidades.versions'))}"><ol>${botoes}</ol></nav>`;
  }

  /** Monta a janela inteira de uma versão. `lista` já normalizada. Pode lançar erro: quem chama cai na reserva(). */
  function montar(lista, indice, { i18n = null } = {}) {
    const { t, tp } = tradutor(i18n);
    const nota = lista[indice];
    if (!nota) throw new Error(`Novidades: versão ${indice} não existe`);
    const locale = i18n?.locale;
    const conta = resumo(nota);
    const quando = data(nota.date, locale);
    const chips = TONS.filter((tom) => conta[tom]).map((tom) => `<li data-tone="${tom}">${escapar(tp(`novidades.count.${tom}`, conta[tom]))}</li>`).join('');
    const item = (it, i) => `<li data-css="--i:${Math.min(i, 12)}"><span class="nv-item-emoji" aria-hidden="true">${emoji(it.emoji, '•')}</span><div>${it.title ? `<strong>${escapar(it.title)}</strong>` : ''}${it.text ? `<p>${escapar(it.text)}</p>` : ''}</div></li>`;
    const secao = (parte) => `<section class="nv-section" data-tone="${parte.tone}">
          <h3><span aria-hidden="true">${emoji(parte.emoji, '')}</span><span class="nv-section-title">${escapar(parte.title)}</span><em>${escapar(t(`novidades.tone.${parte.tone}`))}</em></h3>
          <ul>${parte.items.map(item).join('')}</ul>
        </section>`;
    return `${lista.length > 1 ? trilho(lista, indice, t, locale) : ''}
      <div class="nv-main">
        <header class="nv-head">
          <div class="nv-mark" aria-hidden="true">${emoji(nota.emoji, '✨')}</div>
          <div class="nv-titles">
            <p class="nv-meta"><span class="nv-chip">${escapar(t('novidades.version', { version: nota.version }))}</span>${quando ? `<time datetime="${escapar(nota.date)}">${escapar(quando)}</time>` : ''}</p>
            <h2 id="nv-title">${escapar(nota.title)}</h2>
            ${nota.tagline ? `<p class="nv-tagline">${escapar(nota.tagline)}</p>` : ''}
            ${chips ? `<ul class="nv-sum">${chips}</ul>` : ''}
          </div>
          <button class="nv-close" type="button" data-nv="close" aria-label="${escapar(t('novidades.close'))}">×</button>
        </header>
        <div class="nv-body">${nota.sections.map(secao).join('') || `<p class="nv-empty">${escapar(t('novidades.fallbackText'))}</p>`}</div>
        <footer class="nv-foot">
          <div class="nv-nav">
            <button type="button" class="btn sm ghost" data-nv="older"${indice >= lista.length - 1 ? ' disabled' : ''}>‹ ${escapar(t('novidades.older'))}</button>
            <span class="nv-pos">${escapar(t('novidades.position', { index: indice + 1, total: lista.length }))}</span>
            <button type="button" class="btn sm ghost" data-nv="newer"${indice <= 0 ? ' disabled' : ''}>${escapar(t('novidades.newer'))} ›</button>
          </div>
          <button type="button" class="btn primary" data-nv="close">${escapar(t('novidades.ok'))}</button>
        </footer>
      </div>`;
  }

  /** Cartão simples para quando a nota não monta: título, uma frase, link do GitHub e o botão de fechar. */
  function reserva(version, { i18n = null } = {}) {
    const { t } = tradutor(i18n);
    return `<div class="nv-main nv-reserva">
        <header class="nv-head">
          <div class="nv-mark" aria-hidden="true">✨</div>
          <div class="nv-titles"><h2 id="nv-title">${escapar(t('novidades.fallbackTitle', { version: texto(version, 24) || '?' }))}</h2><p class="nv-tagline">${escapar(t('novidades.fallbackText'))}</p></div>
          <button class="nv-close" type="button" data-nv="close" aria-label="${escapar(t('novidades.close'))}">×</button>
        </header>
        <footer class="nv-foot">
          <button type="button" class="btn sm ghost" data-nv="github">${escapar(t('novidades.fallbackLink'))}</button>
          <button type="button" class="btn primary" data-nv="close">${escapar(t('novidades.ok'))}</button>
        </footer>
      </div>`;
  }

  return { TONS, RESERVA, normalizar, resumo, montar, reserva, escapar };
});
