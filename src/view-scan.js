/* Raio-X do PC (Windows): registro e sistema. Lê sem pedir nada; aplica só o que a pessoa marcar, com o Diário guardando o valor anterior. */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const GROUPS = { get jogos() { return t('cortex.scan.jogosCaptura'); }, get agendador() { return t('cortex.scan.agendadorPrioridades'); }, get energia() { return t('cortex.scan.energia'); }, get disco() { return t('cortex.scan.discoArquivos'); }, get interface() { return t('cortex.scan.interface'); }, get entrada() { return t('cortex.scan.mouseTeclado'); }, get memoria() { return t('cortex.scan.memoriaSistema'); }, get navegadores() { return t('cortex.scan.navegadoresSegundoPlano'); }, get rede() { return t('cortex.scan.redeTcpIp'); }, get plano() { return t('cortex.scan.planoEnergiaAtivoTomada'); }, get servicos() { return t('cortex.scan.servicos'); } };
  const RISK_TONE = { baixo: 'risk-baixo', moderado: 'risk-moderado', alto: 'risk-alto' };
  const EVIDENCE = porIdioma(() => ({ medido: [t('cortex.scan.efeitoMedido'), 'risk-baixo'], varia: [t('cortex.scan.dependePc'), ''], controverso: [t('cortex.scan.controverso'), 'risk-moderado'], mito: [t('cortex.scan.quaseMito'), 'risk-alto'] }));
  const REBOOT = { get nao() { return t('cortex.scan.valeHora'); }, get sessao() { return t('cortex.scan.valeEntrarNovoWindows'); }, get reiniciar() { return t('cortex.scan.valeDepoisReiniciar'); } };
  // picks: ajuste marcado → índice da opção escolhida (sobrevive ao filtro e a redesenhos).
  const state = { scan: null, busy: false, filter: '', onlyChanged: false, picks: new Map() };
  const body = () => document.getElementById('scan-body');
  const key = (values) => JSON.stringify(values);

  function labTotals() {
    try { return window.NexoLab?.spaceStats ? NexoLab.spaceStats({ allowRisk: 'alto', platform: 'win32' }) : null; } catch { return null; }
  }
  function visible(item) {
    if (!item.available) return false;
    if (state.onlyChanged && item.currentKind === 'padrao') return false;
    if (!state.filter) return true;
    const text = `${item.label} ${item.what} ${GROUPS[item.group] || ''}`.toLocaleLowerCase();
    return state.filter.split(/\s+/).every((word) => text.includes(word));
  }

  /** O Raio-X chega com os textos do idioma da varredura; se a pessoa troca o idioma, a tela põe os novos sem varrer de novo. */
  function traduzir(scan) {
    for (const item of scan?.items || []) {
      item.label = t(`system.scan.item.${item.id}.nome`);
      item.what = t(`system.scan.item.${item.id}.explica`);
      for (const option of item.options) if (option.k) option.label = t(`system.scan.op.${option.k}`);
      item.current = !item.available ? t('system.scan.atual.naoExiste') : item.options[item.atual]?.label ?? t('system.scan.atual.personalizado');
    }
    for (const item of scan?.refused || []) { item.label = t(`system.scan.recusado.${item.id}.nome`); item.reason = t(`system.scan.recusado.${item.id}.motivo`); }
  }

  /** Desenha o resultado do Raio-X: grupos de ajustes, o valor de agora, as opções e o que o Nexo se recusa a mudar. */
  function render() {
    const { scan } = state;
    if (!scan) return;
    if (!scan.supported) { body().innerHTML = '<p class="muted">' + t('cortex.scan.raioXRegistroExiste') + '</p>'; return; }
    const usable = scan.items.filter((item) => item.available);
    const missing = scan.items.length - usable.length;
    const shown = usable.filter(visible);
    const groups = new Map();
    for (const item of shown) { if (!groups.has(item.group)) { groups.set(item.group, []); } groups.get(item.group).push(item); }
    const changed = usable.filter((item) => item.currentKind !== 'padrao').length;
    const options = usable.reduce((total, item) => total + item.options.length, 0);
    const lab = labTotals();
    const rank = Object.keys(GROUPS);
    const ordered = [...groups].sort((a, b) => (rank.indexOf(a[0]) + 1 || 99) - (rank.indexOf(b[0]) + 1 || 99));
    const labLine = lab ? `<span>${t('cortex.scan.otimizacaoExtremaInteira', { ajustes: `<strong>${usable.length + lab.knobs}</strong>`, opcoes: `<strong>${options + lab.options}</strong>` })}</span>` : '';
    const missingText = missing ? ` · ${t('cortex.scan.naoExistemNestePc', { missing })}` : '';
    const groupBlock = ([group, items], index) => `<details class="scan-group"${index === 0 || state.filter ? ' open' : ''}><summary><strong>${escapeHtml(GROUPS[group] || group)}</strong><span class="muted">${t('cortex.scan.ajustesOpcoes', { items: items.length, options: items.reduce((total, item) => total + item.options.length, 0) })}</span></summary><ul class="scan-list">${items.map(row).join('')}</ul></details>`;
    const refusedItem = (item) => `<li><div class="scan-main"><strong>${escapeHtml(item.label)}</strong><span class="muted">${escapeHtml(item.reason)}</span></div><span class="chip risk-alto">${t('cortex.scan.recusado')}</span></li>`;
    body().innerHTML = `
      <div class="scan-summary"><span>${t('cortex.scan.opcoesNestePc', { ajustes: `<strong>${usable.length}</strong>`, opcoes: `<strong>${options}</strong>` })}</span><span>${t('cortex.scan.foraPadraoWindows', { n: `<strong>${changed}</strong>` })}</span>${labLine}<span>${t('cortex.scan.segurancaBaseadaVirtualizacao', { estado: `<strong>${t(`cortex.scan.vbs.${scan.vbs}`)}</strong>` })}</span><span class="muted">${t('cortex.scan.varrido', { hora: NexoI18n.fmtDate(scan.scannedAt, { timeStyle: 'medium' }) })}${missingText}</span></div>
      <div class="scan-filters"><label class="search"><svg aria-hidden="true"><use href="#i-search"/></svg><input id="scan-filter" type="search" placeholder="${t('cortex.scan.filtrar')}" autocomplete="off" value="${escapeHtml(state.filter)}" /></label><label class="toggle-line"><input type="checkbox" id="scan-only-changed" ${state.onlyChanged ? 'checked' : ''} /> ${t('cortex.scan.soForaPadrao')}</label></div>
      ${shown.length ? '' : '<p class="muted">' + t('cortex.scan.nadaEsseFiltro') + '</p>'}
      ${ordered.map(groupBlock).join('')}
      <details class="scan-group refused"><summary><strong>${t('cortex.scan.nexoEncontraRecusaMudar')}</strong><span class="muted">${t('cortex.scan.itens', { refused: scan.refused.length })}</span></summary><ul class="scan-list">${scan.refused.map(refusedItem).join('')}</ul></details>
      <div class="scan-foot"><button class="btn ghost sm" type="button" id="scan-recommended">${t('cortex.scan.marcarRecomendados')}</button><span class="muted" id="scan-count">${t('cortex.scan.nadaMarcado')}</span>${Nexo.composeRebootTest ? '<button class="btn ghost" type="button" id="scan-reboot-test" disabled title="' + escapeHtml(t('cortex.scan.testarReinicioDica')) + '">' + t('cortex.scan.testarReinicio') + '</button>' : ''}<button class="btn danger" type="button" id="scan-apply" disabled>${t('cortex.scan.aplicarMarcados')}</button></div>`;
    updateCount();
  }

  /** A opção recomendada leva a marca; a padrão também, quando o próprio nome ainda não diz isso ("Ligada (padrão)"). */
  function nomeDaOpcao(option) {
    if (option.kind === 'recomendado') return t('cortex.scan.opcaoRecomendada', { opcao: option.label });
    return option.kind === 'padrao' && !/^padrao|Padrao/.test(option.k || '') ? t('cortex.scan.opcaoPadrao', { opcao: option.label }) : option.label;
  }

  /** Até 2,5 ms, o pedido de um programa está valendo para os outros; perto de 15, cada um continua com o seu. */
  function relogio({ relogioMs: ms }) {
    if (!ms) return '';
    return `<span class="muted">${escapeHtml(t(ms <= 2.5 ? 'cortex.scan.relogioTodos' : 'cortex.scan.relogioCadaUm', { ms: window.NexoI18n.fmtNumber(ms, { maximumFractionDigits: 1 }) }))}</span>`;
  }

  function row(item) {
    const [evidence, tone] = EVIDENCE[item.evidence] || [item.evidence, ''];
    const currentIndex = item.atual;
    const chosen = state.picks.has(item.id) ? state.picks.get(item.id) : currentIndex;
    const options = item.options.map((option, index) => `<option value="${index}" ${index === chosen ? 'selected' : ''}>${escapeHtml(nomeDaOpcao(option))}</option>`).join('');
    return `<li data-tweak="${escapeHtml(item.id)}"><label class="scan-pick"><span class="check"><input type="checkbox" data-pick ${state.picks.has(item.id) ? 'checked' : ''} /><i></i></span></label>
      <div class="scan-main"><strong>${escapeHtml(item.label)}</strong><span class="muted">${escapeHtml(item.what)}</span>${relogio(item)}
        <div class="chips-row"><span class="chip ${tone}">${escapeHtml(evidence)}</span><span class="chip ${RISK_TONE[item.risk] || ''}">${escapeHtml(textoRisco(item.risk))}</span><span class="chip">${escapeHtml(REBOOT[item.reboot] || '')}</span>${item.admin ? `<span class="chip">${t('cortex.scan.pedePermissaoUac')}</span>` : ''}${item.group === 'plano' ? `<span class="chip">${t('cortex.scan.planoEnergiaAtivo')}</span>` : ''}</div></div>
      <div class="scan-side"><small class="muted">${t('cortex.scan.agora', { valor: `<strong>${escapeHtml(item.current)}</strong>` })}</small><select data-option aria-label="${escapeHtml(t('cortex.scan.novoValor', { ajuste: item.label }))}">${options}</select></div></li>`;
  }

  function picked() {
    if (!state.scan) return [];
    return [...state.picks].map(([id, index]) => {
      const item = state.scan.items.find((entry) => entry.id === id && entry.available);
      return { item, option: item?.options[index] };
    }).filter(({ item, option }) => item && option && key(option.values) !== key(item.values));
  }
  function updateCount() {
    const list = picked();
    const button = document.getElementById('scan-apply');
    if (button) button.disabled = !list.length || state.busy;
    const test = document.getElementById('scan-reboot-test');
    if (test) test.disabled = !list.length || state.busy;
    setText('scan-count', list.length ? `${plural('cortex.scan.ajustesMarcados', list.length)}${list.some(({ item }) => item.admin) ? t('cortex.scan.windowsVaiPedirPermissao') : ''}${list.some(({ item }) => item.reboot === 'reiniciar') ? t('cortex.scan.algunsValemDepoisReiniciar') : ''}.` : t('cortex.scan.nadaMarcadoOuOpcao'));
  }

  async function scanNow() {
    if (!bridge?.scanSystem || state.busy) return;
    const button = document.getElementById('scan-run');
    setButtonBusy(button, true, t('cortex.scan.varrendo'));
    try { state.scan = await bridge.scanSystem(); render(); }
    catch (error) { body().innerHTML = `<p class="notes-line">${escapeHtml(t('cortex.scan.naoConseguiVarrer', { erro: error.message || t('cortex.scan.erroDesconhecido') }))}</p>`; }
    finally { button.dataset.idleText = t('cortex.scan.varrerNovo'); setButtonBusy(button, false); }
  }

  /** Aplica os ajustes marcados depois da confirmação e registra cada um no Diário com o valor anterior. */
  async function applyPicked() {
    const list = picked();
    if (!list.length) return;
    const ok = await Nexo.confirm({
      title: plural('cortex.scan.aplicarAjustesRegistro', list.length),
      body: t('cortex.scan.opcaoArriscadaMexeConfiguracoes'),
      items: list.map(({ item, option }) => `${item.label}: ${item.current} → ${option.label} (${REBOOT[item.reboot] || ''})`),
      confirmLabel: t('cortex.scan.aplicar'), tone: 'danger'
    });
    if (!ok) return;
    state.busy = true;
    const button = document.getElementById('scan-apply');
    setButtonBusy(button, true, t('cortex.scan.aplicando'));
    try {
      const result = await bridge.applyTweaks(list.map(({ item, option }) => ({ id: item.id, values: option.values })));
      const failed = new Set(Array.isArray(result?.failed) ? result.failed : []);
      const after = result?.after;
      let recorded = 0;
      for (const { item, option } of list) {
        // Recusado pelo Windows: só entra no Diário se algo chegou a mudar (ajustes com mais de um valor).
        const now = after?.items?.find((entry) => entry.id === item.id);
        if (failed.has(item.id) && (!now || key(now.values) === key(item.values))) continue;
        const done = failed.has(item.id) ? { values: now.values, label: now.current } : { values: option.values, label: option.label };
        Nexo.journal.record({ actionId: 'registry-tweak', title: item.label, risk: item.risk, reversible: true, riskSession: true,
          authorization: item.admin ? t('cortex.scan.confirmacaoInterfacePermissaoAdministrador') : t('cortex.scan.confirmacaoInterface'),
          before: { id: item.id, values: item.values, label: item.current }, after: { id: item.id, values: done.values, label: done.label, reboot: item.reboot },
          detail: [`${item.current} → ${done.label}.`, REBOOT[item.reboot] ? `${REBOOT[item.reboot]}.` : '', failed.has(item.id) ? t('cortex.scan.windowsRecusouParteMudanca') : ''].filter(Boolean).join(' ') });
        recorded += 1;
      }
      Nexo.emit('journal');
      recordActivity('raio-x-do-pc', [plural('cortex.scan.ajustesAplicados', recorded), failed.size ? plural('cortex.scan.recusados', failed.size) : ''].filter(Boolean).join(' · '));
      state.scan = after || state.scan;
      state.picks.clear();
      render();
      const refusedNames = list.filter(({ item }) => failed.has(item.id)).map(({ item }) => item.label);
      const names = refusedNames.length > 3 ? t('cortex.scan.nomesEMais', { nomes: refusedNames.slice(0, 3).join(', '), n: refusedNames.length - 3 }) : refusedNames.join(', ');
      if (refusedNames.length) showToast(t(result?.declined ? 'cortex.scan.semPermissaoResto' : 'cortex.scan.recusouResto', { names }));
      else showToast(list.some(({ item }) => item.reboot === 'reiniciar') ? t('cortex.scan.aplicadoReiniciePcValer') : t('cortex.scan.aplicadoReverterPeloDiario'));
    } catch (error) { showToast(error.message || t('cortex.scan.naoFoiPossivelAplicar')); }
    finally { state.busy = false; setButtonBusy(button, false); updateCount(); }
  }

  document.getElementById('scan-run')?.addEventListener('click', scanNow);
  body()?.addEventListener('input', (event) => {
    if (event.target.id !== 'scan-filter') return;
    state.filter = event.target.value.trim().toLocaleLowerCase();
    const caret = event.target.selectionStart;
    render();
    const input = document.getElementById('scan-filter');
    if (input) { input.focus(); input.setSelectionRange(caret, caret); }
  });
  body()?.addEventListener('change', (event) => {
    if (event.target.id === 'scan-only-changed') { state.onlyChanged = event.target.checked; render(); return; }
    const li = event.target.closest('li[data-tweak]');
    if (li && event.target.matches('[data-option]')) {
      const pick = li.querySelector('[data-pick]');
      if (pick) pick.checked = true;
      state.picks.set(li.dataset.tweak, Number(event.target.value));
    } else if (li && event.target.matches('[data-pick]')) {
      if (event.target.checked) state.picks.set(li.dataset.tweak, Number(li.querySelector('[data-option]').value));
      else state.picks.delete(li.dataset.tweak);
    }
    updateCount();
  });
  body()?.addEventListener('click', (event) => {
    if (event.target.id === 'scan-apply') void applyPicked();
    if (event.target.id === 'scan-reboot-test') { const list = picked(); if (list.length) Nexo.composeRebootTest?.(list); }
    if (event.target.id === 'scan-recommended') {
      for (const item of state.scan.items) {
        if (!item.available) continue;
        const index = item.options.findIndex((option) => option.kind === 'recomendado');
        if (index < 0 || key(item.options[index].values) === key(item.values)) continue;
        state.picks.set(item.id, index);
      }
      render();
    }
  });
  document.addEventListener('nexo:locale-changed', () => { if (state.scan) { traduzir(state.scan); render(); } });
  Nexo.on('scan-changed', () => { if (state.scan) void scanNow(); });
  Nexo.commands.push({ get label() { return t('cortex.scan.raioXPcRegistro'); }, get hint() { return t('cortex.scan.otimizacaoExtrema'); }, run: () => { Nexo.go('lab', { anchor: 'scan-sheet' }); void scanNow(); } });
})();
