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
    'novidades.fallbackLink': 'Ver as notas no GitHub', 'novidades.festa': 'Fazer chover emojis',
    'novidades.fim': 'Por enquanto é isso. A próxima já está no forno!'
  };

  const texto = (valor, max = 400) => (typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim().slice(0, max) : '');
  const escapar = (valor) => String(valor).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const DO_TOM = { new: '✨', up: '⚡', fix: '🛠️' };
  /** Só emoji de verdade passa (nada de letra ou marcação); sem ele, o do tom. */
  const emojiDe = (valor, reserva) => { const e = texto(valor, 16); return /\p{Extended_Pictographic}/u.test(e) && !/[\p{L}<>&"']/u.test(e) ? e : reserva; };
  /** O emoji da nota. Num sistema sem fonte de emoji, novidades.css troca pelo desenho do tom (.nv-sem-emoji). */
  const icone = (emoji, tom, classe = '') => `<span class="nv-emo${classe}" data-tone="${tom}" aria-hidden="true">${emoji}</span>`;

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
        .map((it) => ({ emoji: emojiDe(it.emoji, ''), title: texto(it.title, 160), text: texto(it.text, 600) }))
        .filter((it) => it.title || it.text);
      const tone = TONS.includes(parte.tone) ? parte.tone : 'new';
      const emoji = emojiDe(parte.emoji, DO_TOM[tone]);
      return items.length ? { emoji, title: texto(parte.title, 120), tone, items: items.map((it) => ({ ...it, emoji: it.emoji || emoji })) } : null;
    }).filter(Boolean);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(texto(entrada.date, 10)) ? texto(entrada.date, 10) : '';
    return { version, date, emoji: emojiDe(entrada.emoji, DO_TOM.new), title: texto(entrada.title, 160) || version, tagline: texto(entrada.tagline, 400), sections: secoes };
  }

  /** Quantos itens de cada tom a versão tem (o resumo do topo). */
  function resumo(nota) {
    const conta = { new: 0, up: 0, fix: 0 };
    for (const parte of nota?.sections || []) conta[parte.tone] += parte.items.length;
    return conta;
  }

  function formatar(iso, locale, partes) {
    try { return new Date(`${iso}T12:00:00`).toLocaleDateString(locale || 'pt-BR', partes); } catch { return iso; }
  }
  const data = (iso, locale) => (iso ? formatar(iso, locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '');

  /** "hoje", "ontem", "há 3 dias": só no primeiro mês; depois a data já basta. */
  function faz(iso, locale, agora) {
    if (!iso) return '';
    const dias = Math.round((new Date(new Date(agora).setHours(12, 0, 0, 0)) - new Date(`${iso}T12:00:00`)) / 86400000);
    if (dias < 0 || dias > 30) return '';
    try { return new Intl.RelativeTimeFormat(locale || 'pt-BR', { numeric: 'auto' }).format(-dias, 'day'); } catch { return ''; }
  }
  /** Os emojis dos assuntos da versão, sem repetir: a chuva da abertura. */
  function emojisDe(nota) {
    const dosItens = nota.sections.flatMap((parte) => parte.items.map((it) => it.emoji));
    return [...new Set(dosItens)].filter((e) => e !== nota.emoji && !Object.values(DO_TOM).includes(e));
  }

  /** Trilho lateral com as versões, agrupadas por mês (só aparece em janela larga; nas estreitas, as setas do rodapé). */
  function trilho(lista, indice, t, locale) {
    let mesAtual = '';
    const linhas = lista.map((nota, i) => {
      const mes = nota.date ? formatar(nota.date, locale, { month: 'long', year: 'numeric' }) : '';
      const titulo = mes && mes !== mesAtual ? `<li class="nv-mes">${escapar(mes[0].toLocaleUpperCase(locale || 'pt-BR') + mes.slice(1))}</li>` : '';
      mesAtual = mes || mesAtual;
      const dia = nota.date ? `<time datetime="${nota.date}">${escapar(formatar(nota.date, locale, { day: 'numeric', month: 'short' }).replace(/\.$/, ''))}</time>` : '';
      return `${titulo}<li><button type="button" data-nv-ir="${i}"${i === indice ? ' aria-current="true"' : ''}>${icone(nota.emoji, 'new')}<span class="nv-rail-ver">${escapar(nota.version)}</span>${dia}</button></li>`;
    }).join('');
    return `<nav class="nv-rail" aria-label="${escapar(t('novidades.versions'))}"><ol>${linhas}</ol></nav>`;
  }

  /** Monta a janela inteira de uma versão. `lista` já normalizada. Pode lançar erro: quem chama cai na reserva(). */
  function montar(lista, indice, { i18n = null, agora = Date.now() } = {}) {
    const { t, tp } = tradutor(i18n);
    const nota = lista[indice];
    if (!nota) throw new Error(`Novidades: versão ${indice} não existe`);
    const locale = i18n?.locale;
    const conta = resumo(nota);
    const quando = data(nota.date, locale);
    const ha = faz(nota.date, locale, agora);
    const chips = TONS.filter((tom) => conta[tom]).map((tom) => `<li data-tone="${tom}">${escapar(tp(`novidades.count.${tom}`, conta[tom]))}</li>`).join('');
    const item = (tom) => (it, i) => `<li data-css="--i:${Math.min(i, 12)}">${icone(it.emoji, tom)}<div>${it.title ? `<strong>${escapar(it.title)}</strong>` : ''}${it.text ? `<p>${escapar(it.text)}</p>` : ''}</div></li>`;
    const secao = (parte) => `<section class="nv-section" data-tone="${parte.tone}">
          <h3>${icone(parte.emoji, parte.tone)}<span class="nv-section-title">${escapar(parte.title)}</span><em>${escapar(t(`novidades.tone.${parte.tone}`))}</em></h3>
          <ul>${parte.items.map(item(parte.tone)).join('')}</ul>
        </section>`;
    return `${lista.length > 1 ? trilho(lista, indice, t, locale) : ''}
      <div class="nv-main">
        <header class="nv-head">
          <button class="nv-mark" type="button" data-nv="festa" aria-label="${escapar(t('novidades.festa'))}">${icone(nota.emoji, 'new')}</button>
          <div class="nv-titles">
            <p class="nv-meta"><span class="nv-chip">${escapar(t('novidades.version', { version: nota.version }))}</span>${quando ? `<time datetime="${escapar(nota.date)}">${escapar(quando)}</time>${ha ? `<span class="nv-ha">${escapar(ha)}</span>` : ''}` : ''}</p>
            <h2 id="nv-title">${escapar(nota.title)}</h2>
            ${nota.tagline ? `<p class="nv-tagline">${escapar(nota.tagline)}</p>` : ''}
            ${chips ? `<ul class="nv-sum">${chips}</ul>` : ''}
          </div>
          <button class="nv-close" type="button" data-nv="close" aria-label="${escapar(t('novidades.close'))}">×</button>
        </header>
        <div class="nv-body">${nota.sections.length ? `${nota.sections.map(secao).join('')}${indice ? '' : `<p class="nv-fim">${escapar(t('novidades.fim'))}</p>`}` : `<p class="nv-empty">${escapar(t('novidades.fallbackText'))}</p>`}</div>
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
          <div class="nv-mark" aria-hidden="true">${icone(DO_TOM.new, 'new')}</div>
          <div class="nv-titles"><h2 id="nv-title">${escapar(t('novidades.fallbackTitle', { version: texto(version, 24) || '?' }))}</h2><p class="nv-tagline">${escapar(t('novidades.fallbackText'))}</p></div>
          <button class="nv-close" type="button" data-nv="close" aria-label="${escapar(t('novidades.close'))}">×</button>
        </header>
        <footer class="nv-foot">
          <button type="button" class="btn sm ghost" data-nv="github">${escapar(t('novidades.fallbackLink'))}</button>
          <button type="button" class="btn primary" data-nv="close">${escapar(t('novidades.ok'))}</button>
        </footer>
      </div>`;
  }

  return { TONS, RESERVA, normalizar, resumo, emojisDe, faz, montar, reserva, escapar };
});
