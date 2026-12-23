/*
 * O guardião contra o Windows Update, do lado da tela (0.11.19, item 61; regras em electron/system/drift-guardian.cjs).
 * Conta para o app o que está valendo no Diário, escreve no Diário o que o Nexo pôs de volta sozinho e mostra o cartão
 * quando a pessoa precisa decidir.
 */
(function () {
  const t = (key, vars) => window.NexoI18n.t(key, vars);
  const bridge = desktopBridge;
  const folha = document.getElementById('ajuste-guardado');
  if (!folha || !bridge?.guardedTweaks) return;
  let aviso = null;
  let ocupado = false;

  const botao = (acao, texto, tom) => `<button class="btn sm ${tom}" type="button" data-guardado="${acao}"${ocupado ? ' disabled' : ''}>${escapeHtml(texto)}</button>`;
  function pintar() {
    folha.hidden = !aviso;
    if (!aviso) { folha.replaceChildren(); return; }
    const causa = aviso.kbs.length ? t('cortex.guardado.comKb', { kb: window.NexoI18n.fmtList(aviso.kbs) }) : t('cortex.guardado.semKb');
    folha.innerHTML = `<div class="ab-head"><span class="ab-ico">${iconUse('i-shield')}</span><div><h3>${escapeHtml(plural('cortex.guardado.titulo', aviso.itens.length))}</h3>
      <p class="muted">${escapeHtml(causa)} ${escapeHtml(t('cortex.guardado.sugere'))}</p></div></div>
      <ul class="ab-itens">${aviso.itens.map((item) => `<li><span>${escapeHtml(item.nome)}</span><small class="muted">${escapeHtml(t('cortex.guardado.desfeito'))}</small></li>`).join('')}</ul>
      <div class="ab-actions">${botao('repor', t(ocupado ? 'cortex.guardado.repondo' : 'cortex.guardado.repor'), 'primary')}${botao('deixar', t('cortex.guardado.deixar'), 'ghost')}</div>`;
  }

  /** A linha do Diário a que cada ajuste pertence: a mudança do Raio-X mais nova que ainda vale, ou a otimização inteira. */
  function linhaDe({ id, run }, entradas) {
    const valendo = entradas.filter((entry) => entry.status === 'applied');
    return run ? valendo.find((entry) => entry.actionId === 'opt-run' && entry.before?.runId === run)
      : valendo.find((entry) => entry.actionId === 'registry-tweak' && entry.before?.id === id);
  }
  function anotar(anotacoes) {
    const entradas = Nexo.journal.list();
    for (const { at, kbs, itens } of anotacoes) {
      const quando = window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const nota = kbs.length ? t('cortex.guardado.diarioKb', { quando, kb: window.NexoI18n.fmtList(kbs) }) : t('cortex.guardado.diario', { quando });
      for (const entry of new Set(itens.map((item) => linhaDe(item, entradas)).filter(Boolean))) Nexo.journal.update(entry.id, { revertNote: nota });
    }
  }
  const valendo = () => Nexo.journal.list()
    .filter((entry) => entry.actionId === 'registry-tweak' && entry.status === 'applied' && entry.before?.id && Array.isArray(entry.after?.values))
    .map((entry) => ({ id: entry.before.id, antes: entry.before.values, depois: entry.after.values, at: entry.at }));

  async function atualizar() {
    const { aviso: pendente, anotar: anotacoes } = await bridge.guardedTweaks();
    if (anotacoes.length) anotar(anotacoes);
    await bridge.syncGuardedTweaks({ valendo: valendo(), anotadoAte: Math.max(0, ...anotacoes.map((a) => a.at)) });
    aviso = pendente;
    pintar();
    if (anotacoes.length) { Nexo.emit('journal'); Nexo.emit('scan-changed'); }
  }
  const semQueixa = (promessa) => promessa.catch(() => { /* sem resposta agora: a próxima mudança no Diário tenta de novo */ });

  async function escolher(acao) {
    ocupado = true;
    pintar();
    try {
      const { aviso: depois } = await bridge.resolveGuardedTweaks({ id: aviso.id, acao });
      aviso = depois;
      if (acao === 'repor') showToast(t(depois ? 'cortex.guardado.naoVoltou' : 'cortex.guardado.voltou'));
    } finally { ocupado = false; pintar(); }
  }
  folha.addEventListener('click', (event) => {
    const alvo = event.target.closest('[data-guardado]');
    if (alvo && !ocupado) escolher(alvo.dataset.guardado).catch((erro) => showToast(erro?.message || t('cortex.guardado.naoVoltou')));
  });

  let espera = null;
  Nexo.on('journal', () => { clearTimeout(espera); espera = setTimeout(() => semQueixa(bridge.syncGuardedTweaks({ valendo: valendo(), anotadoAte: 0 })), 500); });
  bridge.onGuardedTweaks?.(() => semQueixa(atualizar()));
  document.addEventListener('nexo:locale-changed', () => { if (aviso) semQueixa(atualizar()); });
  window.addEventListener('load', async () => {
    await window.NexoI18n.loadLocale(window.NexoI18n.locale); // os textos podem ainda estar chegando do disco
    await semQueixa(atualizar());
  }, { once: true });
})();
