/*
 * Sessões de observação (sala Sessões do Cortex): gravar o sistema (1 Hz), a sonda de programas (~5 s) e, se pedido, o
 * FPS; analisar e guardar. Cada sessão vai inteira para a memória eterna do Cortex (o resumo fica para sempre, as séries
 * pesadas vão para a câmera); a lista da sala lê de lá, em páginas, todas as sessões. O armazenamento local continua
 * com as 10 mais recentes (cópia rápida para o Início, os Jogos e os recursos) e foi migrado uma vez para a memória.
 * Não há botão de apagar: a memória do Cortex é só de acréscimo.
 */
(function () {
  const ctx = {}; // as partes (src/view-sessions/) leem e escrevem aqui
  ['base', 'gravacao'].map((nome) => window.NexoPartes[`view-sessions/${nome}`]).forEach((instalar) => instalar(ctx)); // base, gravacao
  const {
    FPS_PREF, bridge, chip, dec, fps, loadMore, migrateOnce, onProbe, openReport, refreshFps, renderList,
    renderRec, showLiveError, start, startFps, stop
  } = ctx;

  /* ---------- Ligações ---------- */
  document.getElementById('rec-toggle').addEventListener('click', () => (ctx.rec ? stop() : start()));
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

  document.getElementById('live-mark-game').addEventListener('click', () => { if (!ctx.rec?.fg) { return; } ctx.rec.forcedGame = ctx.rec.fg.name; onProbe({ ...ctx.rec.probes[ctx.rec.probes.length - 1] }); showToast(`${ctx.rec.fg.name} marcado como jogo nesta sessão.`); });
  document.getElementById('live-fps-now').addEventListener('click', () => { if (ctx.rec?.fg) startFps(ctx.rec.fg.pid); });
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
    // A área de transferência fica no processo principal (item 58): a tela só pede a cópia.
    const trCopy = (key, pt) => { try { const v = window.NexoI18n?.t?.(key, pt); return typeof v === 'string' && v && v !== key ? v : pt; } catch { return pt; } };
    try { await window.nexoDesktop.copyText(text); showToast(trCopy('copy.sessionsLaunch', 'Opção de inicialização copiada.')); }
    catch { const range = document.createRange(); range.selectNodeContents(document.getElementById('mango-launch')); getSelection().removeAllRanges(); getSelection().addRange(range); showToast(trCopy('copy.sessionsSelected', 'Selecionado: use Ctrl+C.')); }
  });
  document.getElementById('fps-grant').addEventListener('click', () => Nexo.grantFpsAccess());
  document.getElementById('fps-revoke').addEventListener('click', () => Nexo.revokeFpsAccess());
  document.getElementById('sess-fps').addEventListener('change', (event) => { try { localStorage.setItem(FPS_PREF, event.target.checked ? '1' : '0'); } catch { /* só nesta sessão */ } if (event.target.checked && fps.access && fps.access.platform === 'win32' && !fps.access.ready) showToast(fps.access.needsRelogin ? 'Para o FPS: saia e entre de novo no Windows.' : 'O FPS precisa de uma liberação do Windows.', fps.access.needsRelogin ? null : { label: 'Liberar', run: () => Nexo.grantFpsAccess() }); });
  // Sessão automática: o observador do processo principal avisa quando um jogo abre e fecha.
  bridge?.onWatchGame?.((event) => {
    if (event.type === 'start' && !ctx.rec) start({ auto: true, name: event.name, gameId: event.gameId, pid: event.pid });
    if (event.type === 'end' && ctx.rec?.auto && (!ctx.rec.watchPid || ctx.rec.watchPid === event.pid)) stop();
  });
  bridge?.onFpsUpdate?.((update) => { if (ctx.rec) ctx.rec.lastFps = update.fps; });
  bridge?.onFpsError?.((error) => { fps.active = false; if (ctx.rec) { ctx.rec.useFps = false; } showLiveError(error.message); showToast('A medição de FPS não pôde ser feita. Veja a explicação na sessão.'); });
  bridge?.onFpsEnded?.(async () => { fps.active = false; if (ctx.rec && !ctx.rec.fpsResult) { try { ctx.rec.fpsResult = await bridge.stopFps(); } catch { /* o resumo final tenta de novo */ } } });

  Nexo.on('sala', (part) => { if (part === 'sessoes') { refreshFps(); renderList(); } });
  Nexo.commands.push(
    { label: 'Iniciar sessão de observação', hint: 'Sessões (Cortex)', run: () => { Nexo.go('sessions'); if (!ctx.rec) start(); } },
    { label: 'Parar a sessão e ver o relatório', hint: 'Sessões (Cortex)', run: () => { if (ctx.rec) stop(); else showToast('Nenhuma sessão em andamento.'); } }
  );
  renderRec();
  renderList();
  refreshFps();
  migrateOnce();
})();
