/*
 * Cortex · onboarding das IAs grátis (0.11.17, item 21). O Cortex pensa melhor (e nunca fica mudo) com pelo menos
 * DUAS IAs grátis: o OpenRouter, que traz dezenas de modelos, e uma reserva rápida de outra empresa (Groq ou NVIDIA
 * NIM) para quando a fila do OpenRouter lota. O cartão aparece em cima da Conversa enquanto faltar alguma, em 2
 * cliques: 1) Conectar o OpenRouter (entra pelo navegador, sem copiar chave); 2) Pegar a chave grátis da reserva (o
 * site abre; colar a chave liga). "Agora não" esconde por 7 dias.
 *
 * plan(state) é puro (o ia.state() do processo principal): { ligadas, falta: ['openrouter'|'reserva'], pronto }.
 * Nenhuma chave passa por aqui além da colada pela pessoa, que vai direto para o cofre do processo principal.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NexoIaOnboarding = api; api.mount(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const t = (key, vars) => (typeof window !== 'undefined' ? window : globalThis).NexoI18n?.t(key, vars) ?? key;

  const MIN_FREE = 2;
  const SNOOZE_MS = 7 * 86400000;
  const SNOOZE_KEY = 'nexo.iaOnboarding.adiado';
  const BACKUPS = [
    { id: 'groq', name: 'Groq', url: 'https://console.groq.com/keys', key: /^gsk_[A-Za-z0-9]{20,200}$/, hint: 'gsk_' },
    { id: 'nvidia', name: 'NVIDIA NIM', url: 'https://build.nvidia.com/settings/api-keys', key: /^nvapi-[A-Za-z0-9_-]{20,200}$/, hint: 'nvapi-' }
  ];

  /** Quantas IAs grátis estão ligadas e o que falta para o mínimo recomendado. */
  function plan(state) {
    const s = state || {};
    const providers = Array.isArray(s.providers) ? s.providers : [];
    const free = providers.filter((p) => p && p.connected && !p.invalid).map((p) => p.id);
    const ligadas = (s.connected && !s.invalid ? 1 : 0) + free.length;
    const falta = [];
    if (!s.connected || s.invalid) falta.push('openrouter');
    if (!free.some((id) => BACKUPS.some((b) => b.id === id)) && ligadas < MIN_FREE + (s.connected ? 0 : 1)) falta.push('reserva');
    return { ligadas, falta, pronto: ligadas >= MIN_FREE && !falta.includes('openrouter') };
  }

  /** Qual reserva combina com a chave colada (pelo começo dela). */
  const backupFor = (key) => BACKUPS.find((b) => b.key.test(String(key || '').trim())) || null;

  function mount() {
    if (typeof document === 'undefined') return;
    const box = document.getElementById('cv-onboarding');
    const bridge = window.nexoDesktop;
    if (!box || !bridge || typeof bridge.iaGet !== 'function') return;
    const tr = (key, vars, fallback) => window.NexoI18n?.t(`cortex.onboarding.${key}`, vars, fallback) || fallback;
    const te = (key, vars, fallback) => escapeHtml(tr(key, vars, fallback)); // texto no HTML: sempre escapado
    let state = null;
    let opened = null; // a reserva cujo site já abriu (o campo de colar aparece)
    let busy = false;

    const snoozed = () => { try { return Date.now() - Number(localStorage.getItem(SNOOZE_KEY) || 0) < SNOOZE_MS; } catch { return false; } };
    function render() {
      const p = plan(state);
      const alone = p.ligadas === 0; // sem nenhuma IA, estes passos são a própria tela da Conversa: nada de esconder
      box.hidden = !state || p.pronto || (!alone && snoozed());
      if (box.hidden) { box.innerHTML = ''; return; }
      // Sem IA, os passos são a tela inteira; com uma ligada, viram uma linha no pé da lista de conversas.
      const home = document.querySelector(alone ? '.cv-start' : '.cv-side');
      if (home && box.parentElement !== home) home.append(box);
      const step = (n, done, title, body) => `<li class="cv-ob-step${done ? ' is-done' : ''}"><span class="cv-ob-n" aria-hidden="true">${done ? '✓' : n}</span><div><b>${title}</b>${done ? '' : body}</div></li>`;
      const orDone = !p.falta.includes('openrouter');
      const backupDone = !p.falta.includes('reserva');
      const backupBody = opened
        ? `<form class="cv-ob-paste" data-ob-form><input type="password" autocomplete="off" spellcheck="false" placeholder="${te('colar', { hint: opened.hint }, t('cortex.onb.coleAquiChaveComeca', { hint: opened.hint }))}" aria-label="${te('colarRotulo', null, 'Chave da IA reserva')}" /><button class="btn sm primary" type="submit"${busy ? ' disabled' : ''}>${te('ligar', null, 'Ligar')}</button></form>`
        : `<p>${te('reservaPorque', null, t('cortex.onb.outraEmpresaOutraFila'))}</p><div class="cv-ob-btns">${BACKUPS.map((b, i) => `<button class="btn sm" type="button" data-ob-backup="${b.id}">${te('pegarChave', { name: b.name }, t('cortex.onb.pegarChaveGratis', { name: b.name }))}</button>`).join('')}</div>`;
      const title = te('titulo', null, t('cortex.onb.conecte2IasGratis'));
      const why = te('porque', { n: p.ligadas }, 'Com duas, o Cortex continua pensando quando uma lota. Grátis, sem cartão. Ligadas agora: {n}.');
      const [open, close] = alone
        ? [`<section class="cv-ob" aria-label="${title}"><header><h3>${title}</h3><p>${why}</p></header>`, `<p class="cv-ob-foot"><button class="cv-link" type="button" data-cv="conectar">${te('outras', null, 'Usar outra IA ou uma chave minha')}</button></p></section>`]
        : [`<details class="cv-ob"${opened ? ' open' : ''}><summary>${te('curto', null, t('cortex.onb.ligarIaReserva'))}</summary><p>${why}</p>`, `<p class="cv-ob-foot"><button class="cv-link" type="button" data-ob="adiar">${te('agoraNao', null, t('cortex.onb.agoraNao'))}</button></p></details>`];
      box.innerHTML = `${open}
        <ol>${step(1, orDone, tr('passo1', null, t('cortex.onb.openrouterDezenasModelosGratis')), `<p>${te('passo1Como', null, t('cortex.onb.entraPeloNavegadorNenhuma'))}</p><div class="cv-ob-btns"><button class="btn sm primary" type="button" data-ob="openrouter"${busy ? ' disabled' : ''}>${te('conectarOr', null, 'Conectar o OpenRouter')}</button></div>`)}
        ${step(2, backupDone, tr('passo2', null, t('cortex.onb.reservaRapidaGroqOu')), backupBody)}</ol>
        ${close}`;
    }
    async function refresh() { try { state = await bridge.iaGet(); } catch { state = null; } render(); }
    async function run(fn) {
      if (busy) return;
      busy = true; render();
      try { const next = await fn(); if (next && typeof next === 'object' && 'providers' in next) state = next; else await refresh(); }
      catch (error) { window.showToast?.(String(error?.message || error).replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '')); }
      finally { busy = false; render(); }
    }
    box.addEventListener('click', (event) => {
      const action = event.target.closest('[data-ob]')?.dataset.ob;
      if (action === 'openrouter') { void run(() => bridge.iaConnect()); return; }
      if (action === 'adiar') { try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* sem armazenamento: só esconde agora */ } box.hidden = true; return; }
      const id = event.target.closest('[data-ob-backup]')?.dataset.obBackup;
      const backup = BACKUPS.find((b) => b.id === id);
      if (backup) { opened = backup; bridge.conversaOpenLink?.(backup.url).catch(() => {}); render(); box.querySelector('[data-ob-form] input')?.focus(); }
    });
    box.addEventListener('submit', (event) => {
      if (!event.target.closest('[data-ob-form]')) return;
      event.preventDefault();
      const key = event.target.querySelector('input')?.value.trim() || '';
      const target = backupFor(key);
      if (!target) { window.showToast?.(tr('chaveErrada', null, t('cortex.onb.essaChaveNaoParece'))); return; }
      void run(() => bridge.iaSetProviderKey(target.id, key)).then(() => { opened = null; render(); });
    });
    window.Nexo?.on?.('ia', (s) => { state = s; render(); });
    window.Nexo?.on?.('cortex-part', (part) => { if (part === 'conversa') void refresh(); });
    void refresh();
  }

  return { BACKUPS, MIN_FREE, backupFor, mount, plan };
}));
