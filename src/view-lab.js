/*
 * Laboratório (sala do Cortex, a antiga Otimização extrema, beta). Sessões de risco são marcadas em todo o app enquanto
 * rodam. A memória do laboratório (evidência por ajuste, valores que o PC recusou e rodadas) mora na memória eterna do
 * Cortex: o processo principal lê dela antes de rodar e grava nela o que a rodada aprendeu. O 'nexo-lab-v1' do
 * armazenamento local foi migrado uma vez e depois vira só um espelho (para os recursos, a telemetria e a análise
 * profunda, que leem dele). "Recomeçar do zero" faz o motor esquecer sem apagar nada.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const KEY = 'nexo-lab-v1';
  const MIGRATED_KEY = 'nexo-lab-migrado-v1';
  let labView = null; // a memória do lab vinda do Cortex: { ok, evidence, tabu, runs (com os recomeços), totalRuns }
  const STAGES = porIdioma(() => [['preflight', t('cortex.lab.preChecagem')], ['ponto', t('cortex.lab.pontoRestauracao')], ['preparar', t('cortex.lab.ambienteTestes')], ['aquecer', t('cortex.lab.aquecimento')], ['testar', t('cortex.lab.testandoIdeias')], ['combinar', t('cortex.lab.combinacoesIneditas')], ['confirmar', t('cortex.lab.confirmacao')], ['restaurar', t('cortex.lab.restauracao')]]);
  // Nome curto de cada teste do laboratório (cabeçalho da tabela de resultados). Precisa ter TODOS os de NexoLab.BENCHES:
  // faltavam os 4 testes que entraram na 0.8.0 e a tabela mostrava "undefined" (o teste confere).
  const BENCH_SHORT = { get single() { return t('cortex.lab.1Nucleo'); }, get multi() { return t('cortex.lab.todos'); }, get burst() { return t('cortex.lab.rajadas'); }, get frames() { return t('cortex.lab.quadros'); }, get latency() { return t('cortex.lab.latencia'); }, get timer() { return t('cortex.lab.timer'); }, get memory() { return t('cortex.lab.memoria'); }, get aperto() { return t('cortex.lab.memoriaApertada'); }, get disk() { return t('cortex.lab.disco'); }, get network() { return t('cortex.lab.rede'); } };
  const GOAL_NOTE = { get jogos() { return t('cortex.lab.pesaMaisNucleoRajadas'); }, get geral() { return t('cortex.lab.todosTestesPesoParecido'); }, get pesado() { return t('cortex.lab.pesaMaisTodosNucleos'); }, get resposta() { return t('cortex.lab.pesaMaisLatenciaRajadas'); } };
  const VERDICT_TONE = { melhorou: 'risk-baixo', piorou: 'risk-alto', misto: 'risk-moderado', recusado: 'risk-moderado' };
  const NOVELTY = { get 'inedito-aqui'() { return t('cortex.lab.ineditoNestePc'); }, get 'pouco-conhecido'() { return t('cortex.lab.poucoConhecido'); }, get conhecido() { return t('cortex.lab.conhecido'); }, get raro() { return t('cortex.lab.quaseNinguemMexe'); } };
  const options = { autonomy: 'assistido', allowRisk: 'moderado', maxArms: 8, goal: 'jogos', combos: 2, budgetMin: 30 };
  let space = [];
  let live = null;
  let lastPre = null; // última conferência deste PC (para mostrar o espaço que ele aceita de verdade)

  const memory = () => { const stored = readJSON(KEY, null); return { evidence: stored?.evidence || {}, tabu: Array.isArray(stored?.tabu) ? stored.tabu : [], runs: Array.isArray(stored?.runs) ? stored.runs : [] }; };
  const saveMemory = (value) => writeJSON(KEY, { evidence: value.evidence, tabu: value.tabu, runs: value.runs.slice(0, 15) });
  const migrated = () => { try { return Boolean(localStorage.getItem(MIGRATED_KEY)); } catch { return false; } };
  /**
   * Relê a memória do lab no Cortex e atualiza o espelho local. Só depois da migração: antes dela, o armazenamento local
   * ainda é o original e não pode ser trocado.
   */
  async function refreshMirror() {
    if (!bridge?.cortexLabMemory) return null;
    try { labView = await bridge.cortexLabMemory(); } catch { labView = null; }
    // O processo principal pode ter migrado no começo de uma rodada: a marca local segue a memória do Cortex.
    if (labView?.migrated && !migrated()) { try { localStorage.setItem(MIGRATED_KEY, String(Date.now())); } catch { /* só nesta sessão */ } }
    if (labView?.ok && migrated()) writeJSON(KEY, { evidence: labView.evidence, tabu: labView.tabu, runs: labView.runs.filter((run) => !run.recomeco).slice(0, 15) });
    return labView;
  }
  /** Migração única: o 'nexo-lab-v1' entra na memória do Cortex (lá não duplica); o local não é apagado. */
  async function migrateOnce() {
    try {
      if (migrated() || !bridge?.cortexMigrateLab) return;
      const result = await bridge.cortexMigrateLab(readJSON(KEY, null) || {});
      if (result?.ok === true) localStorage.setItem(MIGRATED_KEY, String(Date.now()));
    } catch { /* tenta de novo na próxima abertura */ }
  }
  // A otimização do PC roda o laboratório também: lê e guarda a mesma memória (o que já foi testado neste PC). O
  // processo principal já gravou na memória do Cortex; aqui só o espelho local é atualizado.
  Nexo.labMemory = () => memory();
  Nexo.labSaveMemory = (value) => { if (labView?.ok && migrated()) { void refreshMirror().then(() => { renderKnobs(); renderHistory(); }); } else saveMemory(value); };
  const temp = (value) => (Number.isFinite(value) ? `${value > 0 ? '+' : ''}${numeroFixo(value)} °C` : '—');
  const signed = (value) => (Number.isFinite(value) ? pctComSinal(value) : '—');
  const when = (at) => window.NexoI18n.fmtDate(at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const verdictChip = (verdict) => `<span class="chip ${VERDICT_TONE[verdict] || ''}">${escapeHtml(NexoLab.verdictText(verdict))}</span>`;
  const knobLabel = (id) => space.find((knob) => knob.id === id)?.label || NexoLab.knob(id)?.label || id;
  const valueText = (id, value) => { const knob = NexoLab.knob(id); return knob ? NexoLab.valueLabel(knob, value) : String(value); };

  function setRisk(on) {
    Nexo.state.labRunning = on;
    document.body.classList.toggle('risk-session', on);
    document.getElementById('risk-banner').hidden = !on;
    if (on) setAppStatus(t('cortex.lab.laboratorioMedindo'));
    Promise.resolve(bridge?.updatePresence?.(on ? { kind: 'lab' } : null)).catch(() => {});
  }

  /* ---------- Espaço de ajustes e histórico ---------- */
  function renderKnobs() {
    const { evidence, tabu } = memory();
    const list = space.length ? space : NexoLab.spaceFor(Nexo.platform === 'linux' ? 'linux' : 'win32');
    // Depois de "Só conferir", os números passam a ser os deste PC (o que o powercfg aceita, sem núcleos híbridos se não houver).
    const support = lastPre?.knobs ? Object.fromEntries(Object.entries(lastPre.knobs).filter(([, info]) => info.available)) : null;
    const baseline = support ? Object.fromEntries(Object.entries(support).map(([id, info]) => [id, info.current])) : null;
    const stats = NexoLab.spaceStats({ allowRisk: 'alto', platform: Nexo.platform === 'linux' ? 'linux' : 'win32', support, baseline, hybrid: lastPre ? lastPre.hybrid : null });
    const testedArms = Object.entries(evidence).filter(([key, item]) => !key.startsWith('combo:') && item?.n).length;
    const testedCombos = Object.entries(evidence).filter(([key, item]) => key.startsWith('combo:') && item?.n).length;
    const statsBox = document.getElementById('lab-space-stats');
    if (statsBox) statsBox.innerHTML = `<div><strong>${stats.knobs}</strong><span>${t(support ? 'cortex.lab.ajustesNestePc' : 'cortex.lab.ajustesRotulo')}</span></div><div><strong>${stats.options}</strong><span>${t(support ? 'cortex.lab.opcoesNestePc' : 'cortex.lab.opcoesRotulo')}</span></div><div><strong>10<sup>${String(Math.floor(stats.log10))}</sup></strong><span>${t('cortex.lab.combinacoesPossiveis')}</span></div><div><strong>${testedArms + testedCombos}</strong><span>${t('cortex.lab.testadasNestePc')}</span></div>`;
    const groups = new Map();
    for (const knob of list) { const id = knob.group || 'desempenho'; if (!groups.has(id)) { groups.set(id, []); } groups.get(id).push(knob); }
    // Depois da conferência: o que este PC não tem (ou não usa) aparece apagado e não conta nas opções.
    const usable = (knob) => !lastPre?.knobs || (lastPre.knobs[knob.id]?.available && !(knob.hybrid && lastPre.hybrid === false));
    const knobItem = (knob) => {
      const testedValues = Object.entries(evidence).filter(([key]) => key.startsWith(`${knob.id}=`));
      const blocked = tabu.filter((key) => key.startsWith(`${knob.id}=`));
      const [best] = testedValues.filter(([, item]) => item.wins).sort((x, y) => y[1].mean - x[1].mean);
      const riskTone = knob.risk === 'alto' ? 'risk-alto' : knob.risk === 'moderado' ? 'risk-moderado' : 'risk-baixo';
      const benches = (knob.affects || []).map((bench) => BENCH_SHORT[bench]).filter(Boolean).join(', ');
      const missingChip = usable(knob) ? '' : `<span class="chip">${lastPre.knobs[knob.id]?.available ? t('cortex.lab.processadorNaoTemNucleos') : t('cortex.lab.naoExisteNestePc')}</span>`;
      const benchChip = benches ? `<span class="chip">${t('cortex.lab.medidoPor', { testes: escapeHtml(benches) })}</span>` : '';
      const bestChip = best ? `<span class="chip risk-baixo">${t('cortex.lab.melhorValor', { valor: escapeHtml(valueText(knob.id, Number(best[0].split('=')[1]))), ganho: signed(best[1].mean) })}</span>` : '';
      const blockedChip = blocked.length ? `<span class="chip risk-alto">${plural('cortex.lab.bloqueados', blocked.length)}</span>` : '';
      return `<li class="${usable(knob) ? '' : 'knob-missing'}"><div><strong>${escapeHtml(knob.label)}</strong><span class="muted">${escapeHtml(knob.what)}</span></div>
          <div class="chips-row"><span class="chip ${riskTone}">${textoRisco(knob.risk)}</span><span class="chip">${NOVELTY[knob.novelty] || knob.novelty}</span>${knob.hidden ? '<span class="chip">' + t('cortex.lab.ocultoWindows') + '</span>' : ''}${knob.hybrid ? '<span class="chip">' + t('cortex.lab.soProcessadoresP') + '</span>' : ''}${knob.senha ? `<span class="chip">${t('cortex.lab.linuxPedeSenha')}</span>` : ''}${missingChip}${benchChip}
          <span class="chip">${t('cortex.lab.valoresTestados', { n: testedValues.length, total: knob.values.length })}</span>${bestChip}${blockedChip}</div></li>`;
    };
    const groupBlock = ([groupId, knobs]) => {
      const info = NexoLab.GROUPS?.[groupId] || { label: groupId, hint: '' };
      const optionCount = knobs.filter(usable).reduce((sum, knob) => sum + NexoLab.supportedValues(knob, lastPre?.knobs?.[knob.id]).length, 0);
      const missing = knobs.filter((knob) => !usable(knob)).length;
      const tested = knobs.reduce((sum, knob) => sum + Object.keys(evidence).filter((key) => key.startsWith(`${knob.id}=`)).length, 0);
      const missingText = missing ? ` · ${t('cortex.lab.naoValemNestePc', { missing })}` : '';
      const testedText = tested ? ` · ${plural('cortex.lab.nTestadas', tested)}` : '';
      return `<details class="knob-group"><summary><strong>${escapeHtml(info.label)}</strong><span class="muted">${plural('cortex.lab.nAjustes', knobs.length - missing)} · ${plural('cortex.lab.nOpcoes', optionCount)}${missingText}${testedText}</span></summary><p class="muted">${escapeHtml(info.hint || '')}</p><ul class="knobs">${knobs.map(knobItem).join('')}</ul></details>`;
    };
    document.getElementById('lab-knobs').innerHTML = [...groups].map(groupBlock).join('');
  }

  function renderHistory() {
    const runs = labView?.ok ? labView.runs : memory().runs;
    const box = document.getElementById('lab-history');
    const historyItem = (run) => {
      if (run.recomeco) return `<li class="risk-run"><div><strong>${t('cortex.lab.laboratorioRecomecouZero')}</strong><span class="muted">${t('cortex.lab.evidenciaBloqueiosAntesContinuam', { at: when(run.at) })}</span></div></li>`;
      const combos = run.combos ? ` ${plural('cortex.lab.combinacoesIneditas', run.combos)}` : '';
      return `<li class="risk-run"><div><strong>${escapeHtml(run.headline)}</strong><span class="muted">${when(run.at)}, ${plural('cortex.lab.ideias', Number(run.arms) || 0)}${combos}. ${run.autonomy === 'autonomo' ? t('cortex.lab.modoAutonomo') : t('cortex.lab.modoAssistido')}${run.adopted ? `, ${t('cortex.lab.adotado')}` : ''}</span></div>${verdictChip(run.verdict)}</li>`;
    };
    const more = labView?.ok && labView.totalRuns > runs.filter((run) => !run.recomeco).length ? `<li class="empty">${plural('cortex.lab.rodadasAntigas', labView.totalRuns - runs.filter((run) => !run.recomeco).length)}</li>` : '';
    box.innerHTML = runs.length ? runs.map(historyItem).join('') + more
      : '<li class="empty">' + t('cortex.lab.nenhumaSessaoRiscoAinda') + '</li>';
  }

  /* ---------- Formulário ---------- */
  function updateForm() {
    const ack = document.getElementById('lab-ack').checked;
    const phrase = fraseDoRisco(document.getElementById('lab-phrase').value) === NexoLab.CONSENT_PHRASE;
    document.getElementById('lab-start').disabled = !(ack && phrase) || Nexo.state.labRunning;
    setText('lab-autonomy-note', options.autonomy === 'autonomo' ? t('cortex.lab.testaConfirmaAdotaSozinho') : t('cortex.lab.testaRecomendaVoceDecide'));
    setText('lab-goal-note', GOAL_NOTE[options.goal] || '');
    setText('lab-risk-note', options.allowRisk === 'alto' ? t('cortex.lab.incluiProcessadorNuncaDorme') : options.allowRisk === 'baixo' ? t('cortex.lab.soAjustesRiscoBaixo') : '');
    setText('lab-estimate', t('cortex.lab.levaCercaMinutosLimite', { estimateMinutes: estimateMinutes(), budgetText: budgetText() }));
  }
  /** Limite de tempo escolhido, para as frases ("2 h" ou "45 min"). */
  function budgetText() {
    return options.budgetMin >= 120 ? t('common.tempo.h', { h: 2 }) : t('common.tempo.min', { min: options.budgetMin });
  }
  /** Estimativa: triagem de 2 pares por ideia (um terço ganha mais pares), combinações com 3 e a confirmação com 5. */
  function estimateMinutes() {
    const side = (benches) => 1.5 + benches * 1.4;
    const seconds = 40 + options.maxArms * (2 * 2 * side(2.4)) * 1.3 + options.combos * (3 * 2 * side(3)) + 5 * 2 * side(3);
    return Math.max(3, Math.min(options.budgetMin, Math.round(seconds / 60)));
  }
  /** Linux: os ajustes que pedem a senha do sistema só entram se a pessoa marcar. */
  const comSenha = () => Nexo.platform === 'linux' && document.getElementById('lab-senha').checked;
  function formError(message) { const box = document.getElementById('lab-form-error'); box.textContent = message || ''; box.hidden = !message; }

  function bindSegment(attr, key, cast = (value) => value) {
    document.querySelectorAll(`[data-${attr}]`).forEach((button) => button.addEventListener('click', () => {
      options[key] = cast(button.dataset[attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())]);
      document.querySelectorAll(`[data-${attr}]`).forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
      updateForm();
    }));
  }

  /** Pré-checagem da otimização extrema: mostra se dá para rodar agora (tomada, temperatura, carga, ajustes disponíveis). */
  async function check() {
    formError('');
    try {
      const pre = await bridge.labPreflight({ senha: comSenha() });
      // Ajustes de núcleos híbridos (P/E) existem no plano de qualquer PC, mas só valem com núcleos híbridos.
      const hybridOnly = NexoLab.SPACE.filter((knob) => knob.hybrid && pre.knobs?.[knob.id]?.available).length;
      const available = Object.entries(pre.knobs || {}).filter(([id, knob]) => knob.available && !(pre.hybrid === false && NexoLab.knob(id)?.hybrid)).length;
      lastPre = pre;
      renderKnobs();
      const hybridNote = pre.hybrid === false && hybridOnly ? ` ${t('cortex.lab.saoSoNucleosHibridos', { hybridOnly })}` : '';
      const lines = [
        [['win32', 'linux'].includes(pre.platform), t('cortex.lab.sistemaCompativel'), pre.platform === 'linux' ? 'Linux' : pre.platform === 'win32' ? 'Windows' : t('cortex.lab.laboratorioRodaWindowsLinux')],
        [!pre.onBattery, t('cortex.lab.tomada'), pre.onBattery ? t('cortex.lab.ligueCarregador') : 'ok'],
        [Number.isFinite(pre.tempC) && pre.tempC < 80, t('cortex.lab.temperaturaProcessador'), Number.isFinite(pre.tempC) ? `${Math.round(pre.tempC)} °C` : t('cortex.lab.semLeituraSemEla')],
        [!(pre.cpuLoad >= 50), t('cortex.lab.processadorLivre'), Number.isFinite(pre.cpuLoad) ? t('cortex.lab.ocupado', { pct: Math.round(pre.cpuLoad) }) : '?'],
        [available > 0, t('cortex.lab.ajustesDisponiveis'), `${t('cortex.lab.nDeTotal', { n: available, total: pre.platform === 'linux' ? NexoLab.LINUX_SPACE.length : NexoLab.SPACE.length })}${hybridNote}`],
        [!pre.pending, t('cortex.lab.semTestePendente'), pre.pending ? t('cortex.lab.recupereAnteriorPrimeiro') : 'ok']
      ];
      const checkItem = ([ok, label, detail]) => `<li class="${ok ? 'ok' : 'no'}"><b>${ok ? '✓' : '✕'}</b><span>${escapeHtml(label)}</span><small>${escapeHtml(detail)}</small></li>`;
      Nexo.dialog({ title: t('cortex.lab.rodarAgora'), html: `<ul class="checks">${lines.map(checkItem).join('')}</ul>`, actions: [{ id: 'ok', label: t('window.close'), tone: 'primary' }] });
    } catch (error) { formError(error.message || t('cortex.lab.naoConseguiConferir')); }
  }

  /* ---------- Execução ao vivo ---------- */
  function renderSteps(current) {
    const index = STAGES.findIndex(([id]) => id === current);
    document.getElementById('lab-steps').innerHTML = STAGES.map(([id, label], i) => `<li class="${i < index ? 'done' : i === index ? 'now' : ''}"><i></i>${label}</li>`).join('');
  }
  function renderArms() {
    const armRow = (arm) => `<tr><td>${escapeHtml(arm.label)} <span class="chip">${NOVELTY[arm.novelty] || ''}</span></td><td>${escapeHtml(arm.fromLabel)} → ${escapeHtml(arm.valueLabel)}</td><td>${signed(arm.compositeDelta)}</td><td class="nowrap">${temp(arm.tempDelta)}</td><td>${verdictChip(arm.verdict)}</td></tr>`;
    document.getElementById('lab-arms').innerHTML = live.arms.length ? `<table class="exp"><thead><tr><th>${t('cortex.lab.ideia')}</th><th>${t('cortex.lab.dePara')}</th><th>${t('cortex.lab.ganhoCol')}</th><th>${t('cortex.lab.tempCol')}</th><th>${t('cortex.lab.vereditoCol')}</th></tr></thead><tbody>${live.arms.map(armRow).join('')}</tbody></table>` : '';
  }
  /** Recebe os eventos da sessão de risco em andamento (etapa, progresso, ideias testadas) e atualiza a tela. */
  function onEvent(event) {
    if (!live) return;
    if (event.type === 'stage') {
      renderSteps(event.stage);
      setText('lab-run-title', STAGES.find(([id]) => id === event.stage)?.[1] || t('cortex.lab.concluindo'));
      setText('lab-run-detail', event.detail || '');
      if (event.stage === 'testar') live.armIndex += 1;
    }
    if (event.type === 'log') {
      const item = document.createElement('li');
      item.innerHTML = `<time>${window.NexoI18n.fmtDate(event.t, { timeStyle: 'medium' })}</time><span>${escapeHtml(event.message)}</span>`;
      document.getElementById('lab-log').prepend(item);
      const match = /Ideias escolhidas para hoje: (.*)\./.exec(event.message);
      if (match) live.totalArms = match[1].split(';').length;
    }
    if (event.type === 'stage' && event.stage === 'combinar') live.comboIndex += 1;
    if (event.type === 'stage' && event.stage === 'confirmar') live.confirmIndex += 1;
    if (event.type === 'trial') {
      const total = Math.max(1, live.totalArms + options.combos + 1);
      const step = event.pair / event.pairs;
      const done = live.confirmIndex ? live.totalArms + options.combos + Math.min(1, step) : live.comboIndex ? live.totalArms + live.comboIndex - 1 + step : Math.max(0, live.armIndex - 1) + step;
      document.getElementById('lab-progress').style.width = `${Math.min(100, (done / total) * 100).toFixed(1)}%`;
    }
    if (event.type === 'arm') { live.arms.push(event.arm); renderArms(); }
    if (event.type === 'combo') { live.arms.push({ label: t('cortex.lab.combinacaoInedita'), fromLabel: 'original', valueLabel: event.combo.label, novelty: 'inedito-aqui', compositeDelta: event.combo.compositeDelta, tempDelta: event.combo.tempDelta, verdict: event.combo.verdict }); renderArms(); }
  }

  /** Começa a sessão de risco depois da confirmação final, com o consentimento e as opções escolhidas. */
  async function startRun() {
    formError('');
    const consent = { acknowledged: document.getElementById('lab-ack').checked, phrase: fraseDoRisco(document.getElementById('lab-phrase').value) };
    if (Nexo.sessions?.isRecording?.()) { formError(t('cortex.lab.pareSessaoObservacaoAntes')); return; }
    const final = await Nexo.confirm({ title: t('cortex.lab.comecarSessaoRisco'), body: t('cortex.lab.nexoVaiTestarAjustes'), items: [t(options.autonomy === 'autonomo' ? 'cortex.lab.autonomiaAutonoma' : 'cortex.lab.autonomiaAssistida'), t('cortex.lab.objetivoNome', { nome: NexoLab.GOALS?.[options.goal]?.label || options.goal }), t({ baixo: 'cortex.lab.riscoSoBaixo', alto: 'cortex.lab.riscoTudo' }[options.allowRisk] || 'cortex.lab.riscoAteModerado'), t(document.getElementById('lab-wild').checked ? 'cortex.lab.limitesComRadical' : 'cortex.lab.limites', { maxArms: options.maxArms, combos: options.combos, budgetText: budgetText() }), document.getElementById('lab-restore').checked ? t('cortex.lab.pontoRestauracaoExigidoWindows') : t('cortex.lab.pontoRestauracaoDispensadoVoce')], confirmLabel: t('cortex.lab.comecar'), tone: 'danger' });
    if (!final) return;
    const mem = memory();
    live = { arms: [], armIndex: 0, comboIndex: 0, confirmIndex: 0, totalArms: options.maxArms };
    setRisk(true);
    document.getElementById('lab-form').hidden = true;
    document.getElementById('lab-result').hidden = true;
    document.getElementById('lab-run').hidden = false;
    document.getElementById('lab-log').replaceChildren();
    document.getElementById('lab-arms').replaceChildren();
    document.getElementById('lab-progress').style.width = '0%';
    renderSteps('preflight');
    let result = null;
    try {
      result = await bridge.runLab({ ...options, senha: comSenha(), wild: document.getElementById('lab-wild').checked, consent, requireRestorePoint: document.getElementById('lab-restore').checked, evidence: mem.evidence, tabu: mem.tabu, runs: mem.runs });
    } catch (error) {
      result = { status: 'aborted', reason: error.message || t('cortex.lab.falhaInesperada'), arms: [], combos: [], log: [], riskSession: true, startedAt: Date.now(), evidence: mem.evidence, tabu: mem.tabu };
    } finally { setRisk(false); setAppStatus(t('cortex.lab.monitoramentoAtivo')); }
    finishRun(result, mem);
  }

  function headlineOf(result) {
    if (result.restoreFailed) return t('cortex.lab.naoConseguiVoltarPlano');
    if (result.status === 'cancelled') return t('cortex.lab.canceladoVoceTudoVoltou');
    if (result.status === 'aborted') return result.reason ? t('cortex.lab.interrompidoMotivo', { motivo: result.reason }) : t('cortex.lab.interrompidoSemMotivo');
    if (result.combination?.verdict === 'melhorou') return t('cortex.lab.ganhoConfirmado', { ganho: signed(result.combination.compositeDelta) });
    if (result.arms.some((arm) => arm.verdict === 'melhorou')) return t('cortex.lab.houveSinalGanhoMas');
    return t('cortex.lab.nadaMudouAcimaRuido');
  }

  /**
   * Fecha a sessão de risco: registra no Diário e mostra o resultado. O que ela aprendeu o processo principal já gravou
   * na memória do Cortex (e, concluída, como prova experimental no mapa); aqui o espelho local é atualizado. Sem o
   * Cortex (memória que não abriu), guarda no armazenamento local como antes.
   */
  function finishRun(result, mem) {
    live = null;
    result.combos = Array.isArray(result.combos) ? result.combos : [];
    if (labView?.ok && migrated()) void refreshMirror().then(() => { renderKnobs(); renderHistory(); });
    else {
      const runs = [{ at: result.startedAt || Date.now(), headline: headlineOf(result), verdict: result.combination?.verdict || (result.status === 'completed' ? 'sem-diferenca' : 'inconclusivo'), arms: result.arms.length, combos: result.combos.length, autonomy: result.autonomy, adopted: Boolean(result.adopted) }, ...mem.runs];
      saveMemory({ evidence: result.evidence || mem.evidence, tabu: result.tabu || mem.tabu, runs });
    }
    const deltaSuffix = (item) => (Number.isFinite(item.compositeDelta) ? `, ${signed(item.compositeDelta)}` : '');
    const tested = [...result.arms.map((arm) => `${arm.label}: ${arm.fromLabel} → ${arm.valueLabel} (${NexoLab.verdictText(arm.verdict)}${deltaSuffix(arm)})`),
      ...result.combos.map((combo) => t('cortex.lab.combinacaoInedita2', { label: combo.label, verdict: NexoLab.verdictText(combo.verdict), combo: deltaSuffix(combo) }))];
    const testedText = tested.length ? `Testado: ${tested.join('; ')}.` : '';
    if (result.status !== 'aborted' || result.arms.length || result.restorePoint) {
      Nexo.journal.record({ actionId: 'lab-session', title: t('cortex.lab.sessaoRiscoLaboratorio'), risk: 'moderado', reversible: false, riskSession: true, status: result.restoreFailed ? 'failed' : 'applied',
        authorization: t('cortex.lab.consentimentoReforcadoFraseDigitada'), before: result.baseline, after: result.adopted ? result.adopted.config : null,
        detail: `${headlineOf(result)}. ${testedText} ${result.restoreFailed ? t('cortex.lab.restauracaoFalhouNexoTenta') : t('cortex.lab.planoOriginalRestauradoFim')}` });
    }
    if (result.adopted) {
      registrarAdocao(result.adopted, t('cortex.lab.planoAjustadoPeloLaboratorio'), t('cortex.lab.modoAutonomoLaboratorioConsentimento'));
      Nexo.loadPower?.();
    }
    Nexo.emit('journal');
    recordActivity('sessao-de-risco-laboratorio', headlineOf(result));
    document.getElementById('lab-run').hidden = true;
    const box = document.getElementById('lab-result');
    const combo = result.combination;
    const canAdopt = result.status === 'completed' && !result.adopted && combo?.verdict === 'melhorou';
    let stateNote = t('cortex.lab.planoOriginalAtivoNovo');
    if (result.restoreFailed) stateNote = t('cortex.lab.atencaoUseRecuperarAgora');
    else if (result.adopted) stateNote = result.adopted.guid ? t('cortex.lab.adotadoComoPlanoDesfazer', { name: escapeHtml(result.adopted.name) }) : t('cortex.lab.linuxAdotadosDesfazer');
    const armsTable = resultTable(result.arms.map((arm) => ({ name: arm.label, change: `${arm.fromLabel} → ${arm.valueLabel}`, ...arm })), t('cortex.lab.ideia'));
    const combosTable = resultTable(result.combos.map((item) => ({ name: item.wild ? t('cortex.lab.exploracaoRadical2') : t('cortex.lab.combinacao'), change: item.label, ...item })), t('cortex.lab.tipo'));
    const combosBlock = result.combos.length ? `<h4 class="lab-subhead">${t('cortex.lab.combinacoesIneditasN', { n: result.combos.length })}</h4>${combosTable}` : '';
    const comboKnob = (key) => { const [id, value] = key.split('='); return escapeHtml(`${knobLabel(id)} → ${valueText(id, Number(value))}`); };
    const comboBlock = combo ? `<div class="combo"><strong>${plural('cortex.lab.combinacaoRetestada', combo.replicates)}</strong> ${combo.knobs.map(comboKnob).join(' + ')} · ${verdictChip(combo.verdict)} ${signed(combo.compositeDelta)}</div>` : '';
    const logItem = (line) => `<li><time>${window.NexoI18n.fmtDate(line.t, { timeStyle: 'medium' })}</time><span>${escapeHtml(line.message)}</span></li>`;
    box.innerHTML = `<div class="sheet-head"><div><span class="badge risk">${t('cortex.lab.sessaoRisco')} ${when(result.startedAt || Date.now())}</span><h3>${escapeHtml(headlineOf(result))}</h3>
        <p class="muted">${stateNote}</p></div></div>
      ${armsTable}
      ${combosBlock}
      ${comboBlock}
      <details class="lab-details"><summary>${plural('cortex.lab.registroLinhas', result.log?.length || 0)}</summary><ol class="lab-log">${(result.log || []).map(logItem).join('')}</ol></details>
      <p class="muted">${t('cortex.lab.comoLerGanhoMediana')}</p>
      <div class="btn-row">${canAdopt ? '<button class="btn primary" type="button" id="lab-adopt">' + t('cortex.lab.adotarCombinacao') + '</button>' : ''}${result.restoreFailed ? '<button class="btn danger" type="button" id="lab-recover-now">' + t('cortex.lab.recuperarAgora') + '</button>' : ''}<button class="btn" type="button" id="lab-again">${t('cortex.lab.novaSessao')}</button></div>`;
    box.hidden = false;
    document.querySelector('.lab-split')?.classList.add('wide-result'); // a tabela precisa da largura toda
    document.getElementById('lab-again').addEventListener('click', resetForm);
    document.getElementById('lab-recover-now')?.addEventListener('click', recover);
    document.getElementById('lab-adopt')?.addEventListener('click', async () => {
      const ok = await Nexo.confirm({ title: t('cortex.lab.adotarCombinacao2'), body: t(Nexo.platform === 'linux' ? 'cortex.lab.linuxAdotarExplica' : 'cortex.lab.nexoCriaPlanoNovo'), confirmLabel: t('cortex.lab.adotar') });
      if (!ok) return;
      try {
        await Nexo.loadPower?.();
        const adopted = await bridge.adoptLab(combo.config);
        registrarAdocao(adopted, t('cortex.lab.planoAjustadoPeloLaboratorio2'), t('cortex.lab.confirmacaoInterfaceDepoisSessao'), [{ tipo: 'conjunto', pct: combo.compositeDelta }]);
        Nexo.emit('journal');
        Nexo.loadPower?.();
        showToast(adopted.guid ? t('cortex.lab.planoAtivo', { name: adopted.name }) : t('cortex.lab.linuxAjustesAdotados'));
        document.getElementById('lab-adopt').remove();
      } catch (error) { showToast(error.message || t('cortex.lab.naoFoiPossivelAdotar')); }
    });
    renderKnobs();
    renderHistory();
  }

  /** No Linux, uma adoção pode trazer ajustes além do perfil de energia; cada parte volta pelo Diário. */
  function registrarAdocao(adotado, title, authorization, ganhos) {
    if (adotado.guid) Nexo.journal.record({ actionId: 'power-plan-switch', title, risk: 'moderado', reversible: true, riskSession: true, authorization, before: adotado.before, after: { guid: adotado.guid, name: adotado.name }, ganhos });
    if (adotado.itens?.length) Nexo.labLinux.registrar(adotado.itens, authorization, adotado.guid ? [] : ganhos);
  }

  /** Tabela de resultados com uma coluna por teste usado na sessão (1 núcleo, todos, rajadas, latência, disco). */
  function resultTable(rows, firstColumn) {
    if (!rows.length) return '';
    const benches = NexoLab.BENCHES.filter((bench) => rows.some((row) => row.results?.[bench]));
    // Melhores primeiro: o que ganhou aparece no topo, o inconclusivo no fim.
    const order = { melhorou: 0, misto: 1, 'sem-diferenca': 2, piorou: 3, inconclusivo: 4 };
    rows = [...rows].sort((a, b) => (order[a.verdict] ?? 5) - (order[b.verdict] ?? 5) || (b.compositeDelta ?? -99) - (a.compositeDelta ?? -99));
    const benchHead = (bench) => `<th>${escapeHtml(BENCH_SHORT[bench] || bench)}</th>`;
    const benchCell = (row) => (bench) => {
      const measured = row.results?.[bench];
      const value = measured ? `${signed(measured.deltaPct)}<small> ±${numeroFixo(measured.noisePct ?? 0)}</small>` : '—';
      // Só ganha cor o que passou do ruído: o resto é diferença que a medição não consegue afirmar.
      const tone = measured && ['melhorou', 'piorou'].includes(measured.verdict) ? ` class="delta ${measured.verdict}"` : '';
      return `<td${tone}>${value}</td>`;
    };
    // Ganho com um custo pequeno num teste de peso baixo: o custo fica escrito embaixo do veredito.
    const costNote = (row) => (row.verdict === 'melhorou' && row.losses?.length ? `<small class="muted cost-note">${escapeHtml(t('cortex.lab.custoEm', { testes: row.losses.map((bench) => BENCH_SHORT[bench] || bench).join(', ') }))}</small>` : '');
    const tableRow = (row) => `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.change)}</td>${benches.map(benchCell(row)).join('')}<td>${signed(row.compositeDelta)}</td><td class="nowrap">${temp(row.tempDelta)}</td><td>${verdictChip(row.verdict)}${costNote(row)}</td></tr>`;
    return `<div class="table-scroll"><table class="exp"><thead><tr><th>${firstColumn}</th><th>${t('cortex.lab.dePara')}</th>${benches.map(benchHead).join('')}<th>${escapeHtml(t('cortex.lab.ganhoObjetivo', { objetivo: NexoLab.GOALS?.[options.goal]?.label || t('cortex.lab.composto') }))}</th><th>${t('cortex.lab.tempCol')}</th><th>${t('cortex.lab.vereditoCol')}</th></tr></thead><tbody>${rows.map(tableRow).join('')}</tbody></table></div>`;
  }

  function resetForm() {
    document.querySelector('.lab-split')?.classList.remove('wide-result');
    document.getElementById('lab-result').hidden = true;
    document.getElementById('lab-run').hidden = true;
    document.getElementById('lab-form').hidden = false;
    document.getElementById('lab-phrase').value = '';
    document.getElementById('lab-ack').checked = false;
    updateForm();
  }

  async function recover() {
    try {
      const result = await bridge.recoverLab();
      showToast(result.recovered ? t('cortex.lab.prontoPlanoOriginalAtivo') : t('cortex.lab.naoHaviaTestePendente'));
      Nexo.loadPower?.();
      void refreshStatus();
    } catch (error) { showToast(error.message || t('cortex.lab.naoFoiPossivelRecuperar')); }
  }

  /** Lê o estado do laboratório (espaço de ajustes, recuperação pendente) e atualiza a tela. */
  async function refreshStatus() {
    if (!bridge?.getLabStatus) return;
    try {
      const status = await bridge.getLabStatus();
      space = status.space || [];
      renderKnobs();
      if (status.pending && !Nexo.state.labRunning) formError(t('cortex.lab.testeAnteriorNaoTerminou'));
      const button = document.getElementById('lab-recover-pending');
      if (status.pending && !button) {
        const recoverButton = document.createElement('button');
        recoverButton.className = 'btn sm danger'; recoverButton.type = 'button'; recoverButton.id = 'lab-recover-pending'; recoverButton.textContent = t('cortex.lab.recuperarAgora');
        recoverButton.addEventListener('click', recover);
        document.querySelector('#lab-form .btn-row').append(recoverButton);
      } else if (!status.pending && button) button.remove();
    } catch { /* fora do app desktop */ }
  }

  bindSegment('lab-autonomy', 'autonomy');
  bindSegment('lab-risk', 'allowRisk');
  bindSegment('lab-arms', 'maxArms', Number);
  bindSegment('lab-goal', 'goal');
  bindSegment('lab-combos', 'combos', Number);
  bindSegment('lab-budget', 'budgetMin', Number);
  document.getElementById('lab-ack').addEventListener('change', updateForm);
  document.getElementById('lab-phrase').addEventListener('input', updateForm);
  document.getElementById('lab-start').addEventListener('click', startRun);
  document.getElementById('lab-check').addEventListener('click', check);
  document.getElementById('lab-cancel').addEventListener('click', async () => { setText('lab-run-detail', t('cortex.lab.cancelandoRestaurando')); await bridge.cancelLab(); });
  document.getElementById('lab-forget').addEventListener('click', async () => {
    if (!await Nexo.confirm({ title: t('cortex.lab.recomecarLaboratorioZero'), body: t('cortex.lab.laboratorioVoltaTestarComo'), confirmLabel: t('cortex.lab.recomecar'), tone: 'danger' })) return;
    let ok = false;
    try { ok = Boolean(bridge?.cortexLabRestart && (await bridge.cortexLabRestart())?.ok); } catch { ok = false; }
    if (ok) await refreshMirror();
    // Antes da migração (ou sem o Cortex), a cópia local é a memória do motor: ela também recomeça, sem perder o histórico.
    if (!migrated()) { const mem = memory(); saveMemory({ evidence: {}, tabu: [], runs: mem.runs }); }
    renderKnobs(); renderHistory();
    showToast(t('cortex.lab.laboratorioRecomecouZeroHistorico'));
  });
  bridge?.onLabEvent?.(onEvent);
  bridge?.onLabRecovered?.((info) => {
    Nexo.journal.record({ actionId: 'lab-session', title: t('cortex.lab.recuperacaoAutomaticaLaboratorio'), risk: 'moderado', riskSession: true, detail: t('cortex.lab.testeNaoTerminouNexo', { startedAt: when(info.startedAt || Date.now()), originalName: info.originalName || t('cortex.lab.planoOriginal') }), authorization: t('cortex.lab.automaticaTravaSeguranca') });
    Nexo.emit('journal');
    showToast(t('cortex.lab.nexoEncontrouTesteInterrompido'));
  });
  Nexo.on('sala', (part) => { if (part === 'laboratorio') { void refreshStatus(); void refreshMirror().then(() => { renderKnobs(); renderHistory(); }); } });
  Nexo.commands.push({ get label() { return t('cortex.lab.abrirLaboratorioOtimizacaoExtrema'); }, hint: 'Cortex', run: () => Nexo.go('lab') });
  renderKnobs();
  renderHistory();
  updateForm();
  void migrateOnce().then(refreshMirror).then(() => { renderKnobs(); renderHistory(); });
})();
