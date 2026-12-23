/*
 * Cortex · Forja (o que o Cortex propõe e descobre): propostas de ajuste, descobertas da internet que viram testes
 * (as futuras Receitas da Forja) e o plano do teste com reinício.
 * Parte de src/views/cortex/.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, bridge, has } = cx;
  /* ---------- Propostas do Cortex (o plano do otimizador com a evidência dele) ---------- */
  const PROP_STATUS = { get proposta() { return t('cortex.forja.proposta'); }, get provada() { return t('cortex.forja.provadaNestePc'); }, get misto() { return t('cortex.forja.resultadoMisto'); }, get 'sem-ganho'() { return t('cortex.forja.semGanhoNestePc'); }, get 'volta-falhou'() { return t('cortex.forja.voltaFalhou'); }, get aplicada() { return t('cortex.forja.aplicadaVoce'); }, get desfeita() { return t('cortex.forja.desfeita'); }, get evitar() { return t('cortex.forja.pioraVoceUsa'); } };
  const quoted = (names) => window.NexoI18n.fmtList(names.map((n) => `“${n}”`));
  const PROP_CAT = { get jogo() { return t('cortex.forja.jogo'); }, get rede() { return t('cortex.forja.pingRede'); }, get energia() { return t('cortex.forja.energiaProcessador'); }, get inicio() { return t('cortex.forja.inicioSistema'); }, get windows() { return t('cortex.forja.sistemaMaisLeve'); }, get sistema() { return t('cortex.forja.discoMemoria'); }, get reinicio() { return t('cortex.forja.medirReinicio'); } };
  function renderProposals() {
    const host = $id('cx-proposals');
    if (!host) return;
    host.hidden = !has('cortexProposals');
    if (host.hidden) return;
    const list = Array.isArray(cx.proposals?.items) ? cx.proposals.items : [];
    const card = (p) => {
      const status = PROP_STATUS[p.status] ? p.status : 'proposta';
      const proved = Array.isArray(p.proved) ? p.proved.map(String) : [];
      const untested = Number(p.untested) > 0 ? ` ${Number(p.untested) === 1 ? t('cortex.forja.naoTestei1') : t('cortex.forja.naoTesteiN', { n: Number(p.untested) })}` : '';
      const note = status === 'volta-falhou' ? '<p class="cx-prop-warn">' + t('cortex.forja.naoRecomendoAplicarAgora') + '</p>'
        : status === 'sem-ganho' ? '<p>' + t('cortex.forja.naoRecomendoAplicarTeste') + '</p>'
          : status === 'evitar' ? '<p>' + t('cortex.forja.naoRecomendoAplicarGanhou') + '</p>'
          : status === 'misto' ? '<p>' + t('cortex.forja.parteGanhouPartePiorou') + '</p>'
            : status === 'provada' ? `<p>${escapeHtml(`${proved.length === 1 ? t('cortex.forja.recomendo1', { ajustes: quoted(proved) }) : t('cortex.forja.recomendoN', { ajustes: quoted(proved) })}${untested} ${t('cortex.forja.comVoce')}`)}</p>`
              : p.willTest ? '<p>' + t('cortex.forja.antesRecomendarEuTesto') + '</p>' : '';
      const colateral = p.colateral ? `<p class="cx-prop-warn">${escapeHtml(p.colateral)} ${t('cortex.forja.responda')}</p>` : '';
      return `<article class="cx-prop" data-s="${escapeHtml(status)}"><small>${escapeHtml(PROP_CAT[p.category] || t('cortex.forja.otimizacao'))} · ${escapeHtml(PROP_STATUS[status])}</small>
        <strong>${escapeHtml(p.title || '')}</strong>${note}${colateral}
        ${(p.evidence || []).length ? `<ul>${p.evidence.slice(0, 5).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
        <div class="cx-actions"><button type="button" class="btn sm" data-prop-open="${escapeHtml(p.id)}">${t('cortex.forja.verPlano')}</button></div></article>`;
    };
    host.innerHTML = `<header class="section-head"><div><h2 id="cx-proposals-t">${t('cortex.forja.propostasCortex')}</h2><p>${t('cortex.forja.itensPlanoOtimizacaoCortex')}</p></div></header>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : `<p class="cx-empty">${t('cortex.forja.aindaNaoHaPlano')}</p>`}`;
  }
  /* ---------- Descobertas da IA na internet (0.11.14): o que ela achou e o que o Cortex fez com cada ideia ---------- */
  const DISC_STATUS = { get 'na-fila'() { return t('cortex.forja.filaLaboratorio'); }, get testado() { return t('cortex.forja.testadoNestePc'); }, get 'acima-do-risco'() { return t('cortex.forja.precisaModoExtremo'); }, get 'so-internet'() { return t('cortex.forja.soInternet'); }, get vencida() { return t('cortex.forja.dicaVencida'); }, get observando() { return t('cortex.forja.esperandoVoceLiberarTestes'); }, get ideia() { return t('cortex.forja.ideiaGuardadaForja'); } };
  const NOTA_DA_ORIGEM = { 'so-internet': 'cortex.forja.esperaSinalDaqui', vencida: 'cortex.forja.esperaDicaNova' };
  const DISC_VERDICT = { get melhorou() { return t('cortex.forja.ganhou'); }, get piorou() { return t('cortex.forja.piorou'); }, get 'sem-diferenca'() { return t('cortex.forja.naoMudouAlemRuido'); }, get misto() { return t('cortex.forja.deuMisto'); } };
  function renderDiscoveries() {
    const host = $id('cx-discoveries');
    if (!host) return;
    host.hidden = !has('cortexDiscoveries');
    if (host.hidden) return;
    const d = cx.discoveries || {};
    const list = Array.isArray(d.items) ? d.items : [];
    const card = (i) => {
      const status = DISC_STATUS[i.status] ? i.status : 'ideia';
      const pctTxt = Number.isFinite(i.delta) ? ` (${pctComSinal(i.delta)})` : '';
      const note = status === 'testado' ? t('cortex.forja.noTeste', { ajuste: i.label, resultado: DISC_VERDICT[i.verdict] || t('cortex.forja.medido'), delta: pctTxt })
        : status === 'na-fila' ? t('cortex.forja.sabeProvar', { ajuste: i.label, risco: i.risco })
          : status === 'acima-do-risco' ? t('cortex.forja.acimaRisco', { ajuste: i.label, risco: i.risco })
            : NOTA_DA_ORIGEM[status] ? t(NOTA_DA_ORIGEM[status], { ajuste: i.label })
            : status === 'observando' ? t('cortex.forja.soObserva', { ajuste: i.label })
              : t('cortex.forja.laboratorioAindaNaoSabe');
      const fonte = window.NexoFontes.fonteDe(i.fonte);
      return `<article class="cx-prop cx-disc" data-s="${escapeHtml(status)}"><small>${escapeHtml(DISC_STATUS[status])}${fonte?.oficial ? ` · ${escapeHtml(t('cortex.forja.fonteOficial'))}` : ''}</small>
        <strong>${escapeHtml(i.titulo || '')}</strong>${i.porque ? `<p>${escapeHtml(i.porque)}</p>` : ''}
        <p class="cx-disc-note">${escapeHtml(note)}</p>${!i.ajuste && i.como ? `<p class="cx-disc-how">${escapeHtml(i.como)}</p>` : ''}
        ${fonte ? `<div class="cx-actions"><button type="button" class="btn sm" data-disc-fonte="${escapeHtml(i.fonte)}">${t('cortex.forja.fonte', { site: fonte.nome })}</button></div>` : ''}</article>`;
    };
    const when = d.at ? window.NexoI18n.fmtDate(d.at, { day: '2-digit', month: 'short' }).replace(/\.$/, '') : null;
    const empty = d.ativo
      ? t('cortex.forja.pcParadoIaProcura')
      : t('cortex.forja.conecteIaNuvemOpenrouter');
    host.innerHTML = `<header class="section-head"><div><h2 id="cx-discoveries-t">${t('cortex.forja.descobertasIaInternet')}</h2><p>${t('cortex.forja.iaLeInternetDiz')}${when ? ` ${t('cortex.forja.ultimaBusca', { data: escapeHtml(when) })}` : ''}</p></div></header>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : `<p class="cx-empty">${escapeHtml(empty)}</p>`}`;
  }
  /*
   * Teste com reinício preparado pelo Cortex (modo extremo, Windows): serviços, rede ou placa de vídeo, com a guarda
   * pré-voo conferida. Só começa com a pessoa: o botão monta o teste na tela do teste com reinício, que pede a confirmação.
   */
  const GUARD_TEXT = { get ativo() { return t('cortex.forja.gAtivo'); }, get desligado() { return t('cortex.forja.gDesligado'); }, get suspenso() { return t('cortex.forja.gSuspenso'); }, get desconhecido() { return t('cortex.forja.naoDeuLer'); } };
  function renderRebootPlan() {
    const host = $id('cx-reboot');
    if (!host) return;
    const r = cx.rebootPlan || {};
    host.hidden = !has('cortexRebootPlan') || !r.ativo;
    if (host.hidden) return;
    const plan = r.plan;
    const guard = r.guard;
    const head = `<header class="section-head"><div><h2 id="cx-reboot-t">${t('cortex.forja.testeReinicioVocePresente')}</h2><p>${t('cortex.forja.servicosRedePlacaVideo')}</p></div></header>`;
    if (r.rodando) { host.innerHTML = `${head}<p class="cx-empty">${t('cortex.forja.haTesteReinicioAndamento')}</p>`; return; }
    if (!plan) { host.innerHTML = `${head}<p class="cx-empty">${t('cortex.forja.nadaNovoTestarReinicio')}</p>`; return; }
    const lines = plan.changes.map((c) => `<li>${escapeHtml(c.label)}: ${escapeHtml(c.beforeLabel || 'atual')} → ${escapeHtml(c.afterLabel || '')}</li>`).join('');
    const guardLine = guard ? `BitLocker: ${escapeHtml(GUARD_TEXT[guard.bitlocker] || guard.bitlocker)} · Secure Boot: ${escapeHtml(GUARD_TEXT[guard.secureBoot] || guard.secureBoot)} · Boot (BCD): ${t('cortex.forja.nuncaMexe')} ${escapeHtml(guard.motivo || '')}` : '';
    host.innerHTML = `${head}<article class="cx-prop cx-disc cx-reboot-card" data-s="${guard && !guard.ok ? 'acima-do-risco' : 'na-fila'}"><small>${escapeHtml(plan.label)}</small>
      <strong>${plan.changes.length === 1 ? t('cortex.forja.pronto1') : t('cortex.forja.prontoN', { n: plan.changes.length })}</strong><ul class="cx-reboot-list">${lines}</ul>
      ${guardLine ? `<p class="cx-disc-note">${guardLine}</p>` : ''}
      ${guard && !guard.ok ? '' : '<div class="cx-actions"><button type="button" class="btn sm primary" data-reboot-compose>' + t('cortex.forja.montarTeste') + '</button></div>'}</article>`;
  }
  $id('cx-reboot')?.addEventListener('click', (event) => {
    if (!event.target.closest('[data-reboot-compose]')) return;
    const plan = cx.rebootPlan?.plan;
    if (!plan || typeof Nexo.composeRebootTest !== 'function') { showToast(t('cortex.forja.testeReinicioFuncionaAplicativo')); return; }
    Nexo.go?.('lab');
    Nexo.composeRebootTest(plan.changes.map((c) => ({ item: { id: c.id, label: c.label, values: c.before, current: c.beforeLabel, reboot: c.reboot, admin: c.admin }, option: { values: c.after, label: c.afterLabel } })));
  });
  $id('cx-discoveries')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-disc-fonte]');
    if (!button || !has('cortexOpenFonte')) return;
    bridge.cortexOpenFonte(button.dataset.discFonte).catch(() => showToast(t('cortex.forja.naoConseguiAbrirFonte')));
  });
  $id('cx-proposals')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prop-open]');
    if (!button) return;
    if (Nexo.openOptimizer) Nexo.openOptimizer({ focus: button.dataset.propOpen });
    else showToast(t('cortex.forja.planoOtimizacaoFuncionaAplicativo'));
  });

  $id('cx-tool-ask')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-tool]');
    if (!button || button.disabled || !has('cortexToolAnswer')) return;
    const yes = button.dataset.tool === 'yes';
    setButtonBusy(button, true, yes ? t('cortex.forja.combinado') : t('cortex.forja.tudoBem'));
    let runNow = null;
    try {
      const result = await bridge.cortexToolAnswer(Number(button.dataset.id), yes);
      runNow = result?.ok ? result?.runNow || null : null;
      if (!runNow) showToast(result?.ok ? (yes ? t('cortex.forja.combinadoCortexFazIsso') : t('cortex.forja.tudoBemCortexNao')) : result?.reason || t('cortex.forja.essePedidoJaNao'));
    } catch (error) { showToast(error.message || t('cortex.forja.naoConseguiResponderPedido')); }
    await cx.refresh();
    // Manutenção com administrador: roda agora, pela sala Saúde, com a pessoa na frente (o pedido já foi a confirmação).
    if (runNow) {
      if (runNow.skill === 'sfc') await Nexo.health?.runSfc?.({ skipConfirm: true });
      else await Nexo.health?.optimizeDrive?.(runNow.target, { skipConfirm: true });
      await cx.refresh();
    }
  });
  Object.assign(cx, { renderDiscoveries, renderProposals, renderRebootPlan });
})();
