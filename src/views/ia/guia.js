/*
 * Ajustes → IA na nuvem → "Qual IA usar" (0.11.18, itens 32 e 33): grátis ou chave própria, comparados sem empurrar
 * ninguém para o pago, e os primeiros passos de cada provedor (escolher, abrir o site, colar a chave).
 *
 * Tudo num bloco recolhido só. As ações são as mesmas dos cartões (data-ia no src/view-ia.js); a chave colada vai
 * direto para o processo principal. render(s, ctx) é puro: ctx = { t, esc, aberto, escolhido, dica }.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NexoIaGuia = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LINHAS = ['price', 'amount', 'answers', 'data', 'features'];
  /** Os provedores do guia, na ordem em que valem a pena para quem está começando. */
  const PROVEDORES = [
    { id: 'openrouter', nome: 'OpenRouter' },
    { id: 'groq', nome: 'Groq' },
    { id: 'gemini', nome: 'Google AI Studio' },
    { id: 'mistral', nome: 'Mistral' },
    { id: 'nvidia', nome: 'NVIDIA NIM' },
    { id: 'cloudflare', nome: 'Cloudflare', conta: true },
    { id: 'zai', nome: 'Z.ai' },
    { id: 'openai', nome: 'OpenAI', pago: true },
    { id: 'anthropic', nome: 'Anthropic (Claude)', pago: true },
    { id: 'googlepago', nome: 'Google', pago: true }
  ];

  function comparacao({ t, esc }) {
    const linha = (l) => `<tr><th scope="row">${esc(t(`settings.ia.cmp.${l}`))}</th><td>${esc(t(`settings.ia.cmp.${l}.free`))}</td><td>${esc(t(`settings.ia.cmp.${l}.own`))}</td></tr>`;
    return `<div class="ia-raiox-wrap"><table class="ia-raiox ia-cmp"><thead><tr><td></td><th scope="col">${esc(t('settings.ia.cmp.free'))}</th><th scope="col">${esc(t('settings.ia.cmp.own'))}</th></tr></thead><tbody>${LINHAS.map((l) => linha(l)).join('')}</tbody></table></div>
      <p>${esc(t('settings.ia.cmp.verdict'))}</p>`;
  }

  /** Está ligado agora? (OpenRouter mora no estado; os grátis em providers; os pagos em paidKeys.) */
  function ligado(s, p) {
    if (p.id === 'openrouter') return Boolean(s.connected && !s.invalid);
    const lista = (p.pago ? s.paidKeys : s.providers) || [];
    return lista.some((x) => x.id === p.id && x.connected && !x.invalid);
  }

  function passos(s, p, ctx) {
    const { t, esc } = ctx;
    const nota = `<p class="muted">${esc(t(`settings.ia.guide.${p.id}`))}</p>`;
    if (ligado(s, p)) return `${nota}<p>${esc(t('settings.ia.guide.done', { name: p.nome }))}</p>`;
    if (p.id === 'openrouter') {
      return `${nota}<ol class="ia-steps"><li>${esc(t('settings.ia.guide.orOpen'))}<div class="btn-row"><button class="btn primary sm" type="button" data-ia="connect">${esc(t('settings.ia.conectarOpenrouter'))}</button></div></li><li>${esc(t('settings.ia.guide.orAllow'))}</li></ol>`;
    }
    const conta = p.conta ? `<label class="field"><span>${esc(t('settings.ia.cloudflareAccount'))}</span><input data-campo="conta" type="text" autocomplete="off" spellcheck="false" placeholder="0123abcd…" /></label>` : '';
    const tetoAtual = Number(s.byok?.capUsd) || 0;
    const limite = p.pago
      ? `<li>${esc(t('settings.ia.guide.cap'))}<div class="field key-row" data-ia-form><input data-campo="teto" type="number" min="0" max="1000" step="0.5" value="${tetoAtual}" aria-label="${esc(t('settings.ia.guide.capLabel'))}" /><button class="btn sm" type="button" data-ia="byok-cap">${esc(t('settings.ia.salvarTeto'))}</button></div></li>`
      : '';
    return `${nota}<ol class="ia-steps">
      <li>${esc(t(p.pago ? 'settings.ia.guide.openPaid' : 'settings.ia.guide.open', { name: p.nome }))}<div class="btn-row"><button class="btn sm" type="button" data-ia="prov-keys" data-prov="${p.id}">${esc(t('settings.ia.guide.openSite', { name: p.nome }))}</button></div></li>
      ${limite}<li>${esc(t('settings.ia.guide.paste', { hint: ctx.dica(p.id) }))}<div data-ia-form>${conta}<div class="field key-row"><input data-campo="chave" type="password" autocomplete="off" aria-label="${esc(t('settings.ia.guide.keyLabel', { name: p.nome }))}" /><button class="btn sm primary" type="button" data-ia="prov-key" data-prov="${p.id}">${esc(t('settings.ia.usarChave'))}</button></div></div></li></ol>`;
  }

  function render(s, ctx) {
    const { t, esc } = ctx;
    const atual = PROVEDORES.find((p) => p.id === ctx.escolhido) || PROVEDORES[0];
    const opcao = (p) => `<label class="ia-pick"><input type="radio" name="ia-guia" value="${p.id}"${p === atual ? ' checked' : ''} /><span>${esc(p.nome)}${ligado(s, p) ? ` <small>${esc(t('settings.ia.state.on'))}</small>` : ''}</span></label>`;
    const grupo = (pago) => `<fieldset class="ia-picks"><legend>${esc(t(pago ? 'settings.ia.guide.groupPaid' : 'settings.ia.guide.groupFree'))}</legend>${PROVEDORES.filter((p) => Boolean(p.pago) === pago).map((p) => opcao(p)).join('')}</fieldset>`;
    return `<details class="aj-more ia-guide" data-ia-open="guia"${ctx.aberto('guia') ? ' open' : ''}><summary>${esc(t('settings.ia.guide.title'))}</summary>
      ${comparacao(ctx)}<h4>${esc(t('settings.ia.guide.start'))}</h4>${grupo(false)}${grupo(true)}<div class="ia-guide-steps" aria-live="polite">${passos(s, atual, ctx)}</div></details>`;
  }

  return { render, PROVEDORES, LINHAS };
}));
