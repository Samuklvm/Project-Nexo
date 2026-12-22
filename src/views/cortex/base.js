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
    'titulo-topo': 'titulo-topo.webp', 'titulo-base': 'titulo-base.webp', divisor: 'divisor.webp', 'divisor-fino': 'divisor-fino.webp',
    canto: 'canto.webp', 'moldura-topo': 'moldura-topo.webp', 'moldura-base': 'moldura-base.webp', aviso: 'aviso.webp', cursor: 'cursor.webp',
    pensando: 'pensando.webp', 'ritmo-profundo': 'ritmo-profundo.webp',
    'medalhao-aberta': 'medalhao-aberta.webp', 'medalhao-aguardando': 'medalhao-aguardando.webp', 'medalhao-concluida': 'medalhao-concluida.webp',
    'bestiario-temp_cpu': 'bestiario-temp_cpu.webp', 'bestiario-gpu': 'bestiario-gpu.webp', 'bestiario-disk': 'bestiario-disk.webp',
    'bestiario-mem': 'bestiario-mem.webp', 'bestiario-programa_pesado': 'bestiario-programa_pesado.webp', 'bestiario-cpu': 'bestiario-cpu.webp',
    'bestiario-ajuste': 'bestiario-ajuste.webp', 'bestiario-rotina': 'bestiario-rotina.webp', 'bestiario-desconhecida': 'bestiario-desconhecida.webp',
    'poeira-luz': 'poeira-luz.webp', 'poeira-voo': 'poeira-voo.webp', nevoa: 'nevoa.webp', vagalume: 'vagalume.webp', cinza: 'cinza.webp',
    pluma: 'pluma.webp', mandala: 'mandala.webp', faisca: 'faisca.webp', clarao: 'clarao.webp', anel: 'anel.webp', brilho: 'brilho.webp',
    mariposa: 'mariposa.webp', 'onda-sino': 'onda-sino.webp', folha: 'folha.webp'
  };
  const FRAMES = { 'ritmo-profundo': [8, 12], faisca: [5, 15], clarao: [4, 8], brilho: [9, 18], mariposa: [5, 14] }; // [quadros, fps]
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
  function markArt() { for (const root of [panel, document.querySelector('.cx-first')]) root?.classList.add(...artClasses()); }
  const artImg = (role, cls = '') => (art.has(role) ? `<img class="${cls}" src="${BASE}${ART[role]}" alt="" draggable="false" />` : '');

  /* ---------- Desenhos de reserva (sem arte) ---------- */
  const corners = () => '<i class="cx-c tl" aria-hidden="true"></i><i class="cx-c tr" aria-hidden="true"></i><i class="cx-c bl" aria-hidden="true"></i><i class="cx-c br" aria-hidden="true"></i>';
  const SPOOL_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><path d="M12 7h24M12 41h24" stroke-width="2.4"/><path d="M15 9v30M33 9v30" stroke-width="1.6"/><path d="M15 14l18 3M15 19l18 3M15 24l18 3M15 29l18 3M15 34l18 2" stroke-width="1.3" opacity=".85"/><path d="M33 36c5 1 7 3 9 7" stroke-width="1.2"/></g><path d="M41 41l3 4-1 .6z" fill="currentColor"/></svg>';
  const spoolArt = (size = '') => artImg('pensando', size) || SPOOL_SVG;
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
    if (raw === 'rotina') return 'A variação normal deste PC';
    if (raw === 'desconhecida') return 'Algo que o Nexo ainda não mede';
    return SIGNALS[raw]?.label || (raw.startsWith('ajuste:') && KNOBS.get(raw.slice(7))?.label) || raw;
  }
  const hypLabel = (h) => label(h.source === 'desconhecida' ? 'desconhecida' : h.source === 'rotina' ? 'rotina' : h.cause);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (t) => { if (!Number.isFinite(t)) return ''; const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const percent = (b) => `${Math.round(b * 100)}%`;
  const STATUS = { aberta: 'Investigando', esperando: 'Esperando repetir', aguardando: 'Aguardando você' };
  const VERDICT = { apoiada: 'Provada', correlacionada: 'Só observada', 'nao-resolvido': 'Não resolvida' };
  const chipKey = (item) => (item.status === 'concluida' ? item.verdict?.status || 'nao-resolvido' : item.status || 'aberta');
  const chipText = (item) => (item.status === 'concluida' ? VERDICT[item.verdict?.status] || 'Concluída' : STATUS[item.status] || 'Investigando');
  const HSTATE = { apoiada: 'Provada por teste', correlacionada: 'Aparece junto', suspeita: 'Suspeita', derrubada: 'Derrubada' };
  const VERB = { lembrar: 'Conferi no histórico', esperar: 'Fiquei de olho na repetição', medir: 'Medi', intervir: 'Testei o ajuste' };
  // Ícone de cada tipo de passo (antes eram letras soltas: "L", "M", "E" pareciam defeito).
  const STEP_ICON = { lembrar: 'history', esperar: 'clock', medir: 'chart', intervir: 'flask' };
  const stepMark = (type) => window.NexoFeatures?.icon?.(STEP_ICON[type] || 'spark') || '';
  const SEEN = { sobe: 'subiu', desce: 'caiu', igual: 'ficou igual', presente: 'apareceu', ausente: 'não apareceu', antes: 'começou a subir antes do sintoma', depois: 'só subiu depois do sintoma, ou junto' };
  const question = (item) => Page.question(item.symptom, item.anomaly?.at ?? item.at, label(item.symptom));

  /** O pedido do Cortex, dito como ele diria. */
  function askText(action) {
    const target = action?.target || '';
    if (action?.type === 'intervir') {
      const knob = KNOBS.get(target.replace(/^ajuste:/, ''));
      const risk = knob?.risk ? ` (risco ${knob.risk})` : '';
      return `Quero testar o ajuste “${label(target)}”${risk} com o PC parado e medir a diferença. No fim, ele volta ao valor original.`;
    }
    if (action?.type === 'medir') return `Quero medir “${label(target)}” por alguns minutos, com o PC parado.`;
    return 'Quero fazer um teste para separar as explicações.';
  }

  function experimentRows(list) {
    // "Esperando" que já teve resultado depois (mesma ação) sai da lista: o resultado conta a história.
    return list.filter((e, i) => !(e.status === 'esperando' && list.slice(i + 1).some((n) => n.action?.type === e.action?.type && n.action?.target === e.action?.target)));
  }
  // Bloqueios passageiros (experimento interrompido com detail = motivo): o teste volta depois.
  const DELAYED = { quente: 'o processador estava quente', ocupado: 'outro programa estava usando o processador', bateria: 'o PC estava na bateria',
    ponto: 'o ponto de restauração tinha vencido, então pedi a autorização de novo' };
  function experimentResult(e) {
    switch (e.status) {
      case 'feito': {
        const seen = SEEN[e.outcome?.observed];
        if (!seen) return 'Não consegui classificar o que vi.';
        return `${cap(seen)}.${e.outcome.significant === false ? ' A diferença foi pequena, então pesa pouco.' : ''}`;
      }
      case 'esperando': return 'Esperando o sintoma acontecer de novo.';
      case 'interrompido': return DELAYED[e.detail] ? `Adiado: ${DELAYED[e.detail]}; não conta como evidência e eu tento de novo.` : 'Interrompido porque você voltou; não conta como evidência.';
      case 'invalido': return e.detail === 'sem-referencia' ? 'Virou a medida de referência; eu meço de novo para comparar.' : 'Não valeu como evidência.';
      case 'falhou': return `Não deu para fazer${e.detail ? `: ${e.detail}` : ''}.`;
      default: return String(e.status || '');
    }
  }
  function snippet(anomaly) {
    if (!anomaly) return '';
    const parts = [];
    const win = anomaly.window;
    if (win && Number.isFinite(win.from) && Number.isFinite(win.to)) parts.push(`${stamp(win.from)} a ${hm(win.to)}`);
    const unit = SIGNALS[anomaly.symptom]?.unit || '';
    if (Number.isFinite(anomaly.data?.value)) parts.push(`pico de ${String(Math.round(anomaly.data.value))}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`);
    if (anomaly.data?.culprit) parts.push(`em primeiro plano: ${anomaly.data.culprit}`);
    if (anomaly.kind === 'sessao') parts.push('sessão de jogo');
    return parts.length ? `<span class="cx-snip">Trecho guardado · ${escapeHtml(parts.join(' · '))}</span>` : '';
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
    if (!has('cortexList')) { bridgeError = 'Esta versão do app ainda não tem o Cortex.'; return; }
    const safe = (p, fallback) => p.catch(() => fallback);
    [cx.stats, cx.settings, cx.rhythm, cx.items, cx.toolAsk, cx.solo] = await Promise.all([
      safe(bridge.cortexStats(), null), safe(bridge.cortexSettings(), null), has('cortexRhythm') ? safe(bridge.cortexRhythm(), null) : null, safe(bridge.cortexList({ limit: 200 }), []),
      has('cortexToolAsk') ? safe(bridge.cortexToolAsk(), null) : null, has('cortexSoloState') ? safe(bridge.cortexSoloState(), null) : null
    ]);
    cx.proposals = withDetails && has('cortexProposals') ? await safe(bridge.cortexProposals(), null) : cx.proposals;
    cx.discoveries = withDetails && has('cortexDiscoveries') ? await safe(bridge.cortexDiscoveries(), null) : cx.discoveries;
    cx.rebootPlan = withDetails && has('cortexRebootPlan') ? await safe(bridge.cortexRebootPlan(), null) : cx.rebootPlan;
    cx.items = Array.isArray(cx.items) ? cx.items : [];
    bridgeError = cx.stats ? null : 'Não consegui ler o Cortex agora.';
    if (!withDetails) return;
    await Promise.all(cx.items.slice(0, DETAIL_MAX).map(async (item) => {
      const cached = details.get(item.inv);
      if (cached && cached.sig === sig(item)) return;
      try { details.set(item.inv, { sig: sig(item), data: await bridge.cortexGet(item.inv) }); } catch { /* fica sem o detalhe */ }
    }));
  }
  const detailOf = (inv) => details.get(inv)?.data || null;

  /* ---------- Topo ---------- */
  function renderState() {
    const host = $id('cx-state');
    const on = cx.stats?.ativo !== false && !bridgeError;
    const state = cx.rhythm?.state || cx.stats?.ritmo || 'leve';
    const deep = on && state === 'profundo';
    const reason = cx.rhythm?.reason || cx.stats?.motivo || '';
    const testing = cx.stats?.testando || cx.rhythm?.testando || null;
    const current = cx.items.find((item) => item.status !== 'concluida') || cx.items[0];
    const thinking = on && (deep || Boolean(testing));
    const thought = current?.pensamento
      ? `<p class="cx-thought${thinking ? ' thinking' : ''}"><i class="cx-mandala" aria-hidden="true"></i><q>${escapeHtml(current.pensamento)}</q><small>${testing ? 'Testando agora' : 'O último pensamento'}</small></p>`
      : `<p class="cx-thought"><i class="cx-mandala" aria-hidden="true"></i>${on ? 'Observando em silêncio. Quando algo pesar no PC, eu abro uma investigação e conto cada passo aqui.' : ''}</p>`;
    const badge = Page.seal(cx.stats, bridgeError);
    host.innerHTML = `<span class="cx-seal ${badge.tone}">${badge.label}</span>
      <span class="cx-rhythm${deep ? ' deep' : ''}"><span class="cx-spool" aria-hidden="true">${spoolArt()}</span>
        <span><strong>Ritmo ${deep ? 'profundo' : 'leve'}</strong><small>${escapeHtml(reason ? cap(reason) : deep ? 'PC parado: posso medir e testar.' : 'Você está usando o PC: só observo e penso.')}</small></span><i class="cx-runner" aria-hidden="true"></i></span>
      ${on && cx.settings ? quietPill() : ''}
      ${thought}`;
  }

  /** A chave "Sem interrupções": fácil de ligar e de desligar, no topo do Cortex. */
  function quietPill() {
    const q = cx.settings?.semInterrupcoes || {};
    const tip = q.on ? 'Desligar: o Cortex volta a avisar quando valer a pena (e mostra um resumo do que guardou).' : 'Ligar: o Cortex para de chamar a sua atenção sozinho. O trabalho já autorizado continua; pedidos e avisos ficam guardados para um resumo.';
    return `<button type="button" class="cx-quiet${q.on ? ' on' : ''}" data-quiet aria-pressed="${q.on === true}" title="${escapeHtml(tip)}"><i aria-hidden="true">${cx.icon('quiet')}</i><span><strong>Sem interrupções</strong><small>${q.on ? `ligado desde ${q.desde ? cx.hhmm(q.desde) : 'agora'}` : 'desligado'}</small></span><b class="cx-quiet-sw" aria-hidden="true"></b></button>`;
  }

  /**
   * Calibração (fase 3): quanto as previsões do Cortex antes de cada teste acertaram, a nota de Brier (0 = perfeita,
   * 0,25 = moeda) e, com pares suficientes, a confiança real de quando ele diz 70%.
   */
  function calibStat(c, num) {
    if (!c || !(c.n >= 5)) return `<div class="cx-stat cx-calib" title="Antes de cada teste o Cortex diz o quanto aposta no resultado; depois confere. Com 5 testes ou mais, a nota aparece aqui."><b>--</b><span>acerto das previsões</span><small>${c && c.n ? `${c.n} de 5 testes para a nota` : 'aprendendo a se calibrar'}</small></div>`;
    const hit = Number.isFinite(c.taxa) ? c.taxa * 100 : NaN;
    const real = Number.isFinite(c.fala70) ? ` · quando diz 70%, acerta ${num(c.fala70 * 100)}%` : '';
    const tip = `Nota de Brier ${num(c.brier, 2)} (0 é perfeita; 0,25 é chutar com moeda). Confiabilidade ${num(c.confiabilidade, 3)}, resolução ${num(c.resolucao, 3)}, incerteza ${num(c.incerteza, 3)} (decomposição de Murphy), em ${c.n} testes.`;
    return `<div class="cx-stat cx-calib" title="${escapeHtml(tip)}"><b>${num(hit)}<small>%</small></b><span>acerto das previsões</span><small>${escapeHtml(`Brier ${num(c.brier, 2)}${real}`)}</small></div>`;
  }
  function renderStats() {
    const host = $id('cx-stats');
    const on = cx.stats && cx.stats.ativo !== false;
    const mb = on && Number.isFinite(cx.stats.memoria?.bytes) ? cx.stats.memoria.bytes / 1048576 : NaN;
    const days = on ? Page.memoryDays(cx.stats.desde, Date.now()) : NaN;
    const proven = on && Number.isFinite(cx.stats.provadas) ? cx.stats.provadas : NaN;
    const tests = on && Number.isFinite(cx.stats.testesHoje) ? cx.stats.testesHoje : NaN;
    const num = (v, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '--');
    host.innerHTML = `${corners()}
      <div class="cx-stat"><b>${num(mb, mb < 10 ? 1 : 0)}<small> MB</small></b><span>no disco, com as cópias</span></div>
      <div class="cx-stat"><b>${num(days)}</b><span>${days === 1 ? 'dia de memória' : 'dias de memória'}</span></div>
      <div class="cx-stat"><b>${num(proven)}</b><span>${proven === 1 ? 'relação provada neste PC' : 'relações provadas neste PC'}</span></div>
      <div class="cx-stat"><b>${num(tests)}</b><span>${window.NexoI18n?.t('cortex.testsToday', 'testes executados hoje') || 'testes executados hoje'}</span><small>${window.NexoI18n?.t('cortex.noDailyLimit', 'sem limite diário') || 'sem limite diário'}</small></div>
      ${calibStat(on ? cx.stats.calibracao : null, num)}
      ${on && has('cortexExport') ? '<button type="button" class="cx-btn ghost" data-cx-export title="Salva uma cópia da memória do Cortex, só neste PC, no lugar que você escolher">Exportar memória do Cortex</button>' : ''}`;
  }

  // A memória do Cortex fica só neste PC; aqui a pessoa pede uma cópia (o arquivo vai para onde ela escolher).
  $id('cx-stats').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-cx-export]');
    if (!button || !has('cortexExport')) return;
    button.disabled = true;
    try {
      const result = await bridge.cortexExport();
      if (result?.ok) showToast('Cópia da memória do Cortex salva.');
      else if (!result?.cancelled) showToast(result?.reason || 'Não consegui exportar a memória agora.');
    } catch (error) { showToast(error.message || 'Não consegui exportar a memória agora.'); }
    button.disabled = false;
  });

  function renderBanner() {
    const host = $id('cx-banner');
    const off = bridgeError || cx.stats?.ativo === false;
    const warn = cx.readRestoreWarn();
    host.hidden = !off && !warn;
    if (off) host.innerHTML = `<strong>O Cortex está desligado</strong>${escapeHtml(bridgeError || (cx.stats?.motivo ? `A memória dele não abriu (${cx.stats.motivo}). O resto do Nexo segue funcionando.` : 'A memória dele não abriu. O resto do Nexo segue funcionando.'))}`;
    else if (warn) host.innerHTML = `<strong>Atenção</strong>${escapeHtml(warn.text)}${has('recoverLab') ? ' <button type="button" class="cx-btn" data-cx-recover>Recuperar agora</button>' : ''}`;
  }
  Object.assign(cx, {
    $id, DETAIL_MAX, FRAMES, GUARDADOS, HSTATE, KNOBS, Page, Portao, RESUMO_VISTO, SEEN, VERB, art,
    artClasses, askText, beastArt, bridge, cap, chipKey, chipText, corners, detailOf, details, ensureArt,
    experimentResult, experimentRows, has, hypLabel, label, load, lower, medal, panel, percent, question,
    readKept, reduce, renderBanner, renderState, renderStats, snippet, spoolArt, stamp, stepMark, still
  });
})();
