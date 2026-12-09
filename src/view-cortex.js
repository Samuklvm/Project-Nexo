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
  let stats = null; let settings = null; let rhythm = null; let items = []; let bridgeError = null; let toolAsk = null; let proposals = null; let discoveries = null; let rebootPlan = null;
  const details = new Map(); // inv → { sig, data }
  let tab = null; let selected = null; let pendingRisk = null; let pactNote = '';
  // Portão de interrupção (fatia 4): jogo aberto/fechado agora, e se a pessoa abriu a lista do que ficou guardado.
  let gameOn = false; let gameEnd = null; let keptOpen = false;
  const Portao = window.NexoPortao || null;
  const RESUMO_VISTO = 'nexo.cortex.resumoVisto';
  const GUARDADOS = 'nexo.cortex.guardados'; // avisos de outras partes do app guardados no "Sem interrupções"
  const readKept = () => { try { const v = JSON.parse(localStorage.getItem(GUARDADOS) || '[]'); return Array.isArray(v) ? v.filter((k) => k && typeof k.texto === 'string' && Number.isFinite(k.at)).slice(-50) : []; } catch { return []; } };
  /*
   * Para as outras partes do Nexo (ex.: o "relatório da sessão pronto" depois do jogo): com o "Sem interrupções" ligado,
   * Nexo.cortexKeep(texto) guarda o aviso para o resumo e devolve true (quem chamou não mostra nada); desligado, false.
   */
  Nexo.cortexKeep = (texto) => {
    if (settings?.semInterrupcoes?.on !== true) return false;
    try { localStorage.setItem(GUARDADOS, JSON.stringify([...readKept(), { texto: String(texto || '').slice(0, 200), at: Date.now() }].slice(-50))); } catch { /* sem armazenamento: só não entra no resumo */ }
    return true;
  };
  const sig = (item) => `${item.status}|${item.verdict?.status || ''}|${item.pensamento || ''}|${item.pedido?.target || ''}`;
  const DETAIL_MAX = 30; // diário de causas e instrumentos olham as 30 mais recentes

  async function load({ withDetails = true } = {}) {
    if (!has('cortexList')) { bridgeError = 'Esta versão do app ainda não tem o Cortex.'; return; }
    const safe = (p, fallback) => p.catch(() => fallback);
    [stats, settings, rhythm, items, toolAsk] = await Promise.all([
      safe(bridge.cortexStats(), null), safe(bridge.cortexSettings(), null), has('cortexRhythm') ? safe(bridge.cortexRhythm(), null) : null, safe(bridge.cortexList({ limit: 200 }), []),
      has('cortexToolAsk') ? safe(bridge.cortexToolAsk(), null) : null
    ]);
    proposals = withDetails && has('cortexProposals') ? await safe(bridge.cortexProposals(), null) : proposals;
    discoveries = withDetails && has('cortexDiscoveries') ? await safe(bridge.cortexDiscoveries(), null) : discoveries;
    rebootPlan = withDetails && has('cortexRebootPlan') ? await safe(bridge.cortexRebootPlan(), null) : rebootPlan;
    items = Array.isArray(items) ? items : [];
    bridgeError = stats ? null : 'Não consegui ler o Cortex agora.';
    if (!withDetails) return;
    await Promise.all(items.slice(0, DETAIL_MAX).map(async (item) => {
      const cached = details.get(item.inv);
      if (cached && cached.sig === sig(item)) return;
      try { details.set(item.inv, { sig: sig(item), data: await bridge.cortexGet(item.inv) }); } catch { /* fica sem o detalhe */ }
    }));
  }
  const detailOf = (inv) => details.get(inv)?.data || null;

  /* ---------- Topo ---------- */
  function renderState() {
    const host = $id('cx-state');
    const on = stats?.ativo !== false && !bridgeError;
    const state = rhythm?.state || stats?.ritmo || 'leve';
    const deep = on && state === 'profundo';
    const reason = rhythm?.reason || stats?.motivo || '';
    const testing = stats?.testando || rhythm?.testando || null;
    const current = items.find((item) => item.status !== 'concluida') || items[0];
    const thinking = on && (deep || Boolean(testing));
    const thought = current?.pensamento
      ? `<p class="cx-thought${thinking ? ' thinking' : ''}"><i class="cx-mandala" aria-hidden="true"></i><q>${escapeHtml(current.pensamento)}</q><small>${testing ? 'Testando agora' : 'O último pensamento'}</small></p>`
      : `<p class="cx-thought"><i class="cx-mandala" aria-hidden="true"></i>${on ? 'Observando em silêncio. Quando algo pesar no PC, eu abro uma investigação e conto cada passo aqui.' : ''}</p>`;
    const badge = Page.seal(stats, bridgeError);
    host.innerHTML = `<span class="cx-seal ${badge.tone}">${badge.label}</span>
      <span class="cx-rhythm${deep ? ' deep' : ''}"><span class="cx-spool" aria-hidden="true">${spoolArt()}</span>
        <span><strong>Ritmo ${deep ? 'profundo' : 'leve'}</strong><small>${escapeHtml(reason ? cap(reason) : deep ? 'PC parado: posso medir e testar.' : 'Você está usando o PC: só observo e penso.')}</small></span><i class="cx-runner" aria-hidden="true"></i></span>
      ${on && settings ? quietPill() : ''}
      ${thought}`;
  }

  /** A chave "Sem interrupções": fácil de ligar e de desligar, no topo do Cortex. */
  function quietPill() {
    const q = settings?.semInterrupcoes || {};
    const tip = q.on ? 'Desligar: o Cortex volta a avisar quando valer a pena (e mostra um resumo do que guardou).' : 'Ligar: o Cortex para de chamar a sua atenção sozinho. O trabalho já autorizado continua; pedidos e avisos ficam guardados para um resumo.';
    return `<button type="button" class="cx-quiet${q.on ? ' on' : ''}" data-quiet aria-pressed="${q.on === true}" title="${escapeHtml(tip)}"><i aria-hidden="true">${icon('quiet')}</i><span><strong>Sem interrupções</strong><small>${q.on ? `ligado desde ${q.desde ? hhmm(q.desde) : 'agora'}` : 'desligado'}</small></span><b class="cx-quiet-sw" aria-hidden="true"></b></button>`;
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
    const on = stats && stats.ativo !== false;
    const mb = on && Number.isFinite(stats.memoria?.bytes) ? stats.memoria.bytes / 1048576 : NaN;
    const days = on ? Page.memoryDays(stats.desde, Date.now()) : NaN;
    const proven = on && Number.isFinite(stats.provadas) ? stats.provadas : NaN;
    const tests = on && Number.isFinite(stats.testesHoje) ? stats.testesHoje : NaN;
    const num = (v, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '--');
    host.innerHTML = `${corners()}
      <div class="cx-stat"><b>${num(mb, mb < 10 ? 1 : 0)}<small> MB</small></b><span>no disco, com as cópias</span></div>
      <div class="cx-stat"><b>${num(days)}</b><span>${days === 1 ? 'dia de memória' : 'dias de memória'}</span></div>
      <div class="cx-stat"><b>${num(proven)}</b><span>${proven === 1 ? 'relação provada neste PC' : 'relações provadas neste PC'}</span></div>
      <div class="cx-stat"><b>${num(tests)}</b><span>${window.NexoI18n?.t('cortex.testsToday', 'testes executados hoje') || 'testes executados hoje'}</span><small>${window.NexoI18n?.t('cortex.noDailyLimit', 'sem limite diário') || 'sem limite diário'}</small></div>
      ${calibStat(on ? stats.calibracao : null, num)}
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
    const off = bridgeError || stats?.ativo === false;
    const warn = readRestoreWarn();
    host.hidden = !off && !warn;
    if (off) host.innerHTML = `<strong>O Cortex está desligado</strong>${escapeHtml(bridgeError || (stats?.motivo ? `A memória dele não abriu (${stats.motivo}). O resto do Nexo segue funcionando.` : 'A memória dele não abriu. O resto do Nexo segue funcionando.'))}`;
    else if (warn) host.innerHTML = `<strong>Atenção</strong>${escapeHtml(warn.text)}${has('recoverLab') ? ' <button type="button" class="cx-btn" data-cx-recover>Recuperar agora</button>' : ''}`;
  }

  /* ---------- Teste do Cortex no laboratório: Diário de alterações e aviso de volta que falhou ----------
   Chega pelo cortex:update em qualquer página. A volta que falhou fica avisada no topo da página do Cortex até o lab não
   ter mais nada pendente (recuperado agora ou na próxima abertura). */
  const RESTORE_KEY = 'nexo-cortex-volta-falhou';
  function readRestoreWarn() {
    try { const w = JSON.parse(localStorage.getItem(RESTORE_KEY) || 'null'); return w && typeof w.text === 'string' ? w : null; } catch { return null; }
  }
  function clearRestoreWarn() { try { localStorage.removeItem(RESTORE_KEY); } catch { /* só nesta sessão */ } if (Nexo.state.view === 'cortex') renderBanner(); }
  async function recoverNow() {
    try {
      const result = await bridge.recoverLab();
      const status = has('getLabStatus') ? await bridge.getLabStatus().catch(() => null) : null;
      if (result?.recovered || (status && !status.pending)) { clearRestoreWarn(); showToast('Pronto: tudo voltou ao original.'); Nexo.loadPower?.(); }
      else showToast('Ainda não consegui voltar ao original. O Nexo tenta de novo na próxima abertura.');
    } catch (error) { showToast(error.message || 'Não consegui recuperar agora.'); }
  }
  function noteCortexLab(lab) {
    // O modo extremo manteve a combinação confirmada: entra no Diário como troca de plano, com volta em um clique.
    if (lab?.adotado && Nexo.journal) {
      const names = (Array.isArray(lab.knobs) ? lab.knobs : []).map((key) => KNOBS.get(String(key).split('=')[0])?.label).filter(Boolean);
      const delta = Number.isFinite(lab.compositeDelta) ? ` (${lab.compositeDelta > 0 ? '+' : ''}${lab.compositeDelta.toFixed(1).replace('.', ',')}%)` : '';
      if (lab.adotado.guid) Nexo.journal.record({ actionId: 'power-plan-switch', title: 'Plano ajustado pelo Cortex (modo extremo)', risk: 'moderado', reversible: true, riskSession: true,
        authorization: 'modo extremo do Cortex, testando sozinho com o PC parado', before: lab.adotado.before, after: { guid: lab.adotado.guid, name: lab.adotado.name },
        detail: `Ganhou na confirmação${delta}${names.length ? `: ${names.join(', ')}` : ''}. Para desfazer, use “Reverter”.` });
      // Laboratório profundo: cada ajuste do registro mantido entra como no Raio-X, com o valor de antes para reverter.
      for (const kept of Array.isArray(lab.adotado.registry) ? lab.adotado.registry.slice(0, 16) : []) {
        if (!kept?.before?.id || !Array.isArray(kept.before.values) || !kept.after) continue;
        Nexo.journal.record({ actionId: 'registry-tweak', title: String(kept.label || kept.id), risk: kept.risk || 'baixo', reversible: true, riskSession: true,
          authorization: 'modo extremo do Cortex (laboratório profundo), testado com o PC parado', before: kept.before, after: kept.after,
          detail: `${kept.before.label || 'antes'} → ${kept.after.label || 'novo'}. Ganhou na confirmação${delta}. Vale na hora; dá para reverter.` });
      }
      Nexo.emit?.('journal');
      showToast(`O Cortex manteve o que ganhou no teste${delta}. Dá para desfazer no Diário de alterações.`);
      return;
    }
    // Ajuste do registro (laboratório profundo): o nome e o risco vêm no próprio evento, o catálogo da tela é o do plano.
    const knobInfo = KNOBS.get(String(lab?.knob || '')) || (lab?.label ? { label: String(lab.label), risk: lab.risk || 'baixo' } : undefined);
    const { entry, warn } = Page.labEntry(lab, { knob: knobInfo, permission: settings?.permission });
    if (entry && Nexo.journal) { Nexo.journal.record(entry); Nexo.emit?.('journal'); }
    if (!warn) return;
    try { localStorage.setItem(RESTORE_KEY, JSON.stringify({ text: warn, at: Date.now() })); } catch { /* o aviso fica só nesta sessão */ }
    showToast(warn, has('recoverLab') ? { label: 'Recuperar agora', run: recoverNow } : null);
    if (Nexo.state.view === 'cortex') renderBanner();
  }
  $id('cx-banner').addEventListener('click', (event) => { if (event.target.closest('[data-cx-recover]')) recoverNow(); });
  // O lab recuperou sozinho ao abrir: o aviso sai. Ao abrir o app, aviso velho sem nada pendente também sai.
  if (has('onLabRecovered')) bridge.onLabRecovered(() => clearRestoreWarn());
  if (readRestoreWarn() && has('getLabStatus')) Promise.resolve(bridge.getLabStatus()).then((status) => { if (status && !status.pending) clearRestoreWarn(); }).catch(() => {});

  /* ---------- Permissão ---------- */
  const PACTS = [
    { id: 'observar', icon: 'i-eye', title: 'Só observar', text: 'Olha, lembra e investiga, e não muda nada no PC; com o PC parado e sem jogo, faz medições curtas para comparar, sem limite diário.' },
    { id: 'pedir', icon: 'i-shield', title: 'Pedir antes de testar', text: 'Quando um teste puder provar a causa, antes da verificação completa, de testar um item do seu plano ou de uma manutenção (otimizar unidade, conferir os arquivos do sistema), o Cortex pede aqui e espera a sua resposta.' },
    { id: 'sozinho', icon: 'i-flask', title: 'Testar sozinho com o PC parado', text: 'Só ajustes de risco baixo, só com o PC parado e sem jogo; cada ajuste volta ao original no fim. Sem limite diário de testes. Verificações e manutenções seguem os intervalos próprios. O que pede permissão de administrador ele só pede, nunca com você longe.' }
  ];
  const RISK_LABEL = { baixo: 'Só baixo', moderado: 'Até moderado', alto: 'Até alto' };
  /** Roving tabindex de um grupo de escolha: só a opção marcada (ou a primeira) entra na ordem do Tab. */
  function roving(host, selector) {
    const all = host ? [...host.querySelectorAll(selector)] : [];
    const on = all.find((b) => b.getAttribute('aria-checked') === 'true') || all[0];
    for (const b of all) b.tabIndex = b === on ? 0 : -1;
  }
  function renderPacts() {
    const host = $id('cx-pacts');
    const s = settings || { permission: 'observar', maxRisk: 'baixo', recommended: 'observar' };
    const off = !settings || stats?.ativo === false;
    host.innerHTML = PACTS.map((pact) => `<button type="button" class="cx-pact" role="radio" data-pact="${pact.id}" aria-checked="${s.permission === pact.id}"${off ? ' disabled' : ''}>
        ${corners()}<i class="cx-pick" aria-hidden="true"></i>${pact.id === s.recommended ? `<span class="cx-reco${s.recommended === 'sozinho' ? '' : ' padrao'}">${s.recommended === 'sozinho' ? 'Recomendado' : 'Padrão sem a IA'}</span>` : ''}${s.permission === pact.id && s.chosen ? '<span class="cx-chosen">Sua escolha</span>' : ''}
        <span class="cx-sigil"><svg aria-hidden="true"><use href="#${pact.icon}"/></svg></span>
        <strong>${pact.title}</strong><span class="cx-pact-text">${pact.text}</span></button>`).join('');
    roving(host, '.cx-pact');
    let extra = host.parentElement.querySelector('.cx-pact-extra');
    if (s.permission === 'observar' || off) { extra?.remove(); return; }
    // O teto de risco agora é a chave do modo extremo, na câmara do Laboratório.
    if (!extra) { extra = document.createElement('div'); extra.className = 'cx-pact-extra'; host.after(extra); }
    const ext = s.extremo || { on: false };
    const inUse = s.emUso ? '<p class="cx-note">Testando mesmo com você usando o PC (você pediu na Conversa). Jogo, bateria, calor e programas pesados ainda fazem o Cortex parar.</p><button type="button" class="cx-btn ghost" data-emuso-off>Voltar a esperar o PC parado</button>' : '';
    extra.innerHTML = `${inUse}<p>${ext.on ? `Modo extremo ligado (${ext.modo === 'sozinho' ? 'testa o arriscado sozinho, com o PC parado' : 'o arriscado espera o seu “Testar agora”'}).` : 'Ajustes de risco moderado e alto ficam no modo extremo.'}</p><button type="button" class="cx-btn ghost" data-goto-sala="laboratorio">${ext.on ? 'Ver o modo extremo' : 'Ligar no Laboratório'}</button>${pactNote ? `<p class="cx-note">${escapeHtml(pactNote)}</p>` : ''}`;
  }

  $id('cx-pacts')?.parentElement?.addEventListener('click', (event) => {
    if (event.target.closest('[data-emuso-off]')) void choose({ emUso: false }, 'O Cortex volta a testar só com o PC parado.');
  });
  async function choose(patch, success) {
    if (!has('cortexSetSettings')) return;
    try {
      const result = await bridge.cortexSetSettings(patch);
      if (result?.ok) { settings = result.settings || settings; pendingRisk = null; pactNote = ''; if (success) showToast(success); }
      else { pactNote = result?.reason || 'Não consegui guardar a escolha agora.'; if (result?.settings) settings = result.settings; }
    } catch (error) { pactNote = error.message || 'Não consegui guardar a escolha agora.'; }
    renderPacts();
    renderStats();
  }
  const PACT_DONE = { observar: 'O Cortex só observa: nada muda no PC.', pedir: 'O Cortex vai pedir aqui antes de testar qualquer ajuste.', sozinho: 'O Cortex pode testar ajustes de risco baixo com o PC parado.' };
  function pickPact(id) {
    const s = settings || {};
    if (id === s.permission && id !== 'pedir') return;
    pendingRisk = null; pactNote = '';
    if (id === 'pedir') {
      if (s.permission === 'pedir') return;
      choose({ permission: 'pedir', maxRisk: 'baixo' }, PACT_DONE.pedir);
      return;
    }
    choose({ permission: id }, PACT_DONE[id]);
  }
  function pickRisk(risk) {
    const s = settings || {};
    pactNote = '';
    if (!s.semFrase && Page.needsPhrase(s, { permission: 'pedir', maxRisk: risk })) { pendingRisk = risk; renderPacts(); return; }
    pendingRisk = null;
    choose({ permission: 'pedir', maxRisk: risk }, `Teto de risco: ${lower(RISK_LABEL[risk])}.`);
  }

  /* ---------- Diário de investigações ---------- */
  const TABS = [['abertas', 'Abertas'], ['aguardando', 'Aguardando você'], ['concluidas', 'Concluídas'], ['nao-resolvidas', 'Não resolvidas']];
  function renderTabs() {
    const counts = Object.fromEntries(TABS.map(([id]) => [id, 0]));
    for (const item of items) counts[Page.group(item)] += 1;
    if (!tab || (!counts[tab] && items.length)) tab = counts.aguardando ? 'aguardando' : TABS.map(([id]) => id).find((id) => counts[id]) || 'abertas';
    $id('cx-tabs').innerHTML = TABS.map(([id, text]) => `<button type="button" class="cx-tab" data-tab="${id}" aria-pressed="${tab === id}"${id === 'aguardando' && counts[id] ? ' data-calls="true"' : ''}>${text}<em>${counts[id]}</em></button>`).join('');
  }

  function renderList() {
    const list = items.filter((item) => Page.group(item) === tab);
    if (!list.some((item) => item.inv === selected)) selected = list[0]?.inv ?? null;
    $id('cx-list').innerHTML = list.length ? list.map((item) => `<li><button type="button" class="cx-entry" data-inv="${Number(item.inv)}" aria-pressed="${item.inv === selected}">
        ${medal(item)}<span><small>Nº ${Number(item.inv)} · ${escapeHtml(stamp(item.at))} · <span class="cx-chip" data-s="${escapeHtml(chipKey(item))}">${escapeHtml(chipText(item))}</span></small>
        <strong>${escapeHtml(question(item))}</strong>${item.pensamento ? `<em>${escapeHtml(item.pensamento)}</em>` : ''}</span></button></li>`).join('')
      : `<li class="cx-empty">${items.length ? 'Nada aqui por enquanto.' : 'Nenhuma investigação ainda.'}</li>`;
  }

  function renderPage() {
    const host = $id('cx-page');
    const item = items.find((entry) => entry.inv === selected);
    const orns = '<i class="cx-page-orn top" aria-hidden="true"></i><i class="cx-page-orn base" aria-hidden="true"></i>';
    if (!item) {
      host.innerHTML = `${corners()}${orns}<div class="cx-empty">${items.length ? 'Escolha uma investigação ao lado para abrir a página dela.' : 'O diário ainda está em branco. Quando algo pesar no PC, o Cortex abre um caso aqui: a pergunta, as suspeitas, os testes e o que cada um mostrou.'}</div>`;
      return;
    }
    const d = detailOf(item.inv) || {};
    const hyps = (d.hipoteses || []).slice().sort((a, b) => Page.belief(b, d) - Page.belief(a, d));
    const thoughts = (d.pensamentos || []).slice(-60);
    const conclusion = [...thoughts].reverse().find((t) => t.type === 'conclusao' || t.type === 'arquivada');
    const asking = item.status === 'aguardando';
    const pending = asking ? item.pedido || [...(d.pedidos || [])].reverse().find((p) => p.status === 'pendente')?.action : null;
    const first = thoughts.find((t) => t.type === 'notei') || thoughts[0];
    const hypRow = (h) => {
      const state = Page.hypothesisState(h, d);
      const b = Page.belief(h, d);
      return `<li class="cx-hyp" data-s="${state}"><span class="cx-hyp-name">${escapeHtml(hypLabel(h))}</span><span class="cx-chip" data-s="${state}">${HSTATE[state]}</span>
        <span class="cx-thread" data-css="--b:${(b * 100).toFixed(1)}%"><i></i><b>${percent(b)}</b></span></li>`;
    };
    const tests = experimentRows(d.experimentos || []);
    const testRow = (e) => `<li><span class="cx-step" aria-hidden="true">${stepMark(e.action?.type)}</span><div><strong>${escapeHtml(`${VERB[e.action?.type] || 'Passo'}: “${label(e.action?.target)}”`)}</strong><span>${escapeHtml(experimentResult(e))}</span></div><time>${escapeHtml(stamp(e.at))}</time></li>`;
    const proofRow = (p) => {
      const text = p.kind === 'repeticao' ? 'O sintoma aconteceu de novo.' : p.outcome ? `“${label(p.outcome.target)}” ${SEEN[p.outcome.observed] || 'mudou'}.` : 'Prova guardada.';
      return `<li><span class="cx-step" aria-hidden="true">✦</span><div><strong>${escapeHtml(text)}</strong>${snippet(p.anomaly)}</div><time>${escapeHtml(stamp(p.at))}</time></li>`;
    };
    host.innerHTML = `${corners()}${orns}
      <header class="cx-page-head">${medal(item)}<div><p class="cx-kicker">Investigação nº ${Number(item.inv)} <span class="cx-chip" data-s="${escapeHtml(chipKey(item))}">${escapeHtml(chipText(item))}</span></p><h3>${escapeHtml(question({ ...item, anomaly: d.anomaly }))}</h3></div></header>
      ${first ? `<p class="cx-story">${escapeHtml(first.text)}</p>` : ''}
      ${asking ? `<div class="cx-ask"><strong>O Cortex pede</strong><p>${escapeHtml(askText(pending))}</p><div class="cx-actions"><button type="button" class="cx-btn" data-answer="yes" data-inv="${Number(item.inv)}">Pode testar</button><button type="button" class="cx-btn ghost" data-answer="no" data-inv="${Number(item.inv)}">Agora não</button></div></div>` : ''}
      ${conclusion ? `<p class="cx-verdict">${escapeHtml(conclusion.text)}</p>` : ''}
      ${hyps.length ? `<section class="cx-part"><h4>Hipóteses</h4><ul class="cx-hyps">${hyps.map(hypRow).join('')}</ul></section>` : ''}
      ${tests.length ? `<section class="cx-part"><h4>Testes feitos</h4><ul class="cx-tests">${tests.map(testRow).join('')}</ul></section>` : ''}
      ${(d.provas || []).length ? `<section class="cx-part"><h4>Provas</h4><ul class="cx-proofs">${d.provas.map(proofRow).join('')}</ul></section>` : ''}
      ${thoughts.length ? `<section class="cx-part"><h4>Linha do tempo</h4><ol class="cx-timeline">${thoughts.map((t) => `<li data-t="${escapeHtml(t.type || '')}"><time>${escapeHtml(stamp(t.at))}</time><p>${escapeHtml(t.text)}</p></li>`).join('')}</ol></section>` : ''}
      ${!detailOf(item.inv) ? '<p class="cx-empty">Não consegui abrir os detalhes desta investigação agora.</p>' : ''}`;
  }

  /* ---------- Diário de causas e instrumentos ---------- */
  const SEEN_KEY = 'nexo-cortex-provadas';
  let bursts = [];
  function renderBestiary() {
    const host = $id('cx-bestiary');
    const all = items.slice(0, DETAIL_MAX).map((item) => detailOf(item.inv));
    const list = Page.bestiary(all);
    const STATE = { apoiada: 'Provada por teste', correlacionada: 'Aparece junto, sem prova', suspeita: 'Só suspeita', derrubada: 'Derrubada' };
    host.innerHTML = list.length ? list.map((entry) => `<article class="cx-beast" data-s="${entry.state}" data-cause="${escapeHtml(entry.cause)}">
        <div class="cx-beast-art" aria-hidden="true">${beastArt(entry.creature)}</div>
        <strong>${escapeHtml(label(entry.cause))}</strong><span>${STATE[entry.state]} · em ${entry.count} ${entry.count === 1 ? 'investigação' : 'investigações'}</span></article>`).join('')
      : '<p class="cx-empty">Nenhuma causa investigada ainda. A primeira suspeita aparece aqui, na sombra.</p>';
    // Causa que virou "apoiada" desde a última visita: clarão e anel (a criatura ganha cor).
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { seen = []; }
    const proven = list.filter((entry) => entry.state === 'apoiada').map((entry) => entry.cause);
    const fresh = proven.filter((cause) => !seen.includes(cause));
    if (fresh.length && Nexo.state.view === 'cortex') {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen, ...proven])].slice(-200))); } catch { /* só nesta sessão */ }
      for (const cause of fresh) {
        const card = [...host.querySelectorAll('.cx-beast')].find((el) => el.dataset.cause === cause);
        if (card) whenSeen(card, () => { burst(card.querySelector('.cx-beast-art'), [['flash', 'clarao'], ['ring', 'anel']]); sceneFlash(); });
      }
    }
  }

  /** Roda quando o cartão aparece na tela (o diário de causas fica abaixo da dobra). */
  function whenSeen(element, run) {
    if (typeof IntersectionObserver !== 'function') { run(); return; }
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      setTimeout(run, 250);
    }, { root: document.getElementById('stage'), threshold: 0.6 });
    watch.observe(element);
  }

  function renderNeeds() {
    const host = $id('cx-needs');
    const list = Page.instruments(items.slice(0, DETAIL_MAX).map((item) => detailOf(item.inv)));
    const names = (keys) => keys.map((key) => `“${label(String(key).split('>')[0])}”`);
    const join = (a) => a.join(', ').replace(/, ([^,]*)$/, ' e $1');
    host.innerHTML = list.length ? list.map((need) => {
      const title = need.goal === 'apoiada' ? `Para provar ${join(names(need.between))}` : `Para separar ${join(names(need.between)) || 'as explicações'}`;
      return `<article class="cx-need"><small>Investigação nº ${Number(need.inv)}</small><strong>${escapeHtml(title)}</strong>
        ${need.reason ? `<p>${escapeHtml(cap(need.reason))}</p>` : ''}
        ${need.missing.length ? `<ul>${need.missing.map((id) => `<li>${escapeHtml(label(id))}</li>`).join('')}</ul>` : ''}
        ${need.outside ? '<p class="cx-outside">Parte do que falta está fora do que o Nexo mede hoje.</p>' : ''}</article>`;
    }).join('') : '<p class="cx-empty">Nada faltou até agora.</p>';
  }

  /* ---------- Portão de interrupção e "Sem interrupções" (fatia 4; src/cortex/portao.js) ---------- */
  const quietOn = () => settings?.semInterrupcoes?.on === true;
  const toolText = (ask) => ask.text || (ask.action?.type === 'analise' ? 'Quero fazer a verificação completa do PC com ele parado.' : `Quero testar “${label(ask.action?.target)}” com o PC parado e medir a diferença. No fim, ele volta ao original.`);
  /** O que o Cortex quer dizer por conta própria agora: os pedidos das investigações e o pedido de instrumento. */
  function avisos() {
    const out = items.filter((item) => item.status === 'aguardando').map((item) => ({ id: `inv:${item.inv}`, tipo: 'pedido', desde: Number(item.at) || Date.now(), texto: askText(item.pedido), inv: item.inv }));
    if (toolAsk?.action) {
      const tipo = toolAsk.action.type === 'manutencao' ? 'manutencao' : toolAsk.action.type === 'analise' ? 'verificacao' : 'pedido';
      out.push({ id: `tool:${toolAsk.id}`, tipo, desde: Number(toolAsk.at) || Date.now(), texto: toolText(toolAsk), tool: true });
    }
    // Imunidade (fase 3): SSD falhando, tela azul com padrão, driver vulnerável, Windows Update prestes a acordar.
    try { out.push(...(window.NexoImunidadeView?.avisos?.() || [])); } catch { /* sem a sala Saúde carregada */ }
    return out;
  }
  /** O que a pessoa está fazendo agora (o custo de atrapalhar). Ociosidade velha (mais de 2 min) não vale. */
  function gateCtx() {
    const fresh = Number.isFinite(rhythm?.ociosoSeg) && Number.isFinite(rhythm?.ociosoAt) && Date.now() - rhythm.ociosoAt < 120000;
    const focused = document.visibilityState === 'visible' && document.hasFocus();
    return { semInterrupcoes: quietOn(), olhando: focused && Nexo.state?.view === 'cortex', jogo: gameOn, jogoFim: gameEnd, ociosoSeg: fresh ? rhythm.ociosoSeg : null, nexoEmFoco: focused };
  }
  const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  /* ---------- Indicador da barra: o Cortex espera a sua resposta (só quando vale mais do que atrapalhar) ---------- */
  function renderDot() {
    const dot = $id('cortex-nav-indicator');
    if (!dot) return;
    const list = avisos();
    if (!Portao) { dot.hidden = !list.length; return; }
    const ctx = gateCtx();
    const speak = list.map((a) => Portao.decide(a, ctx)).find((d) => d.mostrar);
    dot.hidden = !speak;
  }

  /* ---------- Pedido de instrumento (análise profunda ou teste de uma proposta, fora das investigações) ---------- */
  function toolButtons(ask) {
    // Manutenção que pede administrador: o "sim" roda agora, com você aqui (o Windows mostra o pedido de permissão).
    const yesLabel = ask.action?.type === 'manutencao' && ask.action?.needsAdmin ? 'Fazer agora' : 'Pode fazer';
    return `<div class="cx-actions"><button type="button" class="cx-btn" data-tool="yes" data-id="${Number(ask.id)}">${yesLabel}</button> <button type="button" class="cx-btn ghost" data-tool="no" data-id="${Number(ask.id)}">Agora não</button></div>`;
  }
  /** A lista do que ficou guardado: o pedido de instrumento com os botões; os das investigações levam até elas. */
  function keptList(list) {
    return `<ol class="cx-kept">${(Portao ? Portao.resumo(list) : list).map((a) => `<li><p>${escapeHtml(a.texto)}</p>${a.tool && toolAsk ? toolButtons(toolAsk) : a.sala ? `<button type="button" class="cx-btn ghost" data-goto-sala="${escapeHtml(a.sala)}">Ver na sala Saúde</button>` : `<button type="button" class="cx-btn ghost" data-goto-sala="investigacoes">Ver a investigação nº ${Number(a.inv)}</button>`}</li>`).join('')}</ol>`;
  }
  /** Voltou do "Sem interrupções": um resumo só, uma vez (em vez de uma fila de avisos acumulados). */
  function returnSummary() {
    const last = settings?.semInterrupcoes?.ultimo;
    if (quietOn() || !last || !Number.isFinite(last.ate)) return '';
    let seen = 0;
    try { seen = Number(localStorage.getItem(RESUMO_VISTO)) || 0; } catch { seen = 0; }
    if (seen >= last.ate || Date.now() - last.ate > 7 * 86400000) return '';
    const done = items.filter((item) => item.status === 'concluida' && Number(item.fimAt) >= last.desde && Number(item.fimAt) <= last.ate);
    const novas = items.filter((item) => Number(item.at) >= last.desde && Number(item.at) <= last.ate);
    const kept = avisos();
    const notes = readKept().filter((k) => k.at >= last.desde && k.at <= last.ate);
    const parts = [
      done.length ? `${done.length === 1 ? 'concluí 1 investigação' : `concluí ${done.length} investigações`}` : '',
      novas.length ? `${novas.length === 1 ? 'abri 1 investigação nova' : `abri ${novas.length} investigações novas`}` : '',
      kept.length ? `${kept.length === 1 ? '1 pedido espera a sua resposta' : `${kept.length} pedidos esperam a sua resposta`}` : ''
    ].filter(Boolean);
    if (notes.length) parts.push(notes.length === 1 ? 'guardei 1 aviso' : `guardei ${notes.length} avisos`);
    const said = parts.length ? `${cap(parts.join(', ').replace(/, ([^,]*)$/, ' e $1'))}.` : 'Nada novo: só continuei observando.';
    const noteList = notes.length ? `<ul class="cx-kept-notes">${notes.map((k) => `<li>${escapeHtml(k.texto)}</li>`).join('')}</ul>` : '';
    return `<div class="cx-resumo"><strong>Enquanto você estava sem interrupções (${hhmm(last.desde)} às ${hhmm(last.ate)})</strong><p>${escapeHtml(said)}</p>${noteList}${kept.length ? keptList(kept) : ''}<div class="cx-actions"><button type="button" class="cx-btn ghost" data-resumo-ok>Entendi</button></div></div>`;
  }
  function renderToolAsk() {
    const host = $id('cx-tool-ask');
    if (!host) return;
    const summary = returnSummary();
    if (quietOn()) {
      const kept = avisos();
      host.hidden = !kept.length;
      host.classList.add('is-quiet');
      host.innerHTML = kept.length ? `<strong>Sem interrupções</strong><p>${kept.length === 1 ? 'Guardei 1 pedido' : `Guardei ${kept.length} pedidos`} para quando você quiser. Nada muda sem o seu “sim”.</p><div class="cx-actions"><button type="button" class="cx-btn ghost" data-kept aria-expanded="${keptOpen}">${keptOpen ? 'Esconder' : 'Ver o que guardei'}</button></div>${keptOpen ? keptList(kept) : ''}` : '';
      return;
    }
    host.classList.remove('is-quiet');
    if (summary) { host.hidden = false; host.innerHTML = summary; return; }
    host.hidden = !toolAsk;
    if (!toolAsk) { host.innerHTML = ''; return; }
    host.innerHTML = `<strong>O Cortex pede</strong><p>${escapeHtml(toolText(toolAsk))}</p>${toolButtons(toolAsk)}`;
  }
  /* ---------- Propostas do Cortex (o plano do otimizador com a evidência dele) ---------- */
  const PROP_STATUS = { proposta: 'Proposta', provada: 'Provada neste PC', misto: 'Resultado misto', 'sem-ganho': 'Sem ganho neste PC', 'volta-falhou': 'A volta falhou', aplicada: 'Aplicada por você', desfeita: 'Desfeita', evitar: 'Piora o que você usa' };
  const quoted = (names) => names.map((n) => `“${n}”`).join(', ').replace(/, ([^,]*)$/, ' e $1');
  const PROP_CAT = { jogo: 'O seu jogo', rede: 'Ping e rede', energia: 'Energia e processador', inicio: 'Início com o sistema', windows: 'Sistema mais leve', sistema: 'Disco e memória', reinicio: 'Medir com reinício' };
  function renderProposals() {
    const host = $id('cx-proposals');
    if (!host) return;
    host.hidden = !has('cortexProposals');
    if (host.hidden) return;
    const list = Array.isArray(proposals?.items) ? proposals.items : [];
    const card = (p) => {
      const status = PROP_STATUS[p.status] ? p.status : 'proposta';
      const proved = Array.isArray(p.proved) ? p.proved.map(String) : [];
      const untested = Number(p.untested) > 0 ? ` ${Number(p.untested) === 1 ? 'Um ajuste do item' : `${Number(p.untested)} ajustes do item`} eu não testei; o plano mede cada um antes de manter.` : '';
      const note = status === 'volta-falhou' ? '<p class="cx-prop-warn">Não recomendo aplicar agora: um ajuste testado não voltou ao original. O Nexo tenta de novo na próxima abertura, e o aviso está no Diário de alterações.</p>'
        : status === 'sem-ganho' ? '<p>Não recomendo aplicar: no teste, não ganhou neste PC.</p>'
          : status === 'evitar' ? '<p>Não recomendo aplicar: ganhou no geral, mas piora algo que você disse que importa.</p>'
          : status === 'misto' ? '<p>Parte ganhou e parte piorou neste PC: o plano mede de novo e só mantém o que ganhar.</p>'
            : status === 'provada' ? `<p>${escapeHtml(`Recomendo aplicar: ${quoted(proved)} ${proved.length === 1 ? 'ganhou' : 'ganharam'} de verdade no teste.${untested} Aplicar é com você, pelo plano.`)}</p>`
              : p.willTest ? '<p>Antes de recomendar, eu testo os ajustes de risco baixo disto com o PC parado e volto tudo ao original.</p>' : '';
      const colateral = p.colateral ? `<p class="cx-prop-warn">${escapeHtml(p.colateral)} Responda na Conversa.</p>` : '';
      return `<article class="cx-prop" data-s="${escapeHtml(status)}">${corners()}<small>${escapeHtml(PROP_CAT[p.category] || 'Otimização')} · ${escapeHtml(PROP_STATUS[status])}</small>
        <strong>${escapeHtml(p.title || '')}</strong>${note}${colateral}
        ${(p.evidence || []).length ? `<ul>${p.evidence.slice(0, 5).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
        <div class="cx-actions"><button type="button" class="cx-btn ghost" data-prop-open="${escapeHtml(p.id)}">Ver no plano</button></div></article>`;
    };
    host.innerHTML = `<header class="cx-head"><h3 id="cx-proposals-t">Propostas do Cortex</h3></header>
      <p class="cx-flavor">Os itens do seu plano de otimização, com o que o Cortex já sabe deste PC sobre cada um. Aplicar de vez é sempre escolha sua, pelo plano, com volta no Diário de alterações.</p>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : '<p class="cx-empty">Ainda não há plano. Depois da verificação completa, use “Otimizar este PC”: cada item do plano aparece aqui como proposta, com a evidência que o Cortex tiver.</p>'}`;
  }
  /* ---------- Descobertas da IA na internet (0.11.14): o que ela achou e o que o Cortex fez com cada ideia ---------- */
  const DISC_STATUS = { 'na-fila': 'Na fila do laboratório', testado: 'Testado neste PC', 'acima-do-risco': 'Precisa do modo extremo', observando: 'Esperando você liberar os testes', ideia: 'Ideia guardada para a Forja' };
  const DISC_VERDICT = { melhorou: 'ganhou', piorou: 'piorou', 'sem-diferenca': 'não mudou além do ruído', misto: 'deu resultado misto' };
  const fonteId = (link) => (/^https:\/\/superuser\.com\/q\/(\d{1,12})$/.exec(String(link || '')) || [])[1] || null;
  function renderDiscoveries() {
    const host = $id('cx-discoveries');
    if (!host) return;
    host.hidden = !has('cortexDiscoveries');
    if (host.hidden) return;
    const d = discoveries || {};
    const list = Array.isArray(d.items) ? d.items : [];
    const card = (i) => {
      const status = DISC_STATUS[i.status] ? i.status : 'ideia';
      const pctTxt = Number.isFinite(i.delta) ? ` (${i.delta > 0 ? '+' : ''}${(Math.round(i.delta * 10) / 10).toFixed(1).replace('.', ',')}%)` : '';
      const note = status === 'testado' ? `No teste, “${i.label}” ${DISC_VERDICT[i.verdict] || 'foi medido'}${pctTxt} e voltou ao original.`
        : status === 'na-fila' ? `O laboratório sabe provar isso (“${i.label}”, risco ${i.risco}): testo com o PC parado, meço antes e depois e volto ao original.`
          : status === 'acima-do-risco' ? `“${i.label}” tem risco ${i.risco}: só testo com o modo extremo ligado e o ponto de restauração.`
            : status === 'observando' ? `Corresponde a “${i.label}”, mas agora o Cortex só observa.`
              : 'O laboratório ainda não sabe testar isso. Fica guardado para a Forja, que vai montar testes novos.';
      const id = fonteId(i.fonte);
      return `<article class="cx-prop cx-disc" data-s="${escapeHtml(status)}">${corners()}<small>${escapeHtml(DISC_STATUS[status])}</small>
        <strong>${escapeHtml(i.titulo || '')}</strong>${i.porque ? `<p>${escapeHtml(i.porque)}</p>` : ''}
        <p class="cx-disc-note">${escapeHtml(note)}</p>${!i.ajuste && i.como ? `<p class="cx-disc-how">${escapeHtml(i.como)}</p>` : ''}
        ${id ? `<div class="cx-actions"><button type="button" class="cx-btn ghost" data-disc-fonte="${id}">Ver a fonte (Super User)</button></div>` : ''}</article>`;
    };
    const when = d.at ? new Date(d.at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace(/\.$/, '') : null;
    const empty = d.ativo
      ? 'Com o PC parado, a IA procura na internet (uma vez por dia) ajustes para o seu sistema e processador. As ideias aparecem aqui.'
      : 'Conecte uma IA na nuvem (OpenRouter ou Groq, na página Conexões) e o Cortex passa a procurar na internet ajustes para este PC.';
    host.innerHTML = `<header class="cx-head"><h3 id="cx-discoveries-t">Descobertas da IA na internet</h3></header>
      <p class="cx-flavor">A IA lê o que a internet diz sobre o seu sistema e processador. Nada daqui roda direto: o que o Laboratório já sabe testar entra na fila e é medido; o resto fica guardado como ideia.${when ? ` Última busca: ${escapeHtml(when)}.` : ''}</p>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : `<p class="cx-empty">${escapeHtml(empty)}</p>`}`;
  }
  /*
   * Teste com reinício preparado pelo Cortex (modo extremo, Windows): serviços, rede ou placa de vídeo, com a guarda
   * pré-voo conferida. Só começa com a pessoa: o botão monta o teste na tela do teste com reinício, que pede a confirmação.
   */
  const GUARD_TEXT = { ativo: 'ativo', desligado: 'desligado', suspenso: 'suspenso', desconhecido: 'não deu para ler' };
  function renderRebootPlan() {
    const host = $id('cx-reboot');
    if (!host) return;
    const r = rebootPlan || {};
    host.hidden = !has('cortexRebootPlan') || !r.ativo;
    if (host.hidden) return;
    const plan = r.plan;
    const guard = r.guard;
    const head = `<header class="cx-head"><h3 id="cx-reboot-t">Teste com reinício (com você presente)</h3></header>
      <p class="cx-flavor">Serviços, rede e placa de vídeo só valem depois de reiniciar. O Cortex escolhe o que testar e confere o boot; o teste só começa quando você mandar, porque o PC reinicia algumas vezes.</p>`;
    if (r.rodando) { host.innerHTML = `${head}<p class="cx-empty">Há um teste com reinício em andamento. Ele continua sozinho depois de cada reinício.</p>`; return; }
    if (!plan) { host.innerHTML = `${head}<p class="cx-empty">Nada novo para testar com reinício agora: o que cabe no risco liberado já foi testado ou não existe neste PC.</p>`; return; }
    const lines = plan.changes.map((c) => `<li>${escapeHtml(c.label)}: ${escapeHtml(c.beforeLabel || 'atual')} → ${escapeHtml(c.afterLabel || '')}</li>`).join('');
    const guardLine = guard ? `BitLocker: ${escapeHtml(GUARD_TEXT[guard.bitlocker] || guard.bitlocker)} · Secure Boot: ${escapeHtml(GUARD_TEXT[guard.secureBoot] || guard.secureBoot)} · Boot (BCD): o Nexo nunca mexe. ${escapeHtml(guard.motivo || '')}` : '';
    host.innerHTML = `${head}<article class="cx-prop cx-disc cx-reboot-card" data-s="${guard && !guard.ok ? 'acima-do-risco' : 'na-fila'}">${corners()}<small>${escapeHtml(plan.label)}</small>
      <strong>${plan.changes.length === 1 ? '1 ajuste' : `${plan.changes.length} ajustes`} pronto${plan.changes.length === 1 ? '' : 's'} para testar</strong><ul class="cx-reboot-list">${lines}</ul>
      ${guardLine ? `<p class="cx-disc-note">${guardLine}</p>` : ''}
      ${guard && !guard.ok ? '' : '<div class="cx-actions"><button type="button" class="cx-btn" data-reboot-compose>Montar o teste</button></div>'}</article>`;
  }
  $id('cx-reboot')?.addEventListener('click', (event) => {
    if (!event.target.closest('[data-reboot-compose]')) return;
    const plan = rebootPlan?.plan;
    if (!plan || typeof Nexo.composeRebootTest !== 'function') { showToast('O teste com reinício funciona no aplicativo para Windows.'); return; }
    Nexo.go?.('lab');
    Nexo.composeRebootTest(plan.changes.map((c) => ({ item: { id: c.id, label: c.label, values: c.before, current: c.beforeLabel, reboot: c.reboot, admin: c.admin }, option: { values: c.after, label: c.afterLabel } })));
  });
  $id('cx-discoveries')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-disc-fonte]');
    if (!button || !has('cortexOpenFonte')) return;
    bridge.cortexOpenFonte(button.dataset.discFonte).catch(() => showToast('Não consegui abrir a fonte agora.'));
  });
  $id('cx-proposals')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prop-open]');
    if (!button) return;
    if (Nexo.openOptimizer) Nexo.openOptimizer({ focus: button.dataset.propOpen });
    else showToast('O plano de otimização funciona no aplicativo para Windows.');
  });

  $id('cx-tool-ask')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-tool]');
    if (!button || button.disabled || !has('cortexToolAnswer')) return;
    const yes = button.dataset.tool === 'yes';
    setButtonBusy(button, true, yes ? 'Combinado…' : 'Tudo bem…');
    let runNow = null;
    try {
      const result = await bridge.cortexToolAnswer(Number(button.dataset.id), yes);
      runNow = result?.ok ? result?.runNow || null : null;
      if (!runNow) showToast(result?.ok ? (yes ? 'Combinado: o Cortex faz isso quando o PC estiver parado e sem jogo.' : 'Tudo bem: o Cortex não pede isso de novo por uma semana.') : result?.reason || 'Esse pedido já não está mais aberto.');
    } catch (error) { showToast(error.message || 'Não consegui responder ao pedido agora.'); }
    await refresh();
    // Manutenção com administrador: roda agora, pela sala Saúde, com a pessoa na frente (o pedido já foi a confirmação).
    if (runNow) {
      if (runNow.skill === 'sfc') await Nexo.health?.runSfc?.({ skipConfirm: true });
      else await Nexo.health?.optimizeDrive?.(runNow.target, { skipConfirm: true });
      await refresh();
    }
  });

  /* ---------- Salas (abas): Investigações | Análise e otimização | Sessões | Laboratório | Saúde ---------- */
  const PARTS = ['investigacoes', 'conversa', 'analise', 'sessoes', 'laboratorio', 'saude'];
  let part = 'investigacoes';
  /** Mostra uma sala; com scroll, rola até as abas (vindo de um atalho de outra página: "Analisar", "Ver sessão"…). */
  let scrollAfterRender = false; // vindo de um atalho: rola de novo depois que o topo encher (m-8)
  let scrollTarget = null; // id de uma seção dentro da sala (Nexo.go(view, { anchor })): o atalho rola até ela, não até as abas
  function scrollToParts() {
    const nav = $id('cx-parts');
    const stage = $id('stage');
    if (nav && stage) stage.scrollTo({ top: Math.max(0, stage.scrollTop + nav.getBoundingClientRect().top - stage.getBoundingClientRect().top - 12), behavior: 'auto' });
  }
  /** Rola até a seção pedida pelo atalho (se ela existir e estiver visível) ou, sem ela, até as abas. */
  function scrollToTarget() {
    const el = scrollTarget ? $id(scrollTarget) : null;
    const stage = $id('stage');
    if (el && stage && el.offsetParent !== null) stage.scrollTo({ top: Math.max(0, stage.scrollTop + el.getBoundingClientRect().top - stage.getBoundingClientRect().top - 16), behavior: 'auto' });
    else scrollToParts();
  }
  /*
   * A sala aberta é anunciada uma vez por troca (evento 'sala'), para os módulos que moram nela acordarem: o Nexo.go de
   * um atalho troca a página e a aba no mesmo instante, então os dois pedidos viram um só (microtarefa).
   */
  let announcing = false;
  function announce() {
    if (announcing) return;
    announcing = true;
    queueMicrotask(() => { announcing = false; if (Nexo.state.view === 'cortex') Nexo.emit?.('sala', part); });
  }
  /** A barra lateral no tom da sala (o Laboratório leva a seda vermelha do risco). */
  function railTone() {
    if (Nexo.state.view === 'cortex' && window.NexoRailTheme) document.body.dataset.railTheme = window.NexoRailTheme.themeFor('cortex', part);
  }
  function showPart(next, { scroll = false, focus = false, anchor = null } = {}) {
    if (!PARTS.includes(next)) return;
    part = next;
    for (const id of PARTS) {
      const tabEl = $id(`cx-part-${id}`);
      const box = $id(`cx-${id}`);
      const on = id === part;
      tabEl?.setAttribute('aria-selected', String(on));
      tabEl?.setAttribute('tabindex', on ? '0' : '-1');
      if (box) box.hidden = !on;
    }
    panel.dataset.part = part;
    railTone();
    try { if (scene.on) setSceneRoom(part); } catch { /* o cenário ainda não foi criado (abertura da página) */ }
    if (focus) $id(`cx-part-${part}`)?.focus();
    if (focus || scroll) $id(`cx-part-${part}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // aba fora da faixa (abas com rolagem)
    if (scroll) { scrollTarget = anchor || null; scrollToTarget(); scrollAfterRender = true; }
    try { renderCamara(); renderVigilia(); } catch { /* a página ainda está abrindo */ }
    Nexo.emit?.('cortex-part', part);
    announce();
  }
  Nexo.showCortexPart = showPart;
  Nexo.cortexPart = () => part;
  Nexo.inSala = (id) => Nexo.state.view === 'cortex' && part === id;
  Nexo.on?.('view', (view) => { if (view === 'cortex') { railTone(); announce(); } });
  Nexo.on?.('conversa', () => { if (part === 'conversa') { try { renderCamara(); } catch { /* a página ainda está abrindo */ } } });
  $id('cx-parts')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cx-part]');
    if (button) showPart(button.dataset.cxPart);
  });
  $id('cx-parts')?.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const i = PARTS.indexOf(part);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? PARTS.length - 1 : (i + (event.key === 'ArrowLeft' ? -1 : 1) + PARTS.length) % PARTS.length;
    showPart(PARTS[next], { focus: true });
  });

  /* ---------- O organismo: cabeçalho da câmara, vigília e modo extremo ----------
     Cada sala é uma câmara do mesmo Cortex: o cabeçalho diz o nome dela, o que ela é e o que o Cortex faz ali agora
     (Page.agora); a vigília, ao lado, mostra com ícones o que ele está fazendo e vigiando (Page.vigilia + as leituras
     da sala); as ações das antigas grades de recursos viram as habilidades da câmara, num menu discreto. */
  const SALAS = {
    investigacoes: { nome: 'A Biblioteca', papel: 'Investigações', texto: 'Onde o Cortex guarda cada pergunta, cada prova e cada causa que já descobriu neste PC.' },
    analise: { nome: 'O Observatório', papel: 'Análise e otimização', texto: 'Onde o Cortex estuda as peças e o sistema e decide o que vale mudar, sempre com prova.' },
    sessoes: { nome: 'A Câmara dos Registros', papel: 'Sessões', texto: 'Cada jogo e cada trabalho gravado fica aqui para sempre, lido minuto a minuto.' },
    laboratorio: { nome: 'A Câmara de Alquimia', papel: 'Laboratório', texto: 'Onde o Cortex testa ajustes com o PC parado e volta tudo ao original no fim.' },
    saude: { nome: 'O Santuário', papel: 'Saúde', texto: 'Onde o Cortex cuida dos discos e do sistema para o PC durar anos.' },
    conversa: { nome: 'A Câmara dos Ecos', papel: 'Conversa', texto: 'Onde você fala com o Cortex. Ele responde com o que já sabe deste PC e diz quando ainda é só suspeita.' }
  };
  let health = null; let healthAt = 0;
  const icon = (name) => window.NexoFeatures?.icon?.(name) || '';
  const riskyAsks = () => items.filter((item) => item.status === 'aguardando' && item.pedido?.type === 'intervir' && (KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, ''))?.risk || 'baixo') !== 'baixo');
  const recording = () => Boolean(document.getElementById('rec-live') && !document.getElementById('rec-live').hidden);
  function renderCamara() {
    const host = $id('cx-camara-head');
    if (!host) return;
    const sala = SALAS[part] || SALAS.investigacoes;
    if (part === 'saude' && has('cortexHealth') && Date.now() - healthAt > 60000) { healthAt = Date.now(); bridge.cortexHealth().then((h) => { health = h; renderCamara(); }).catch(() => {}); }
    const now = Page.agora(part, { stats, settings, rhythm, toolAsk, proposals, health, recording: recording(), riskyAsks: riskyAsks().length, conversa: window.NexoConversaView?.status?.() || null });
    const skills = window.NexoFeatures?.forSala?.(part)?.skills || [];
    const open = host.querySelector('.cx-hab')?.open;
    host.dataset.sala = part;
    host.innerHTML = `<div class="cx-camara-id"><span class="cx-camara-papel">${escapeHtml(sala.papel)}</span><h3>${escapeHtml(sala.nome)}</h3><p>${escapeHtml(sala.texto)}</p></div>
      <p class="cx-agora"><i class="cx-agora-dot" aria-hidden="true"></i>${escapeHtml(now)}</p>
      ${skills.length ? `<details class="cx-hab"${open ? ' open' : ''}><summary>Habilidades desta câmara <span>${skills.length}</span></summary><ul>${skills.map((k) => `<li><button type="button" data-skill="${escapeHtml(k.id)}" title="${escapeHtml(k.hint)}">${icon(k.icon)}<span>${escapeHtml(k.title)}</span><em>${escapeHtml(k.label || '')}</em></button></li>`).join('')}</ul></details>` : ''}`;
  }
  function renderVigilia() {
    const list = $id('cx-vig-list');
    if (!list) return;
    const now = Page.vigilia({ stats, settings, rhythm, toolAsk }).map((entry) => {
      if (entry.id !== 'testes-hoje') return entry;
      const count = String(stats.testesHoje);
      const t = (key, fallback) => window.NexoI18n?.t(key, fallback) || fallback;
      return {
        ...entry,
        label: t('cortex.todayTestsLabel', 'Tests today'),
        text: t('cortex.todayTestsDetail', 'Today’s total: {count}. There is no daily limit; each test still follows safety checks.').replace('{count}', count)
      };
    });
    const readings = (window.NexoFeatures?.forSala?.(part)?.readings || []).slice(0, 8);
    const row = (e) => `<li><button type="button" class="cx-vig" data-estado="${e.estado}" data-vig-sala="${e.sala || ''}" aria-label="${escapeHtml(`${e.label}: ${e.text}`)}" data-tip-t="${escapeHtml(e.label)}" data-tip="${escapeHtml(e.text)}">${icon(e.icon)}</button></li>`;
    const read = (r) => `<li><button type="button" class="cx-vig" data-estado="olho" data-tone="${escapeHtml(r.tone)}" aria-label="${escapeHtml(`${r.title}: ${r.value}`)}" data-tip-t="${escapeHtml(`${r.title}: ${r.value}`)}" data-tip="${escapeHtml(r.detail)}">${icon(r.icon)}</button></li>`;
    list.innerHTML = now.map(row).join('') + (readings.length ? `<li class="cx-vig-sep" aria-hidden="true"></li>${readings.map(read).join('')}` : '');
  }
  /* Balão da vigília: ao passar o mouse (ou focar pelo teclado), diz o que o ícone significa e o que ele está fazendo. */
  const tip = document.createElement('div');
  tip.className = 'cx-vig-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  panel.append(tip);
  function showTip(button) {
    if (!button?.dataset.tipT) { tip.hidden = true; return; }
    tip.innerHTML = `<strong>${escapeHtml(button.dataset.tipT)}</strong>${button.dataset.tip ? `<span>${escapeHtml(button.dataset.tip)}</span>` : ''}`;
    tip.dataset.estado = button.dataset.estado || '';
    tip.hidden = false;
    const b = button.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, b.left - p.left - w - 14)}px`;
    tip.style.top = `${Math.max(0, b.top - p.top + b.height / 2 - tip.offsetHeight / 2)}px`;
  }
  const vig = $id('cx-vigilia');
  vig?.addEventListener('pointerover', (event) => showTip(event.target.closest('.cx-vig')));
  vig?.addEventListener('pointerleave', () => { tip.hidden = true; });
  vig?.addEventListener('focusin', (event) => showTip(event.target.closest('.cx-vig')));
  vig?.addEventListener('focusout', () => { tip.hidden = true; });
  vig?.addEventListener('click', (event) => { const b = event.target.closest('[data-vig-sala]'); if (b?.dataset.vigSala) showPart(b.dataset.vigSala, { scroll: true }); });
  $id('cx-camara-head')?.addEventListener('click', async (event) => {
    const b = event.target.closest('[data-skill]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try { const message = await window.NexoFeatures?.runSkill?.(part, b.dataset.skill); if (message) showToast(message); } finally { b.disabled = false; renderCamara(); }
  });

  /* Modo extremo (sala Laboratório): a chave, o jeito (sozinho com o PC parado ou só no botão) e os testes arriscados
     que esperam o "Testar agora". Ligar pede a frase; no "sozinho", o ponto de restauração é criado na hora, com você
     aqui (o Windows pode pedir permissão). */
  let extPending = null; let extNote = '';
  function renderExtremo() {
    const host = $id('cx-extremo');
    if (!host) return;
    const s = settings || { permission: 'observar', extremo: { on: false, modo: 'botao' } };
    const e = s.extremo || { on: false, modo: 'botao' };
    const off = !settings || stats?.ativo === false;
    const blocked = s.permission === 'observar';
    const modo = extPending?.modo || e.modo;
    const typed = host.querySelector('#cx-ext-consent')?.value || '';
    const asks = riskyAsks();
    const why = (item) => { const q = question(item); return q ? `Para responder “${q}”` : 'Para separar as explicações'; };
    host.dataset.on = String(e.on);
    host.innerHTML = `<header class="cx-ext-head"><div><h3 id="cx-extremo-t">Modo extremo</h3><p>${e.on ? (e.auto ? 'Ligado com a IA: o Cortex testa sozinho, com o PC parado, também os ajustes de risco moderado e alto.' : 'Ligado: o Cortex pode ir mais fundo, nos ajustes de risco moderado e alto.') : 'Desligado: o Cortex só testa ajustes de risco baixo.'}</p></div>
      <button type="button" class="cx-switch" role="switch" aria-checked="${e.on || Boolean(extPending)}" data-ext="toggle"${off || blocked ? ' disabled' : ''}><i aria-hidden="true"></i><span>${e.on ? 'Ligado' : extPending ? 'Ligando…' : 'Desligado'}</span></button></header>
      ${blocked ? '<p class="cx-ext-blocked">No “Só observar” o Cortex não mexe em nada. Para ligar, escolha “Pedir antes de testar” ou “Testar sozinho” na câmara das investigações.</p>' : ''}
      <ul class="cx-ext-rules"><li>Só com o PC parado, sem jogo aberto e na tomada.</li><li>No “sozinho”, testa vários ajustes por rodada e as combinações entre os que ganharem. O que ganhar de novo na confirmação fica, com volta em um clique no Diário de alterações; o resto volta ao original no fim.</li><li>Ajuste que pede reinício só roda com você confirmando.</li><li>Sem limite diário; mexer na chave corta o teste na hora.</li></ul>
      ${(e.on || extPending) && !blocked ? `<div class="cx-ext-modos" role="radiogroup" aria-label="Como o Cortex testa o arriscado">
        <button type="button" role="radio" data-ext-modo="sozinho" aria-checked="${modo === 'sozinho'}"><strong>Testar sozinho com o PC parado</strong><span>Ele testa quando você não está usando o PC. O ponto de restauração é criado agora e vale 24 h; depois ele pede de novo.</span></button>
        <button type="button" role="radio" data-ext-modo="botao" aria-checked="${modo === 'botao'}"><strong>Só quando eu apertar</strong><span>Cada teste arriscado espera aqui o seu “Testar agora”.</span></button></div>` : ''}
      ${extPending ? `<div class="cx-consent"><label>Para ligar, digite <strong>ENTENDO O RISCO</strong><input id="cx-ext-consent" type="text" maxlength="30" autocomplete="off" spellcheck="false" /></label><button type="button" class="cx-btn" data-ext="go">Ligar</button><button type="button" class="cx-btn ghost" data-ext="cancel">Cancelar</button></div>` : ''}
      ${extNote ? `<p class="cx-note">${escapeHtml(extNote)}</p>` : ''}
      ${e.on && asks.length ? `<ol class="cx-ext-asks">${asks.map((item) => { const k = KNOBS.get(String(item.pedido.target).replace(/^ajuste:/, '')) || {}; return `<li><div><strong>${escapeHtml(k.label || label(item.pedido.target))}</strong> <span class="cx-ext-risk">risco ${escapeHtml(k.risk || '?')}</span><p>${escapeHtml(why(item))} (investigação nº ${item.inv}).</p></div><button type="button" class="cx-btn" data-ext-now="${item.inv}">Testar agora</button></li>`; }).join('')}</ol>` : ''}`;
    roving(host.querySelector('.cx-ext-modos'), '[role="radio"]');
    const input = host.querySelector('#cx-ext-consent');
    if (input) { input.value = typed; if (!typed) input.focus({ preventScroll: true }); }
  }
  async function extChoose(patch, ok) {
    if (!has('cortexSetSettings')) return false;
    try {
      const result = await bridge.cortexSetSettings(patch);
      if (result?.settings) settings = result.settings;
      if (!result?.ok) { extNote = result?.reason || 'Não consegui guardar a escolha agora.'; return false; }
      extNote = ''; extPending = null;
      if (settings?.extremo?.on && settings.extremo.modo === 'sozinho' && has('cortexArmExtremo')) {
        const armed = await bridge.cortexArmExtremo();
        extNote = armed?.ok ? 'Ponto de restauração criado: por 24 h o Cortex pode testar o arriscado sozinho, com o PC parado.' : armed?.reason || '';
      }
      if (ok) showToast(ok);
      return true;
    } catch (error) { extNote = error.message || 'Não consegui guardar a escolha agora.'; return false; }
    finally { renderExtremo(); renderPacts(); renderVigilia(); renderCamara(); }
  }
  $id('cx-extremo')?.addEventListener('click', async (event) => {
    const b = event.target.closest('button');
    if (!b || b.disabled) return;
    const e = settings?.extremo || { on: false, modo: 'botao' };
    if (b.dataset.ext === 'toggle') {
      if (e.on) { await extChoose({ extremo: { on: false } }, 'Modo extremo desligado: o Cortex volta a testar só o risco baixo.'); return; }
      // Com a IA conectada, ligar não pede a frase (decisão do Samuel): liga direto, testando sozinho com o PC parado.
      if (settings?.semFrase) { await extChoose({ extremo: { on: true, modo: 'sozinho' } }, 'Modo extremo ligado: a IA testa o arriscado sozinha, com o PC parado.'); return; }
      extPending = extPending ? null : { modo: e.modo || 'botao' }; extNote = ''; renderExtremo(); return;
    }
    if (b.dataset.ext === 'cancel') { extPending = null; extNote = ''; renderExtremo(); return; }
    if (b.dataset.ext === 'go') { const phrase = $id('cx-ext-consent')?.value || ''; await extChoose({ extremo: { on: true, modo: extPending?.modo || 'botao' }, consent: phrase }, 'Modo extremo ligado.'); return; }
    if (b.dataset.extModo) { if (extPending) { extPending.modo = b.dataset.extModo; renderExtremo(); } else await extChoose({ extremo: { on: true, modo: b.dataset.extModo } }); return; }
    if (b.dataset.extNow) {
      setButtonBusy(b, true, 'Testando…');
      try {
        const r = await bridge.cortexTestNow(Number(b.dataset.extNow));
        showToast(r?.ok ? 'Testei com você aqui. O resultado está na investigação e o ajuste voltou ao original.' : r?.reason || 'Não consegui testar agora.');
      } catch (error) { showToast(error.message || 'Não consegui testar agora.'); }
      details.delete(Number(b.dataset.extNow));
      await refresh();
    }
  });
  $id('cx-extremo')?.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.id === 'cx-ext-consent') { event.preventDefault(); $id('cx-extremo').querySelector('[data-ext="go"]')?.click(); } });

  function renderAll() {
    renderCamara(); renderVigilia(); renderExtremo();
    renderBanner(); renderState(); renderStats(); renderPacts(); renderTabs(); renderList(); renderPage(); renderBestiary(); renderNeeds(); renderDot(); renderToolAsk(); renderProposals(); renderDiscoveries(); renderRebootPlan();
  }
  Nexo.on?.('imunidade', () => renderDot());
  document.addEventListener('nexo:language-changed', () => {
    if (Nexo.state?.view === 'cortex') renderAll();
  });

  /* ---------- Atualização ---------- */
  let loading = null; let again = false; let lastTesting = null;
  async function refresh() {
    if (loading) { again = true; return loading; }
    loading = (async () => {
      const page = Nexo.state.view === 'cortex';
      await ensureArt();
      await load({ withDetails: page });
      const testing = stats?.testando || null;
      noteConclusions();
      if (page) {
        renderAll();
        if (scrollAfterRender) { scrollAfterRender = false; requestAnimationFrame(scrollToTarget); } // o topo cresceu: as abas (ou a seção pedida) descem
        if (scene.on) placeGlobe();
        if (testing && testing !== lastTesting) burst(panel.querySelector('.cx-spool'), [['spark', 'faisca']]);
      } else renderDot();
      lastTesting = testing;
    })().finally(() => { loading = null; if (again) { again = false; refresh(); } });
    return loading;
  }
  let soonTimer = 0;
  const soon = () => { clearTimeout(soonTimer); soonTimer = setTimeout(refresh, 350); };

  panel.addEventListener('click', async (event) => {
    const target = event.target.closest('button');
    // As salas têm os próprios botões (análise, sessões, laboratório, saúde): data-risk lá é o risco do plano ou do lab.
    if (!target || target.disabled || target.closest('.cx-sala, #cx-parts')) return;
    if (target.dataset.gotoSala) { showPart(target.dataset.gotoSala, { scroll: true }); return; }
    if (target.hasAttribute('data-quiet')) {
      const on = !quietOn();
      keptOpen = false;
      await choose({ semInterrupcoes: on }, on ? 'Sem interrupções: não chamo a sua atenção. O que eu achar fica guardado para um resumo.' : 'Pronto, voltei a avisar quando valer a pena. O resumo do que guardei está no topo.');
      renderState(); renderVigilia(); renderToolAsk(); renderDot();
      return;
    }
    if (target.hasAttribute('data-kept')) { keptOpen = !keptOpen; renderToolAsk(); return; }
    if (target.hasAttribute('data-resumo-ok')) {
      try {
        const ate = settings?.semInterrupcoes?.ultimo?.ate || Date.now();
        localStorage.setItem(RESUMO_VISTO, String(ate));
        localStorage.setItem(GUARDADOS, JSON.stringify(readKept().filter((k) => k.at > ate)));
      } catch { /* sem armazenamento: aparece de novo */ }
      renderToolAsk();
      return;
    }
    if (target.dataset.pact) { pickPact(target.dataset.pact); return; }
    if (target.dataset.risk) { pickRisk(target.dataset.risk); return; }
    if (target.hasAttribute('data-consent-cancel')) { pendingRisk = null; pactNote = ''; renderPacts(); return; }
    if (target.hasAttribute('data-consent-go')) {
      const phrase = panel.querySelector('#cx-consent')?.value || '';
      choose({ permission: 'pedir', maxRisk: pendingRisk, consent: phrase }, `Teto de risco: ${lower(RISK_LABEL[pendingRisk] || '')}.`);
      return;
    }
    if (target.dataset.tab) { tab = target.dataset.tab; selected = null; renderTabs(); renderList(); renderPage(); return; }
    if (target.dataset.answer) {
      const inv = Number(target.dataset.inv);
      const yes = target.dataset.answer === 'yes';
      setButtonBusy(target, true, yes ? 'Combinado…' : 'Tudo bem…');
      try {
        const result = await (yes ? bridge.cortexApprove(inv) : bridge.cortexDeny(inv));
        showToast(result?.ok ? (yes ? 'Combinado: o Cortex testa quando o PC estiver parado e volta tudo ao original.' : 'Tudo bem: o Cortex não testa isso e segue com o que dá para ver sem mexer.') : result?.reason || 'Esse pedido já não está mais aberto.');
      } catch (error) { showToast(error.message || 'Não consegui responder ao pedido agora.'); }
      details.delete(inv);
      await refresh();
      return;
    }
    if (target.dataset.inv) { selected = Number(target.dataset.inv); renderList(); renderPage(); }
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.id === 'cx-consent') { event.preventDefault(); panel.querySelector('[data-consent-go]')?.click(); return; }
    if (event.target.closest?.('.cx-sala')) return;
    // Grupos de escolha (pacto e modos do extremo): setas e Home/End andam entre as opções e levam o Tab junto
    // (roving tabindex: só uma opção do grupo fica na ordem do Tab). Escolher continua sendo Espaço/Enter.
    const option = event.target.closest?.('.cx-pact, .cx-ext-modos [role="radio"]');
    if (!option || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const group = option.closest('[role="radiogroup"]') || panel;
    const all = [...group.querySelectorAll(option.matches('.cx-pact') ? '.cx-pact' : '[role="radio"]')].filter((b) => !b.disabled);
    if (!all.length) return;
    const i = all.indexOf(option);
    const next = event.key === 'Home' ? all[0] : event.key === 'End' ? all[all.length - 1] : all[(i + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length];
    for (const b of all) b.tabIndex = b === next ? 0 : -1;
    next.focus();
  });

  /* ---------- Cenário vivo em camadas (A Biblioteca da Memória) ----------
   As mesmas camadas da assets/arte/cortex/cenario/cena.json (o CSP não deixa ler o JSON na hora; o teste confere).
   depth: 0 = parado (céu), 1 = frente. O globo é recortado (box na cena de 2400 × 1350) e brilha conforme o Cortex. */
  const SCENE_BASE = `${window.__assetBase || ''}assets/arte/cortex/cenario/`;
  const SCENE = [
    { id: 'ceu', file: 'ceu.webp', depth: 0.04 },
    { id: 'fundo', file: 'fundo.webp', depth: 0.12 },
    { id: 'meio', file: 'meio.webp', depth: 0.3 },
    { id: 'luzes', file: 'luzes.webp', depth: 0.3 },
    { id: 'globo', file: 'globo.webp', depth: 0.32, box: [990, 270, 420, 400] },
    { id: 'perto', file: 'perto.webp', depth: 0.6 },
    { id: 'frente', file: 'frente.webp', depth: 1 }
  ];
  /*
   * Cada outra câmara tem o próprio cenário, com as mesmas camadas (sem o globo, que é o coração da biblioteca), em
   * assets/arte/cortex/cenario/<sala>/ (scripts/cenarios/<sala>.json): Análise = observatório, Sessões = câmara dos
   * registros, Laboratório = câmara de alquimia, Saúde = santuário. Carrega na primeira visita àquela sala; só o
   * cenário da sala aberta se mexe.
   */
  const ROOM_SCENE = [
    { id: 'ceu', file: 'ceu.webp', depth: 0.04 },
    { id: 'fundo', file: 'fundo.webp', depth: 0.12 },
    { id: 'meio', file: 'meio.webp', depth: 0.3 },
    { id: 'luzes', file: 'luzes.webp', depth: 0.3 },
    { id: 'perto', file: 'perto.webp', depth: 0.6 },
    { id: 'frente', file: 'frente.webp', depth: 1 }
  ];
  const ROOM_SCENES = ['analise', 'sessoes', 'laboratorio', 'saude', 'conversa'];
  const sceneHost = $id('cx-scene');
  const stageEl = $id('stage');
  const scene = { ready: null, on: false, layers: [], globe: null, glow: null, core: null, pointer: { x: 0, y: 0 }, target: null, lastMove: 0, flash: 0,
    groups: new Map(), room: 'investigacoes', loading: new Map() };
  /** Grupo de camadas de uma câmara (div dentro do cenário); a troca de sala troca o grupo visível. */
  function sceneGroup(sala) {
    let el = scene.groups.get(sala);
    if (!el) {
      el = document.createElement('div');
      el.className = 'cx-room-scene';
      el.dataset.sala = sala;
      el.hidden = true;
      sceneHost.append(el);
      scene.groups.set(sala, el);
    }
    return el;
  }
  /** Carrega as camadas de uma câmara; arquivo faltando = a câmara fica com o cenário que já estava. */
  function loadLayers(list, base) {
    return Promise.all(list.map((layer) => new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async'; img.alt = ''; img.draggable = false;
      img.onload = () => resolve({ layer, img });
      img.onerror = () => resolve(null);
      img.src = base + layer.file;
    })));
  }
  /*
   * A sala Conversa ("O Campo do Sonho"): a base pintada vem da fábrica como a das outras câmaras (peças do acervo,
   * assets/arte/cortex/cenario/conversa/); src/cortex/sonho.js encaixa por cima, entre as camadas, a parte viva (estrelas,
   * flores e capim do acervo balançando, vagalumes), com a mesma paralaxe e parada no modo Leve e com "menos movimento".
   */
  let dream = null;
  let dreamReady = null;
  function ensureDream() {
    if (dreamReady) return dreamReady;
    if (!window.NexoSonho || !sceneHost) return Promise.resolve(false);
    dreamReady = window.NexoSonho.create(sceneGroup('conversa'), { base: `${SCENE_BASE}conversa/`, still: still() }).then((d) => {
      dream = d;
      for (const { el, depth } of d.layers) scene.layers.push({ el, depth, box: null, group: 'conversa' });
      return true;
    }).catch((error) => { console.error(error); return false; });
    return dreamReady;
  }
  addEventListener('resize', () => { if (dream) { dream.resize(); if (still() || part !== 'conversa') dream.still(); } });
  function ensureRoomScene(sala) {
    if (!ROOM_SCENES.includes(sala) || !sceneHost) return Promise.resolve(false);
    if (!scene.loading.has(sala)) {
      scene.loading.set(sala, loadLayers(ROOM_SCENE, `${SCENE_BASE}${sala}/`).then((loaded) => {
        if (loaded.some((entry) => !entry)) return false;
        const group = sceneGroup(sala);
        for (const { layer, img } of loaded) {
          const el = document.createElement('div');
          el.className = 'cx-layer';
          el.dataset.l = layer.id;
          el.append(img);
          group.append(el);
          scene.layers.push({ el, depth: layer.depth, box: null, group: sala });
        }
        return true;
      }));
    }
    return scene.loading.get(sala);
  }
  /** Mostra o cenário da sala (com uma passagem em degradê pelo CSS); sem o dela, fica o da biblioteca. */
  async function setSceneRoom(sala) {
    const target = ROOM_SCENES.includes(sala) && (await ensureRoomScene(sala)) ? sala : 'investigacoes';
    if (target === 'conversa') await ensureDream();
    if (part !== sala && sala !== 'investigacoes') return; // a pessoa já trocou de sala enquanto carregava
    scene.room = target;
    sceneHost.dataset.sala = target;
    for (const [id, el] of scene.groups) {
      if (id === target) { el.hidden = false; requestAnimationFrame(() => el.classList.add('on')); } else { el.classList.remove('on'); setTimeout(() => { if (scene.room !== id) el.hidden = true; }, 700); }
    }
  }
  /** Carrega as camadas na primeira visita à página. Sem o céu (ou sem qualquer camada), fica o fundo de antes. */
  function ensureScene() {
    if (scene.ready || !sceneHost) return scene.ready || Promise.resolve();
    scene.ready = Promise.all(SCENE.map((layer) => new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.alt = '';
      img.draggable = false;
      img.onload = () => resolve({ layer, img });
      img.onerror = () => resolve(null);
      img.src = SCENE_BASE + layer.file;
    }))).then((loaded) => {
      if (loaded.some((entry) => !entry)) return; // cenário pela metade não monta: fica o fundo antigo
      const library = sceneGroup('investigacoes');
      library.hidden = false;
      library.classList.add('on');
      for (const { layer, img } of loaded) {
        const el = document.createElement('div');
        el.className = 'cx-layer';
        el.dataset.l = layer.id;
        if (layer.box) {
          // O globo mora no vão do coração (no fluxo da página: rola junto com o conteúdo, mesmo sem efeitos).
          const globe = document.createElement('div');
          globe.className = 'cx-globe';
          globe.innerHTML = '<i class="cx-globe-silk"></i><i class="cx-globe-glow"></i><i class="cx-globe-core"></i>';
          globe.prepend(img);
          $id('cx-heart')?.append(globe);
          scene.globe = globe; scene.glow = globe.querySelector('.cx-globe-glow'); scene.core = globe.querySelector('.cx-globe-core');
          scene.layers.push({ el: globe, depth: layer.depth, box: layer.box, inPage: true });
          continue;
        }
        el.append(img);
        library.append(el);
        scene.layers.push({ el, depth: layer.depth, box: null, group: 'investigacoes' });
      }
      scene.on = true;
      if (part !== 'investigacoes') setSceneRoom(part);
      sceneHost.classList.add('on');
      panel.classList.add('cx-scene-on');
      placeGlobe();
    });
    return scene.ready;
  }
  /** O globo pende num fio de seda no pé do vão do coração; o fio desce da borda do salão (Page.heartLayout). */
  function placeGlobe() {
    const entry = scene.layers.find((layer) => layer.box);
    const heart = $id('cx-heart');
    if (!entry || !scene.globe || !heart || !heart.offsetHeight) return;
    const [, , bw, bh] = entry.box;
    const layout = Page.heartLayout(innerHeight);
    const w = layout.globe * (bw / bh);
    Object.assign(scene.globe.style, { left: `calc(50% - ${(w / 2).toFixed(1)}px)`, top: `${layout.top}px`, width: `${w.toFixed(1)}px`, height: `${layout.globe}px` });
    const silk = scene.globe.querySelector('.cx-globe-silk');
    if (silk) silk.style.height = `${layout.thread}px`;
  }
  addEventListener('resize', () => { if (scene.on) placeGlobe(); });
  addEventListener('pointermove', (event) => {
    if (Nexo.state.view !== 'cortex') return;
    const box = stageEl?.getBoundingClientRect() || { left: 0, top: 0, width: innerWidth, height: innerHeight };
    scene.target = { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: ((event.clientY - box.top) / box.height) * 2 - 1 };
    scene.lastMove = performance.now();
  }, { passive: true });
  /** Um passo do cenário: segue o mouse com inércia (sem mouse há 4 s, respira devagar) e a rolagem; o globo pulsa. */
  function sceneStep(t, dt) {
    if (!scene.on) return;
    sceneHost.classList.add('moving');
    const idle = !scene.target || performance.now() - scene.lastMove > 4000;
    const goal = idle ? { x: Math.sin(t * 0.13) * 0.35, y: Math.cos(t * 0.09) * 0.22 } : scene.target;
    const k = 1 - Math.exp(-dt * (idle ? 0.8 : 3.2));
    scene.pointer.x += (goal.x - scene.pointer.x) * k;
    scene.pointer.y += (goal.y - scene.pointer.y) * k;
    const scroll = stageEl?.scrollTop || 0;
    if (dream && scene.room === 'conversa') dream.step(t, dt);
    for (const layer of scene.layers) {
      if (layer.group && layer.group !== scene.room) continue; // só o cenário da sala aberta se mexe
      // Camadas fixas sobem devagar com a rolagem. O globo (no fluxo da página) só balança com o ponteiro: atraso na
      // rolagem soltaria o fio da borda do salão.
      const { x, y } = Page.parallax({ depth: layer.depth, pointer: scene.pointer, scroll: layer.inPage ? 0 : scroll, max: 30, scrollMax: 120 });
      layer.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    // O coração: brilho calmo; pulso lento pensando; mais forte no profundo; clarão quando uma causa é provada.
    const deep = (rhythm?.state || stats?.ritmo) === 'profundo';
    const thinking = deep || Boolean(stats?.testando || rhythm?.testando);
    const pulse = thinking ? 0.5 + 0.5 * Math.sin(t * (deep ? 1.6 : 0.9)) : 0;
    scene.flash = Math.max(0, scene.flash - dt * 0.7);
    const glow = 0.55 + (deep ? 0.2 : 0) + pulse * (deep ? 0.3 : 0.18) + scene.flash * 0.6;
    if (scene.glow) { scene.glow.style.opacity = Math.min(1, glow).toFixed(3); scene.glow.style.transform = `scale(${(1 + pulse * 0.06 + scene.flash * 0.35).toFixed(3)})`; }
    $id('cx-vigilia')?.style.setProperty('--pulse', (thinking ? pulse : 0.4).toFixed(2)); // lanternas acesas respiram no relógio único
    if (scene.core) scene.core.style.opacity = Math.min(1, 0.32 + pulse * 0.3 + scene.flash * 0.7).toFixed(3);
    // Evento opcional: se falhar, encerra o evento e sorteia outro depois; o brilho, a paralaxe e a poeira seguem.
    try {
      ambientStep(t, dt);
    } catch (error) {
      // Vai para o registro de erros (o console da tela é vigiado; o mesmo erro só conta uma vez) em vez de sumir.
      console.warn('[Cortex] evento de ambiente falhou:', error instanceof Error ? error : String(error));
      endEvent();
      amb.next = null;
    }
  }
  /* ---------- Eventos de ambiente: algo acontece na biblioteca de vez em quando ----------
   Um por vez, sorteado por Page.ambientNext (25 a 70 s de intervalo, contados só com os efeitos andando), curto, sempre
   dentro do cenário (atrás dos cartões). A "descoberta" vem quando uma investigação conclui. Sem arte, cada evento tem
   um desenho de reserva. */
  const amb = { next: null, last: null, active: null, canvas: null, ctx: null, parts: [], pendingDiscovery: false, concluded: null };
  const sceneRect = () => sceneHost.getBoundingClientRect();
  /** Ponto da cena (2400 × 1350) na tela, pela camada do meio (mesma conta do object-fit: cover, com o deslocamento). */
  function toScreen(x, y) {
    const here = scene.layers.filter((entry) => !entry.inPage && (!entry.group || entry.group === scene.room));
    const layer = here.find((entry) => entry.depth >= 0.3) || here[0] || scene.layers[0];
    const box = layer.el.getBoundingClientRect();
    const host = sceneRect();
    const k = Math.max(box.width / 2400, box.height / 1350);
    return { x: box.left - host.left + (box.width - 2400 * k) / 2 + x * k, y: box.top - host.top + (box.height - 1350 * k) * 0.3 + y * k, k };
  }
  function evEl(cls) {
    const el = document.createElement('i');
    el.className = `cx-ev ${cls}`;
    sceneHost.append(el);
    return el;
  }
  function evCanvas() {
    if (!amb.canvas) { amb.canvas = document.createElement('canvas'); amb.canvas.className = 'cx-ev-canvas'; sceneHost.append(amb.canvas); }
    const r = sceneRect();
    amb.canvas.width = Math.round(r.width); amb.canvas.height = Math.round(r.height);
    amb.canvas.hidden = false;
    amb.ctx = amb.canvas.getContext('2d');
    amb.parts = [];
    return amb.ctx;
  }
  function dot(ctx, p, alpha) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
    g.addColorStop(0, `rgba(255, 244, 214, ${alpha})`); g.addColorStop(0.35, `rgba(240, 212, 142, ${alpha * 0.55})`); g.addColorStop(1, 'rgba(240, 212, 142, 0)');
    ctx.fillStyle = g; ctx.fillRect(p.x - p.r * 3, p.y - p.r * 3, p.r * 6, p.r * 6);
  }
  const ease = (p) => Math.sin(Math.PI * Math.min(1, Math.max(0, p))); // sobe e desce
  const EVENTS = {
    mariposa() {
      const el = evEl('cx-ev-moth');
      const r = sceneRect();
      const ltr = Math.random() < 0.5;
      const base = r.height * rnd(0.22, 0.62);
      const size = Math.round(rnd(46, 64));
      Object.assign(el.style, { width: `${size}px`, height: `${size}px` });
      const flip = ltr ? '' : ' scaleX(-1)'; // dentro do transform: a propriedade scale espelharia o deslocamento junto
      return (p, t) => {
        const x = ltr ? -90 + (r.width + 180) * p : r.width + 90 - (r.width + 180) * p;
        const y = base + Math.sin(p * Math.PI * 3.2) * 46 - p * 60;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)${flip}`;
        el.style.opacity = Math.min(1, ease(p) * 2.2).toFixed(3);
        if (art.has('mariposa')) el.style.backgroundPositionX = `${((Math.floor(t * 14) % 5) / 4 * 100).toFixed(2)}%`;
      };
    },
    lustre() {
      // Um lustre que esteja à vista (em janelas estreitas eles ficam atrás da barra lateral); senão, a luz da janela.
      const host = sceneRect();
      const rail = document.getElementById('rail')?.getBoundingClientRect().right || 0;
      const lamps = [toScreen(330, 760), toScreen(2070, 760)].filter((pt) => pt.x > rail + 40 && pt.x < host.width - 40);
      const at = lamps.length ? lamps[Math.floor(rnd(0, lamps.length))] : toScreen(1200, 470);
      const el = evEl('cx-ev-lamp');
      const size = Math.round((lamps.length ? 420 : 900) * at.k);
      Object.assign(el.style, { width: `${size}px`, height: `${size}px`, left: `${(at.x - size / 2).toFixed(1)}px`, top: `${(at.y - size / 2).toFixed(1)}px` });
      el.innerHTML = '<b></b><em></em>';
      const [dark, light] = el.children;
      return (p, t) => {
        // Tremula, apaga por um instante e reacende mais forte.
        const flicker = p < 0.55 ? Math.max(0, Math.sin(t * 31) * Math.sin(t * 13)) : 0;
        const out = p > 0.45 && p < 0.62 ? 0.75 : flicker * 0.55;
        dark.style.opacity = out.toFixed(3);
        light.style.opacity = (p >= 0.62 ? ease((p - 0.62) / 0.38) * 0.9 : 0).toFixed(3);
      };
    },
    varredura() {
      const left = toScreen(760, 60); const right = toScreen(1640, 60); const bottom = toScreen(1200, 1150);
      const el = evEl('cx-ev-sweep');
      const w = Math.round(260 * left.k);
      Object.assign(el.style, { width: `${w}px`, height: `${(bottom.y - left.y).toFixed(0)}px`, top: `${left.y.toFixed(1)}px` });
      return (p) => {
        const x = left.x + (right.x - left.x) * p - w / 2;
        el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0) skewX(-12deg)`;
        el.style.opacity = (ease(p) * 0.85).toFixed(3);
      };
    },
    poeira() {
      const ctx = evCanvas();
      const r = sceneRect();
      const x0 = r.width * rnd(0.18, 0.82);
      for (let i = 0; i < 34; i += 1) amb.parts.push({ x: x0 + rnd(-60, 60), y: rnd(-20, 30), vx: rnd(-12, 12), vy: rnd(10, 40), r: rnd(0.8, 2.2), d: rnd(0, 0.35) });
      return (p, t, dt) => {
        ctx.clearRect(0, 0, amb.canvas.width, amb.canvas.height);
        for (const q of amb.parts) {
          if (p < q.d) continue;
          q.vy += 18 * dt; q.x += (q.vx + Math.sin(t * 2 + q.r) * 6) * dt; q.y += q.vy * dt;
          dot(ctx, q, 0.75 * ease((p - q.d) / (1 - q.d)));
        }
      };
    },
    folha() {
      const el = evEl('cx-ev-leaf');
      const r = sceneRect();
      const ltr = Math.random() < 0.5;
      const v = Math.floor(rnd(0, 4));
      el.style.backgroundPositionX = `${(v / 3 * 100).toFixed(2)}%`;
      const x0 = ltr ? r.width * rnd(0.05, 0.3) : r.width * rnd(0.7, 0.95);
      return (p) => {
        const x = x0 + (ltr ? 1 : -1) * (p * r.width * 0.32 + Math.sin(p * Math.PI * 4) * 40);
        const y = -60 + p * (r.height * 0.85);
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(Math.sin(p * Math.PI * 5) * 50 + p * 120).toFixed(1)}deg)`;
        el.style.opacity = Math.min(0.9, ease(p) * 2).toFixed(3);
      };
    },
    fagulha() { return sparks(5, 1); },
    sino() {
      const at = toScreen(Math.random() < 0.5 ? 520 : 1880, 300);
      const els = [evEl('cx-ev-ring'), evEl('cx-ev-ring')];
      const size = Math.round(520 * at.k);
      for (const el of els) Object.assign(el.style, { width: `${size}px`, height: `${size}px`, left: `${(at.x - size / 2).toFixed(1)}px`, top: `${(at.y - size / 2).toFixed(1)}px` });
      return (p) => els.forEach((el, i) => {
        const q = Math.min(1, Math.max(0, (p - i * 0.22) / 0.78));
        el.style.transform = `scale(${(0.25 + q * 1.3).toFixed(3)})`;
        el.style.opacity = (q > 0 ? (1 - q) * 0.55 : 0).toFixed(3);
      });
    },
    nevoa() {
      const el = evEl('cx-ev-fog');
      const r = sceneRect();
      const ltr = Math.random() < 0.5;
      el.style.top = `${(r.height * rnd(0.35, 0.6)).toFixed(0)}px`;
      return (p) => {
        el.style.transform = `translate3d(${((ltr ? -1 : 1) * (0.5 - p) * r.width * 0.6).toFixed(1)}px, 0, 0)`;
        el.style.opacity = (ease(p) * 0.3).toFixed(3);
      };
    },
    descoberta() {
      sceneFlash();
      const glowAt = toScreen(1200, 470);
      const el = evEl('cx-ev-dawn');
      const size = Math.round(1100 * glowAt.k);
      Object.assign(el.style, { width: `${size}px`, height: `${size}px`, left: `${(glowAt.x - size / 2).toFixed(1)}px`, top: `${(glowAt.y - size / 2).toFixed(1)}px` });
      const rise = sparks(30, 1.6);
      return (p, t, dt) => { el.style.opacity = (ease(p) * 0.6).toFixed(3); rise(p, t, dt); };
    }
  };
  /** Fagulhas que sobem do globo (ou do meio da cena, sem o globo à vista). */
  function sparks(count, spread) {
    const ctx = evCanvas();
    const host = sceneRect();
    const g = scene.globe?.getBoundingClientRect();
    const visible = g && g.bottom > host.top && g.top < host.bottom;
    const from = visible ? { x: g.left - host.left + g.width / 2, y: g.top - host.top + g.height * 0.45 } : toScreen(1200, 520);
    for (let i = 0; i < count; i += 1) amb.parts.push({ x: from.x + rnd(-14, 14) * spread, y: from.y + rnd(-10, 10), vx: rnd(-14, 14) * spread, vy: -rnd(40, 90) * (i ? 0.8 : 1.2), r: i ? rnd(0.8, 1.8) : 2.6, d: i ? rnd(0, 0.4) : 0, ph: rnd(0, 6) });
    return (p, t, dt) => {
      ctx.clearRect(0, 0, amb.canvas.width, amb.canvas.height);
      for (const q of amb.parts) {
        if (p < q.d) continue;
        q.x += (q.vx + Math.sin(t * 3 + q.ph) * 10) * dt; q.y += q.vy * dt;
        dot(ctx, q, 0.9 * ease((p - q.d) / (1 - q.d)));
      }
    };
  }
  function startEvent(kind) {
    if (!scene.on || amb.active || !Object.hasOwn(EVENTS, kind) || !Object.hasOwn(Page.AMBIENT, kind)) return false;
    amb.active = { kind, t: 0, duration: Page.AMBIENT[kind].duration, update: EVENTS[kind]() };
    amb.last = kind;
    return true;
  }
  function endEvent() {
    if (!amb.active) return;
    amb.active = null;
    sceneHost.querySelectorAll('.cx-ev').forEach((el) => el.remove());
    if (amb.canvas) { amb.ctx?.clearRect(0, 0, amb.canvas.width, amb.canvas.height); amb.canvas.hidden = true; }
    amb.parts = [];
  }
  function ambientStep(t, dt) {
    if (amb.active) {
      amb.active.t += dt;
      const p = amb.active.t / amb.active.duration;
      if (p >= 1) { endEvent(); amb.next = null; return; }
      amb.active.update(p, t, dt);
      return;
    }
    if (amb.pendingDiscovery) { amb.pendingDiscovery = false; startEvent('descoberta'); return; }
    if (amb.next === null) { const plan = Page.ambientNext({ last: amb.last }); amb.next = t + plan.delay; amb.planned = plan.kind; return; }
    if (t >= amb.next) startEvent(amb.planned);
  }
  /** Uma investigação acabou de concluir (desde a última leitura): o próximo evento é a "descoberta". */
  function noteConclusions() {
    const now = new Set(items.filter((item) => item.status === 'concluida').map((item) => item.inv));
    if (amb.concluded && [...now].some((inv) => !amb.concluded.has(inv))) amb.pendingDiscovery = true;
    amb.concluded = now;
  }
  // Para a prévia e as conferências: dispara um evento agora (só com os efeitos andando).
  Nexo.cortexAmbiente = (kind) => (fx.on ? startEvent(kind) : false);

  /** Parado (Leve, menos movimento, fora da página): imagem no lugar, sem deslocamento. */
  function sceneSettle() {
    endEvent();
    if (!scene.on) return;
    sceneHost.classList.remove('moving');
    for (const layer of scene.layers) layer.el.style.transform = '';
    dream?.still();
    if (scene.glow) { scene.glow.style.opacity = ''; scene.glow.style.transform = ''; }
    if (scene.core) scene.core.style.opacity = '';
  }
  /** Clarão do globo quando uma causa vira "apoiada" (junto com o clarão da criatura). */
  function sceneFlash() { scene.flash = 1; wake(); }

  /* ---------- Efeitos (relógio único) ---------- */
  const fx = { on: false, t: 0, canvas: $id('cx-fx'), ctx: null, w: 0, h: 0, dpr: 1, parts: [], shots: [], nextSpark: 3 };
  const canRun = () => Nexo.state.view === 'cortex' && !document.hidden && !Nexo.isIdle?.() && !still() && Boolean(Nexo.clock);
  const rnd = (a, b) => a + Math.random() * (b - a);
  function sizeCanvas() {
    const box = fx.canvas.getBoundingClientRect();
    fx.dpr = Math.min(1.5, devicePixelRatio || 1);
    fx.w = box.width; fx.h = box.height;
    fx.canvas.width = Math.round(box.width * fx.dpr); fx.canvas.height = Math.round(box.height * fx.dpr);
    fx.ctx = fx.canvas.getContext('2d');
  }
  /** Vagalumes, cinzas e plumas: no máximo 29 partículas, só no salão do topo. */
  function seedParticles() {
    fx.parts = [];
    for (let i = 0; i < 22; i += 1) fx.parts.push({ kind: 'fly', x: rnd(0, fx.w), y: rnd(0, fx.h), vx: rnd(-6, 6), vy: rnd(-12, -4), s: rnd(10, 22), ph: rnd(0, 6.3), sp: rnd(0.6, 1.6) });
    for (let i = 0; i < 4; i += 1) fx.parts.push({ kind: 'ash', x: rnd(0, fx.w), y: rnd(-fx.h, fx.h), vx: rnd(-4, 4), vy: rnd(8, 16), s: rnd(8, 14), ph: rnd(0, 6.3), sp: rnd(0.4, 1) });
    for (let i = 0; i < 3; i += 1) fx.parts.push({ kind: 'down', x: rnd(0, fx.w), y: rnd(-fx.h, fx.h), vx: rnd(-3, 3), vy: rnd(6, 11), s: rnd(14, 20), ph: rnd(0, 6.3), sp: rnd(0.3, 0.7), v: i % 3 });
  }
  let glow = null;
  function glowSprite() {
    if (glow) return glow;
    glow = document.createElement('canvas');
    glow.width = glow.height = 32;
    const g = glow.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,246,214,1)'); grad.addColorStop(0.25, 'rgba(240,212,142,0.7)'); grad.addColorStop(1, 'rgba(240,212,142,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    return glow;
  }
  function drawParticles(dt) {
    const { ctx } = fx;
    if (!ctx) return;
    ctx.setTransform(fx.dpr, 0, 0, fx.dpr, 0, 0);
    ctx.clearRect(0, 0, fx.w, fx.h);
    const fly = art.get('vagalume') || glowSprite();
    const ash = art.get('cinza');
    const down = art.get('pluma');
    for (const p of fx.parts) {
      p.ph += dt * p.sp;
      p.x += (p.vx + Math.sin(p.ph) * (p.kind === 'fly' ? 8 : 14)) * dt;
      p.y += p.vy * dt;
      if (p.kind === 'fly' && p.y < -20) { p.y = fx.h + 20; p.x = rnd(0, fx.w); }
      if (p.kind !== 'fly' && p.y > fx.h + 20) { p.y = -20; p.x = rnd(0, fx.w); }
      if (p.x < -30) p.x = fx.w + 30; else if (p.x > fx.w + 30) p.x = -30;
      if (p.kind === 'fly') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(p.ph * 2.3));
        ctx.drawImage(fly, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      } else if (p.kind === 'ash') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.5;
        if (ash) ctx.drawImage(ash, p.x, p.y, p.s, p.s * 0.65); else { ctx.fillStyle = 'rgba(120,110,120,0.6)'; ctx.fillRect(p.x, p.y, p.s * 0.4, p.s * 0.25); }
      } else if (down) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.ph) * 0.6);
        ctx.drawImage(down, p.v * 38, 0, 38, 38, -p.s / 2, -p.s / 2, p.s, p.s);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  /** Um efeito de uma vez só (faísca, clarão, anel, brilho). Sem arte, o CSS desenha um brilho simples. */
  function burst(host, kinds) {
    if (!host || still()) return;
    for (const [cls, role] of kinds) {
      const el = document.createElement('i');
      el.className = `cx-burst ${cls}`;
      el.setAttribute('aria-hidden', 'true');
      host.append(el);
      fx.shots.push({ el, role, t: 0, cls });
    }
    wake();
  }
  function sparkle() {
    const nums = [...panel.querySelectorAll('.cx-stat b')];
    if (!nums.length || !art.has('brilho')) return;
    const host = nums[Math.floor(Math.random() * nums.length)];
    const el = document.createElement('i');
    el.className = 'cx-spark';
    el.style.left = `${rnd(0, Math.max(10, host.offsetWidth - 20)).toFixed(0)}px`;
    el.style.top = `${rnd(-8, 12).toFixed(0)}px`;
    host.append(el);
    fx.shots.push({ el, role: 'brilho', t: 0, cls: 'spark-num' });
  }
  function stepShots(dt) {
    fx.shots = fx.shots.filter((shot) => {
      shot.t += dt;
      const [frames, fps] = FRAMES[shot.role] || [1, 12];
      const duration = shot.cls === 'ring' ? 0.9 : Math.max(0.5, frames / fps);
      const k = shot.t / duration;
      if (k >= 1) { shot.el.remove(); return false; }
      if (art.has(shot.role) && frames > 1) shot.el.style.backgroundPositionX = `${((Math.min(frames - 1, Math.floor(k * frames)) / (frames - 1)) * 100).toFixed(2)}%`;
      if (shot.cls === 'ring') { shot.el.style.transform = `scale(${(0.4 + k * 1.1).toFixed(3)})`; shot.el.style.opacity = String((1 - k).toFixed(3)); }
      else if (!art.has(shot.role)) { shot.el.style.opacity = String((1 - k).toFixed(3)); shot.el.style.transform = `scale(${(0.6 + k * 0.8).toFixed(3)})`; }
      return true;
    });
  }
  function step(now, elapsed) {
    if (!canRun()) { fx.on = false; settle(); return false; }
    const dt = Math.min(elapsed, 250) / 1000;
    fx.t += dt;
    const t = fx.t;
    const [near, far] = panel.querySelectorAll('.cx-dust');
    if (near) near.style.transform = `translate3d(${(-(t * 7) % 512).toFixed(1)}px, ${(-(t * 4) % 512).toFixed(1)}px, 0)`;
    if (far) far.style.transform = `translate3d(${((t * 4) % 384).toFixed(1)}px, ${(-(t * 2) % 384).toFixed(1)}px, 0)`;
    const mist = panel.querySelector('.cx-mist');
    if (mist) mist.style.transform = `translate3d(${((t * 10) % 512).toFixed(1)}px, 0, 0)`;
    const rhythmEl = panel.querySelector('.cx-rhythm');
    const deep = rhythmEl?.classList.contains('deep');
    const spool = panel.querySelector('.cx-spool > svg, .cx-spool > img');
    if (spool) spool.style.transform = deep ? `rotate(${((t * 45) % 360).toFixed(1)}deg)` : `rotate(${(Math.sin(t * 0.8) * 4).toFixed(2)}deg)`;
    const runner = panel.querySelector('.cx-runner');
    if (runner && deep && art.has('ritmo-profundo')) runner.style.backgroundPositionX = `${((Math.floor(t * 12) % 8) / 7 * 100).toFixed(2)}%`;
    const mandala = panel.querySelector('.cx-thought.thinking .cx-mandala');
    if (mandala) mandala.style.transform = `rotate(${((t * 9) % 360).toFixed(1)}deg)`;
    if (t > fx.nextSpark) { fx.nextSpark = t + rnd(2.5, 5); sparkle(); }
    sceneStep(t, dt);
    drawParticles(dt);
    stepShots(dt);
    return true;
  }
  /** Parado (Leve, menos movimento, janela oculta): tudo fica no lugar, sem resto de efeito pela metade. */
  function settle() {
    sceneSettle();
    for (const shot of fx.shots) shot.el.remove();
    fx.shots = [];
    fx.ctx?.clearRect(0, 0, fx.canvas.width, fx.canvas.height);
  }
  function wake() {
    if (fx.on || !canRun()) return;
    fx.on = true;
    sizeCanvas();
    if (!fx.parts.length) seedParticles();
    Nexo.clock.add(step);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (fx.on) { sizeCanvas(); seedParticles(); } }).observe($id('cx-hall'));

  Nexo.on('view', (view) => {
    if (view === 'cortex') { ensureScene().then(placeGlobe); refresh().then(() => setTimeout(wake, 80)); }
  });
  Nexo.on('idle', (idle) => { if (!idle) wake(); });
  Nexo.on('effects', () => { if (still()) settle(); wake(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  reduce.addEventListener?.('change', () => { if (still()) settle(); wake(); });
  const HEALTH_TITLE = { 'otimizar-unidade': 'Otimizar a unidade', sfc: 'Verificar arquivos do sistema (SFC)' };
  const MODE_NAME = { pedir: 'Pedir antes de testar', sozinho: 'Testar sozinho com o PC parado' };
  /*
   * O Cortex fez uma manutenção sozinho: Diário de alterações (sem volta: é a ferramenta do sistema) e Atividade, com o
   * modo real. Também a cortada no meio (a unidade pode ter mudado em parte). O id da última posta no Diário fica no
   * armazenamento local: o que aconteceu com a janela fechada entra quando o app abre (catchUpHealthJournal).
   */
  const HEALTH_JOURNAL_KEY = 'nexo-saude-diario-ate';
  const journaledUpTo = () => { try { return Number(localStorage.getItem(HEALTH_JOURNAL_KEY)) || 0; } catch { return 0; } };
  function noteCortexHealth(h) {
    if (Number(h.id) > 0 && Number(h.id) <= journaledUpTo()) return; // já está no Diário
    const title = `${HEALTH_TITLE[h.skill] || 'Manutenção'}${h.skill === 'otimizar-unidade' && h.target ? ` ${String(h.target)}${/^[A-Z]$/.test(String(h.target)) ? ':' : ''}` : ''}`;
    const detail = h.status === 'cancelamento-pedido' ? 'cortada no meio pelo Cortex (você voltou, bateria ou PC ocupado); o Windows pode ter levado alguns minutos para encerrar'
      : h.cortada ? 'cortada no meio pelo Cortex (você voltou, bateria ou PC ocupado)' : `${h.ok ? 'concluída' : 'não concluída'} pelo Cortex com o PC parado${h.resumo ? ` · ${String(h.resumo).slice(0, 160)}` : ''}`;
    recordActivity(title, detail);
    Nexo.journal?.record?.({ actionId: h.skill === 'sfc' ? 'sfc-scan' : 'drive-optimize', title, risk: 'baixo', reversible: false, authorization: `o Cortex, no modo "${MODE_NAME[h.permission || h.modo] || 'Testar sozinho com o PC parado'}"`, detail });
    Nexo.emit?.('journal');
    if (Number(h.id) > 0) { try { localStorage.setItem(HEALTH_JOURNAL_KEY, String(Math.max(journaledUpTo(), Number(h.id)))); } catch { /* só nesta sessão */ } }
  }
  /** Ao abrir: as manutenções do Cortex que ainda não estão no Diário (a janela estava fechada quando aconteceram). */
  async function catchUpHealthJournal() {
    if (!has('cortexHealth')) return;
    let view = null;
    try { view = await bridge.cortexHealth(); } catch { view = null; }
    const mark = journaledUpTo();
    const items = (view?.items || []).filter((h) => h.origem === 'cortex' && Number(h.id) > mark).sort((a, b) => a.id - b.id);
    if (!mark && !items.length) return;
    for (const h of items) noteCortexHealth({ ...h, permission: h.permission || view?.permission });
  }
  catchUpHealthJournal();
  if (has('onCortexUpdate')) bridge.onCortexUpdate((payload) => {
    if (payload?.settings) { settings = payload.settings; renderDot(); }
    if (payload?.lab) noteCortexLab(payload.lab);
    // Saúde: o que o Cortex fez sozinho (otimizar unidade, SFC) vai para o Diário de alterações e para a Atividade.
    if (payload?.saude && payload.saude.origem === 'cortex') noteCortexHealth(payload.saude);
    if (payload?.saude) Nexo.emit?.('cortex-saude', payload.saude);
    // A verificação do Cortex foi pausada no meio (bateria, calor, PC ocupado ou você voltou): fica na Atividade.
    if (payload?.pausa?.instrumento === 'analise') recordActivity('Verificação completa', String(payload.pausa.text || 'pausada pelo Cortex').slice(0, 200));
    // A análise profunda (do Cortex ou da pessoa) entrou na memória: a parte de análise relê o relatório.
    if (payload?.analise) {
      Nexo.emit?.('cortex-analise', payload.analise);
      if (payload.analise.origem === 'cortex') recordActivity('Verificação completa', `feita pelo Cortex com o PC parado · ${Number(payload.analise.achados) || 0} achados guardados na memória`);
    }
    if (Nexo.state.view === 'cortex' || payload?.inv || payload?.instrumento || payload?.propostas || payload?.descobertas) soon();
  });
  Nexo.commands?.push({ label: 'Ir para o Cortex', hint: 'Página', run: () => Nexo.go('cortex') });
  // Portão de interrupção: o que a pessoa está fazendo muda o "vale a pena avisar?" mesmo sem nada novo no Cortex.
  bridge?.onWatchGame?.((event) => {
    if (event?.type === 'start') gameOn = true;
    if (event?.type === 'end') { gameOn = false; gameEnd = Date.now(); }
    renderDot();
  });
  if (has('currentWatchedGame')) bridge.currentWatchedGame().then((g) => { gameOn = Boolean(g); renderDot(); }).catch(() => {});
  window.addEventListener('focus', renderDot);
  window.addEventListener('blur', renderDot);
  setInterval(() => { if (document.visibilityState === 'visible') renderDot(); }, 30000);

  /* ---------- Primeira escolha: em toda abertura, até a pessoa escolher ---------- */
  // Espera sem limite: o app pode abrir escondido na bandeja (iniciar com o sistema) e a janela de perfil pode
  // demorar. Tenta de novo quando a janela fica visível e quando o #modal-root esvazia; confere a escolha logo antes.
  let firstShowing = false;
  let firstDone = false; // já apareceu nesta abertura (escolhendo ou fechando): só volta na próxima
  let firstChecking = false;
  const modalRoot = document.getElementById('modal-root');
  const modalOpen = () => Boolean(modalRoot?.childElementCount);
  async function firstRun() {
    if (firstShowing || firstDone || firstChecking || document.hidden || modalOpen() || !has('cortexSettings') || !has('cortexSetSettings')) return;
    firstChecking = true; // a verificação inteira (duas leituras e a arte) conta: duas chamadas nunca abrem duas janelas
    try {
      const read = async () => { try { return await bridge.cortexSettings(); } catch { return null; } };
      const ok = (settings) => Page.canShowFirst({ hidden: document.hidden, modalOpen: modalOpen(), settings, showing: firstShowing || firstDone });
      if (!ok(await read())) return;
      await ensureArt();
      // Durante a espera pela arte outra janela pode ter aberto, ou a escolha pode ter sido feita em outro lugar: relê.
      let fresh = null;
      try { fresh = await bridge.cortexSettings(); } catch { fresh = null; }
      if (!Page.canShowFirst({ hidden: document.hidden, modalOpen: modalOpen(), settings: fresh, showing: firstShowing || firstDone })) return;
      showFirst(Page.firstRun(fresh), fresh);
    } finally { firstChecking = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(firstRun, 1200); });
  if (modalRoot) new MutationObserver(() => { if (!modalOpen()) setTimeout(firstRun, 900); }).observe(modalRoot, { childList: true });
  function showFirst(plan, current) {
    const root = document.getElementById('modal-root') || document.body;
    const back = document.createElement('div');
    back.className = ['cx-first', ...artClasses()].join(' ');
    const on = plan.recommendedOn;
    const why = 'A conversa com a IA na nuvem já está disponível quando conectada e é opcional: ela não é necessária para o Cortex executar estes testes locais.';
    const reco = '<span class="cx-reco">Recomendado</span>';
    back.innerHTML = `<div class="cx-first-card" role="dialog" aria-modal="true" aria-labelledby="cx-first-t" aria-describedby="cx-first-d">${corners()}
      <button type="button" class="cx-first-close" data-first="close" aria-label="Fechar sem escolher">×</button>
      <div class="cx-first-spool" aria-hidden="true">${spoolArt()}</div>
      <p class="cx-first-pre">O cérebro do Nexo</p>
      <h2 id="cx-first-t">Deixar o Nexo testar ajustes sozinho?</h2>
      <i class="cx-first-orn" aria-hidden="true"></i>
      <div id="cx-first-d"><p class="cx-first-lead">O Cortex investiga por que o PC fica lento. Às vezes, para provar uma causa, ele precisa testar um ajuste e medir a diferença.</p>
      <ul><li>Só ajustes de risco baixo.</li><li>Os testes automáticos só começam com o PC parado e sem jogo; se você voltar, o Cortex interrompe.</li><li>Ao terminar, o ajuste volta ao original; se a restauração falhar, o Nexo avisa.</li><li>Sem limite diário de testes. Verificações profundas e manutenções seguem os próprios intervalos.</li></ul>
      <p class="cx-first-why">${why}</p></div>
      <div class="cx-first-actions"><span class="cx-choice">${on ? '' : reco}<button type="button" class="cx-btn${on ? ' ghost' : ''}" data-first="off">Deixar desligado</button></span><span class="cx-choice">${on ? reco : ''}<button type="button" class="cx-btn${on ? '' : ' ghost'}" data-first="on">Deixar ligado</button></span></div>
      <p class="cx-first-foot">Dá para mudar a qualquer hora na página do Cortex.</p></div>`;
    const previous = document.activeElement;
    firstShowing = true;
    const close = () => {
      firstShowing = false; firstDone = true;
      document.removeEventListener('keydown', onKey, true);
      back.classList.add('out');
      setTimeout(() => back.remove(), 220);
      previous?.focus?.();
    };
    const onKey = (event) => {
      if (!back.isConnected) { firstShowing = false; document.removeEventListener('keydown', onKey, true); return; } // outra janela tomou o lugar
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key === 'Tab') {
        const focusable = [...back.querySelectorAll('button')];
        const index = focusable.indexOf(document.activeElement);
        event.preventDefault();
        focusable[(index + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
      }
    };
    back.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-first]')?.dataset.first;
      if (!action) return;
      if (action === 'close') { close(); return; } // fechar sem escolher: mantém o padrão, não grava, pergunta na próxima abertura
      const permission = action === 'on' ? 'sozinho' : 'observar';
      back.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      try {
        const result = await bridge.cortexSetSettings({ permission });
        if (result?.ok) { settings = result.settings || settings; showToast(action === 'on' ? 'Pronto: o Cortex pode testar ajustes de risco baixo com o PC parado.' : 'Pronto: o Cortex só observa. Dá para mudar na página dele.'); }
        else showToast(result?.reason || 'Não consegui guardar a escolha agora. Ela aparece de novo na próxima abertura.');
      } catch (error) { showToast(error.message || 'Não consegui guardar a escolha agora.'); }
      close();
      if (Nexo.state.view === 'cortex') refresh();
    });
    document.addEventListener('keydown', onKey, true);
    root.append(back);
    back.querySelector(`[data-first="${on ? 'on' : 'off'}"]`)?.focus();
  }
  setTimeout(() => firstRun(), 3200);
  setTimeout(() => { if (Nexo.state.view !== 'cortex') refresh(); }, 2600); // o ponto na barra
})();
