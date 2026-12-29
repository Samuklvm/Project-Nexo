/*
 * Diagnóstico de rede (Manutenção): mede, mostra o que achou e aplica a correção que a pessoa escolher.
 * Toda correção que muda o sistema pede confirmação e vai para o Diário; as que têm volta são revertidas por lá.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const box = document.getElementById('net-result');
  const run = document.getElementById('net-run');
  if (!box || !run) return;
  let last = null;

  const ICON = { ok: '✓', aviso: '!', problema: '✕' };
  const FIX_TEXT = {
    'dns-publico': (fix) => { const [primeiro, reserva] = fix.provider === 'google' ? ['google888', 'cloudflare111'] : ['cloudflare111', 'google888']; return t('cortex.net.dnsComReserva', { provider: t(`cortex.net.${primeiro}`), reserva: t(`cortex.net.${reserva}`) }); },
    'dns-rede': () => t('cortex.net.dnsRedeVolta'),
    'mtu-certo': (fix) => t('cortex.net.pacoteMenorExplica', { cabe: fix.mtu }),
    'preferir-ipv4': () => t('cortex.net.fazWindowsTentarIpv4'),
    'desligar-proxy': () => t('cortex.net.desligaProxyUsuarioWindows'),
    'desligar-autodetect': () => t('cortex.net.desligaDetectarConfiguracoesAutomaticamente'),
    'abrir-proxy': () => t('cortex.net.abreConfiguracoesRedeProxy'),
    'limpar-dns': () => t('cortex.net.apagaRespostasDnsGuardadas'),
    'reparo-profundo': () => t('cortex.net.ultimoRecursoVoltaWinsock')
  };

  function render(result) {
    last = result;
    if (!result) { box.innerHTML = '<p class="muted">' + t('cortex.net.levaUns15Segundos') + '</p>'; return; }
    const main = result.fixes.filter((fix) => !fix.lastResort && result.checks.some((check) => check.fix === fix.id));
    const extra = result.fixes.filter((fix) => fix.lastResort || !result.checks.some((check) => check.fix === fix.id));
    const checkItem = (check) => `<li data-level="${check.level}"><span class="net-dot" aria-hidden="true">${ICON[check.level] || '•'}</span><div><b>${escapeHtml(check.title)}</b><p>${escapeHtml(check.detail)}</p></div></li>`;
    const mainFixes = main.length ? `<div class="net-fixes"><h4>${t('cortex.net.correcoesSugeridas')}</h4>${main.map((fix) => fixRow(fix, true)).join('')}</div>` : '';
    box.innerHTML = `<p class="net-summary ${result.problems ? 'bad' : result.warnings ? 'warn' : 'good'}">${escapeHtml(result.summary)} <small>${escapeHtml(t('cortex.net.medidoAs', { hora: window.NexoI18n.fmtDate(result.at, { hour: '2-digit', minute: '2-digit' }) }))}</small></p>
      <ul class="net-checks">${result.checks.map(checkItem).join('')}</ul>
      ${mainFixes}
      <details class="net-more"><summary>${t('cortex.net.outrasFerramentasRede')}</summary>${extra.map((fix) => fixRow(fix, false)).join('')}</details>`;
  }
  const fixRow = (fix, primary) => `<div class="net-fix${fix.lastResort ? ' danger' : ''}"><div><b>${escapeHtml(fix.label)}</b><p class="muted">${escapeHtml((FIX_TEXT[fix.id] || (() => ''))(fix))}</p></div>
    <button class="btn sm${primary ? ' primary' : fix.lastResort ? ' danger' : ''}" type="button" data-net-fix="${escapeHtml(fix.id)}">${fix.id === 'abrir-proxy' ? t('recursos.abrir') : fix.lastResort ? t('cortex.net.reparar') : t('cortex.net.corrigir')}</button></div>`;

  async function diagnose() {
    if (!bridge?.diagnoseNetwork) { showToast(t('cortex.net.disponivelAplicativoDesktop')); return; }
    setButtonBusy(run, true, t('cortex.net.medindoRede'));
    box.innerHTML = '<div class="net-wait"><span class="spinner" aria-hidden="true"></span><p>' + t('cortex.net.medindoDnsIpv6Proxy') + '</p></div>';
    try {
      render(await bridge.diagnoseNetwork());
      recordActivity('diagnostico-de-rede', last.summary);
    } catch (error) { box.innerHTML = `<p class="notes-line">${escapeHtml(error.message || t('cortex.net.naoDeuMedirRede'))}</p>`; }
    finally { setButtonBusy(run, false); }
  }

  const JOURNAL = {
    'dns-publico': { actionId: 'net-dns', title: (r) => t('cortex.net.dnsTrocado', { label: r.after.label }), risk: 'baixo' },
    'mtu-certo': { actionId: 'net-mtu', title: (r) => t('cortex.net.pacoteTrocado', { mtu: r.after.mtu }), risk: 'baixo' },
    'preferir-ipv4': { actionId: 'net-ipv4-prefer', title: () => t('cortex.net.preferirIpv4VezIpv6'), risk: 'baixo' },
    'desligar-proxy': { actionId: 'net-proxy-off', title: () => t('cortex.net.proxyWindowsDesligado'), risk: 'baixo' },
    'desligar-autodetect': { actionId: 'net-autodetect-off', title: () => t('cortex.net.deteccaoAutomaticaProxyDesligada'), risk: 'baixo' }
  };

  /** Aplica uma correção de rede depois da confirmação e registra no Diário (com volta, quando existe). */
  async function applyFix(id, button, given = null, { fromReport = false } = {}) {
    const fix = given || last?.fixes.find((item) => item.id === id);
    if (!fix) return;
    if (id !== 'abrir-proxy' && id !== 'limpar-dns') {
      const ok = await Nexo.confirm({ title: fix.label, body: (FIX_TEXT[id] || (() => ''))(fix), confirmLabel: fix.lastResort ? t('cortex.net.repararReiniciarDepois') : t('cortex.net.corrigir'), tone: fix.lastResort ? 'danger' : undefined });
      if (!ok) return;
    }
    setButtonBusy(button, true, t('cortex.net.aplicando'));
    try {
      const result = await bridge.fixNetwork({ id, provider: fix.provider });
      if (result?.declined) { showToast(t('cortex.net.windowsPediuPermissaoEla')); return; }
      if (!result?.ok) { showToast(result?.note || t('cortex.net.naoDeuCerto')); return; }
      const entry = JOURNAL[id];
      if (entry) Nexo.journal.record({ actionId: entry.actionId, title: entry.title(result), risk: entry.risk, reversible: true, before: result.before, after: result.after, detail: t('cortex.net.peloDiagnosticoRede', { restart: result.restart ? t('cortex.net.valeDepoisReiniciar') : '' }) });
      if (id === 'reparo-profundo') Nexo.journal.record({ actionId: 'net-reset', title: t('cortex.net.reparoProfundoRedeWinsock'), risk: 'moderado', reversible: false, detail: t('cortex.net.valeDepoisReiniciarPc') });
      if (entry || id === 'reparo-profundo') Nexo.emit('journal');
      recordActivity('correcao-de-rede', fix.label);
      showToast(result.restart ? t('cortex.net.feitoReiniciePcValer', { label: fix.label }) : id === 'abrir-proxy' ? t('cortex.net.abrindoConfiguracoesProxy') : `${fix.label}: feito.${entry ? t('cortex.net.desfazerPeloDiarioAtividade') : ''}`);
      if (!result.restart && id !== 'abrir-proxy' && !fromReport) setTimeout(diagnose, 600);
    } catch (error) { showToast(error.message || t('cortex.net.naoDeuCerto')); }
    finally { setButtonBusy(button, false); }
  }

  /** Reversão pelo Diário (chamada por Nexo.revertJournal). */
  const REVERT = { 'net-dns': 'dns-voltar', 'net-mtu': 'mtu-voltar', 'net-ipv4-prefer': 'ipv4-voltar', 'net-proxy-off': 'proxy-voltar', 'net-autodetect-off': 'autodetect-voltar' };
  Nexo.revertNetwork = async function revertNetwork(entry) {
    const id = REVERT[entry.actionId];
    if (!id) return false;
    const result = await bridge.fixNetwork({ id, before: entry.before });
    if (result?.declined) { showToast(t('cortex.net.windowsPediuPermissaoEla')); return false; }
    if (!result?.ok) throw new Error(result?.note || t('cortex.net.naoDeuReverter'));
    Nexo.journal.markReverted(entry.id, result.restart ? t('cortex.net.valorAnteriorVoltaVale') : t('cortex.net.valorAnteriorVolta'));
    showToast(`${entry.title}: desfeito.${result.restart ? t('cortex.net.reiniciePcValer') : ''}`);
    Nexo.emit('journal');
    return true;
  };

  run.addEventListener('click', diagnose);
  box.addEventListener('click', (event) => {
    const button = event.target.closest('[data-net-fix]');
    if (button) void applyFix(button.dataset.netFix, button);
  });
  Nexo.diagnoseNetwork = () => { Nexo.go('maintenance', { anchor: 'net-doctor' }); setTimeout(diagnose, 250); };
  Nexo.netLast = () => last;
  /** O relatório da verificação completa usa as mesmas correções (com confirmação e Diário). */
  Nexo.applyNetworkFix = (fix, button, options) => applyFix(fix?.id, button, fix, options);
  render(null);
})();
