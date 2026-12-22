/*
 * "Otimizar este PC" na tela, dentro da parte Análise e otimização do Cortex: o plano que saiu da análise (com o jogo escolhido), a execução com a
 * constelação reagindo (cada estrela carrega enquanto a parte dela é ajustada e acende mais forte quando termina; no
 * fim, um cometa atravessa a carta) e o antes e depois. O plano e a execução ficam no processo principal
 * (src/optimizer.js + electron/optimizer-system.cjs); aqui só desenha e repassa o que a pessoa marcou.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const box = document.getElementById('deep-opt');
  if (!box || !window.NexoOptimizer) return;

  const ctx = { box, bridge };
  ['base', 'resultado', 'achados'].map((nome) => window.NexoPartes[`view-optimizer/${nome}`]).forEach((instalar) => instalar(ctx)); // base, resultado, achados
  const { charge, decorateFindings, esc, ico, metricRows, nova, open, paintRun, pct, pulse, state } = ctx;

  /* ---------------- Conferência depois do reinício ---------------- */
  // Os ajustes que só valem depois de reiniciar são medidos quando a pessoa volta, contra a medição de antes.
  const afterBoot = { info: null, running: false, live: null, result: null };
  function paintAfterBoot() {
    const sheet = document.getElementById('opt-afterboot');
    if (!sheet) return;
    const { info, result } = afterBoot;
    if (!info && !result && !afterBoot.running) { sheet.hidden = true; sheet.innerHTML = ''; return; }
    sheet.hidden = false;
    const head = (title, text) => `<div class="ab-head"><span class="ab-ico">${ico('i-refresh')}</span><div><h3>${esc(title)}</h3><p class="muted">${esc(text)}</p></div></div>`;
    if (afterBoot.running) {
      const m = afterBoot.live?.measure;
      sheet.innerHTML = head(t('cortex.otim.conferindoAjustesDepoisReinicio'), t('cortex.otim.processadorTrabalhaCercaMinuto', { detail: afterBoot.live?.detail || t('cortex.otim.comecando'), m: m ? ` ${t('cortex.otim.rodada', { m: m.round, rounds: m.rounds })}` : '' }));
      return;
    }
    if (result) {
      if (result.status !== 'completed') {
        sheet.innerHTML = `${head(t('cortex.otim.conferenciaNaoTerminou'), result.reason || t('cortex.otim.tenteNovoAlgunsMinutos'))}<div class="ab-actions"><button class="btn sm" type="button" data-afterboot-run>${t('cortex.otim.tentarNovo')}</button></div>`;
        return;
      }
      const undone = result.undone?.length || 0;
      const text = undone ? t('cortex.otim.desfazerValeProximoReinicio', { undone, undone2: undone === 1 ? 'ajuste piorou e foi desfeito' : 'ajustes pioraram e foram desfeitos' }) : t('cortex.otim.medidoMesmoJeitoAntes');
      sheet.innerHTML = `${head(undone ? t('cortex.otim.conferidoDesfizPiorou') : t('cortex.otim.conferidoDepoisReinicio'), text)}${metricRows(result)}<div class="ab-actions">${result.rebootAgain ? '<button class="btn sm primary" type="button" data-afterboot-restart>' + t('cortex.otim.reiniciarAgora') + '</button>' : ''}<button class="btn sm ghost" type="button" data-afterboot-close>Fechar</button></div>`;
      return;
    }
    const when = new Date(info.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    sheet.innerHTML = `${head(t('cortex.otim.faltaConferirOtimizacao', { count: info.count, count2: info.count === 1 ? 'ajuste' : 'ajustes', when }), t('cortex.otim.depoisReiniciarNexoMede', { count: info.count === 1 ? t('cortex.otim.eleSoValia') : t('cortex.otim.elesSoValiam') }))}<div class="ab-actions"><button class="btn sm primary" type="button" data-afterboot-run>${t('cortex.otim.conferirAgora')}</button><button class="btn sm ghost" type="button" data-afterboot-close>Depois</button></div>`;
  }
  function onAfterBootEvent(event) {
    if (!afterBoot.running) return;
    const live = afterBoot.live || (afterBoot.live = {});
    if (event.type === 'stage') live.detail = event.detail;
    else if (event.type === 'measure') live.measure = event;
    paintAfterBoot();
  }

  function onEvent(event) {
    if (event?.scope === 'afterboot') { onAfterBootEvent(event); return; }
    if (!state.running || !state.live || !event) return;
    const live = state.live;
    if (event.type === 'stage') { live.stage = event.stage; live.detail = event.detail; if (event.stage === 'aplicar') charge(); }
    else if (event.type === 'log') { live.log.unshift(event.message); live.log = live.log.slice(0, 7); }
    else if (event.type === 'step') { live.steps[event.id] = event; if (event.status === 'feito' || event.status === 'desfeito') nova(event); }
    else if (event.type === 'measure') live.measure = event;
    else if (event.type === 'lab') {
      const lab = event.event || {};
      if (lab.type === 'stage') live.detail = t('cortex.otim.laboratorio2', { stage: lab.detail || lab.stage });
      if (lab.type === 'trial') { live.lab = lab; pulse('cpu'); }
      if (lab.type === 'arm' && lab.arm) live.log.unshift(t('cortex.otim.laboratorio3', { label: lab.arm.label, valueLabel: lab.arm.valueLabel, verdict: lab.arm.verdict, compositeDelta: Number.isFinite(lab.arm.compositeDelta) ? ' (' + pct(lab.arm.compositeDelta) + ')' : '' }));
    }
    paintRun();
  }
  async function checkAfterBoot() {
    if (Nexo.platform !== 'win32' || !bridge?.afterBootStatus || afterBoot.running) return;
    try { afterBoot.info = await bridge.afterBootStatus(); } catch { afterBoot.info = null; }
    if (afterBoot.info) afterBoot.result = null;
    paintAfterBoot();
  }
  document.addEventListener('click', async (event) => {
    const target = event.target.closest?.('[data-afterboot-run], [data-afterboot-close], [data-afterboot-restart]');
    if (!target || !target.closest('#opt-afterboot')) return;
    if (target.hasAttribute('data-afterboot-close')) { afterBoot.info = null; afterBoot.result = null; paintAfterBoot(); return; }
    if (target.hasAttribute('data-afterboot-restart')) {
      const ok = await Nexo.confirm({ title: t('cortex.otim.reiniciarAgora2'), body: t('cortex.otim.salveEstiverAbertoWindows'), confirmLabel: 'Reiniciar' });
      if (ok) { try { await bridge.restartComputer({}); } catch (error) { showToast(error?.message || t('cortex.otim.naoConseguiReiniciar')); } }
      return;
    }
    afterBoot.running = true;
    afterBoot.live = { detail: t('cortex.otim.conferindoMedirDireito') };
    paintAfterBoot();
    try { afterBoot.result = await bridge.runAfterBoot(); } catch (error) { afterBoot.result = { status: 'aborted', reason: error?.message || t('cortex.otim.naoConseguiConferirAgora') }; }
    afterBoot.running = false;
    if (afterBoot.result?.status === 'completed') afterBoot.info = null;
    paintAfterBoot();
  });
  Nexo.on('view', (view) => { if (view === 'cortex') void checkAfterBoot(); });
  Nexo.decorateFindings = decorateFindings;

  bridge?.onOptimizerEvent?.(onEvent);
  Nexo.openOptimizer = open;
  // Reaberto com a otimização rodando (outra tela, janela recarregada): mostra o progresso.
  bridge?.getOptimizationStatus?.().then((status) => { if (status?.running) showToast(t('cortex.otim.otimizacaoRodandoAbraCortex')); return status; }).catch(() => null);
})();
