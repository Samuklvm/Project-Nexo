/*
 * Cortex · sala Laboratório: a Otimização extrema (ligar, modo sozinho ou botão, e a confirmação).
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const {
    $id, KNOBS, bridge, details, has, label, question, renderCamara, renderPacts, renderVigilia, riskyAsks,
    roving
  } = cx;
  let extPending = null; let extNote = '';
  function renderExtremo() {
    const host = $id('cx-extremo');
    if (!host) return;
    const s = cx.settings || { permission: 'observar', extremo: { on: false, modo: 'botao' } };
    const e = s.extremo || { on: false, modo: 'botao' };
    const off = !cx.settings || cx.stats?.ativo === false;
    const blocked = s.permission === 'observar';
    const modo = extPending?.modo || e.modo;
    const typed = host.querySelector('#cx-ext-consent')?.value || '';
    const asks = riskyAsks();
    const why = (item) => { const q = question(item); return q ? `Para responder “${q}”` : 'Para separar as explicações'; };
    host.dataset.on = String(e.on);
    host.innerHTML = `<header class="cx-ext-head"><div><h3 id="cx-extremo-t">Modo extremo</h3><p>${e.on ? (e.auto ? 'Ligado com a IA: o Cortex testa sozinho, com o PC parado, também os ajustes de risco moderado e alto.' : 'Ligado: o Cortex pode ir mais fundo, nos ajustes de risco moderado e alto.') : 'Desligado: o Cortex só testa ajustes de risco baixo.'}</p></div>
      <button type="button" class="cx-switch" role="switch" aria-checked="${e.on || Boolean(extPending)}" data-ext="toggle"${off || blocked ? ' disabled' : ''}><i aria-hidden="true"></i><span>${e.on ? 'Ligado' : extPending ? 'Ligando…' : 'Desligado'}</span></button></header>
      ${blocked ? '<p class="cx-ext-blocked">No “Só observar” o Cortex não mexe em nada. Para ligar, escolha “Pedir antes de testar” ou “Testar sozinho” na câmara das investigações.</p>' : ''}
      <ul class="cx-ext-rules"><li>Só com o PC parado, sem jogo aberto e na tomada.</li><li>No “sozinho”, testa vários ajustes por rodada e as combinações entre os que ganharem. O que ganhar de novo na confirmação fica, com volta em um clique no Diário de alterações; o resto volta ao original no fim.</li><li>Ajuste que pede reinício só roda com você confirmando.</li><li>Sem limite diário; mexer na chave corta o teste na hora.</li></ul>
      ${(e.on || extPending) && !blocked ? `<div class="cx-ext-modos" role="radiogroup" aria-label="Como o Cortex testa o arriscado">
        <button type="button" role="radio" data-ext-modo="sozinho" aria-checked="${modo === 'sozinho'}"><strong>Testar sozinho com o PC parado</strong><span>Ele testa quando você não está usando o PC. O ponto de restauração é criado agora e vale 24 h; depois ele pede de novo.</span></button>
        <button type="button" role="radio" data-ext-modo="botao" aria-checked="${modo === 'botao'}"><strong>Só quando eu apertar</strong><span>Cada teste arriscado espera aqui o seu “Testar agora”.</span></button></div>` : ''}
      ${extPending ? `<div class="cx-consent"><label>Para ligar, digite <strong>ENTENDO O RISCO</strong><input id="cx-ext-consent" type="text" maxlength="30" autocomplete="off" spellcheck="false" /></label><button type="button" class="cx-btn" data-ext="go">Ligar</button><button type="button" class="cx-btn ghost" data-ext="cancel">Cancelar</button></div>` : ''}
      ${extNote ? `<p class="cx-note">${escapeHtml(extNote)}</p>` : ''}
      ${e.on && asks.length ? `<ol class="cx-ext-asks">${asks.map((item) => { const k = KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, '')) || {}; return `<li><div><strong>${escapeHtml(k.label || label(item.pedido.target))}</strong> <span class="cx-ext-risk">risco ${escapeHtml(k.risk || '?')}</span><p>${escapeHtml(why(item))} (investigação nº ${item.inv}).</p></div><button type="button" class="cx-btn" data-ext-now="${item.inv}">Testar agora</button></li>`; }).join('')}</ol>` : ''}`;
    roving(host.querySelector('.cx-ext-modos'), '[role="radio"]');
    const input = host.querySelector('#cx-ext-consent');
    if (input) { input.value = typed; if (!typed) input.focus({ preventScroll: true }); }
  }
  async function extChoose(patch, ok) {
    if (!has('cortexSetSettings')) return false;
    try {
      const result = await bridge.cortexSetSettings(patch);
      if (result?.settings) cx.settings = result.settings;
      if (!result?.ok) { extNote = result?.reason || 'Não consegui guardar a escolha agora.'; return false; }
      extNote = ''; extPending = null;
      if (cx.settings?.extremo?.on && cx.settings.extremo.modo === 'sozinho' && has('cortexArmExtremo')) {
        const armed = await bridge.cortexArmExtremo();
        extNote = armed?.ok ? 'Ponto de restauração criado: por 24 h o Cortex pode testar o arriscado sozinho, com o PC parado.' : armed?.reason || '';
      }
      if (ok) showToast(ok);
      return true;
    } catch (error) { extNote = error.message || 'Não consegui guardar a escolha agora.'; return false; }
    finally { renderExtremo(); renderPacts(); renderVigilia(); renderCamara(); }
  }
  $id('cx-extremo')?.addEventListener('click', async (event) => {
    const b = event.target.closest('button');
    if (!b || b.disabled) return;
    const e = cx.settings?.extremo || { on: false, modo: 'botao' };
    if (b.dataset.ext === 'toggle') {
      if (e.on) { await extChoose({ extremo: { on: false } }, 'Modo extremo desligado: o Cortex volta a testar só o risco baixo.'); return; }
      // Com a IA conectada, ligar não pede a frase (decisão do Samuel): liga direto, testando sozinho com o PC parado.
      if (cx.settings?.semFrase) { await extChoose({ extremo: { on: true, modo: 'sozinho' } }, 'Modo extremo ligado: a IA testa o arriscado sozinha, com o PC parado.'); return; }
      extPending = extPending ? null : { modo: e.modo || 'botao' }; extNote = ''; renderExtremo(); return;
    }
    if (b.dataset.ext === 'cancel') { extPending = null; extNote = ''; renderExtremo(); return; }
    if (b.dataset.ext === 'go') { const phrase = $id('cx-ext-consent')?.value || ''; await extChoose({ extremo: { on: true, modo: extPending?.modo || 'botao' }, consent: phrase }, 'Modo extremo ligado.'); return; }
    if (b.dataset.extModo) { if (extPending) { extPending.modo = b.dataset.extModo; renderExtremo(); } else await extChoose({ extremo: { on: true, modo: b.dataset.extModo } }); return; }
    if (b.dataset.extNow) {
      setButtonBusy(b, true, 'Testando…');
      try {
        const r = await bridge.cortexTestNow(Number(b.dataset.extNow));
        showToast(r?.ok ? 'Testei com você aqui. O resultado está na investigação e o ajuste voltou ao original.' : r?.reason || 'Não consegui testar agora.');
      } catch (error) { showToast(error.message || 'Não consegui testar agora.'); }
      details.delete(Number(b.dataset.extNow));
      await cx.refresh();
    }
  });
  $id('cx-extremo')?.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.id === 'cx-ext-consent') { event.preventDefault(); $id('cx-extremo').querySelector('[data-ext="go"]')?.click(); } });
  Object.assign(cx, { renderExtremo });
})();
