/*
 * Sessões de observação (sala Sessões do Cortex): gravar o sistema (1 Hz), a sonda de programas (~5 s) e, se pedido, o
 * FPS; analisar e guardar. Cada sessão vai inteira para a memória eterna do Cortex (o resumo fica para sempre, as séries
 * pesadas vão para a câmera); a lista da sala lê de lá, em páginas, todas as sessões. O armazenamento local continua
 * com as 10 mais recentes (cópia rápida para o Início, os Jogos e os recursos) e foi migrado uma vez para a memória.
 * Não há botão de apagar: a memória do Cortex é só de acréscimo.
 */
(function () {
  const MAX_SESSIONS = 10;
  const PAGE = 12;
  const MIGRATED_KEY = 'nexo-sessoes-migradas-v1';
  const MAX_SECONDS = 4 * 3600;
  const bridge = desktopBridge;
  let rec = null;
  // Outras páginas perguntam antes de rodar trabalho pesado (ex.: a leitura quieta dos drivers).
  Nexo.recording = () => Boolean(rec);
  let starting = false; // evita duas gravações ao mesmo tempo (clique duplo, ou jogo abrindo enquanto a caixa de diálogo está aberta)
  let timers = [];
  let stopProbeListener = null;
  const fps = { status: null, active: false, access: null };
  const FPS_PREF = 'nexo-sess-fps';

  const load = () => { const stored = readJSON(Nexo.keys.sessions, []); return Array.isArray(stored) ? stored : []; };
  /*
   * Sessões têm orçamento próprio no armazenamento local (1,5 MB): se passar, saem primeiro as séries de FPS das mais
   * antigas e depois as sessões mais antigas — assim nunca disputam o espaço do histórico e do aprendizado.
   */
  const SESSIONS_BUDGET = 1.5 * 1024 * 1024;
  const persist = (list) => {
    let kept = list.slice(0, MAX_SESSIONS);
    const size = () => JSON.stringify(kept).length;
    for (let i = kept.length - 1; i > 0 && size() > SESSIONS_BUDGET; i -= 1) if (kept[i].fpsSeries) kept[i] = { ...kept[i], fpsSeries: null };
    while (kept.length > 1 && size() > SESSIONS_BUDGET) kept = kept.slice(0, -1);
    let ok = writeJSON(Nexo.keys.sessions, kept);
    while (!ok && kept.length > 1) { kept = kept.slice(0, -1); ok = writeJSON(Nexo.keys.sessions, kept); }
    if (!ok) showToast('Não foi possível guardar a sessão neste computador.');
    else if (kept.length < Math.min(list.length, MAX_SESSIONS)) console.warn('[sessões] espaço local cheio: as sessões mais antigas saíram', { guardadas: kept.length });
  };
  const clock = (total) => {
    const s = Math.max(0, Math.round(total)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
    const minutesAndSeconds = `${String(m).padStart(h ? 2 : 1, '0').padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return h ? `${h}:${minutesAndSeconds}` : minutesAndSeconds;
  };
  const pct = (value) => (Number.isFinite(value) ? `${Math.round(value)}%` : '--');
  const dec = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits).replace('.', ',') : '--');
  const when = (at) => new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const avg = (list) => { const v = list.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

  Nexo.sessions = {
    list: load,
    recent: () => load().slice(0, 4).map((session) => ({ at: session.startedAt, findings: (session.report?.findings || []).filter((finding) => finding.severity !== 'info').map((finding) => finding.id) })),
    isRecording: () => Boolean(rec),
    current: () => (rec ? { name: rec.name, gameId: rec.gameId, auto: rec.auto, startedAt: rec.startedAt } : null),
    forGame: (gameId, name) => load().filter((session) => (gameId && session.gameId === gameId) || (name && session.report?.game?.name && session.report.game.name.toLowerCase() === String(name).toLowerCase())),
    open: (id) => openReport(id),
    start: (options) => start(options),
    stop: () => stop(),
    /** Apaga só a cópia local (Ajustes > apagar aprendizado): a memória do Cortex não tem botão de apagar. */
    clear() { persist([]); renderList(); Nexo.emit('learned'); }
  };

  /* ---------- Componentes ---------- */
  async function refreshFps() {
    try { fps.status = await bridge.getFpsStatus(); } catch { fps.status = { available: false, source: null, name: null, platform: 'desconhecida' }; }
    const { status } = fps;
    const where = status.source === 'escolhido' ? 'escolhido por você' : 'embutido no instalador';
    setText('fps-note', status.available ? `Componente: ${status.name} (${where}). Exige o grupo “Performance Log Users”.` : status.platform && status.platform !== 'win32' ? 'Disponível só no Windows.' : 'Componente não encontrado. Escolha o PresentMon em “Componentes”, mais abaixo.');
    setText('fps-status-text', status.available ? `${status.name} · ${where}` : 'Não encontrado nesta instalação. Reinstale o Nexo pela última versão, ou baixe o PresentMon no site oficial e escolha o arquivo.');
    document.getElementById('fps-clear').hidden = status.source !== 'escolhido';
    if (status.platform === 'linux') {
      setText('fps-note', status.available ? 'MangoHud instalado. Rode o jogo com a opção de inicialização (em Componentes) e o Nexo lê o FPS sozinho.' : 'Instale o MangoHud (pacote "mangohud" da sua distribuição) para medir FPS.');
      setText('mango-status', status.available ? 'Instalado. Na Steam: Propriedades do jogo → Opções de inicialização → cole a linha abaixo. O MangoHud grava o log numa pasta do Nexo, que só lê enquanto a sessão grava.' : 'Não encontrado. Instale o pacote "mangohud" (Flatpak: org.freedesktop.Platform.VulkanLayer.MangoHud).');
      setText('mango-launch', status.launchOption || '');
    }
    await refreshAccess();
    // Primeira vez: com o FPS pronto para medir, a opção já vem ligada. Depois vale a última escolha da pessoa.
    const toggle = document.getElementById('sess-fps');
    let stored = null;
    try { stored = localStorage.getItem(FPS_PREF); } catch { /* sem armazenamento */ }
    if (stored === null && !rec) toggle.checked = Boolean(status.available && (fps.access?.ready || status.platform === 'linux'));
    else if (stored !== null && !rec) toggle.checked = stored === '1';
  }

  /* ---------- Acesso ao FPS: grupo "Performance Log Users", liberado automaticamente com o UAC ---------- */
  async function refreshAccess() {
    try { fps.access = await bridge.getFpsAccess(); } catch { fps.access = null; }
    const { access } = fps;
    const text = !access || access.platform !== 'win32' ? 'Disponível só no Windows.'
      : access.admin ? 'O Nexo está rodando como administrador: o FPS funciona sem o grupo.'
      : access.inToken ? 'Liberado: o seu usuário está no grupo “Performance Log Users”.'
      : access.needsRelogin ? 'Quase lá: você já está no grupo. Saia e entre de novo no Windows (ou reinicie) para valer.'
      : 'Bloqueado: o seu usuário não está no grupo. O Nexo pode liberar sozinho (o Windows pede a sua permissão).';
    setText('fps-access-text', text);
    document.getElementById('fps-grant').hidden = !access || access.platform !== 'win32' || access.ready || access.needsRelogin;
    document.getElementById('fps-revoke').hidden = !access || !(access.member || access.inToken);
  }

  /** Pede ao Windows (UAC) para colocar o usuário no grupo Performance Log Users, que a medição de FPS exige. */
  Nexo.grantFpsAccess = async function grantFpsAccess() {
    setAppStatus('Aguardando a permissão do Windows');
    try {
      const result = await bridge.grantFpsAccess();
      if (result.declined) { showToast('Você recusou a permissão no Windows; nada mudou.'); return false; }
      if (!result.ok) { showToast(`O Windows não aceitou: ${result.note || 'motivo desconhecido'}.`); return false; }
      if (result.changed) {
        Nexo.journal.record({ actionId: 'perf-log-users', title: 'Liberar a medição de FPS', risk: 'baixo', reversible: true, before: { member: false }, after: { member: true }, authorization: 'permissão de administrador (UAC) do Windows', detail: 'Usuário adicionado ao grupo Performance Log Users (S-1-5-32-559).' });
        Nexo.emit('journal');
        recordActivity('Acesso ao FPS liberado', 'Grupo Performance Log Users');
      }
      if (result.access?.needsRelogin) await Nexo.confirm({ title: 'Falta só um passo', body: 'O Windows só aplica a mudança de grupo depois que você sai e entra de novo (ou reinicia o PC). Até lá, o FPS só funciona com o Nexo aberto como administrador.', confirmLabel: 'Entendi', cancelLabel: 'Fechar' });
      else showToast('Medição de FPS liberada.');
      return true;
    } catch (error) { showToast(error.message || 'Não foi possível liberar o acesso.'); return false; }
    finally { setAppStatus('Monitoramento ativo'); refreshAccess(); }
  };
  Nexo.revokeFpsAccess = async function revokeFpsAccess() {
    let result;
    try { result = await bridge.revokeFpsAccess(); } catch (error) { showToast(error.message || 'Não foi possível tirar o acesso.'); return false; }
    if (result.declined) { showToast('Você recusou a permissão no Windows; nada mudou.'); return false; }
    if (!result.ok) { showToast(`O Windows não aceitou: ${result.note || 'motivo desconhecido'}.`); return false; }
    refreshAccess();
    showToast('O seu usuário saiu do grupo. Vale a partir da próxima entrada no Windows.');
    return true;
  };

  /* ---------- Gravação ---------- */
  function showLiveError(message) {
    const box = document.getElementById('live-error');
    box.textContent = message || '';
    box.hidden = !message;
  }

  /** Atualiza o cartão da gravação em andamento (tempo, programa em primeiro plano, FPS). */
  function renderRec() {
    const recording = Boolean(rec);
    const button = document.getElementById('rec-toggle');
    button.classList.toggle('on', recording);
    button.setAttribute('aria-label', recording ? 'Parar e analisar a sessão' : 'Iniciar sessão');
    button.setAttribute('aria-pressed', String(recording));
    setText('rec-state', recording ? 'Gravando a sessão' : 'Pronto para gravar');
    setText('rec-sub', recording ? 'Use o PC normalmente. Toque no botão para parar e ver o relatório.' : 'Escolha as opções e inicie. Você pode usar o PC normalmente.');
    document.getElementById('rec-options').hidden = recording;
    document.getElementById('rec-live').hidden = !recording;
    if (!recording) setText('rec-clock', '00:00');
  }

  async function startFps(pid) {
    if (!rec?.useFps || fps.active || rec.fpsResult || !pid) return;
    fps.active = true;
    try { await bridge.startFps({ pid }); showLiveError(''); }
    catch (error) { fps.active = false; rec.useFps = false; showLiveError(error.message || 'Não foi possível iniciar a medição de FPS.'); }
  }

  /** Guarda uma leitura da sonda (programa em primeiro plano e quem mais pesa) na gravação. */
  function onProbe(sample) {
    if (!rec) return;
    rec.probes.push(sample);
    if (rec.probes.length > 3000) rec.probes.shift();
    rec.fg = sample.fg;
    rec.probeSelf = sample.self;
    const chip = document.getElementById('live-fg');
    chip.textContent = sample.fg ? `Em primeiro plano: ${sample.fg.name}${sample.fg.isGame || rec.forcedGame === sample.fg.name ? ' · jogo detectado' : ''}` : 'Sem programa em primeiro plano';
    chip.classList.toggle('risk-baixo', Boolean(sample.fg?.isGame || rec.forcedGame === sample.fg?.name));
    const isGame = Boolean(sample.fg?.isGame || (rec.forcedGame && rec.forcedGame === sample.fg?.name));
    document.getElementById('live-mark-game').hidden = !sample.fg || isGame;
    document.getElementById('live-fps-now').hidden = !(rec.useFps && sample.fg && !fps.active && !rec.fpsResult && !isGame);
    if (isGame) startFps(sample.fg.pid);
  }

  /** Uma amostra por segundo da gravação (CPU, núcleo, memória, GPU, temperaturas). */
  async function tick() {
    if (!rec || rec.busy) return;
    rec.busy = true;
    try {
      const raw = await bridge.sampleSession();
      const deep = Nexo.store.deepMetrics();
      // Detalhes da GPU (clock x máximo, energia x limite, memória de vídeo, motivo do driver) da leitura mais recente.
      const last = Nexo.store.fresh(Nexo.store.live().slice(-1)[0], 5000) || {};
      // temp = PROCESSADOR (o alarme de queda de clock da CPU não pode disparar por uma GPU quente); a GPU fica em gpuTemp.
      const cpuTemp = Number.isFinite(deep.cpuTemperature) ? deep.cpuTemperature : (Number.isFinite(last.acpiTemperature) ? last.acpiTemperature : null);
      const sample = { t: raw.t, cpu: raw.cpu, maxCore: raw.maxCore, mem: raw.mem, gpu: Number.isFinite(deep.gpuLoad) ? deep.gpuLoad : (Number.isFinite(last.gpu) ? last.gpu : null), temp: cpuTemp,
        gpuTemp: Number.isFinite(deep.gpuTemperature) ? deep.gpuTemperature : (last.gpuTemperature ?? null), clockRatio: Nexo.store.brain.clockRatio(deep.cpuClock), fps: rec.lastFps ?? null,
        gpu3d: last.gpu3d ?? null, gpuClockRatio: last.gpuClockRatio ?? null, gpuPowerPct: last.gpuPowerPct ?? null, gpuLimits: last.gpuLimits ?? null, gpuHot: last.gpuHot ?? null, vramPct: last.vramPct ?? null };
      if (Number.isFinite(raw.cpu)) rec.samples.push(sample);
      rec.overheadCpu.push((raw.appCpu || 0) + (rec.probeSelf?.cpu || 0));
      rec.overheadMem.push((raw.appMemMB || 0) + (rec.probeSelf?.memMB || 0));
      setText('rec-clock', clock((Date.now() - rec.startedAt) / 1000));
      setText('live-cpu', pct(sample.cpu)); setText('live-core', pct(sample.maxCore)); setText('live-gpu', pct(sample.gpu)); setText('live-mem', pct(sample.mem));
      setText('live-temp', Number.isFinite(sample.temp) ? `${Math.round(sample.temp)} °C` : '--');
      setText('live-fps', Number.isFinite(rec.lastFps) ? dec(rec.lastFps, 0) : '--');
      setText('live-overhead', `Custo do Nexo nesta sessão: ${dec(avg(rec.overheadCpu), 1)}% da CPU e ${dec(avg(rec.overheadMem), 0)} MB (inclui a sonda e o serviço WMI que ela consulta; não inclui o PresentMon).`);
      drawLive();
      if (rec.samples.length >= MAX_SECONDS) stop();
    } catch (error) { showLiveError(error.message || 'Falha ao ler o sistema.'); }
    finally { if (rec) rec.busy = false; }
  }

  function drawLive() {
    const tail = rec.samples.slice(-120);
    if (tail.length < 2) return;
    const colors = Nexo.charts.palette();
    const series = (key) => tail.map((sample) => [sample.t, sample[key]]);
    const lines = [{ label: 'CPU', color: colors.cpu, data: series('cpu') }, { label: 'Núcleo', color: colors.acpi, data: series('maxCore') }, { label: 'Memória', color: colors.mem, data: series('mem') }];
    if (tail.some((sample) => Number.isFinite(sample.gpu))) lines.splice(2, 0, { label: 'Vídeo', color: colors.gpu, data: series('gpu') });
    Nexo.charts.render(document.getElementById('live-chart'), { from: tail[0].t, to: tail[tail.length - 1].t, yMin: 0, yMax: 100, unit: '%', fill: false, series: lines, bands: [{ from: 95, to: 100, color: 'rgba(255, 122, 149, 0.08)' }] }, null);
  }

  async function start(options = {}) {
    if (rec || starting) return;
    starting = true;
    try { await beginRecording(options); } finally { starting = false; }
  }

  /** Começa uma sessão de observação (manual ou automática), com a sonda e o FPS se pedidos. */
  async function beginRecording(options) {
    if (!bridge?.sampleSession) { showToast('As sessões estão disponíveis no aplicativo desktop.'); return; }
    if (Nexo.state.labRunning || Nexo.state.rebootMeasuring) { showToast('O Nexo está medindo o PC agora; a sessão fica para depois.'); return; }
    const auto = options.auto === true;
    if (!fps.status) await refreshFps();
    let useFps = auto ? Boolean(fps.status?.available && fps.access?.ready) : document.getElementById('sess-fps').checked;
    if (!auto && useFps && fps.status?.available && fps.access && fps.access.platform === 'win32' && !fps.access.ready) {
      const choice = await new Promise((resolve) => {
        const dialog = Nexo.dialog({ title: 'Liberar a medição de FPS?', html: `<p>O PresentMon só lê os quadros se o seu usuário estiver no grupo “Performance Log Users”. O Nexo pode fazer isso agora, sozinho: o Windows vai pedir a sua permissão (UAC). ${fps.access.needsRelogin ? 'Você já está no grupo, mas precisa sair e entrar de novo no Windows para valer.' : 'Depois é preciso sair e entrar de novo no Windows.'}</p>`,
          actions: [{ id: 'nofps', label: 'Gravar sem FPS', onClick: () => resolve('nofps') }, ...(fps.access.needsRelogin ? [] : [{ id: 'grant', label: 'Liberar automaticamente', tone: 'primary', onClick: () => resolve('grant') }])] });
        dialog.done.then((answer) => { resolve(answer === 'dismiss' ? 'cancel' : answer); return answer; }).catch(() => resolve('cancel'));
      });
      if (choice === 'cancel') return;
      if (choice === 'grant') await Nexo.grantFpsAccess();
      useFps = Boolean(fps.access?.ready);
    }
    if (!auto && useFps && !fps.status?.available) {
      const proceed = await Nexo.confirm({ title: 'PresentMon não encontrado', body: 'Sem o componente, a sessão grava o sistema e os programas, mas não o FPS. Você pode escolher o arquivo em “Componentes”.', confirmLabel: 'Gravar sem FPS' });
      if (!proceed) return;
      useFps = false;
    }
    rec = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: String(options.name ?? document.getElementById('sess-name').value).trim().slice(0, 60), startedAt: Date.now(), profile: Nexo.profile.id || NexoProfiles.DEFAULT,
      samples: [], probes: [], overheadCpu: [], overheadMem: [], useProbe: auto ? true : document.getElementById('sess-probe').checked, useFps, lastFps: null, fpsResult: null, forcedGame: null, fg: null, probeSelf: null, busy: false,
      auto, gameId: options.gameId || null, watchPid: options.pid || null };
    showLiveError('');
    renderRec();
    setText('live-fg', rec.useProbe ? 'Aguardando o primeiro plano…' : 'Observação detalhada desligada');
    await bridge.sampleSession().catch(() => null); // marca o ponto de partida do uso por núcleo
    if (rec.useProbe) {
      stopProbeListener = bridge.onProbe(onProbe);
      const result = await bridge.startProbe().catch((error) => ({ ok: false, reason: error.message }));
      if (!result.ok) { rec.useProbe = false; showLiveError(result.reason || 'A sonda não pôde ser iniciada.'); }
    }
    timers = [setInterval(tick, 1000), setInterval(() => Nexo.refreshSensors?.(), 5000)];
    Nexo.refreshSensors?.();
    setAppStatus(auto ? `Gravando ${rec.name || 'a sessão'} (automático)` : 'Gravando sessão');
    if (auto && rec.useFps && rec.watchPid) startFps(rec.watchPid);
    if (rec.gameId || auto) Promise.resolve(bridge.updatePresence?.({ kind: 'game', name: rec.name, startedAt: rec.startedAt })).catch(() => {});
    Nexo.emit('session-state');
  }

  /**
   * O foco da sessão para a regra do jogo do Cortex: quantas leituras da sonda, quantas sem primeiro plano (nulo = jogo)
   * e quais programas ficaram em tela cheia ou janela sem borda (só nome e contagem).
   */
  function focusOf(probes) {
    const full = new Map();
    let nulo = 0;
    for (const probe of probes) {
      if (!probe.fg) { nulo += 1; continue; }
      if (probe.fg.fullscreen === true && probe.fg.name) full.set(probe.fg.name, (full.get(probe.fg.name) || 0) + 1);
    }
    return { probes: probes.length, nulo, telaCheia: [...full].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name: String(name).slice(0, 80), n })) };
  }

  /** Para a gravação, analisa e guarda o relatório da sessão. */
  async function stop() {
    if (!rec) return;
    const finished = rec;
    rec = null;
    timers.forEach(clearInterval); timers = [];
    Promise.resolve(bridge.updatePresence?.(null)).catch(() => {});
    stopProbeListener?.(); stopProbeListener = null;
    renderRec();
    setAppStatus('Analisando sessão');
    let { fpsResult } = finished;
    if (!fpsResult && (fps.active || finished.useFps)) { try { fpsResult = await bridge.stopFps(); } catch { fpsResult = null; } }
    fps.active = false;
    if (finished.useProbe) await bridge.stopProbe().catch(() => {});
    const endedAt = Date.now();
    const memory = finished.overheadMem.filter(Number.isFinite);
    const overhead = { cpuAvg: avg(finished.overheadCpu), cpuMax: finished.overheadCpu.length ? Math.max(...finished.overheadCpu) : null, memMB: avg(memory), note: 'Inclui o Nexo, a sonda e o serviço WMI que responde a ela; não inclui o PresentMon.' };
    const report = NexoSession.analyze({ name: finished.name, profile: finished.profile, startedAt: finished.startedAt, endedAt, samples: finished.samples, probes: finished.probes, fps: fpsResult?.summary || null,
      overhead, hasGpuSensor: finished.samples.some((sample) => Number.isFinite(sample.gpu)), forcedGame: finished.forcedGame, refreshHz: Nexo.refreshHz?.() ?? null });
    const label = finished.name || (report.game ? `${report.game.name}` : `Sessão de ${when(finished.startedAt)}`);
    const probeGame = (() => { const counts = new Map(); for (const probe of finished.probes) if (probe.fg?.gameId) { counts.set(probe.fg.gameId, (counts.get(probe.fg.gameId) || 0) + 1); } return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || null; })();
    const record = { id: finished.id, name: label, startedAt: finished.startedAt, endedAt, profile: finished.profile, report, auto: finished.auto, gameId: finished.gameId || probeGame, focus: focusOf(finished.probes),
      // Linha do tempo com no máximo ~600 pontos (sessão longa fica com pontos de 10 s, 20 s…), para caber no orçamento.
      timeline: NexoSession.compactTimeline(finished.samples, finished.startedAt, Math.max(5, Math.ceil((endedAt - finished.startedAt) / 1000 / 600))), fpsSeries: fpsResult?.series?.slice(0, 2000) || null };
    // Cortex: a sessão entra inteira na memória (o resumo eterno, a linha do tempo e as amostras para a câmera).
    // Mandou e esqueceu: nada espera e nada quebra a tela; a lista da sala relê depois.
    try { Promise.resolve(bridge?.cortexSession?.({ id: finished.id, summary: { game: report.game?.name || null, meta: report.meta, findings: report.findings, bottleneck: report.bottleneck, fps: report.fps }, record, samples: finished.samples })).then(() => renderList(), () => {}); } catch { /* sem ponte */ }
    const list = load(); list.unshift(record); persist(list);
    renderList();
    recordActivity('Sessão de observação', `${label} · ${clock(report.meta.durationS)}`);
    setAppStatus('Monitoramento ativo');
    Nexo.emit('learned');
    Nexo.emit('session-state');
    // "Sem interrupções" (Cortex): o aviso pós-partida fica guardado para o resumo em vez de aparecer.
    // Sessão automática nunca abre o relatório sozinha: com o aviso guardado, nada aparece (antes caía no openReport).
    if (finished.auto) { if (!Nexo.cortexKeep?.(`O relatório da sessão de ${label} ficou pronto (Cortex → Sessões).`)) showToast(`Relatório da sessão de ${label} pronto.`, { label: 'Ver', run: () => { Nexo.go('sessions'); openReport(record.id); } }); } else openReport(record.id);
  }

  /* ---------- Relatório ---------- */
  const chip = (text, extra = '') => `<span class="chip ${extra}">${escapeHtml(text)}</span>`;
  const lineItem = (line) => `<li>${escapeHtml(line)}</li>`;

  function findingHtml(finding) {
    const limits = finding.limits?.length ? `<ul class="limits">${finding.limits.map(lineItem).join('')}</ul>` : '';
    return `<article class="insight" data-severity="${escapeHtml(finding.severity)}"><div class="insight-head"><span class="sev" aria-hidden="true"><svg><use href="#${finding.severity === 'info' ? 'i-spark' : 'i-alert'}"/></svg></span><strong>${escapeHtml(finding.title)}</strong><span>confiança ${Number(finding.confidence) || 0}%</span></div>
      <p>${escapeHtml(finding.detail)}</p><ul>${(finding.evidence || []).map(lineItem).join('')}</ul>
      ${limits}</article>`;
  }

  function fpsHtml(summary, hasSeries = true) {
    const rows = [['FPS médio', dec(summary.avgFps, 0)], ['1% baixo', dec(summary.p1LowFps, 0)], ['0,1% baixo', dec(summary.p01LowFps, 0)], ['Tempo de quadro (mediana)', `${dec(summary.frameMs?.p50)} ms`], ['Tempo de quadro (p99)', `${dec(summary.frameMs?.p99)} ms`], ['Quadros lentos', String(summary.stutterCount)]];
    if (summary.hasBusy) rows.push(['Quadros limitados pela GPU', `${dec(summary.gpuBoundShare * 100, 0)}%`], ['Quadros limitados pela CPU', `${dec(summary.cpuBoundShare * 100, 0)}%`]);
    const row = ([name, value]) => `<tr><th>${name}</th><td>${value}</td></tr>`;
    return `<h4>FPS e tempo de quadro</h4><table class="exp"><tbody>${rows.map(row).join('')}</tbody></table>${hasSeries ? '<div class="chart-body rep-chart"><canvas id="rep-fps" role="img" aria-label="FPS ao longo da sessão"></canvas></div>' : ''}
      <p class="muted">“1% baixo” é o FPS correspondente ao percentil 99 do tempo de quadro. “Quadro lento” é o que levou mais que o dobro da mediana e mais de 30 ms.</p>`;
  }

  /** Monta o relatório de uma sessão gravada (conclusão, achados, FPS e programas). */
  function reportHtml(record) {
    const r = record.report;
    const m = r.meta;
    const fgItem = (item) => `<li><span>${escapeHtml(item.name)}</span><b>${clock(item.seconds)}</b>${item.isGame ? chip('jogo', 'risk-baixo') : ''}</li>`;
    const fg = r.foreground?.length ? `<ul class="fg-list">${r.foreground.map(fgItem).join('')}</ul>` : '<p class="muted">Sem dados de primeiro plano (observação detalhada desligada ou indisponível).</p>';
    r.background = r.background || {};
    const bg = [r.background.cpu ? `CPU: ${r.background.cpu.name} (média ${dec(r.background.cpu.avg)}% em ${dec(r.background.cpu.presence * 100, 0)}% das leituras)` : null, r.background.gpu ? `GPU: ${r.background.gpu.name} (média ${dec(r.background.gpu.avg)}%)` : null].filter(Boolean);
    const durationChip = chip(`${clock(m.durationS || 0)} de sessão`);
    const gameChip = r.game ? chip(`Jogo: ${r.game.name}`, 'risk-baixo') : '';
    const background = bg.length ? `<h4>Quem pesou em segundo plano</h4><ul>${bg.map(lineItem).join('')}</ul>` : '';
    const overhead = r.overhead ? `<h4>Custo do Nexo</h4><p>Média de ${dec(r.overhead.cpuAvg)}% da CPU (pico ${dec(r.overhead.cpuMax)}%) e ${dec(r.overhead.memMB, 0)} MB. ${escapeHtml(r.overhead.note)}</p>` : '';
    return `<div class="chips-row">${durationChip}${chip(NexoProfiles.get(record.profile).nome)}${gameChip}${chip(m.hasFps ? 'FPS medido' : 'Sem FPS')}${chip(m.hasGpuSensor ? 'Sensor de GPU' : 'Sem sensor de GPU')}</div>
      <p class="verdict">${escapeHtml(r.conclusion)}</p>
      <div class="findings">${(r.findings || []).map(findingHtml).join('')}</div>
      <h4>Linha do tempo</h4>${record.timeline?.length ? '<div class="chart-body rep-chart"><canvas id="rep-chart" role="img" aria-label="Uso de CPU, vídeo e memória ao longo da sessão"></canvas></div>' : '<p class="muted">A linha do tempo detalhada desta sessão já saiu da câmera do Cortex (ela guarda só os últimos 7 dias). O resumo acima fica para sempre.</p>'}
      ${r.fps ? fpsHtml(r.fps, record.fpsSeries?.length > 1) : ''}
      <h4>Programas em primeiro plano</h4>${fg}
      ${background}
      ${overhead}
      <p class="muted">${escapeHtml(r.limits)}</p>`;
  }

  /** Desenha os gráficos do relatório (linha do tempo e FPS). */
  function drawReportCharts(record) {
    if (!record.timeline?.length && !(record.fpsSeries?.length > 1)) return; // a câmera já podou: só o resumo
    const colors = Nexo.charts.palette();
    const start = record.startedAt;
    const at = (point) => start + point.s * 1000;
    const series = (key) => record.timeline.map((point) => [at(point), point[key]]);
    const lines = [{ label: 'CPU', color: colors.cpu, data: series('cpu') }, { label: 'Núcleo', color: colors.acpi, data: series('maxCore') }, { label: 'Memória', color: colors.mem, data: series('mem') }];
    if (record.timeline.some((point) => Number.isFinite(point.gpu))) lines.splice(2, 0, { label: 'Vídeo', color: colors.gpu, data: series('gpu') });
    const chart = document.getElementById('rep-chart');
    if (chart) Nexo.charts.render(chart, { from: start, to: record.endedAt, yMin: 0, yMax: 100, unit: '%', fill: false, key: `rep:${record.id}`, series: lines, bands: [{ from: 95, to: 100, color: 'rgba(255, 122, 149, 0.08)' }] }, null);
    const fpsCanvas = document.getElementById('rep-fps');
    if (fpsCanvas && record.fpsSeries?.length > 1) {
      const step = (record.endedAt - start) / record.fpsSeries.length;
      Nexo.charts.render(fpsCanvas, { from: start, to: record.endedAt, unit: ' fps', fill: true, key: `fps:${record.id}`, series: [{ label: 'FPS', color: colors.gpu, data: record.fpsSeries.map((value, index) => [start + index * step, value]) }] }, null);
    }
  }

  function exportRecord(record) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexo-sessao-${new Date(record.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Sessão exportada para um arquivo local.');
  }

  /**
   * Uma sessão da memória do Cortex no formato do relatório: o resumo eterno e, se a câmera ainda tiver, a linha do
   * tempo e o FPS por segundo. Sessão antiga que o Cortex só tinha pela metade vira um relatório curto.
   */
  function recordFromMemory(got) {
    if (!got?.card) return null;
    const card = got.card;
    const resumo = got.resumo;
    const report = resumo?.report || { meta: { durationS: card.durationS || 0, hasFps: Number.isFinite(card.fpsAvg), hasGpuSensor: false }, summary: {}, game: card.game ? { name: card.game } : null, foreground: [], findings: [], background: {},
      fps: null, overhead: null, conclusion: 'Desta sessão, só o resumo curto ficou na memória do Cortex (ela é de antes da memória completa das sessões).', limits: '' };
    return { id: card.id, name: card.name || card.game || `Sessão de ${when(card.startedAt)}`, startedAt: card.startedAt, endedAt: card.endedAt, profile: card.profile || NexoProfiles.DEFAULT, auto: card.auto, report,
      timeline: Array.isArray(got.timeline) ? got.timeline : [], fpsSeries: Array.isArray(got.fpsSeries) && got.fpsSeries.length ? got.fpsSeries : null, serieGone: got.serieGone === true };
  }

  /** Abre o relatório de uma sessão gravada numa janela (a cópia local, se ainda existir; senão, a memória do Cortex). */
  async function openReport(id) {
    let record = load().find((session) => session.id === id) || null;
    if (!record && bridge?.cortexSessionGet) { try { record = recordFromMemory(await bridge.cortexSessionGet(id)); } catch { record = null; } }
    if (!record) { showToast('Não achei esta sessão.'); return; }
    // Aberto no Cortex (a sala Sessões), o relatório ganha o traço dele (cortex.css: .cx-modal).
    Nexo.dialog({ title: record.name, wide: true, className: Nexo.state.view === 'cortex' ? 'cx-modal' : '', html: reportHtml(record), actions: [
      { id: 'export', label: 'Exportar JSON', keepOpen: true, onClick: () => exportRecord(record) }, { id: 'close', label: 'Fechar', tone: 'primary' }] });
    requestAnimationFrame(() => drawReportCharts(record));
  }

  /* ---------- Lista da sala: todas as sessões da memória do Cortex, em páginas ---------- */
  const listState = { items: [], next: null, total: 0, source: 'local', loading: false, token: 0 };
  /** O cartão da lista, do armazenamento local ou da memória (os dois viram o mesmo formato). */
  const cardOfLocal = (record) => ({ id: record.id, name: record.name, game: record.report.game?.name || null, startedAt: record.startedAt, durationS: record.report.meta.durationS, profile: record.profile, auto: record.auto,
    fpsAvg: record.report.fps ? record.report.fps.avgFps : null, conclusion: record.report.conclusion, findings: record.report.findings.filter((finding) => finding.severity !== 'info').slice(0, 3), hasResumo: true });
  function cardHtml(item) {
    const fpsText = Number.isFinite(item.fpsAvg) ? ` · ${dec(item.fpsAvg, 0)} FPS médios` : '';
    const findings = (item.findings || []).map((finding) => chip(finding.title, finding.severity === 'bad' ? 'risk-alto' : 'risk-moderado')).join('');
    const title = item.name || item.game || (Number.isFinite(item.startedAt) ? `Sessão de ${when(item.startedAt)}` : 'Sessão');
    const meta = [Number.isFinite(item.startedAt) ? when(item.startedAt) : null, Number.isFinite(item.durationS) ? clock(item.durationS) : null, item.profile ? NexoProfiles.get(item.profile).nome : null].filter(Boolean).map(escapeHtml).join(' · ');
    return `<article class="sheet sess-card" data-id="${escapeHtml(item.id)}"><header><strong>${escapeHtml(title)}</strong>${item.game ? chip('jogo', 'risk-baixo') : ''}${item.auto ? chip('automática') : ''}${item.hasResumo ? '' : chip('resumo curto')}</header>
        <div class="j-meta">${meta}${fpsText}</div>
        <p class="sess-concl">${escapeHtml(item.conclusion || '')}</p>
        <div class="chips-row">${findings}</div>
        <button class="btn sm" type="button" data-open="${escapeHtml(item.id)}">Ver relatório</button></article>`;
  }
  function paintList() {
    const box = document.getElementById('sess-list');
    const more = document.getElementById('sess-more');
    box.innerHTML = listState.items.length ? listState.items.map(cardHtml).join('') : `<div class="sheet empty-art">${Nexo.constellation()}<span>Nenhuma sessão gravada ainda. Inicie uma enquanto joga ou trabalha para ver onde está o limite do seu PC.</span></div>`;
    more.hidden = !listState.next;
    more.disabled = listState.loading;
    const count = listState.source === 'memoria'
      ? `${listState.total === 1 ? 'Uma sessão' : `${listState.total} sessões`} na memória do Cortex, das mais recentes para as mais antigas. O resumo de cada uma fica para sempre, só neste computador; a linha do tempo detalhada fica 7 dias.`
      : 'As 10 mais recentes ficam neste computador.';
    setText('sess-count', count);
  }
  /** Desenha a lista: a primeira página da memória do Cortex (sem ela, o armazenamento local). */
  async function renderList() {
    const token = ++listState.token;
    if (!bridge?.cortexSessionsPage) { Object.assign(listState, { items: load().map(cardOfLocal), next: null, total: load().length, source: 'local' }); paintList(); return; }
    let page = null;
    try { page = await bridge.cortexSessionsPage({ limit: PAGE }); } catch { page = null; }
    if (token !== listState.token) return; // outra leitura começou depois desta
    if (!page || !Array.isArray(page.items)) Object.assign(listState, { items: load().map(cardOfLocal), next: null, total: load().length, source: 'local' });
    else Object.assign(listState, { items: page.items, next: page.next, total: Number(page.total) || page.items.length, source: 'memoria' });
    paintList();
  }
  /** A próxima página (o botão "Mostrar mais sessões"). */
  async function loadMore() {
    if (!listState.next || listState.loading || !bridge?.cortexSessionsPage) return;
    listState.loading = true; paintList();
    const token = listState.token;
    try {
      const page = await bridge.cortexSessionsPage({ limit: PAGE, before: listState.next });
      if (token === listState.token && Array.isArray(page?.items)) {
        const seen = new Set(listState.items.map((item) => item.id));
        listState.items.push(...page.items.filter((item) => !seen.has(item.id)));
        listState.next = page.next;
      }
    } catch (error) { showToast(error.message || 'Não consegui ler mais sessões agora.'); }
    listState.loading = false; paintList();
  }
  /** Migração única: as sessões do armazenamento local entram na memória do Cortex (o Cortex não duplica). */
  async function migrateOnce() {
    try {
      if (localStorage.getItem(MIGRATED_KEY) || !bridge?.cortexMigrateSessions) return;
      const result = await bridge.cortexMigrateSessions(load());
      if (result?.ok === true) { localStorage.setItem(MIGRATED_KEY, String(Date.now())); renderList(); }
    } catch { /* tenta de novo na próxima abertura; nada local é apagado */ }
  }

  /* ---------- Ligações ---------- */
  document.getElementById('rec-toggle').addEventListener('click', () => (rec ? stop() : start()));
  document.getElementById('sess-list').addEventListener('click', (event) => { const open = event.target.closest('[data-open]'); if (open) openReport(open.dataset.open); });
  document.getElementById('sess-more').addEventListener('click', loadMore);
  /* ---------- Caixa-preta (fase 4, 0.11.16): os incidentes guardados e o "Travou agora!" ---------- */
  const BB_NIVEL = { aviso: 'warn', info: 'muted' };
  async function renderBlackBox() {
    const host = document.getElementById('bb-panel');
    const list = document.getElementById('bb-list');
    if (!host || !list || typeof bridge?.cortexIncidentes !== 'function') return;
    let items = [];
    try { items = await bridge.cortexIncidentes(); } catch { items = []; }
    host.hidden = !Array.isArray(items) || !items.length;
    if (host.hidden) { list.innerHTML = ''; return; }
    const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    list.innerHTML = items.slice(0, 8).map((x) => `<li class="bb-item"><div class="bb-head"><strong>${escapeHtml(when(x.at))}${x.jogo ? ' · no jogo' : ''}</strong>${chip(x.porque || 'travada')}</div>
      ${x.sinais.length ? `<ul>${x.sinais.map((g) => `<li class="${BB_NIVEL[g.nivel] || ''}">${escapeHtml(g.texto)}</li>`).join('')}</ul>` : '<p class="muted">Nenhum sinal forte nos 2 minutos guardados (processador, placa de vídeo, DPC e memória da placa normais).</p>'}</li>`).join('');
  }
  document.getElementById('live-froze')?.addEventListener('click', async () => {
    if (typeof bridge?.cortexTravouAgora !== 'function') return;
    try {
      const r = await bridge.cortexTravouAgora();
      showToast(r?.ok ? 'Guardei os últimos 2 minutos da caixa-preta.' : (r?.reason || 'Não consegui guardar agora.'));
    } catch (error) { showToast(error.message || 'Não consegui guardar agora.'); }
    void renderBlackBox();
  });
  if (typeof bridge?.onCortexUpdate === 'function') bridge.onCortexUpdate((p) => { if (p && (p.incidente != null || p.travouAgora)) void renderBlackBox(); });
  void renderBlackBox();

  document.getElementById('live-mark-game').addEventListener('click', () => { if (!rec?.fg) { return; } rec.forcedGame = rec.fg.name; onProbe({ ...rec.probes[rec.probes.length - 1] }); showToast(`${rec.fg.name} marcado como jogo nesta sessão.`); });
  document.getElementById('live-fps-now').addEventListener('click', () => { if (rec?.fg) startFps(rec.fg.pid); });
  document.getElementById('fps-choose').addEventListener('click', async () => { try { const status = await bridge.chooseFps(); if (!status.canceled) showToast('PresentMon escolhido.'); } catch (error) { showToast(error.message || 'Não foi possível usar este arquivo.'); } refreshFps(); });
  document.getElementById('fps-clear').addEventListener('click', async () => { await bridge.clearFps(); refreshFps(); });
  document.getElementById('fps-download').addEventListener('click', () => bridge?.openLink?.('presentmon'));
  document.getElementById('probe-test').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setButtonBusy(button, true, 'Testando…');
    setText('probe-result', 'Aguardando a primeira leitura (até 20 segundos)…');
    try {
      const result = await bridge.testProbe();
      if (!result.ok) { setText('probe-result', result.reason); return; }
      const { sample } = result;
      const foreground = sample.fg ? `${sample.fg.name}${sample.fg.isGame ? ' (jogo)' : ''}` : 'nenhum';
      setText('probe-result', `Funcionou. Primeiro plano: ${foreground}. CPU por programa: ${sample.cpu.length ? 'sim' : 'nenhum programa se destacou agora'}. GPU por programa: ${sample.gpu === null ? 'contador da GPU indisponível agora' : sample.gpu?.length ? 'sim' : 'nenhum programa usando a GPU agora'}. Custo da sonda: cerca de ${dec(sample.self?.cpu)}% da CPU e ${dec(sample.self?.memMB, 0)} MB.`);
    } catch (error) { setText('probe-result', error.message || 'O teste falhou.'); }
    finally { setButtonBusy(button, false); }
  });

  document.getElementById('mango-copy').addEventListener('click', async () => {
    const text = document.getElementById('mango-launch').textContent;
    try { await navigator.clipboard.writeText(text); showToast('Opção de inicialização copiada.'); }
    catch { const range = document.createRange(); range.selectNodeContents(document.getElementById('mango-launch')); getSelection().removeAllRanges(); getSelection().addRange(range); showToast('Selecionado: use Ctrl+C.'); }
  });
  document.getElementById('fps-grant').addEventListener('click', () => Nexo.grantFpsAccess());
  document.getElementById('fps-revoke').addEventListener('click', () => Nexo.revokeFpsAccess());
  document.getElementById('sess-fps').addEventListener('change', (event) => { try { localStorage.setItem(FPS_PREF, event.target.checked ? '1' : '0'); } catch { /* só nesta sessão */ } if (event.target.checked && fps.access && fps.access.platform === 'win32' && !fps.access.ready) showToast(fps.access.needsRelogin ? 'Para o FPS: saia e entre de novo no Windows.' : 'O FPS precisa de uma liberação do Windows.', fps.access.needsRelogin ? null : { label: 'Liberar', run: () => Nexo.grantFpsAccess() }); });
  // Sessão automática: o observador do processo principal avisa quando um jogo abre e fecha.
  bridge?.onWatchGame?.((event) => {
    if (event.type === 'start' && !rec) start({ auto: true, name: event.name, gameId: event.gameId, pid: event.pid });
    if (event.type === 'end' && rec?.auto && (!rec.watchPid || rec.watchPid === event.pid)) stop();
  });
  bridge?.onFpsUpdate?.((update) => { if (rec) rec.lastFps = update.fps; });
  bridge?.onFpsError?.((error) => { fps.active = false; if (rec) { rec.useFps = false; } showLiveError(error.message); showToast('A medição de FPS não pôde ser feita. Veja a explicação na sessão.'); });
  bridge?.onFpsEnded?.(async () => { fps.active = false; if (rec && !rec.fpsResult) { try { rec.fpsResult = await bridge.stopFps(); } catch { /* o resumo final tenta de novo */ } } });

  Nexo.on('sala', (part) => { if (part === 'sessoes') { refreshFps(); renderList(); } });
  Nexo.commands.push(
    { label: 'Iniciar sessão de observação', hint: 'Sessões (Cortex)', run: () => { Nexo.go('sessions'); if (!rec) start(); } },
    { label: 'Parar a sessão e ver o relatório', hint: 'Sessões (Cortex)', run: () => { if (rec) stop(); else showToast('Nenhuma sessão em andamento.'); } }
  );
  renderRec();
  renderList();
  refreshFps();
  migrateOnce();
})();
