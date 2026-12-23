/*
 * Progresso da análise: parte de src/view-deep.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-deep/progresso'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const {
    AREA, CONFIDENCE, NODES, SEVERITY, STAGES, STAGE_LOOK, factsList, inCortex, intro, labelOf, pageSpace,
    paintNames, paintSky, panel, reportBox, runBox, sky, spaceMotion, stageName, veilLabels
  } = ctx;
  /* ---------------- Progresso ---------------- */
  const minutes = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function tickClock() { setText('deep-time', minutes(Date.now() - ctx.startedAt)); }

  function show(which) {
    intro.hidden = which !== 'intro';
    runBox.hidden = which !== 'run';
    reportBox.hidden = which !== 'report';
    const optBox = document.getElementById('deep-opt');
    if (optBox) optBox.hidden = which !== 'opt';
    panel.dataset.mode = which;
    // O espaço preto toma a página só a partir da verificação completa (rodando, relatório, otimização).
    const spaceOn = which !== 'intro' && !inCortex;
    document.body.classList.toggle('deep-space', spaceOn);
    if (spaceOn) pageSpace(); else spaceMotion();
    requestAnimationFrame(() => { for (const svg of panel.querySelectorAll('.space-stage > .deep-sky')) veilLabels(svg); });
  }

  /* ---------------- Despertar da placa de vídeo (link PCIe sob carga) ---------------- */
  // Um shader pesado num canvas fora da tela por alguns segundos: a placa sai do repouso e o link PCIe sobe ao máximo.
  /*
   * Carga na placa de vídeo, a pedido da análise: um sombreador pesado desenhado fora da tela (nada aparece). Serve para
   * acordar a placa (o link PCIe real só aparece com ela trabalhando) e, na verificação completa, para o teste de
   * ~45 s em que o Nexo lê temperatura, clock e energia. ms = 0 para na hora (Cancelar).
   */
  let gpuLoad = null;
  function gpuWake(ms) {
    if (gpuLoad) { gpuLoad.stop(); gpuLoad = null; }
    const span = Math.min(60000, Math.max(0, Number(ms) || 0));
    if (!span) return;
    const size = span > 10000 ? 2048 : 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', antialias: false }) || canvas.getContext('webgl', { powerPreference: 'high-performance' });
    if (!gl) return;
    const compile = (type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); return shader; };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}'));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `precision highp float;uniform float t;void main(){vec2 u=gl_FragCoord.xy/${size}.0;float a=0.0;for(int i=0;i<160;i++){float f=float(i);a+=sin(u.x*f+t)*cos(u.y*f-t*0.7)/(1.0+f);}gl_FragColor=vec4(a,a*0.5,1.0-a,1.0);}`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, size, size);
    const time = gl.getUniformLocation(program, 't');
    const until = performance.now() + span;
    // Lote por quadro: começa com 6 (ou 4) passadas e cai até 1 se um lote passar de LOTE_MS. Um lote longo demais na
    // placa (ainda mais com a janela escondida, quando não há quadro de tela para dar folga) faz o Windows ou o
    // Chromium acharem que a placa travou e derrubarem o processo de vídeo do Nexo (item 37 da 0.11.16).
    const LOTE_MS = 120;
    let passes = span > 10000 ? 6 : 4;
    let alive = true;
    const stop = () => { document.removeEventListener('visibilitychange', escondeu); if (!alive) return; alive = false; gl.getExtension('WEBGL_lose_context')?.loseContext(); };
    // Processo de vídeo caiu ou a placa foi reiniciada: a carga para por aqui (a leitura da análise segue sem ela).
    canvas.addEventListener('webglcontextlost', () => { alive = false; }, { once: true });
    // Com a janela minimizada ou escondida não há quadros de tela (requestAnimationFrame para): aí o laço segue por
    // temporizador, e o gl.finish() garante que cada volta seja trabalho de verdade na placa.
    let quadro = 0; // o quadro de tela que o laço espera (0: nenhum)
    const next = (folga) => { if (document.hidden) setTimeout(() => frame(performance.now()), folga); else quadro = requestAnimationFrame(frame); };
    // Escondida no meio da espera, o quadro não vem mais: o laço troca para o temporizador na hora.
    const escondeu = () => { if (document.hidden && quadro) { cancelAnimationFrame(quadro); quadro = 0; next(0); } };
    const frame = (now) => {
      quadro = 0;
      if (!alive || gl.isContextLost()) { alive = false; return; }
      const started = performance.now();
      for (let i = 0; i < passes; i += 1) { gl.uniform1f(time, now / 1000 + i); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.finish();
      if (performance.now() - started > LOTE_MS && passes > 1) passes -= 1;
      // Escondida: uma folga curta entre lotes, para a placa nunca ficar presa num trabalho sem fim.
      if (now < until) next(4); else stop();
    };
    gpuLoad = { stop };
    document.addEventListener('visibilitychange', escondeu);
    next(0);
  }

  /* ---------------- Relatório ---------------- */
  const n = (value, digits = 0) => (Number.isFinite(value) ? window.NexoI18n.fmtNumber(value, { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—');
  const mb = (bytes) => (bytes >= 1048576 * 10 ? `${Math.round(bytes / 1048576)} MB/s` : `${n(bytes / 1048576, 1)} MB/s`);
  const duration = (ms) => { const s = Math.round(ms / 1000); return s >= 60 ? t('cortex.deep.minutosSegundos', { min: Math.floor(s / 60), s: s % 60 }) : t('cortex.deep.segundos', { s }); };
  const toneOf = (score) => {
    if (score >= 80) return 'good';
    return score >= 55 ? 'warn' : 'bad';
  };
  const AREA_ICON = { processador: 'i-chip', memoria: 'i-ram', video: 'i-gpu', disco: 'i-disk', windows: 'i-win', rede: 'i-net', energia: 'i-bolt', fundo: 'i-eye' };
  const AREA_NODE = { processador: 'cpu', memoria: 'memory', video: 'gpu', disco: 'disk', windows: 'windows', rede: 'network', energia: 'windows', fundo: 'windows' };
  const NODE_ICON = { cpu: 'i-chip', board: 'i-board', memory: 'i-ram', gpu: 'i-gpu', disk: 'i-disk', network: 'i-net', windows: 'i-win' };
  const icon = (id) => `<svg class="deep-ico" aria-hidden="true"><use href="#${id}"/></svg>`;
  const KIND_LABEL = porIdioma(() => ({
    antivirus: t('cortex.deep.tipo.antivirus'), atualizacao: t('cortex.deep.tipo.atualizacao'), indexacao: t('cortex.deep.tipo.indexacao'),
    manutencao: t('cortex.deep.tipo.manutencao'), nuvem: t('cortex.deep.tipo.nuvem'), navegador: t('cortex.deep.tipo.navegador'),
    comunicacao: t('cortex.deep.tipo.comunicacao'), gravacao: t('cortex.deep.tipo.gravacao'), overlay: t('cortex.deep.tipo.overlay'), rgb: 'RGB',
    audio: t('cortex.deep.tipo.audio'), 'papel-de-parede': t('cortex.deep.papelParede'), virtualizacao: t('cortex.deep.maquinaVirtual'),
    fabricante: t('cortex.deep.tipo.fabricante'), rede: t('cortex.deep.tipo.rede'), atualizador: t('cortex.deep.tipo.atualizador'),
    download: t('cortex.deep.tipo.download'), mineracao: t('cortex.deep.tipo.mineracao'), midia: t('cortex.deep.tipo.midia'),
    desenvolvimento: t('cortex.deep.tipo.desenvolvimento'), desconhecido: t('cortex.deep.tipo.desconhecido')
  }));
  /** Pedaço de HTML com texto escapado: el('p', 'muted', 'texto'). */
  const el = (name, cls, text) => `<${name}${cls ? ' class="' + cls + '"' : ''}>${escapeHtml(text)}</${name}>`;
  function paintStages(index, status) {
    const box = document.getElementById('deep-stages');
    if (!box) return;
    if (box.dataset.ready !== Nexo.platform) {
      box.innerHTML = STAGES.map((stage) => {
        let [node, ico] = STAGE_LOOK[stage.id] || ['windows', 'i-spark'];
        // No Linux a etapa do sistema não é "Windows": ícone da rede no lugar do logotipo.
        if (stage.id === 'windows' && Nexo.platform === 'linux') { ico = 'i-disk'; node = 'windows'; }
        return `<li data-node="${node}" data-state="pending"><span class="stage-ico">${icon(ico)}</span>${el('span', 'stage-name', stageName(stage))}</li>`;
      }).join('');
      box.dataset.ready = Nexo.platform || 'win32';
    }
    [...box.children].forEach((li, i) => {
      let state = 'pending';
      if (status === 'done' || i < index) state = 'done';
      else if (i === index) state = status === 'running' ? 'active' : 'stopped';
      if (li.dataset.state !== state) li.dataset.state = state;
      if (state === 'active') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }

  function renderProgress(progress) {
    if (!progress || progress.status === 'done') return;
    show('run');
    paintSky(progress);
    paintNames(sky, progress.names, progress.nodes);
    ctx.startedAt = Date.now() - (Number(progress.elapsedMs) || 0);
    tickClock();
    const index = Math.min(STAGES.length - 1, progress.stageIndex || 0);
    const stage = STAGES[index];
    let within = 0.45;
    if (stage.id === 'behind' && progress.observed?.of) within = Math.min(1, progress.observed.done / progress.observed.of);
    const pct = Math.min(100, ((index + within) / STAGES.length) * 100);
    const fill = document.getElementById('deep-bar-fill');
    if (fill) fill.dataset.css = `width:${pct.toFixed(1)}%`;
    document.getElementById('deep-bar')?.setAttribute('aria-valuenow', String(index + 1));
    setText('deep-count', t('cortex.deep.etapa', { index: index + 1, total: STAGES.length, stage: stageName(stage) }));
    paintStages(index, progress.status);
    let action = progress.action || '…';
    if (progress.status === 'cancelled') action = t('cortex.deep.analiseCancelada');
    else if (progress.status === 'error') action = t('cortex.deep.naoConseguiTerminar', { error: progress.error || t('cortex.deep.erroDesconhecido') });
    setText('deep-action', action);
    const facts = (progress.facts || []).slice(-5);
    const key = facts.map((item) => item.text).join('|');
    if (factsList.dataset.key !== key) {
      factsList.dataset.key = key;
      factsList.innerHTML = facts.map((item, i) => `<li data-level="${escapeHtml(item.level || 'info')}" data-node="${escapeHtml(item.node || 'none')}"${i === facts.length - 1 ? ' class="fresh"' : ''}>${escapeHtml(item.text)}</li>`).join('');
    }
  }
  const list = (items, render) => items.map(render).join('');
  const cardTitle = (ico, text) => `<h4>${icon(ico)}${escapeHtml(text)}</h4>`;

  function actionButton(action) {
    if (!action) return '';
    if (action.settings && Nexo.platform !== 'linux') return `<button class="btn sm" type="button" data-deep-settings="${escapeHtml(action.settings)}">${t('cortex.deep.abrirWindows')}</button>`;
    if (action.goto) return `<button class="btn sm" type="button" data-deep-goto="${escapeHtml(action.goto)}">${t('cortex.deep.abrirNexo')}</button>`;
    if (action.taskManager) return '<button class="btn sm" type="button" data-deep-taskmgr="1">' + t('cortex.deep.gerenciadorTarefas') + '</button>';
    return '';
  }

  function findingHtml(item) {
    const evidence = (item.evidence || []).filter(Boolean);
    const detail = item.detail ? el('p', '', item.detail) : '';
    const proofTitle = item.id.startsWith('causa-') ? el('span', 'finding-why', t('cortex.deep.euAchoIsso')) : '';
    const proof = evidence.length ? proofTitle + '<ul class="finding-evidence">' + list(evidence, (line) => el('li', '', line)) + '</ul>' : '';
    const how = item.action?.how ? '<p class="finding-how"><b>' + t('cortex.deep.fazer') + '</b> ' + escapeHtml(item.action.how) + '</p>' : '';
    const trust = [CONFIDENCE[item.confidence], item.gain].filter(Boolean).join(' · ');
    const cause = item.id.startsWith('causa-') && item.id !== 'causa-engasgos';
    return `<article class="finding${cause ? ' finding-cause' : ''}" data-severity="${escapeHtml(item.severity)}" data-node="${AREA_NODE[item.area] || 'windows'}" data-finding="${escapeHtml(item.id)}">
      <header><span class="finding-badge">${icon(AREA_ICON[item.area] || 'i-spark')}</span>${el('span', 'finding-tag', SEVERITY[item.severity] || item.severity)}${el('strong', '', item.title)}${el('span', 'finding-area', item.area === 'windows' && Nexo.platform === 'linux' ? t('cortex.deep.sistema') : AREA[item.area] || '')}</header>
      ${detail}${proof}${how}
      <footer>${el('span', '', trust)}<span class="finding-actions">${actionButton(item.action)}</span></footer>
    </article>`;
  }

  /**
   * Linha de uma peça em título + etiquetas: "AMD Ryzen 7 5700X3D · Zen 3, Ryzen 5000 · 8 núcleos" vira o título
   * "AMD Ryzen 7 5700X3D" e as etiquetas "Zen 3", "Ryzen 5000" e "8 núcleos".
   */
  function splitLine(text) {
    const value = String(text || '');
    const m = value.match(/^(.*?)(?: · | → |: )(.*)$/);
    let title = value;
    let rest = '';
    if (m) { title = m[1]; rest = m[2]; } else { const parts = value.split(', '); title = parts[0]; rest = parts.slice(1).join(', '); }
    const chips = rest.replace(/[()]/g, ', ').split(/ · |, /).map((part) => part.trim()).filter(Boolean).slice(0, 7);
    return { title, chips };
  }

  /** Seu PC: cada peça identificada (nome grande + etiquetas) e, embaixo, o que ela significa (limites, recursos, upgrade). */
  function pcHtml(report) {
    const lines = report.lines || [];
    const profile = report.profile || {};
    let traits = {};
    try { traits = NexoHardware.traits(profile); } catch { traits = {}; }
    const rows = NODES.map((item) => {
      const mine = lines.filter((line) => line.node === item.id).map((line) => line.text);
      if (item.id === 'windows' && profile.os?.name) mine.unshift([profile.os.name, profile.kindLabel].filter(Boolean).join(' · '));
      const means = traits[item.id] || [];
      if (!mine.length && !means.length) return '';
      const head = mine.length ? splitLine(mine[0]) : { title: labelOf(item, profile.os?.platform), chips: [] };
      const chips = head.chips.length ? '<div class="pc-chips">' + list(head.chips, (chip) => el('span', '', chip)) + '</div>' : '';
      const others = list(mine.slice(1), (line) => el('p', 'pc-more', line));
      const meaning = means.length ? '<ul class="pc-means">' + list(means, (line) => el('li', '', line)) + '</ul>' : '';
      return `<li data-node="${item.id}"><span class="pc-badge">${icon(NODE_ICON[item.id])}</span><div class="pc-body">${el('span', 'pc-type', labelOf(item, profile.os?.platform))}${el('strong', 'pc-title', head.title)}${chips}${others}${meaning}</div></li>`;
    }).join('');
    const cpu = profile.cpu || {};
    const unknown = cpu.known === false && cpu.name ? el('p', 'muted pc-know', t('cortex.deep.naoReconheciPelaNomenclatura', { name: cpu.name })) : '';
    const body = rows ? '<ul class="pc-list">' + rows + '</ul>' : el('p', 'muted', t('cortex.deep.relatorioNaoGuardouPecas'));
    return `<section class="deep-card deep-pc">${cardTitle('i-chip', t('cortex.deep.pcPecaPeca'))}${body}${unknown}</section>`;
  }

  /** O que o laboratório já mediu de cada ajuste (memória local do laboratório). */
  function labStatus(knobs) {
    let evidence = {};
    try { evidence = readJSON('nexo-lab-v1', null)?.evidence || {}; } catch { evidence = {}; }
    const tested = Object.entries(evidence).filter(([key, value]) => knobs.some((knob) => key.startsWith(knob + '=')) && value?.n > 0);
    if (!tested.length) return { tested: 0, best: null };
    const best = Math.max(...tested.map(([, value]) => Number(value.mean) || 0));
    return { tested: tested.length, best };
  }

  /** Plano para este PC, como uma rota: primeiro a BIOS (uma vez), depois o laboratório (o Nexo testa), depois acompanhar. */
  function planHtml(report) {
    const steps = NexoDeep.plan(report.profile || {}, report.findings || []);
    if (!steps.length) return '';
    const GROUPS = [['bios', t('cortex.deep.bios'), t('cortex.deep.voceFazVez'), 'i-board'], ['laboratorio', t('cortex.deep.laboratorio'), t('cortex.deep.nexoTestaMedeNeste'), 'i-flask'], ['acompanhar', t('cortex.deep.acompanhar'), t('cortex.deep.verMelhorou'), 'i-eye']];
    const item = (step) => {
      let status = '';
      if (step.kind === 'laboratorio') {
        const lab = labStatus(step.knobs || []);
        const best = lab.best > 0 ? t('cortex.deep.melhorOpcao', { pct: n(lab.best, 1) }) : '';
        status = lab.tested ? `<span class="pill" data-role="done">${escapeHtml([tp('cortex.deep.opcoesTestadas', lab.tested), best].filter(Boolean).join(' · '))}</span>` : `<span class="pill" data-role="todo">${t('cortex.deep.aTestar')}</span>`;
      } else if (step.done) status = `<span class="pill" data-role="done">${t('cortex.deep.feito')}</span>`;
      return `<li${step.done ? ' data-done="1"' : ''}>${el('strong', '', step.title)}${status}${el('p', 'muted', step.why)}</li>`;
    };
    const groups = GROUPS.map(([kind, label, hint, ico]) => {
      const mine = steps.filter((step) => step.kind === kind);
      if (!mine.length) return '';
      return `<li class="plan-stop" data-kind="${kind}"><span class="plan-mark">${icon(ico)}</span><div><h5>${escapeHtml(label)} <span>${escapeHtml(hint)}</span></h5><ul class="plan-list">${list(mine, item)}</ul></div></li>`;
    }).join('');
    const labButton = steps.some((step) => step.kind === 'laboratorio') ? '<button class="btn sm" type="button" data-deep-goto="lab">' + t('cortex.deep.abrirLaboratorio') + '</button>' : '';
    return `<section class="deep-card deep-plan">${cardTitle('i-flask', t('cortex.deep.planoPc'))}${el('p', 'muted', t('cortex.deep.montadoPartirPecasCada'))}<ol class="plan-route">${groups}</ol>${labButton}</section>`;
  }

  function behindRow(item, top, weight) {
    const width = Math.max(4, Math.min(100, (weight(item) / top) * 100));
    const gpuFirst = item.gpuAvg > item.cpuAvg;
    const peak = item.cpuPeak >= item.cpuAvg * 2 && item.cpuPeak >= 8;
    const main = gpuFirst ? t('cortex.deep.video', { gpuAvg: n(item.gpuAvg, 1) }) : t(peak ? 'cortex.deep.cpuComPico' : 'cortex.deep.cpuPct', { cpu: n(item.cpuAvg, 1), pico: n(item.cpuPeak) });
    let second = null;
    if (gpuFirst && item.cpuAvg >= 0.5) second = `CPU ${n(item.cpuAvg, 1)}%`;
    else if (!gpuFirst && item.gpuAvg >= 1) second = t('cortex.deep.video2', { gpuAvg: n(item.gpuAvg, 1) });
    const extra = [item.ioAvg >= 1048576 ? t('cortex.deep.discoTaxa', { taxa: mb(item.ioAvg) }) : null, second, item.impact === 'memoria' ? t('cortex.deep.gbMemoria', { memBytes: n(item.memBytes / 1073741824, 1) }) : null].filter(Boolean).join(' · ');
    const known = item.kind !== 'desconhecido';
    const sub = [known && item.label.toLowerCase() !== item.name.toLowerCase() ? item.name : null, extra].filter(Boolean).join(' · ');
    const kindText = KIND_LABEL[item.kind];
    const repeats = kindText && String(known ? item.label : item.name).toLowerCase().includes(kindText.toLowerCase());
    const kind = kindText && !repeats ? `<span class="kind-chip" data-kind="${escapeHtml(item.kind)}">${escapeHtml(kindText)}</span>` : '';
    return `<li data-impact="${escapeHtml(item.impact)}"><div class="row"><span class="row-name">${el('strong', '', known ? item.label : item.name)}${kind}</span>${el('span', '', main)}</div><div class="bar"><i data-css="width:${width.toFixed(1)}%"></i></div>${sub ? el('small', '', sub) : ''}</li>`;
  }

  function behindHtml(report) {
    const obs = report.observation;
    if (!obs) return '';
    const games = (obs.games || []).map((game) => `<span class="pill" data-role="game">${t('cortex.deep.jogo', { label: escapeHtml(game.label) })}</span>`);
    const launchers = (obs.launchers || []).slice(0, 4).map((item) => `<span class="pill" data-role="launcher">${escapeHtml(item.label)}</span>`);
    const weight = (item) => Math.max(item.cpuAvg, item.gpuAvg, item.ioAvg / 1048576 / 2);
    const top = Math.max(10, ...(obs.background || []).map(weight));
    const rows = (obs.background || []).filter((item) => item.impact !== 'nenhum').slice(0, 8).map((item) => behindRow(item, top, weight)).join('');
    const sys = obs.system || {};
    const stats = [Number.isFinite(sys.cpuAvg) ? t('cortex.deep.processadorTotal', { cpuAvg: n(sys.cpuAvg) }) : null, Number.isFinite(sys.dpcAvg) ? `DPC ${n(sys.dpcAvg, 1)}%` : null, Number.isFinite(sys.diskBusyAvg) ? t('cortex.deep.discoOcupado', { pct: n(sys.diskBusyAvg) }) : null,
      Number.isFinite(sys.availMBMin) ? t('cortex.deep.memoriaLivreMinGb', { availMBMin: n(sys.availMBMin / 1024, 1) }) : null, obs.self?.cpuAvg ? t('cortex.deep.proprioNexoUsouMedindo', { cpuAvg: n(obs.self.cpuAvg, 1) }) : null].filter(Boolean).join(' · ');
    const intro = `${tp('cortex.deep.observei', obs.samples, { s: n(obs.seconds) })} ${games.length ? t('cortex.deep.jogoLaunchersProprioNexo') : t('cortex.deep.nenhumJogoAbertoPesa')}`;
    const pills = games.length || launchers.length ? '<div class="pill-row">' + [...games, ...launchers].join('') + '</div>' : '';
    const body = rows ? '<ul class="ledger deep-ledger">' + rows + '</ul>' : '<p class="deep-clean">' + t('cortex.deep.nadaPesandoTras') + '</p>';
    return `<section class="deep-card deep-behind">${cardTitle('i-eye', games.length ? t('cortex.deep.rodaTrasJogo') : t('cortex.deep.rodaTras'))}${el('p', 'muted', intro)}${pills}${body}${el('small', 'muted', stats)}</section>`;
  }
  Object.assign(ctx, {
    AREA_NODE, behindHtml, cardTitle, duration, el, findingHtml, gpuWake, icon, list, n, pcHtml, planHtml,
    renderProgress, show, tickClock, toneOf
  });
};
