/*
 * Base da página e estado: parte de src/view-optimizer.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-optimizer/base'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { box } = ctx;
  const Opt = NexoOptimizer;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => reduce.matches || Nexo.effectsLite;
  const LAST_KEY = 'nexo-otimizacao-ultima';
  const STAGES = porIdioma(() => [
    { id: 'preparar', label: 'Preparar' }, { id: 'antes', label: t('cortex.otim.medirAntes') }, { id: 'aplicar', label: 'Aplicar' },
    { id: 'laboratorio', label: t('cortex.otim.laboratorio') }, { id: 'depois', label: t('cortex.otim.medirDepois') }, { id: 'conferir', label: 'Conferir' }
  ]);
  const STAGE_INDEX = new Map(STAGES.map((stage, index) => [stage.id, index]));
  const STATUS = porIdioma(() => ({ feito: ['Feito', 'ok'], falhou: [t('cortex.otim.naoAplicado'), 'bad'], desfeito: ['Desfeito: piorou', 'warn'], 'sem-ganho': [t('cortex.otim.semGanhoFicouComo'), 'muted'], rodando: ['Rodando', 'live'] }));
  const RISK = { baixo: 'risco baixo', moderado: 'risco moderado', alto: 'risco alto' };
  const state = { plan: null, games: [], game: '', allowRisk: 'moderado', picked: new Set(), loading: false, running: false, result: null, live: null, error: null };

  const ico = (id) => `<svg class="deep-ico" aria-hidden="true"><use href="#${id}"/></svg>`;
  const esc = (value) => escapeHtml(String(value ?? ''));
  const nodeOf = (step) => step.node || Opt.CATEGORY.get(step.category)?.node || 'windows';
  const pct = (value) => `${value > 0 ? '+' : ''}${Number(value).toFixed(1).replace('.', ',')}%`;
  const num = (value, digits = 1) => Number(value).toFixed(digits).replace('.', ',');

  const stepsWithPicks = () => (state.plan?.plan.steps || []).map((step) => ({ ...step, selected: state.picked.has(step.id) }));

  function stepRow(step) {
    const manual = step.method === 'manual';
    const testar = step.method === 'testar';
    const blocked = Boolean(step.blocked);
    const chips = [
      `<span class="opt-chip method-${esc(step.method)}">${esc(Opt.METHOD_LABEL[step.method] || step.method)}</span>`,
      step.risk && step.risk !== 'baixo' ? `<span class="opt-chip risk-${esc(step.risk)}">${esc(RISK[step.risk])}</span>` : '',
      step.admin ? '<span class="opt-chip admin">' + t('cortex.otim.pedePermissao') + '</span>' : '',
      step.tag ? `<span class="opt-chip">${esc(step.tag)}</span>` : '',
      step.evidence && !manual ? `<span class="opt-chip ev">${esc(Opt.EVIDENCE_LABEL[step.evidence] || step.evidence)}</span>` : ''
    ].join('');
    const change = step.from && step.to ? `<span class="opt-change">${esc(step.from)} <i aria-hidden="true">→</i> ${esc(step.to)}</span>` : '';
    let control = `<label class="opt-check"><input type="checkbox" data-pick="${esc(step.id)}"${state.picked.has(step.id) ? ' checked' : ''}${blocked ? ' disabled' : ''} /><i aria-hidden="true"></i><span class="sr-only">Incluir</span></label>`;
    if (manual) control = `<span class="opt-you" aria-hidden="true">${ico('i-wrench')}</span>`;
    if (testar) control = `<span class="opt-you" aria-hidden="true">${ico('i-refresh')}</span>`;
    const action = testar ? `<button class="btn sm" type="button" data-reboot-test="${esc(step.id)}">${t('cortex.otim.medirReinicio')}</button>`
      : step.goto ? `<button class="btn sm ghost" type="button" data-goto="${esc(step.goto)}">Abrir</button>` : '';
    return `<li class="opt-step${manual ? ' manual' : ''}${blocked ? ' blocked' : ''}" data-step="${esc(step.id)}">${control}
      <div class="opt-step-body"><strong>${esc(step.title)}</strong><p>${esc(step.why)}</p><div class="opt-chips">${chips}${change}</div></div>${action}</li>`;
  }

  function planHtml() {
    const answer = state.plan;
    const steps = stepsWithPicks();
    const counts = Opt.countsOf(steps);
    const phrase = Opt.needsPhrase(steps);
    const gameOptions = [`<option value="">${t('cortex.otim.nenhumEspecial')}</option>`, ...state.games.map((game) => `<option value="${esc(game.key)}"${state.game === game.key ? ' selected' : ''}>${esc(game.name)}${game.exeName ? '' : ' (o Nexo procura o executável)'}</option>`)].join('');
    const sections = answer.plan.categories.map((category) => {
      const list = steps.filter((step) => step.category === category.id);
      const selected = list.filter((step) => step.selected).length;
      const right = category.id === 'manual' ? `${list.length} ${list.length === 1 ? 'coisa' : 'coisas'}` : `${selected} de ${list.length}`;
      return `<section class="opt-section" data-cat="${esc(category.id)}"><header>${ico(category.icon)}<h4>${esc(category.label)}</h4><span>${esc(right)}</span></header><ul>${list.map(stepRow).join('')}</ul></section>`;
    }).join('');
    const facts = [`${counts.selected} ${counts.selected === 1 ? 'ajuste marcado' : 'ajustes marcados'}`, counts.admin ? t('cortex.otim.windowsPedePermissaoVez') : t('cortex.otim.semPedirPermissao'), counts.reboot ? t('cortex.otim.depoisReiniciar', { reboot: counts.reboot, reboot2: counts.reboot === 1 ? 'vale' : 'valem' }) : null, answer.onBattery ? t('cortex.otim.ligueTomadaAntesComecar') : null].filter(Boolean);
    return `<div class="opt-hero">
        <div class="opt-hero-text">
          <span class="deep-kicker">${t('cortex.otim.otimizarPc')}</span>
          <h3>${t('cortex.otim.planoFeitoPartirAnalise')}</h3>
          <p class="muted">${t('cortex.otim.nexoMedePcAplica')}</p>
          <div class="opt-controls">
            <label class="opt-field"><span>${t('cortex.otim.jogoPrincipal')}</span><span class="select"><select id="opt-game">${gameOptions}</select></span></label>
            <div class="opt-field"><span>${t('cortex.otim.ateOndeIrSozinho')}</span><div class="segmented sm" role="group" aria-label="Risco"><button type="button" data-risk="baixo" aria-pressed="${state.allowRisk === 'baixo'}">${t('cortex.otim.soSeguro')}</button><button type="button" data-risk="moderado" aria-pressed="${state.allowRisk === 'moderado'}">${t('cortex.otim.incluiModerado')}</button></div></div>
          </div>
          <p class="opt-facts">${facts.map(esc).join(' · ')}</p>
        </div>
        <div class="opt-hero-sky"><svg class="deep-sky deep-chart opt-sky" id="opt-plan-sky" viewBox="0 0 1000 320" aria-hidden="true">${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-plan')}</svg></div>
      </div>
      <div class="opt-sections">${sections}</div>
      <div class="opt-go">
        <label class="opt-consent"><input type="checkbox" id="opt-ack" /><span>${t('cortex.otim.entendoNexoVaiMudar')}</span></label>
        ${phrase ? '<label class="opt-phrase"><span>' + t('cortex.otim.haAjustesRiscoModerado') + ' <b>' + t('cortex.otim.entendoRisco') + '</b></span><input id="opt-phrase" type="text" autocomplete="off" spellcheck="false" maxlength="40" /></label>' : ''}
        <div class="opt-go-row"><button class="btn ghost" type="button" data-opt-back="1">${t('cortex.otim.voltarRelatorio')}</button><button class="btn primary opt-cta" type="button" data-opt-run="1"${counts.selected ? '' : ' disabled'}>${ico('i-bolt')}Otimizar agora</button></div>
      </div>`;
  }

  function paintPlanSky() {
    const sky = document.getElementById('opt-plan-sky');
    if (!sky) return;
    const steps = stepsWithPicks().filter((step) => step.selected);
    const count = {};
    for (const step of steps) count[nodeOf(step)] = (count[nodeOf(step)] || 0) + 1;
    for (const star of sky.querySelectorAll('.deep-star')) {
      const n = count[star.dataset.node] || 0;
      star.dataset.opt = n ? 'queued' : 'idle';
      star.querySelector('.deep-badge')?.remove();
      if (n) star.insertAdjacentHTML('beforeend', `<g class="deep-badge opt-badge" transform="translate(25 -3)"><circle r="10.5" /><text y="4">${n}</text></g>`);
    }
    Nexo.deepView.space(sky, 'chart');
  }
  const setStar = (sky, node, value) => { const star = sky?.querySelector(`.deep-star[data-node="${node}"]`); if (star && star.dataset.opt !== 'boosted') star.dataset.opt = value; };

  function paintRun() {
    const live = state.live;
    if (!live || !document.getElementById('opt-run-sky')) return;
    const index = STAGE_INDEX.has(live.stage) ? STAGE_INDEX.get(live.stage) : live.stage === 'rede' ? STAGE_INDEX.get('aplicar') : STAGES.length;
    for (const item of document.querySelectorAll('#opt-track li')) {
      const i = STAGE_INDEX.get(item.dataset.stage);
      item.dataset.state = i < index ? 'done' : i === index ? 'active' : 'pending';
    }
    const measuring = live.measure && ['antes', 'depois', 'confirmacao', 'depois-de-desfazer'].includes(live.measure.side) && ['antes', 'depois', 'conferir'].includes(live.stage);
    const extra = measuring ? ` ${t('cortex.otim.rodada2', { measure: live.measure.round, rounds: live.measure.rounds })}` : live.stage === 'laboratorio' && live.lab ? ` ${t('cortex.otim.par', { pair: live.lab.pair, pairs: live.lab.pairs })}` : '';
    setText('opt-action', `${live.detail || ''}${extra}`);
    const head = { preparar: 'Preparando', antes: t('cortex.otim.medindoPcComo'), aplicar: t('cortex.otim.aplicandoAjustes'), rede: t('cortex.otim.esperandoInternetVoltar'), laboratorio: t('cortex.otim.laboratorioEnergia'), depois: t('cortex.otim.medindoNovo'), conferir: t('cortex.otim.conferindoMudou') }[live.stage];
    if (head) setText('opt-headline', head);
    const fill = document.getElementById('opt-bar-fill');
    if (fill) fill.style.width = `${Math.min(100, ((index + (measuring ? (live.measure.round - 0.5) / live.measure.rounds : 0.4)) / STAGES.length) * 100)}%`;
    document.getElementById('opt-bar')?.setAttribute('aria-valuenow', String(index));
    const log = document.getElementById('opt-log');
    const key = live.log.join('|');
    if (log && log.dataset.key !== key) { log.dataset.key = key; log.innerHTML = live.log.map((line, i) => `<li${i === 0 ? ' class="fresh"' : ''}>${esc(line)}</li>`).join(''); }
    const sky = document.getElementById('opt-run-sky');
    sky.dataset.stage = live.stage;
    if (live.stage === 'laboratorio') setStar(sky, 'cpu', 'charging');
  }

  function renderRun() {
    const steps = stepsWithPicks().filter((step) => step.selected);
    const count = {};
    for (const step of steps) count[nodeOf(step)] = (count[nodeOf(step)] || 0) + 1;
    box.innerHTML = `<div class="opt-run">
        <div class="opt-run-head"><span class="deep-kicker">${t('cortex.otim.otimizandoPc')}</span><h3 id="opt-headline">${t('cortex.otim.medindoPcComo')}</h3></div>
        <svg class="deep-sky deep-chart opt-sky running" id="opt-run-sky" viewBox="0 0 1000 320" role="img" aria-label="Constelação do PC: cada estrela acende quando a parte dela é otimizada"><defs><linearGradient id="opt-sweep-grad" x1="0" x2="1"><stop offset="0" stop-color="#7fe3ff" stop-opacity="0" /><stop offset="0.85" stop-color="#9fe9ff" stop-opacity="0.16" /><stop offset="1" stop-color="#d9f7ff" stop-opacity="0.5" /></linearGradient></defs>${Nexo.deepView.chart(Nexo.deepView.report(), {}, {}, 'opt-run')}<rect class="opt-sweep" x="-80" y="-20" width="80" height="360" fill="url(#opt-sweep-grad)" transform="translate(-200 0)" /></svg>
        <div class="deep-now"><i class="deep-dot" aria-hidden="true"></i><strong id="opt-action" aria-live="polite">${t('cortex.otim.conferindoMedirDireito')}</strong></div>
        <ol class="opt-track" id="opt-track">${STAGES.map((stage) => `<li data-stage="${stage.id}"><i aria-hidden="true"></i><span>${esc(stage.label)}</span></li>`).join('')}</ol>
        <ul class="deep-facts opt-log" id="opt-log"></ul>
        <div class="deep-progress"><div class="deep-bar" role="progressbar" aria-label="Progresso da otimização" aria-valuemin="0" aria-valuemax="${STAGES.length}" id="opt-bar"><i id="opt-bar-fill"></i></div><span class="deep-time" id="opt-time">0:00</span><button class="btn sm" type="button" data-opt-cancel="1">Cancelar</button></div>
      </div>`;
    const sky = document.getElementById('opt-run-sky');
    for (const star of sky.querySelectorAll('.deep-star')) {
      star.querySelector('.deep-badge')?.remove();
      star.dataset.opt = count[star.dataset.node] ? 'queued' : 'idle';
    }
    Nexo.deepView.space(sky, 'chart');
    paintRun();
  }
  /** Ao aplicar: as estrelas das partes marcadas começam a carregar. */
  function charge() {
    const sky = document.getElementById('opt-run-sky');
    for (const star of sky?.querySelectorAll('.deep-star[data-opt="queued"]') || []) star.dataset.opt = 'charging';
  }
  /** Um ajuste terminou: onda de luz saindo da estrela, e ela passa a "otimizada" (ou âmbar, se foi desfeito). */
  function nova(event) {
    const sky = document.getElementById('opt-run-sky');
    const step = stepsWithPicks().find((item) => item.id === event.id);
    const node = step ? nodeOf(step) : Opt.CATEGORY.get(event.category)?.node;
    const star = sky?.querySelector(`.deep-star[data-node="${node}"]`);
    if (!star) return;
    star.dataset.opt = event.status === 'desfeito' ? 'undone' : 'boosted';
    if (calm()) return;
    star.insertAdjacentHTML('afterbegin', `<circle class="opt-nova${event.status === 'desfeito' ? ' warn' : ''}" r="8" />`);
    const wave = star.firstElementChild;
    setTimeout(() => wave.remove(), 1400);
  }
  function pulse(node) {
    const star = document.getElementById('opt-run-sky')?.querySelector(`.deep-star[data-node="${node}"]`);
    if (!star || calm()) return;
    star.insertAdjacentHTML('afterbegin', '<circle class="opt-nova soft" r="8" />');
    const wave = star.firstElementChild;
    setTimeout(() => wave.remove(), 1400);
  }

  /* Movimento (relógio único do app): anel girando nas estrelas carregando e a faixa de medição varrendo a carta. */
  let motion = null;
  function startMotion() {
    if (motion || !Nexo.clock) return;
    motion = (now) => {
      const sky = document.getElementById('opt-run-sky');
      if (!state.running || !sky) { motion = null; return false; }
      if (calm() || document.hidden) return true;
      const t = now / 1000;
      for (const star of sky.querySelectorAll('.deep-star[data-opt="charging"]')) {
        star.querySelector('.deep-ring')?.setAttribute('transform', `rotate(${Math.round((t * 90) % 360)})`);
        star.querySelector('.deep-glow')?.setAttribute('transform', `scale(${(1.05 + 0.18 * Math.sin(t * 4)).toFixed(3)})`);
      }
      const sweep = sky.querySelector('.opt-sweep');
      if (sweep) sweep.setAttribute('transform', ['antes', 'depois', 'conferir'].includes(sky.dataset.stage) ? `translate(${Math.round(((t * 260) % 1240) - 80)} 0)` : 'translate(-200 0)');
      const time = document.getElementById('opt-time');
      if (time && state.live) { const s = Math.floor((Date.now() - state.live.startedAt) / 1000); time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
      return true;
    };
    Nexo.clock.add(motion);
  }
  Object.assign(ctx, {
    LAST_KEY, Opt, STATUS, calm, charge, esc, ico, nodeOf, nova, num, paintPlanSky, paintRun, pct, planHtml, pulse,
    renderRun, startMotion, state, stepsWithPicks
  });
};
