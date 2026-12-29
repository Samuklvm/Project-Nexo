/*
 * O cartão de quando o PC cai com um ajuste novo já valendo (0.11.19, item 60; regras em
 * electron/system/deferred-reboot.cjs). Com o serviço de ajustes, os valores já voltaram e o cartão só conta; sem ele, a
 * pessoa escolhe entre voltar e manter. O que voltou sai marcado no Diário.
 */
(function () {
  const t = (key, vars) => window.NexoI18n.t(key, vars);
  const bridge = desktopBridge;
  const folha = document.getElementById('ajuste-caiu');
  if (!folha || !bridge?.crashedTweaks) return;
  let aviso = null;
  let ocupado = false;

  const COMO = { 'tela-azul': 'cortex.caiu.telaAzul', botao: 'cortex.caiu.botao', 'sem-aviso': 'cortex.caiu.semAviso', 'sem-confirmar': 'cortex.caiu.semConfirmar' };
  const botao = (acao, texto, tom) => `<button class="btn sm ${tom}" type="button" data-caiu="${acao}"${ocupado ? ' disabled' : ''}>${escapeHtml(texto)}</button>`;

  function pintar() {
    folha.hidden = !aviso;
    if (!aviso) { folha.replaceChildren(); return; }
    const voltou = aviso.estado === 'devolvido';
    const quando = window.NexoI18n.fmtDate(aviso.at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const linha = (item) => `<li><span>${escapeHtml(item.nome)}</span><small class="muted">${escapeHtml(t(item.voltou ? 'cortex.caiu.voltou' : 'cortex.caiu.aindaVale'))}</small></li>`;
    folha.innerHTML = `<div class="ab-head"><span class="ab-ico">${iconUse('i-refresh')}</span><div><h3>${escapeHtml(aviso.como === 'sem-confirmar' ? t('cortex.caiu.tituloPlaca') : plural('cortex.caiu.titulo', aviso.itens.length))}</h3>
      <p class="muted">${escapeHtml(t(COMO[aviso.como] || COMO['sem-aviso'], { quando }))} ${escapeHtml(t(voltou ? 'cortex.caiu.jaVoltou' : 'cortex.caiu.sugere'))}</p></div></div>
      <ul class="ab-itens">${aviso.itens.map(linha).join('')}</ul>
      <div class="ab-actions">${voltou ? botao('reiniciar', t('cortex.otim.reiniciarAgora'), 'primary') + botao('visto', t('window.close'), 'ghost')
        : botao('devolver', t(ocupado ? 'cortex.caiu.voltando' : 'cortex.caiu.voltar'), 'primary') + botao('manter', t('cortex.caiu.manter'), 'ghost')}</div>`;
  }

  /** A mudança que voltou sozinha também sai do "valendo" no Diário. */
  function anotarNoDiario() {
    const voltaram = new Set((aviso?.itens || []).filter((item) => item.voltou && item.scan).map((item) => item.scan));
    let mexeu = false;
    for (const { run, registro, voltou } of aviso?.itens || []) if (voltou && run && Nexo.journal.placasVoltaram(run, [registro], t('cortex.caiu.diario'))) mexeu = true;
    for (const entry of Nexo.journal.list()) {
      if (entry.actionId !== 'registry-tweak' || entry.status !== 'applied' || !voltaram.has(entry.before?.id)) continue;
      voltaram.delete(entry.before.id); // só a mais recente de cada ajuste
      Nexo.journal.markReverted(entry.id, t('cortex.caiu.diario'));
      mexeu = true;
    }
    if (mexeu) { Nexo.emit('journal'); Nexo.emit('scan-changed'); }
  }
  function receber(novo) { aviso = novo; anotarNoDiario(); pintar(); }

  async function escolher(acao) {
    if (acao === 'reiniciar') { await Nexo.reiniciarPC({ titulo: t('cortex.otim.reiniciarAgora2'), texto: t('cortex.otim.salveEstiverAbertoWindows') }); return; }
    ocupado = true;
    pintar();
    try {
      const { aviso: depois } = await bridge.resolveCrashedTweaks({ id: aviso.id, acao });
      ocupado = false;
      receber(depois);
      if (acao === 'devolver' && depois?.estado === 'pedir') showToast(t('cortex.caiu.naoVoltou'));
    } finally { ocupado = false; pintar(); }
  }
  folha.addEventListener('click', (event) => {
    const alvo = event.target.closest('[data-caiu]');
    if (alvo && !ocupado) escolher(alvo.dataset.caiu).catch((erro) => showToast(erro?.message || t('cortex.caiu.naoVoltou')));
  });

  bridge.onCrashedTweaks?.((novo) => {
    receber(novo);
    showToast(t(novo.estado === 'devolvido' ? 'system.adiado.avisoDevolvido' : 'system.adiado.avisoPedir'), { label: t('cortex.caiu.ver'), run: () => { Nexo.go('cortex'); Nexo.showCortexPart?.('analise', { scroll: true }); } });
  });
  document.addEventListener('nexo:locale-changed', async () => { if (aviso) receber((await bridge.crashedTweaks()).aviso); });
  window.addEventListener('load', async () => {
    try {
      const { aviso: guardado } = await bridge.crashedTweaks();
      await window.NexoI18n.loadLocale(window.NexoI18n.locale); // os textos podem ainda estar chegando do disco
      if (guardado) receber(guardado);
    } catch { /* sem resposta agora: o cartão aparece na próxima vez que o Nexo abrir */ }
  }, { once: true });
})();
