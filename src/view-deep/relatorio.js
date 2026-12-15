/*
 * Relatório: parte de src/view-deep.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-deep/relatorio'] = function instalar(ctx) {
  const {
    AREA_NODE, CHART, EDGES, NODES, TOP, behindHtml, bridge, calm, cardTitle, duration, el, findingHtml, icon,
    labelOf, list, n, paintStates, pcHtml, planHtml, plural, reportBox, show, softDef, space, starGlow, starSpark,
    toneOf, veil
  } = ctx;
  /**
   * Termômetro de 30 °C até o limite da peça: verde com folga, amarelo perto, vermelho no limite. `limitText` diz o que é
   * o limite ("o limite do processador" ou "o ponto em que a maioria das placas começa a frear").
   */
  function meterHtml(label, value, limit, limitText = 'o limite') {
    if (!Number.isFinite(value)) return '';
    const low = 30;
    const pct = Math.max(0, Math.min(100, ((value - low) / (limit - low)) * 100));
    const room = limit - value;
    let zone = 'cool';
    if (room <= 5) zone = 'hot';
    else if (room <= 15) zone = 'warm';
    const where = limitText.includes('°C') ? limitText : limitText + ' (' + limit + ' °C)';
    const note = room > 0.5 ? `${Math.round(room)} °C de folga até ${where}` : `chegou ${/^os? /.test(where) ? 'a' + where : 'a ' + where}`;
    return `<div class="meter" data-zone="${zone}"><div class="meter-head">${el('span', '', label)}<strong>${n(value)} °C</strong></div><div class="meter-track"><i data-css="left:${pct.toFixed(1)}%"></i></div>${el('small', '', note)}</div>`;
  }

  /** As pistas do PCIe desenhadas: acesas as que estão em uso, apagadas as que a placa aceitaria. */
  function lanesHtml(gen, width, maxWidth, maxGen) {
    if (!width) return '';
    const total = Math.max(width, maxWidth || width);
    const lanes = Array.from({ length: Math.min(16, total) }, (_, i) => `<i${i < width ? ' class="on"' : ''}></i>`).join('');
    const now = gen ? `PCIe ${gen}.0 x${width}` : `x${width}`;
    const betterGen = maxGen && gen && maxGen > gen;
    const wider = maxWidth && maxWidth > width;
    let note = `${plural(width, 'pista', 'pistas')} em uso`;
    const accepts = [betterGen ? 'PCIe ' + maxGen + '.0' : '', wider ? 'x' + maxWidth : ''].filter(Boolean).join(' ');
    if (accepts) note = 'a placa aceita ' + accepts;
    return `<div class="lanes"><div class="meter-head">${el('span', '', 'Link da placa de vídeo')}<strong>${escapeHtml(now)}</strong></div><div class="lane-row" aria-hidden="true">${lanes}</div>${el('small', '', note)}</div>`;
  }

  /** O que a verificação completa testou de verdade, com o resultado de cada teste numa linha. */
  function testsHtml(report) {
    const t = report.tests;
    if (!t) return '';
    const rows = [];
    const gb = (mb) => NexoHardware.gbText(mb * 1048576);
    if (t.memtest?.testedMB) rows.push(['memory', 'i-ram', 'Memória', `${gb(t.memtest.testedMB)} gravados e conferidos em ${plural(t.memtest.passes, 'passada', 'passadas')}`, t.memtest.errors ? `${plural(t.memtest.errors, 'erro', 'erros')}` : 'nenhum erro', t.memtest.errors ? 'warn' : 'ok']);
    if (Number.isFinite(t.gpuStress?.tempPeak)) rows.push(['gpu', 'i-gpu', 'Placa de vídeo', `${t.gpuStress.seconds || 45} s sob carga${Number.isFinite(t.gpuStress.clockEnd) ? `, ${n(t.gpuStress.clockEnd)} MHz no fim` : ''}`, `${t.gpuStress.tempPeak} °C`, t.gpuStress.thermalHits >= 2 ? 'warn' : 'ok']);
    if (Number.isFinite(t.diskTest?.seqWriteMBs)) rows.push(['disk', 'i-disk', 'Disco', `${t.diskTest.sizeMB} MB gravados${t.diskTest.latency ? `, resposta de ${n(t.diskTest.latency.p50Ms, 1)} ms` : ''}`, `${n(t.diskTest.seqWriteMBs)} MB/s`, 'ok']);
    const net = t.network?.internet;
    if (net) rows.push(['network', 'i-net', 'Rede', Number.isFinite(net.ms) ? `${net.count} medidas; oscila ${n(net.jitter, 1)} ms${t.network.gateway && Number.isFinite(t.network.gateway.ms) ? `, roteador ${n(t.network.gateway.ms, 1)} ms` : ''}` : 'sem resposta da internet', Number.isFinite(net.ms) ? `${n(net.ms)} ms · ${n(net.loss, 0)}% perdido` : '—', !Number.isFinite(net.ms) || net.loss >= 2 ? 'warn' : 'ok']);
    const driverCount = t.drivers ? Object.values(t.drivers).reduce((sum, items) => sum + items.length, 0) : 0;
    if (driverCount) rows.push(['board', 'i-chip', 'Drivers', 'vídeo, rede, áudio, chipset e armazenamento', `${driverCount} conferidos`, 'ok']);
    if (t.during) { const bad = (t.during.whea || 0) + (t.during.tdr || 0) + (t.during.disk || 0); rows.push(['windows', 'i-alert', 'Durante os testes', 'erros de hardware, do vídeo e do disco registrados pelo Windows', bad ? `${plural(bad, 'erro', 'erros')}` : 'nenhum erro', bad ? 'warn' : 'ok']); }
    if (!rows.length) return '';
    return `<section class="deep-card deep-tests">${cardTitle('i-flask', 'O que foi testado')}<ul class="test-rows">${list(rows, ([node, ico, label, detail, result, tone]) => `<li data-node="${node}" data-tone="${tone}"><span class="test-ico">${icon(ico)}</span><div>${el('strong', '', label)}${el('small', '', detail)}</div>${el('b', 'test-result', result)}</li>`)}</ul></section>`;
  }

  function loadHtml(report) {
    const { load } = report;
    if (!load) return '';
    const cpu = report.profile?.cpu || {};
    const gpuInfo = load.gpu || {};
    const linkFromDevice = (load.links || []).map((item) => item.link).find((link) => link?.width);
    const gen = gpuInfo.pcieGen || linkFromDevice?.gen || null;
    const width = gpuInfo.pcieWidth || linkFromDevice?.width || null;
    const maxWidth = gpuInfo.pcieWidthMax || linkFromDevice?.maxWidth || null;
    const maxGen = gpuInfo.pcieGenMax || linkFromDevice?.maxGen || null;
    const clocks = [[load.clock?.allCoreMHz, 'todos os núcleos'], [load.clock?.singleMHz, 'um núcleo (turbo)']].filter(([value]) => Number.isFinite(value) && value > 0);
    const nums = clocks.length ? '<div class="load-nums">' + list(clocks, ([value, label]) => `<div><strong>${n(value)}</strong><span>MHz · ${escapeHtml(label)}</span></div>`) + '</div>' : '';
    const cpuMeter = meterHtml('Temperatura no pico', load.temps?.cpuPeak, NexoDeep.tjMaxOf ? NexoDeep.tjMaxOf(cpu) : 100, 'o limite');
    const cpuBlock = nums || cpuMeter ? `<div class="load-block" data-node="cpu">${el('span', 'load-cap', 'Processador em carga')}${nums}${cpuMeter}</div>` : '';
    const gpuMeter = meterHtml('Temperatura no pico', load.temps?.gpuPeak, 90, 'os 90 °C, onde a maioria das placas começa a frear');
    const lanes = lanesHtml(gen, width, maxWidth, maxGen);
    const gpuBlock = gpuMeter || lanes ? `<div class="load-block" data-node="gpu">${el('span', 'load-cap', 'Placa de vídeo acordada')}${gpuMeter}${lanes}</div>` : '';
    const single = load.bench?.single ? '<strong>' + n(load.bench.single, 0) + '</strong>' + el('small', '', 'um núcleo') : '';
    const bench = load.bench?.multi ? `<div class="load-bench" data-node="board">${el('span', '', 'Pontuação do Nexo')}<strong>${n(load.bench.multi, 0)}</strong>${el('small', '', 'todos os núcleos')}${single}</div>` : '';
    const signed = (value, digits) => (value >= 0 ? '+' : '') + n(value, digits);
    const changes = (report.comparison?.changes || []).map((item) => (item.pct === undefined ? `${item.label}: ${signed(item.delta, 0)} °C` : `${item.label}: ${signed(item.pct, 1)}%`));
    const body = cpuBlock || gpuBlock ? `<div class="load-grid">${cpuBlock}${gpuBlock}</div>${bench}` : `${bench}<p class="muted">Sem leituras de sensores neste PC.</p>`;
    const since = changes.length ? el('p', 'muted load-since', `Desde a análise de ${new Date(report.comparison.at).toLocaleDateString('pt-BR')}: ${changes.join('; ')}`) : '';
    return `<section class="deep-card deep-load">${cardTitle('i-bolt', 'Teste de carga')}${body}${since}</section>`;
  }

  /*
   * Sua rotina: o que o Nexo aprendeu com o tempo (cérebro local) cruzado com o que a análise viu agora. Um programa
   * pesando por trás que já causou lentidões antes ganha esse histórico como evidência (e sobe de "sugestão").
   */
  const nameKey = (value) => String(value || '').toLowerCase().replace(/\.exe$/, '');
  function routineOf(report) {
    const brain = Nexo.store?.brain;
    if (!brain) return null;
    const ledger = brain.ledger();
    const byName = new Map(ledger.map((entry) => [nameKey(entry.name), entry]));
    const now = new Map((report.observation?.background || []).map((item) => [nameKey(item.name), item]));
    const episodes = brain.recentEpisodes(14 * 24 * 3600e3);
    return { info: brain.learning(), ledger, byName, now, episodes };
  }

  function withRoutine(findings, routine) {
    if (!routine) return findings;
    return findings.map((item) => {
      const name = item.id.startsWith('fundo-') ? nameKey(item.id.replace(/^fundo-(presenca-)?/, '')) : null;
      const past = name ? routine.byName.get(name) : null;
      if (!past) return item;
      const note = `o Nexo já viu ele por trás de ${plural(past.events, 'lentidão', 'lentidões')} (${past.minutes} min no total)`;
      return { ...item, severity: item.severity === 'baixa' ? 'media' : item.severity, confidence: 'alta', evidence: [...(item.evidence || []), note] };
    });
  }

  function routineHtml(routine) {
    if (!routine) return '';
    const { info, ledger, now, episodes } = routine;
    const facts = [`${plural(info.days, 'dia', 'dias')} de convivência`, `${info.coverage}% da rotina semanal conhecida`, plural(episodes.length, 'lentidão nos últimos 14 dias', 'lentidões nos últimos 14 dias')];
    const rows = ledger.slice(0, 4).map((entry) => {
      const live = now.get(nameKey(entry.name));
      const stats = plural(entry.events, 'episódio', 'episódios') + ' · ' + entry.minutes + ' min';
      return `<li>${el('strong', '', entry.name)}${el('span', '', stats)}${live ? '<span class="pill" data-role="now">pesando agora</span>' : ''}</li>`;
    }).join('');
    const empty = info.days < 1 ? el('p', 'muted', 'O Nexo ainda está conhecendo a sua rotina; a cada dia ele aprende mais e cruza com as próximas análises.') : '';
    return `<section class="deep-card deep-routine">${cardTitle('i-clock', 'Sua rotina')}${el('p', 'muted', facts.join(' · '))}${rows ? '<ul class="routine-list">' + rows + '</ul>' : ''}${empty}</section>`;
  }

  /** Mini gráfico da nota nas últimas análises deste PC. */
  function scoreTrend(history) {
    const points = (history || []).filter((item) => Number.isFinite(item.score));
    if (points.length < 2) return '';
    const xs = points.map((_, i) => 4 + (i * 112) / (points.length - 1));
    const ys = points.map((item) => 30 - (item.score / 100) * 26);
    const line = xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
    const label = `Nota nas últimas análises: ${points.map((item) => item.score).join(', ')}`;
    return `<svg class="deep-trend" viewBox="0 0 120 34" role="img" aria-label="${escapeHtml(label)}"><polyline points="${line}" /><circle cx="${xs[xs.length - 1].toFixed(1)}" cy="${ys[ys.length - 1].toFixed(1)}" r="2.6" /></svg>`;
  }

  function headline(main, more, ok, count) {
    const parts = [count('alta') ? `${count('alta')} para resolver` : null, count('media') ? `${count('media')} que vale ajustar` : null, more.length ? plural(more.length, 'sugestão', 'sugestões') : null].filter(Boolean);
    const right = ok.length ? ` e ${plural(ok.length, 'coisa já certa', 'coisas já certas')}` : '';
    if (parts.length) return `${parts.join(', ')}${right}.`;
    return ok.length ? `Nada para resolver; ${plural(ok.length, 'coisa conferida e certa', 'coisas conferidas e certas')}.` : 'Nada para resolver.';
  }

  function stamp(report, fromDisk) {
    const when = new Date(report.at);
    const comparison = report.comparison;
    const since = comparison ? [comparison.resolved?.length ? plural(comparison.resolved.length, 'resolvido', 'resolvidos') + ' desde a última análise' : null, comparison.appeared?.length ? plural(comparison.appeared.length, 'novo', 'novos') : null].filter(Boolean).join(', ') : '';
    const time = when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return [`${fromDisk ? 'Última análise: ' : ''}${when.toLocaleDateString('pt-BR')} às ${time}`, `${duration(report.durationMs)} de análise`, report.onBattery ? 'na bateria' : null, since || null].filter(Boolean).join(' · ');
  }

  /**
   * Carta celeste do relatório: nebulosa na cor de cada peça (âmbar onde há o que ajustar), órbitas de fundo, poeira,
   * as ligações e cada estrela com o tipo e o nome da peça. O número na estrela é quantos pontos ela tem para ajustar.
   */
  /** `prefix`: ids dos degradês e filtros desta carta (cada carta na página precisa dos seus, senão uma usa os da outra). */
  function chartSvg(names, nodes, counts, platform, prefix = 'deep-chart') {
    const defs = veil(prefix + '-neb', '#ffe7b8', 0.05) + veil(prefix + '-neb-warn', '#ffb35c', 0.1) + softDef(prefix);
    const nebula = NODES.map((item) => {
      const [x, y] = CHART[item.id];
      const warn = nodes[item.id] === 'warn';
      return `<circle cx="${x}" cy="${y}" r="${warn ? 140 : 112}" fill="url(#${prefix}-neb${warn ? '-warn' : ''})" />`;
    }).join('');
    const orbits = '<g class="deep-orbitlines" aria-hidden="true"><ellipse cx="480" cy="166" rx="430" ry="138" /><ellipse cx="480" cy="166" rx="280" ry="90" /><ellipse cx="480" cy="166" rx="132" ry="44" /></g>';
    const edges = EDGES.map(([a, b]) => `<line class="deep-edge" data-a="${a}" data-b="${b}" x1="${CHART[a][0]}" y1="${CHART[a][1]}" x2="${CHART[b][0]}" y2="${CHART[b][1]}" pathLength="1" />`).join('');
    const stars = NODES.map((item, index) => {
      const [x, y] = CHART[item.id];
      const top = TOP.has(item.id);
      const count = counts[item.id] || 0;
      const badge = count ? `<g class="deep-badge" transform="translate(25 -3)"><circle r="10.5" /><text y="4">${count}</text></g>` : '';
      const name = names[item.id] ? `<text class="deep-name" y="${top ? -30 : 60}">${escapeHtml(names[item.id])}</text>` : '';
      return `<g class="deep-star${name ? ' named' : ''}" data-node="${item.id}" data-state="${nodes[item.id] || 'done'}" data-order="${index}" transform="translate(${x} ${y})">
        <circle class="deep-hit" r="30" />${starGlow(prefix, item.id, 30)}<circle class="deep-ring" r="17" />${starSpark(prefix, item.id, 12.5)}${badge}
        <text class="deep-label" y="${top ? (name ? -52 : -30) : 40}">${escapeHtml(labelOf(item, platform))}</text>${name}</g>`;
    }).join('');
    return `<defs>${defs}</defs><g class="deep-nebula" aria-hidden="true">${nebula}</g>${orbits}<g class="deep-edges">${edges}</g><g class="deep-stars">${stars}</g>`;
  }

  /** Placar em fichas: quantos para resolver, para ajustar, sugestões e o que já está certo (cada ficha leva até a lista). */
  function tallyHtml(count, more, ok) {
    const chips = [
      ['alta', count('alta'), 'para resolver', 'findings'],
      ['media', count('media'), count('media') === 1 ? 'vale ajustar' : 'valem ajustar', 'findings'],
      ['baixa', more.length, more.length === 1 ? 'sugestão' : 'sugestões', 'more'],
      ['ok', ok.length, ok.length === 1 ? 'já certa' : 'já certas', 'ok']
    ].filter(([, value]) => value > 0);
    return chips.length ? '<div class="deep-tally">' + list(chips, ([sev, value, label, jump]) => `<button type="button" class="tally" data-sev="${sev}" data-jump="${jump}"><b>${value}</b>${escapeHtml(label)}</button>`) + '</div>' : '';
  }

  /** Nota de 0 a 100 sempre numérica: relatório antigo ou corrompido recalcula pelos achados. */
  function scoreOf(report) {
    const raw = typeof report?.score === 'number' && Number.isFinite(report.score) ? report.score : NexoDeep.healthScore(report?.findings || []);
    return Math.max(0, Math.min(100, Math.round(raw)));
  }

  /** Depois de montar: estrelas acendendo uma a uma, anel da nota enchendo e cartões entrando em sequência. */
  function finishReport() {
    const chart = document.getElementById('deep-report-sky');
    for (const star of chart.querySelectorAll('.deep-star')) {
      star.setAttribute('tabindex', '0');
      star.setAttribute('role', 'button');
      const label = star.querySelector('.deep-label')?.textContent || 'peça';
      const name = star.querySelector('.deep-name')?.textContent;
      star.setAttribute('aria-label', 'Ver ' + (name ? label + ': ' + name : label) + ' em Seu PC');
      star.style.setProperty('--i', star.dataset.order || '0');
    }
    paintStates(chart, Object.fromEntries([...chart.querySelectorAll('.deep-star')].map((star) => [star.dataset.node, star.dataset.state])));
    reportBox.querySelectorAll('.deep-card').forEach((card, index) => card.style.setProperty('--i', String(index)));
    const ring = reportBox.querySelector('.deep-score .ring');
    const go = () => { if (ring) ring.style.strokeDashoffset = ring.dataset.target; };
    if (calm()) { go(); reportBox.classList.add('calm'); } else { reportBox.classList.remove('calm'); requestAnimationFrame(() => requestAnimationFrame(go)); }
  }

  function renderReport(report, { fromDisk = false } = {}) {
    if (!report || !Array.isArray(report.findings)) return;
    ctx.lastReport = report;
    Nexo.state.deep = report;
    const { comparison } = report;
    const routine = routineOf(report);
    const findings = withRoutine(report.findings, routine).sort((a, b) => NexoDeep.SEVERITY_ORDER[a.severity] - NexoDeep.SEVERITY_ORDER[b.severity]);
    const count = (severity) => findings.filter((item) => item.severity === severity).length;
    const main = findings.filter((item) => item.severity === 'alta' || item.severity === 'media');
    const more = findings.filter((item) => item.severity === 'baixa' || item.severity === 'info');
    const ok = findings.filter((item) => item.severity === 'ok');
    const mainHtml = main.length ? list(main, findingHtml) : '<p class="deep-clean">Nada importante para resolver. 🎉</p>';
    const moreHtml = more.length ? `<details class="deep-more"${main.length ? '' : ' open'}><summary>${plural(more.length, 'sugestão', 'sugestões e observações')}</summary>${list(more, findingHtml)}</details>` : '';
    const resolved = comparison?.resolved?.length ? el('p', 'deep-resolved', 'Resolvido desde a última vez: ' + comparison.resolved.join('; ')) : '';
    const okHtml = ok.length ? `<section class="deep-card deep-ok">${cardTitle('i-check', 'Já está certo')}<ul>` + list(ok, (item) => el('li', '', item.title)) + '</ul></section>' : '';
    const score = scoreOf(report);
    let story = { identity: '', verdict: '', good: null };
    if (report.profile?.cpu) { try { story = NexoDeep.narrative(report.profile, findings); } catch { /* perfil incompleto */ } }
    let names = {};
    try { names = NexoHardware.shortNames(report.profile || {}); } catch { names = {}; }
    const nodes = Object.fromEntries(NODES.map((item) => [item.id, 'done']));
    const counts = {};
    for (const item of main) {
      const id = AREA_NODE[item.area];
      if (!id) continue;
      nodes[id] = 'warn';
      counts[id] = (counts[id] || 0) + 1;
    }
    const ring = 2 * Math.PI * 42;
    const ticks = Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * Math.PI * 2; const r1 = i % 5 ? 47 : 45.5; return `<line x1="${(50 + r1 * Math.cos(a)).toFixed(2)}" y1="${(50 + r1 * Math.sin(a)).toFixed(2)}" x2="${(50 + 49 * Math.cos(a)).toFixed(2)}" y2="${(50 + 49 * Math.sin(a)).toFixed(2)}" />`; }).join('');
    reportBox.innerHTML = `<div class="deep-hero">
        <div class="deep-hero-top">
          <div class="deep-score-box"><div class="deep-score" data-tone="${toneOf(score)}"><svg viewBox="0 0 100 100" aria-hidden="true"><g class="ring-ticks">${ticks}</g><circle class="ring-bg" cx="50" cy="50" r="42" /><circle class="ring" cx="50" cy="50" r="42" stroke-dasharray="${ring.toFixed(1)}" stroke-dashoffset="${ring.toFixed(1)}" data-target="${(ring * (1 - score / 100)).toFixed(1)}" /></svg><strong>${score}</strong><span>de 100</span></div>${scoreTrend(report.history)}</div>
          <div class="deep-head-text">${el('span', 'deep-kicker', report.origem === 'cortex' ? 'Feita pelo Cortex com o PC parado' : fromDisk ? 'Seu PC, da última análise' : 'Seu PC, entendido')}${el('h3', '', story.identity || (main.length ? 'O que encontrei no seu PC' : 'Seu PC está em ordem'))}${story.verdict ? el('p', 'deep-verdict', story.verdict) : ''}${story.good ? el('p', 'deep-good', story.good) : ''}${tallyHtml(count, more, ok)}</div>
          <div class="deep-hero-actions">${Nexo.platform === 'win32' && bridge?.planOptimization ? `<button class="btn primary opt-cta" type="button" data-deep-optimize="1">${icon('i-bolt')}Otimizar este PC</button><button class="btn" type="button" data-deep-again="1">Analisar de novo</button>` : '<button class="btn primary" type="button" data-deep-again="1">Analisar de novo</button>'}${el('small', 'muted', stamp(report, fromDisk))}</div>
        </div>
        <svg class="deep-sky deep-chart" id="deep-report-sky" viewBox="0 0 1000 320" role="group" aria-label="Carta celeste do seu PC: cada estrela é uma peça; as alaranjadas, com um número, têm algo para ajustar. Toque numa para ver a peça.">${chartSvg(names, nodes, counts, report.platform || report.profile?.os?.platform)}</svg>
        <p class="deep-chart-hint">Cada estrela é uma peça do seu PC. As alaranjadas, com um anel e um número, têm algo para ajustar; toque numa para ver os detalhes dela.</p>
      </div>
      <div class="deep-grid">
        <div class="deep-col">
          <section class="deep-card deep-findings">${cardTitle('i-spark', 'O que fazer, do mais importante para o menos')}${mainHtml}${moreHtml}${resolved}</section>
          ${behindHtml(report)}
          ${loadHtml(report)}
          ${routineHtml(routine)}
        </div>
        <div class="deep-col">${testsHtml(report)}${pcHtml(report)}${planHtml(report)}${okHtml}</div>
      </div>`;
    show('report');
    space(document.getElementById('deep-report-sky'), 'chart');
    finishReport();
    Nexo.decorateFindings?.(report);
  }
  Object.assign(ctx, { chartSvg, renderReport, scoreOf });
};
