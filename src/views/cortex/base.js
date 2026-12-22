/*
 * Cortex — a página própria do cérebro novo do Nexo (a casa da nova IA; as próximas partes vão morar aqui).
 *  - topo: estado, ritmo (carretel), o pensamento de agora e o painel de números (memória, dias, relações provadas);
 *  - "Até onde o Cortex pode ir": Só observar / Pedir antes de testar (+ teto; frase só para moderado ou alto) /
 *    Testar sozinho com o PC parado (um clique);
 *  - diário de investigações por estado, com a página aberta (pergunta, hipóteses com fio de confiança, testes, provas
 *    com o trecho guardado e a linha do tempo dos pensamentos; "Pode testar" / "Agora não" quando aguarda você);
 *  - diário de causas (criaturas: sombra enquanto é suspeita, cor quando um teste prova) e instrumentos que faltaram;
 *  - salas em abas logo abaixo do topo: Investigações (o que está acima), Conversa (src/view-conversa.js), Análise e
 *    otimização, Sessões, Laboratório e Saúde (as antigas páginas, com os mesmos ids e handlers dos módulos delas; Nexo.go('<página antiga>') abre o
 *    Cortex já na sala, pelo Nexo.showCortexPart). A sala aberta é anunciada pelo evento 'sala' e Nexo.inSala(id);
 *  - o ponto na barra quando o Cortex espera você e a janela da primeira escolha (uma vez por abertura, até a pessoa escolher).
 * Tudo o que vem da memória passa por escapeHtml. As regras puras ficam em src/cortex/page.js.
 * Arte opcional em assets/arte/cortex/ (manifest.json): cada arquivo é conferido antes; sem ele, tudo é desenhado.
 * Efeitos (poeira, névoa, vagalumes, carretel, clarão de "apoiada") andam no relógio único (Nexo.clock, 30 quadros), só
 * com a página aberta e a janela visível e em foco; param no modo Leve e com "menos movimento".
 */
(function () {
  const panel = document.querySelector('[data-view-panel="cortex"]');
  const Page = window.NexoCortexPage;
  if (!panel || !Page) return;
  const cx = {};
  window.__nexoCortexView = cx; // as outras partes (src/views/cortex/*.js) leem e escrevem aqui
  const bridge = desktopBridge;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const has = (name) => typeof bridge?.[name] === 'function';
  const SIGNALS = window.NexoRelations?.SIGNALS || {};
  const space = window.NexoLabSpace || {};
  const KNOBS = new Map([...(space.SPACE || []), ...(space.LINUX_SPACE || [])].map((knob) => [knob.id, knob]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduce.matches || Nexo.effectsLite;
  const BASE = `${window.__assetBase || ''}assets/arte/cortex/`;
  const $id = (id) => document.getElementById(id);

  /* ---------- Arte opcional: papel → arquivo (o mesmo do manifest.json) ---------- */
  const ART = {
    'medalhao-aberta': 'medalhao-aberta.webp', 'medalhao-aguardando': 'medalhao-aguardando.webp', 'medalhao-concluida': 'medalhao-concluida.webp',
    'bestiario-temp_cpu': 'bestiario-temp_cpu.webp', 'bestiario-gpu': 'bestiario-gpu.webp', 'bestiario-disk': 'bestiario-disk.webp',
    'bestiario-mem': 'bestiario-mem.webp', 'bestiario-programa_pesado': 'bestiario-programa_pesado.webp', 'bestiario-cpu': 'bestiario-cpu.webp',
    'bestiario-ajuste': 'bestiario-ajuste.webp', 'bestiario-rotina': 'bestiario-rotina.webp', 'bestiario-desconhecida': 'bestiario-desconhecida.webp',
    nevoa: 'nevoa.webp', vagalume: 'vagalume.webp', cinza: 'cinza.webp',
    pluma: 'pluma.webp', faisca: 'faisca.webp', clarao: 'clarao.webp', anel: 'anel.webp',
    mariposa: 'mariposa.webp', 'onda-sino': 'onda-sino.webp', folha: 'folha.webp'
  };
  const FRAMES = { faisca: [5, 15], clarao: [4, 8], mariposa: [5, 14] }; // [quadros, fps]
  const art = new Map(); // papel → Image carregada
  let artReady = null;
  /** Confere cada arquivo de arte uma vez (Image solta: arquivo ausente não vira erro na tela) e marca as raízes. */
  function ensureArt() {
    if (!artReady) {
      artReady = Promise.all(Object.entries(ART).map(([role, file]) => new Promise((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => { art.set(role, img); resolve(); };
        img.onerror = () => resolve();
        img.src = BASE + file;
      }))).then(markArt);
    }
    return artReady;
  }
  const artClasses = () => [...art.keys()].map((role) => `cx-a-${role}`);
  function markArt() { panel?.classList.add(...artClasses()); }
  const artImg = (role, cls = '') => (art.has(role) ? `<img class="${cls}" src="${BASE}${ART[role]}" alt="" draggable="false" />` : '');

  /* ---------- Desenhos de reserva (sem arte) ---------- */
  const SPOOL_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><path d="M12 7h24M12 41h24" stroke-width="3"/><path d="M15 9v30M33 9v30" stroke-width="2.4"/><path d="M15 14l18 3M15 21l18 3M15 28l18 3M15 34l18 2" stroke-width="2" opacity=".85"/></g></svg>';
  const MEDAL_SVG = (tone) => `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="#2b1c24" stroke="#c9a35a" stroke-opacity=".6" stroke-width="1.5"/><circle cx="32" cy="32" r="18" fill="#3d2530" stroke="#0a090d" stroke-width="3"/><circle cx="32" cy="32" r="8" fill="${tone}" stroke="#0a090d" stroke-width="2"/><path d="M26 33l12-3" stroke="#0a090d" stroke-width="2.2"/></svg>`;
  const MEDAL_ROLE = { aberta: 'medalhao-aberta', esperando: 'medalhao-aberta', aguardando: 'medalhao-aguardando', concluida: 'medalhao-concluida' };
  const MEDAL_TONE = { aberta: '#b9b0a0', esperando: '#b9b0a0', aguardando: '#e2394a', concluida: '#f0d48e' };
  function medal(item) {
    const s = item?.status || 'aberta';
    const dim = s === 'concluida' && item.verdict?.status === 'nao-resolvido';
    return `<span class="cx-medal${dim ? ' dim' : ''}" aria-hidden="true">${artImg(MEDAL_ROLE[s] || 'medalhao-aberta') || MEDAL_SVG(MEDAL_TONE[s] || '#b9b0a0')}</span>`;
  }
  const BEAST_ICON = { temp_cpu: 'i-alert', gpu: 'i-gpu', disk: 'i-disk', mem: 'i-ram', programa_pesado: 'i-win', cpu: 'i-chip', ajuste: 'i-sliders', rotina: 'i-clock', desconhecida: 'i-search' };
  const beastArt = (creature) => artImg(`bestiario-${creature}`) || `<svg aria-hidden="true"><use href="#${BEAST_ICON[creature] || 'i-search'}"/></svg>`;

  /* ---------- Textos ---------- */
  const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  /** Nome de gente de um sinal (o mesmo mapa do narrador); id desconhecido volta como veio. */
  function label(id) {
    const raw = String(id || '');
    if (raw === 'rotina') return t('cortex.base.variacaoNormalDestePc');
    if (raw === 'desconhecida') return t('cortex.base.algoNexoAindaNao');
    return SIGNALS[raw]?.label || (raw.startsWith('ajuste:') && KNOBS.get(raw.slice(7))?.label) || raw;
  }
  const hypLabel = (h) => label(h.source === 'desconhecida' ? 'desconhecida' : h.source === 'rotina' ? 'rotina' : h.cause);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (t) => { if (!Number.isFinite(t)) return ''; const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const percent = (b) => `${Math.round(b * 100)}%`;
  const STATUS = { get aberta() { return t('cortex.base.investigando'); }, get esperando() { return t('cortex.base.esperandoRepetir'); }, get aguardando() { return t('cortex.base.aguardandoVoce'); } };
  const VERDICT = { get apoiada() { return t('cortex.base.provada'); }, get correlacionada() { return t('cortex.base.soObservada'); }, get 'nao-resolvido'() { return t('cortex.base.naoResolvida'); } };
  const chipKey = (item) => (item.status === 'concluida' ? item.verdict?.status || 'nao-resolvido' : item.status || 'aberta');
  const chipText = (item) => (item.status === 'concluida' ? VERDICT[item.verdict?.status] || t('cortex.base.concluida') : STATUS[item.status] || t('cortex.base.investigando'));
  const HSTATE = { get apoiada() { return t('cortex.base.provadaTeste'); }, get correlacionada() { return t('cortex.base.apareceJunto'); }, get suspeita() { return t('cortex.base.suspeita'); }, get derrubada() { return t('cortex.base.derrubada'); } };
  const VERB = { get lembrar() { return t('cortex.base.conferiHistorico'); }, get esperar() { return t('cortex.base.fiqueiOlhoRepeticao'); }, get medir() { return t('cortex.base.medi'); }, get intervir() { return t('cortex.base.testeiAjuste'); } };
  // Ícone de cada tipo de passo (antes eram letras soltas: "L", "M", "E" pareciam defeito).
  const STEP_ICON = { lembrar: 'history', esperar: 'clock', medir: 'chart', intervir: 'flask' };
  const stepMark = (type) => window.NexoFeatures?.icon?.(STEP_ICON[type] || 'spark') || '';
  const SEEN = { get sobe() { return t('cortex.base.subiu'); }, get desce() { return t('cortex.base.caiu'); }, get igual() { return t('cortex.base.igual'); }, get presente() { return t('cortex.base.apareceu'); }, get ausente() { return t('cortex.base.naoApareceu'); }, get antes() { return t('cortex.base.comecouSubirAntesSintoma'); }, get depois() { return t('cortex.base.soSubiuDepoisSintoma'); } };
  const question = (item) => Page.question(item.symptom, item.anomaly?.at ?? item.at, label(item.symptom));

  /** O pedido do Cortex, dito como ele diria. */
  function askText(action) {
    const target = action?.target || '';
    if (action?.type === 'intervir') {
      const knob = KNOBS.get(target.replace(/^ajuste:/, ''));
      const risk = knob?.risk ? ` (${t('cortex.lab.risco', { nivel: knob.risk })})` : '';
      return t('cortex.base.queroTestar', { ajuste: label(target), risco: risk });
    }
    if (action?.type === 'medir') return t('cortex.base.queroMedir', { alvo: label(target) });
    return t('cortex.base.queroFazerTesteSeparar');
  }

  function experimentRows(list) {
    // "Esperando" que já teve resultado depois (mesma ação) sai da lista: o resultado conta a história.
    return list.filter((e, i) => !(e.status === 'esperando' && list.slice(i + 1).some((n) => n.action?.type === e.action?.type && n.action?.target === e.action?.target)));
  }
  // Bloqueios passageiros (experimento interrompido com detail = motivo): o teste volta depois.
  const DELAYED = { get quente() { return t('cortex.base.processadorEstavaQuente'); }, get ocupado() { return t('cortex.base.outroProgramaEstavaUsando'); }, get bateria() { return t('cortex.base.pcEstavaBateria'); },
    get ponto() { return t('cortex.base.pontoRestauracaoTinhaVencido'); } };
  function experimentResult(e) {
    switch (e.status) {
      case 'feito': {
        const seen = SEEN[e.outcome?.observed];
        if (!seen) return t('cortex.base.naoConseguiClassificarVi');
        return `${cap(seen)}.${e.outcome.significant === false ? t('cortex.base.diferencaFoiPequenaEntao') : ''}`;
      }
      case 'esperando': return t('cortex.base.esperandoSintomaAcontecerNovo');
      case 'interrompido': return DELAYED[e.detail] ? t('cortex.base.adiado', { motivo: DELAYED[e.detail] }) : t('cortex.base.interrompidoPorqueVoceVoltou');
      case 'invalido': return e.detail === 'sem-referencia' ? t('cortex.base.virouMedidaReferenciaEu') : t('cortex.base.naoValeuComoEvidencia');
      case 'falhou': return t('cortex.base.naoDeu', { motivo: e.detail ? `: ${e.detail}` : '' });
      default: return String(e.status || '');
    }
  }
  function snippet(anomaly) {
    if (!anomaly) return '';
    const parts = [];
    const win = anomaly.window;
    if (win && Number.isFinite(win.from) && Number.isFinite(win.to)) parts.push(t('cortex.base.janela', { de: stamp(win.from), ate: hm(win.to) }));
    const unit = SIGNALS[anomaly.symptom]?.unit || '';
    if (Number.isFinite(anomaly.data?.value)) parts.push(t('cortex.base.pico', { valor: `${Math.round(anomaly.data.value)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}` }));
    if (anomaly.data?.culprit) parts.push(t('cortex.base.primeiroPlano', { programa: anomaly.data.culprit }));
    if (anomaly.kind === 'sessao') parts.push(t('cortex.base.sessaoJogo'));
    return parts.length ? `<span class="cx-snip">${t('cortex.base.trechoGuardado')} ${escapeHtml(parts.join(' · '))}</span>` : '';
  }

  /* ---------- Estado da página ---------- */
  cx.stats = null; cx.settings = null; cx.rhythm = null; cx.items = []; let bridgeError = null; cx.toolAsk = null; cx.proposals = null; cx.discoveries = null; cx.rebootPlan = null;
  const details = new Map(); // inv → { sig, data }
  cx.tab = null; cx.selected = null; cx.pendingRisk = null; cx.pactNote = '';
  // Portão de interrupção (fatia 4): jogo aberto/fechado agora, e se a pessoa abriu a lista do que ficou guardado.
  cx.gameOn = false; cx.gameEnd = null; cx.keptOpen = false;
  const Portao = window.NexoPortao || null;
  const RESUMO_VISTO = 'nexo.cortex.resumoVisto';
  const GUARDADOS = 'nexo.cortex.guardados'; // avisos de outras partes do app guardados no "Sem interrupções"
  const readKept = () => { try { const v = JSON.parse(localStorage.getItem(GUARDADOS) || '[]'); return Array.isArray(v) ? v.filter((k) => k && typeof k.texto === 'string' && Number.isFinite(k.at)).slice(-50) : []; } catch { return []; } };
  /*
   * Para as outras partes do Nexo (ex.: o "relatório da sessão pronto" depois do jogo): com o "Sem interrupções" ligado,
   * Nexo.cortexKeep(texto) guarda o aviso para o resumo e devolve true (quem chamou não mostra nada); desligado, false.
   */
  Nexo.cortexKeep = (texto) => {
    if (cx.settings?.semInterrupcoes?.on !== true) return false;
    try { localStorage.setItem(GUARDADOS, JSON.stringify([...readKept(), { texto: String(texto || '').slice(0, 200), at: Date.now() }].slice(-50))); } catch { /* sem armazenamento: só não entra no resumo */ }
    return true;
  };
  const sig = (item) => `${item.status}|${item.verdict?.status || ''}|${item.pensamento || ''}|${item.pedido?.target || ''}`;
  const DETAIL_MAX = 30; // diário de causas e instrumentos olham as 30 mais recentes

  async function load({ withDetails = true } = {}) {
    if (!has('cortexList')) { bridgeError = t('cortex.base.versaoAppAindaNao'); return; }
    const safe = (p, fallback) => p.catch(() => fallback);
    [cx.stats, cx.settings, cx.rhythm, cx.items, cx.toolAsk, cx.solo] = await Promise.all([
      safe(bridge.cortexStats(), null), safe(bridge.cortexSettings(), null), has('cortexRhythm') ? safe(bridge.cortexRhythm(), null) : null, safe(bridge.cortexList({ limit: 200 }), []),
      has('cortexToolAsk') ? safe(bridge.cortexToolAsk(), null) : null, has('cortexSoloState') ? safe(bridge.cortexSoloState(), null) : null
    ]);
    cx.proposals = withDetails && has('cortexProposals') ? await safe(bridge.cortexProposals(), null) : cx.proposals;
    cx.discoveries = withDetails && has('cortexDiscoveries') ? await safe(bridge.cortexDiscoveries(), null) : cx.discoveries;
    cx.rebootPlan = withDetails && has('cortexRebootPlan') ? await safe(bridge.cortexRebootPlan(), null) : cx.rebootPlan;
    cx.items = Array.isArray(cx.items) ? cx.items : [];
    bridgeError = cx.stats ? null : t('cortex.base.naoConseguiLerCortex');
    if (!withDetails) return;
    await Promise.all(cx.items.slice(0, DETAIL_MAX).map(async (item) => {
      const cached = details.get(item.inv);
      if (cached && cached.sig === sig(item)) return;
      try { details.set(item.inv, { sig: sig(item), data: await bridge.cortexGet(item.inv) }); } catch { /* fica sem o detalhe */ }
    }));
  }
  const detailOf = (inv) => details.get(inv)?.data || null;

  /* ---------- Topo: uma linha de estado e uma linha de números ---------- */
  const PERMS = { observar: 'permObservar', pedir: 'permPedir', sozinho: 'permSozinho' };
  function renderState() {
    const host = $id('cx-state');
    const on = cx.stats?.ativo !== false && !bridgeError;
    const state = cx.rhythm?.state || cx.stats?.ritmo || 'leve';
    const deep = on && state === 'profundo';
    const reason = cx.rhythm?.reason || cx.stats?.motivo || '';
    const testing = cx.stats?.testando || cx.rhythm?.testando || null;
    const badge = Page.seal(cx.stats, bridgeError);
    const usual = deep ? t('cortex.hall.deepWhy') : t('cortex.hall.lightWhy');
    const now = testing ? t('cortex.status.testando', { tipo: testing }) : reason ? cap(reason) : usual;
    const perm = PERMS[cx.settings?.permission];
    host.innerHTML = `<span class="cx-seal ${badge.tone}">${badge.tone === 'on' ? t('cortex.hall.on') : t('cortex.hall.off')}</span>
      ${on ? `<span class="cx-rhythm${deep || testing ? ' deep' : ''}"><span class="cx-spool" aria-hidden="true">${SPOOL_SVG}</span><span>${escapeHtml(now)}</span></span>` : ''}
      <span class="cx-state-acts">${on && perm ? `<button type="button" class="btn sm ghost" data-perm title="${escapeHtml(t('cortex.status.permTitulo'))}">${t(`cortex.status.${perm}`)}</button>` : ''}${on && cx.settings ? quietPill() : ''}</span>`;
    renderThought(on, testing);
  }
  /** O último pensamento, no alto das Investigações; some quando ele é o próprio pedido, já aberto na página. */
  function renderThought(on, testing) {
    const el = $id('cx-thought');
    if (!el) return;
    const current = cx.items.find((item) => item.status !== 'concluida') || cx.items[0];
    el.hidden = !on || !current?.pensamento || current.status === 'aguardando';
    el.innerHTML = el.hidden ? '' : `<small>${testing ? t('cortex.hall.testingNow') : t('cortex.hall.lastThought')}</small><q>${escapeHtml(current.pensamento)}</q>`;
  }

  /** A chave "Sem interrupções": fácil de ligar e de desligar, no topo do Cortex. */
  function quietPill() {
    const q = cx.settings?.semInterrupcoes || {};
    const tip = q.on ? t('cortex.hall.quietOffTip') : t('cortex.hall.quietOnTip');
    const since = q.on && q.desde ? ` <small>${t('cortex.hall.quietSince', { hora: cx.hhmm(q.desde) })}</small>` : '';
    return `<button type="button" class="cx-quiet" role="switch" data-quiet aria-checked="${q.on === true}" title="${escapeHtml(tip)}"><i aria-hidden="true"></i><span>${t('cortex.hall.quiet')}${since}</span></button>`;
  }

  /**
   * Calibração (fase 3): quanto as previsões do Cortex antes de cada teste acertaram, a nota de Brier (0 = perfeita,
   * 0,25 = moeda) e, com pares suficientes, a confiança real de quando ele diz 70%.
   */
  function calibStat(c, num) {
    if (!c || !(c.n >= 5)) return `<div class="cx-stat cx-calib" title="${escapeHtml(t('cortex.calib.waitTip'))}"><b>${c && c.n ? `${c.n}/5` : '0/5'}</b><span>${t('cortex.calib.wait')}</span></div>`;
    const hit = Number.isFinite(c.taxa) ? c.taxa * 100 : NaN;
    const real = Number.isFinite(c.fala70) ? ` ${t('cortex.calib.says70', { n: num(c.fala70 * 100) })}` : '';
    const tip = t('cortex.calib.tip', { brier: num(c.brier, 2), conf: num(c.confiabilidade, 3), res: num(c.resolucao, 3), inc: num(c.incerteza, 3), n: c.n }) + real;
    return `<div class="cx-stat cx-calib" title="${escapeHtml(tip)}"><b>${num(hit)}%</b><span>${t('cortex.calib.label')}</span></div>`;
  }
  function renderStats() {
    const host = $id('cx-stats');
    const on = cx.stats && cx.stats.ativo !== false;
    host.hidden = !on;
    if (!on) { host.innerHTML = ''; return; }
    const mb = Number.isFinite(cx.stats.memoria?.bytes) ? cx.stats.memoria.bytes / 1048576 : NaN;
    const days = Page.memoryDays(cx.stats.desde, Date.now());
    const proven = Number.isFinite(cx.stats.provadas) ? cx.stats.provadas : NaN;
    const tests = Number.isFinite(cx.stats.testesHoje) ? cx.stats.testesHoje : NaN;
    const num = (v, digits = 0) => (Number.isFinite(v) ? v.toLocaleString(window.NexoI18n?.locale || 'pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '--');
    const stat = (value, text) => `<div class="cx-stat"><b>${value}</b><span>${text}</span></div>`;
    host.innerHTML = `${stat(num(days), days === 1 ? t('cortex.hall.dayOne') : t('cortex.hall.days'))}
      ${stat(`${num(mb, mb < 10 ? 1 : 0)} MB`, t('cortex.hall.disk'))}
      ${stat(num(proven), proven === 1 ? t('cortex.hall.provenOne') : t('cortex.hall.proven'))}
      ${stat(num(tests), tests === 1 ? t('cortex.testsTodayOne') : t('cortex.testsToday'))}
      ${calibStat(cx.stats.calibracao, num)}
      ${has('cortexExport') ? `<button type="button" class="btn sm ghost" data-cx-export title="${escapeHtml(t('cortex.hall.exportTip'))}">${t('cortex.hall.export')}</button>` : ''}`;
  }

  // A memória do Cortex fica só neste PC; aqui a pessoa pede uma cópia (o arquivo vai para onde ela escolher).
  $id('cx-stats').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-cx-export]');
    if (!button || !has('cortexExport')) return;
    button.disabled = true;
    try {
      const result = await bridge.cortexExport();
      if (result?.ok) showToast(t('cortex.base.copiaMemoriaCortexSalva'));
      else if (!result?.cancelled) showToast(result?.reason || t('cortex.base.naoConseguiExportarMemoria'));
    } catch (error) { showToast(error.message || t('cortex.base.naoConseguiExportarMemoria')); }
    button.disabled = false;
  });

  function renderBanner() {
    const host = $id('cx-banner');
    const off = bridgeError || cx.stats?.ativo === false;
    const warn = cx.readRestoreWarn();
    host.hidden = !off && !warn;
    const memory = cx.stats?.motivo ? t('cortex.banner.memoryWhy', { motivo: cx.stats.motivo }) : t('cortex.banner.memory');
    if (off) host.innerHTML = `<p><strong>${t('cortex.banner.off')}</strong> ${escapeHtml(bridgeError || memory)}</p>`;
    else if (warn) host.innerHTML = `<p><strong>${t('cortex.banner.warn')}</strong> ${escapeHtml(warn.text)}</p>${has('recoverLab') ? `<button type="button" class="btn sm" data-cx-recover>${t('cortex.banner.recover')}</button>` : ''}`;
  }
  Object.assign(cx, {
    $id, DETAIL_MAX, FRAMES, GUARDADOS, HSTATE, KNOBS, Page, Portao, RESUMO_VISTO, SEEN, VERB, art,
    artClasses, askText, beastArt, bridge, cap, chipKey, chipText, detailOf, details, ensureArt,
    experimentResult, experimentRows, has, hypLabel, label, load, lower, medal, panel, percent, question,
    readKept, reduce, renderBanner, renderState, renderStats, snippet, stamp, stepMark, still
  });
})();
