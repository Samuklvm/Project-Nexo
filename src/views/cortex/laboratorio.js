/*
 * Cortex · sala Laboratório: a Otimização extrema (ligar, modo sozinho ou botão, e a confirmação).
 * Parte de src/views/cortex/.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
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
    const why = (item) => { const q = question(item); return q ? t('cortex.lab.responder', { pergunta: q }) : t('cortex.lab.separarExplicacoes'); };
    host.dataset.on = String(e.on);
    host.innerHTML = `<header class="cx-ext-head"><div><h3 id="cx-extremo-t">${t('cortex.lab.modoExtremo')}</h3><p>${e.on ? (e.auto ? t('cortex.lab.onIa') : t('cortex.lab.on')) : t('cortex.lab.off')}</p></div>
      <button type="button" class="cx-switch" role="switch" aria-checked="${e.on || Boolean(extPending)}" data-ext="toggle"${off || blocked ? ' disabled' : ''}><i aria-hidden="true"></i><span>${e.on ? t('cortex.lab.ligado') : extPending ? t('cortex.lab.ligando') : t('cortex.lab.desligado')}</span></button></header>
      ${blocked ? '<p class="cx-ext-blocked">' + t('cortex.lab.soObservarCortexNao') + '<button type="button" class="btn sm" data-goto-sala="investigacoes">' + t('cortex.lab.escolher') + '</button></p>' : ''}
      <ul class="cx-ext-rules"><li>${t('cortex.lab.soPcParadoSem')}</li><li>${t('cortex.lab.sozinhoTestaVariosAjustes')}</li><li>${t('cortex.lab.ajustePedeReinicioSo')}</li><li>${t('cortex.lab.semLimiteDiarioMexer')}</li></ul>
      ${(e.on || extPending) && !blocked ? `<div class="cx-ext-modos" role="radiogroup" aria-label="${t('cortex.lab.comoTesta')}">
        <button type="button" role="radio" data-ext-modo="sozinho" aria-checked="${modo === 'sozinho'}"><strong>${t('cortex.pact.sozinho.title')}</strong><span>${t('cortex.lab.sozinhoTexto')}</span></button>
        <button type="button" role="radio" data-ext-modo="botao" aria-checked="${modo === 'botao'}"><strong>${t('cortex.lab.botao')}</strong><span>${t('cortex.lab.botaoTexto')}</span></button></div>` : ''}
      ${extPending ? `<div class="cx-consent"><label>${t('cortex.lab.digite')} <strong>${escapeHtml(t('common.fraseRisco'))}</strong><input id="cx-ext-consent" type="text" maxlength="60" autocomplete="off" spellcheck="false" /></label><button type="button" class="btn sm primary" data-ext="go">${t('cortex.lab.ligar')}</button><button type="button" class="btn sm" data-ext="cancel">${t('cortex.lab.cancelar')}</button></div>` : ''}
      ${extNote ? `<p class="cx-note">${escapeHtml(extNote)}</p>` : ''}
      ${e.on && asks.length ? `<ol class="cx-ext-asks">${asks.map((item) => { const k = KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, '')) || {}; return `<li><div><strong>${escapeHtml(k.label || label(item.pedido.target))}</strong> <span class="cx-ext-risk">${t('cortex.lab.risco', { nivel: escapeHtml(k.risk || '?') })}</span><p>${escapeHtml(why(item))} (${t('cortex.lab.daInvestigacao', { n: item.inv })}).</p></div><button type="button" class="btn sm primary" data-ext-now="${item.inv}">${t('cortex.lab.testarAgora')}</button></li>`; }).join('')}</ol>` : ''}`;
    roving(host.querySelector('.cx-ext-modos'), '[role="radio"]');
    const input = host.querySelector('#cx-ext-consent');
    if (input) { input.value = typed; if (!typed) input.focus({ preventScroll: true }); }
  }
  async function extChoose(patch, ok) {
    if (!has('cortexSetSettings')) return false;
    try {
      const result = await bridge.cortexSetSettings(patch);
      if (result?.settings) cx.settings = result.settings;
      if (!result?.ok) { extNote = result?.reason || t('cortex.lab.naoConseguiGuardarEscolha'); return false; }
      extNote = ''; extPending = null;
      if (cx.settings?.extremo?.on && cx.settings.extremo.modo === 'sozinho' && has('cortexArmExtremo')) {
        const armed = await bridge.cortexArmExtremo();
        extNote = armed?.ok ? t('cortex.lab.pontoRestauracaoCriado24') : armed?.reason || '';
      }
      if (ok) showToast(ok);
      return true;
    } catch (error) { extNote = error.message || t('cortex.lab.naoConseguiGuardarEscolha'); return false; }
    finally { renderExtremo(); renderPacts(); renderVigilia(); renderCamara(); }
  }
  $id('cx-extremo')?.addEventListener('click', async (event) => {
    const b = event.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.gotoSala) { cx.showPart(b.dataset.gotoSala, { scroll: true }); return; }
    const e = cx.settings?.extremo || { on: false, modo: 'botao' };
    if (b.dataset.ext === 'toggle') {
      if (e.on) { await extChoose({ extremo: { on: false } }, t('cortex.lab.modoExtremoDesligadoCortex')); return; }
      // Com a IA conectada, ligar não pede a frase (decisão do Samuel): liga direto, testando sozinho com o PC parado.
      if (cx.settings?.semFrase) { await extChoose({ extremo: { on: true, modo: 'sozinho' } }, t('cortex.lab.modoExtremoLigadoIa')); return; }
      extPending = extPending ? null : { modo: e.modo || 'botao' }; extNote = ''; renderExtremo(); return;
    }
    if (b.dataset.ext === 'cancel') { extPending = null; extNote = ''; renderExtremo(); return; }
    if (b.dataset.ext === 'go') { const phrase = fraseDoRisco($id('cx-ext-consent')?.value || ''); await extChoose({ extremo: { on: true, modo: extPending?.modo || 'botao' }, consent: phrase }, t('cortex.lab.modoExtremoLigado')); return; }
    if (b.dataset.extModo) { if (extPending) { extPending.modo = b.dataset.extModo; renderExtremo(); } else await extChoose({ extremo: { on: true, modo: b.dataset.extModo } }); return; }
    if (b.dataset.extNow) {
      setButtonBusy(b, true, t('cortex.lab.testando'));
      try {
        const r = await bridge.cortexTestNow(Number(b.dataset.extNow));
        showToast(r?.ok ? t('cortex.lab.testeiVoceAquiResultado') : r?.reason || t('cortex.lab.naoConseguiTestarAgora'));
      } catch (error) { showToast(error.message || t('cortex.lab.naoConseguiTestarAgora')); }
      details.delete(Number(b.dataset.extNow));
      await cx.refresh();
    }
  });
  $id('cx-extremo')?.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.id === 'cx-ext-consent') { event.preventDefault(); $id('cx-extremo').querySelector('[data-ext="go"]')?.click(); } });
  Object.assign(cx, { renderExtremo });
})();
