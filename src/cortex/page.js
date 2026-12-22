/*
 * Cortex — regras da página (src/view-cortex.js): em que grupo cada investigação entra, o estado e a confiança de cada
 * hipótese, a criatura de cada causa no diário de causas, os instrumentos que faltaram, quando a frase de consentimento
 * é pedida, se a janela da primeira escolha aparece e o que um teste do Cortex no laboratório deixa no Diário de
 * alterações (labEntry).
 *
 * Puro: sem tela, sem disco. Lê o que cortexList/cortexGet devolvem (src/cortex/cortex.cjs list/get).
 * A frase segue a mesma regra do setSettings do processo principal: só "pedir" com teto acima de baixo, e só se o teto
 * escolhido ainda não tinha sido liberado; "sozinho" é sempre teto baixo e não pede frase.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCortexPage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { t, tp, fmtNumber, fmtBytes, fmtDate } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const P = 'cortex.pagina';
  const RISKS = ['baixo', 'moderado', 'alto'];
  const DAY = 86400000;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const rank = (r) => RISKS.indexOf(r);

  /** Grupo da lista: abertas | aguardando | concluidas | nao-resolvidas. */
  function group(item) {
    const s = item && item.status;
    if (s === 'aguardando') return 'aguardando';
    if (s === 'concluida') return item.verdict && item.verdict.status === 'nao-resolvido' ? 'nao-resolvidas' : 'concluidas';
    return 'abertas';
  }

  const verdictOf = (detail) => (detail && detail.conclusao && detail.conclusao.verdict) || null;

  /** Confiança atual de uma hipótese (0 a 1): a da última crença, senão a inicial do forjador. */
  function belief(h, detail) {
    const b = detail && detail.crenca && finite(detail.crenca[h.key]) ? detail.crenca[h.key] : h.prior;
    return finite(b) ? Math.max(0, Math.min(1, b)) : 0;
  }

  /** apoiada | correlacionada | derrubada | suspeita. Só o veredito afirma (o motor só derruba com teste que contradiz). */
  function hypothesisState(h, detail) {
    const v = verdictOf(detail);
    if (v && v.winner === h.key && (v.status === 'apoiada' || v.status === 'correlacionada')) return v.status;
    if (v && Array.isArray(v.refuted) && v.refuted.includes(h.key)) return 'derrubada';
    return 'suspeita';
  }

  const CREATURES = new Set(['temp_cpu', 'gpu', 'disk', 'mem', 'programa_pesado', 'cpu', 'ajuste', 'rotina', 'desconhecida']);
  const ALIAS = { temp: 'temp_cpu', page_faults: 'mem', clock_queda: 'cpu', travadas: 'cpu', quadros_ruins: 'gpu' };
  /** Criatura do diário de causas para um id de sinal. */
  function creatureOf(cause) {
    const id = String(cause || '');
    if (id.startsWith('ajuste:') || id.startsWith('bench:')) return 'ajuste';
    if (CREATURES.has(id)) return id;
    return ALIAS[id] || 'desconhecida';
  }

  const STATE_ORDER = { apoiada: 0, correlacionada: 1, suspeita: 2, derrubada: 3 };
  /** Uma entrada por causa: o melhor estado já alcançado e em quantas investigações ela apareceu. */
  function bestiary(details) {
    const byCause = new Map();
    for (const d of details || []) {
      if (!d || !Array.isArray(d.hipoteses)) continue;
      const seen = new Set();
      for (const h of d.hipoteses) {
        if (!h || !h.cause || seen.has(h.cause)) continue;
        seen.add(h.cause);
        const state = hypothesisState(h, d);
        const cur = byCause.get(h.cause) || { cause: h.cause, creature: creatureOf(h.cause), source: h.source || null, state, count: 0 };
        cur.count += 1;
        // Apoiada vence tudo; derrubada só fica se nunca passou de derrubada.
        if (STATE_ORDER[state] < STATE_ORDER[cur.state]) cur.state = state;
        byCause.set(h.cause, cur);
      }
    }
    return [...byCause.values()].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.count - a.count || a.cause.localeCompare(b.cause));
  }

  /** As necessidades guardadas (registros 'necessidade'), uma por pergunta igual. */
  function instruments(details) {
    const out = [];
    const keys = new Set();
    for (const d of details || []) {
      const n = d && d.necessidade;
      if (!n) continue;
      const key = `${n.goal}|${(n.between || []).join(',')}|${(n.missing || []).join(',')}`;
      if (keys.has(key)) continue;
      keys.add(key);
      out.push({ inv: d.inv, symptom: d.symptom, goal: n.goal, between: n.between || [], reason: n.reason || '', missing: n.missing || [], outside: !!n.outside });
    }
    return out;
  }

  /** A frase ENTENDO O RISCO é pedida? (current = cortexSettings(); next = { permission, maxRisk }) */
  function needsPhrase(current, next) {
    if (!next || next.permission !== 'pedir' || rank(next.maxRisk) <= rank('baixo')) return false;
    const c = current || {};
    const already = c.chosen && c.permission === 'pedir' && rank(c.maxRisk) >= rank(next.maxRisk);
    return !already;
  }

  /** Janela da primeira escolha: só se a pessoa ainda não escolheu (e o Cortex está ligado); o botão marcado segue o recomendado. */
  function firstRun(settings) {
    if (!settings || settings.ativo === false || settings.chosen !== false) return { show: false, recommendedOn: false };
    return { show: true, recommendedOn: settings.recommended === 'sozinho' };
  }

  /**
   * A janela da primeira escolha pode aparecer agora? Só com a janela do app visível (quem abre na bandeja vê quando
   * abrir), sem outra janela na frente, sem escolha feita e sem ela já estar aberta. Sem limite de espera.
   */
  function canShowFirst({ hidden, modalOpen, settings, showing } = {}) {
    return !hidden && !modalOpen && !showing && firstRun(settings).show;
  }

  const LAB_VERDICT = { melhorou: 'melhorou', piorou: 'piorou', 'sem-diferenca': 'semDiferenca', misto: 'misto' };
  /**
   * Teste do Cortex no laboratório (payload.lab do cortex:update: { knob, status, verdict, compositeDelta, restoreFailed,
   * comecou }) → { entry, warn }. entry vai para o Diário de alterações, como a sessão de risco do lab da pessoa (null se o
   * lab parou na pré-checagem, sem mexer em nada); warn é o aviso que fica na tela quando a volta ao original falhou.
   * Parou antes da linha de base mas a volta falhou (o plano de testes já tinha entrado): entrada e aviso valem.
   * info: { knob: { label, risk } do catálogo, permission: a permissão do Cortex na hora }.
   */
  function labEntry(lab, info = {}) {
    if (!lab || typeof lab !== 'object' || (lab.status === 'aborted' && !lab.comecou && !lab.restoreFailed)) return { entry: null, warn: null };
    const name = (info.knob && info.knob.label) || String(lab.knob || t('cortex.rotulo.ajuste'));
    const delta = finite(lab.compositeDelta) && lab.compositeDelta !== 0 ? fmtNumber(lab.compositeDelta, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'always' }) : null;
    const veredito = Object.hasOwn(LAB_VERDICT, String(lab.verdict)) ? LAB_VERDICT[lab.verdict] : null;
    let what = t(`${P}.teste.semResultado`);
    if (lab.status === 'cancelled') what = t(`${P}.teste.interrompido`);
    else if (lab.status === 'aborted') what = t(`${P}.teste.parou`);
    else if (veredito) what = delta === null ? t(`${P}.teste.${veredito}`) : t(`${P}.teste.${veredito}Com`, { delta });
    const back = t(lab.restoreFailed ? `${P}.teste.voltaFalhou` : `${P}.teste.voltou`);
    const warn = lab.restoreFailed ? t(`${P}.teste.avisoVolta`, { nome: name }) : null;
    return {
      entry: { actionId: 'lab-session', title: t(`${P}.teste.titulo`, { nome: name }), risk: (info.knob && info.knob.risk) || 'baixo', reversible: false, riskSession: true, origem: 'cortex',
        status: lab.restoreFailed ? 'failed' : 'applied',
        authorization: t(info.permission === 'sozinho' ? `${P}.teste.autorizacaoSozinho` : `${P}.teste.autorizacaoPedido`),
        detail: `${what} ${back}` },
      warn
    };
  }

  /**
   * Paralaxe do cenário: deslocamento de uma camada (px) para o ponteiro (x, y entre -1 e 1, o centro da tela = 0) e a
   * rolagem da página. A camada vai para o lado contrário do mouse, proporcional à profundidade (0 = céu parado,
   * 1 = frente, no máximo `max` px); a rolagem sobe as camadas mais perto mais depressa, até `scrollMax` × profundidade.
   * Com "menos movimento", nada se mexe.
   */
  function parallax({ depth = 0, pointer = null, scroll = 0, max = 30, scrollMax = 120, reduced = false } = {}) {
    if (reduced) return { x: 0, y: 0 };
    const d = Math.max(0, Math.min(1, Number(depth) || 0));
    const clamp = (v) => Math.max(-1, Math.min(1, Number(v) || 0));
    const px = pointer ? clamp(pointer.x) : 0;
    const py = pointer ? clamp(pointer.y) : 0;
    const lift = Math.min(Math.max(0, Number(scroll) || 0) * d * 0.15, scrollMax * d);
    const round = (v) => Math.round(v * 100) / 100 || 0; // || 0: nada de -0
    return { x: round(-px * max * d), y: round(-py * max * d * 0.6 - lift) };
  }

  /** Selo do topo: verde "Ativo" só com a leitura em mãos e o Cortex ligado; qualquer outra coisa é "Desligado". */
  function seal(stats, error) {
    const on = Boolean(stats) && stats.ativo !== false && !error;
    return on ? { label: t(`${P}.selo.ativo`), tone: 'on' } : { label: t(`${P}.selo.desligado`), tone: 'off' };
  }

  /**
   * Eventos de ambiente do cenário (duração em segundos). "descoberta" não entra no sorteio: vem quando o Cortex
   * conclui algo. Um por vez, raros (25 a 70 s entre um e outro), e nunca o mesmo duas vezes seguidas.
   */
  const AMBIENT = {
    mariposa: { duration: 6 }, lustre: { duration: 3.5 }, varredura: { duration: 4.5 }, poeira: { duration: 4 },
    folha: { duration: 7 }, fagulha: { duration: 3 }, sino: { duration: 3 }, nevoa: { duration: 8 }, descoberta: { duration: 5 }
  };
  const DRAWN = Object.keys(AMBIENT).filter((kind) => kind !== 'descoberta');
  /** O próximo evento: { kind, delay (s até ele), duration (s) }. rnd injetável (0 ≤ rnd() < 1) para o teste. */
  function ambientNext({ rnd = Math.random, last = null } = {}) {
    const pool = DRAWN.filter((kind) => kind !== last);
    const kind = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
    const delay = Math.round((25 + rnd() * 45) * 10) / 10;
    return { kind, delay, duration: AMBIENT[kind].duration };
  }

  const QUESTION = new Set(['cpu', 'mem', 'disk', 'gpu', 'temp_cpu', 'temp', 'clock_queda', 'page_faults', 'travadas', 'quadros_ruins']);
  /** A pergunta da investigação, com a data da anomalia. */
  function question(symptom, at, label) {
    const base = QUESTION.has(symptom) ? `${P}.pergunta.${symptom}` : `${P}.pergunta.outro`;
    const vars = { sinal: label || symptom };
    if (!finite(at)) return t(base, vars);
    return t(`${base}Em`, { ...vars, dia: fmtDate(at, { day: '2-digit', month: '2-digit' }), hora: fmtDate(at, { hour: '2-digit', minute: '2-digit' }) });
  }

  /** Dias de memória: o primeiro dia já conta como 1; sem memória, 0. */
  function memoryDays(since, now) {
    if (!finite(since) || !finite(now)) return 0;
    return Math.max(1, Math.ceil((now - since) / DAY));
  }

  /*
   * Vigília: a barra lateral do Cortex. Cada entrada é uma coisa que ele está fazendo ou vigiando agora, com ícone e o
   * que significa (o balão ao passar o mouse). estado: 'ativo' (acontecendo: acende e pulsa), 'espera' (esperando a
   * pessoa), 'risco' (modo extremo), 'olho' (só de olho). sala: para onde o clique leva. Só fatos que o Cortex
   * devolveu: sem dado, a entrada não aparece.
   */
  const ACTION = new Set(['medir', 'intervir', 'analise', 'proposta', 'saude']);
  function vigilia(input) {
    const i = input || {};
    const stats = i.stats || null;
    const out = [];
    if (!stats || stats.ativo === false) {
      out.push({ id: 'desligado', icon: 'lock', estado: 'olho', label: t(`${P}.vigia.desligado`), text: (stats && stats.motivo) || t(`${P}.vigia.semLeitura`), sala: 'investigacoes' });
      return out;
    }
    const state = (i.rhythm && i.rhythm.state) || stats.ritmo || 'leve';
    const reason = (i.rhythm && i.rhythm.reason) || stats.motivo || '';
    const testando = (i.rhythm && i.rhythm.testando) || stats.testando || null;
    const acao = ACTION.has(testando) ? testando : 'outra';
    if (testando) out.push({ id: 'testando', icon: 'flask', estado: 'ativo', label: t(`${P}.acao.${acao}`), text: t(`${P}.acao.${acao}Texto`), sala: testando === 'saude' ? 'saude' : 'laboratorio' });
    out.push(state === 'profundo'
      ? { id: 'ritmo', icon: 'moon', estado: 'ativo', label: t(`${P}.vigia.profundo`), text: reason ? t(`${P}.vigia.profundoMotivo`, { motivo: reason }) : t(`${P}.vigia.profundoTexto`), sala: 'investigacoes' }
      : { id: 'ritmo', icon: 'eye', estado: 'olho', label: t(`${P}.vigia.leve`), text: reason ? t(`${P}.vigia.leveMotivo`, { motivo: reason }) : t(`${P}.vigia.leveTexto`), sala: 'investigacoes' });
    const inv = stats.investigacoes || {};
    // Sem interrupções (fatia 4): os pedidos não chamam atenção; viram uma entrada só, discreta, com o que ficou guardado.
    const quiet = i.settings && i.settings.semInterrupcoes && i.settings.semInterrupcoes.on === true;
    if (quiet) {
      const kept = (inv.aguardando > 0 ? inv.aguardando : 0) + (i.toolAsk && i.toolAsk.action ? 1 : 0);
      out.push({ id: 'silencio', icon: 'quiet', estado: 'olho', label: t(`${P}.vigia.silencio`), text: kept ? tp(`${P}.vigia.guardados`, kept) : t(`${P}.vigia.silencioTexto`), sala: 'investigacoes' });
    }
    if (!quiet && inv.aguardando > 0) out.push({ id: 'aguardando', icon: 'user', estado: 'espera', label: t(`${P}.vigia.esperando`), text: tp(`${P}.vigia.esperandoTexto`, inv.aguardando), sala: 'investigacoes' });
    if (!quiet && i.toolAsk && i.toolAsk.action) out.push({ id: 'pedido', icon: 'bolt', estado: 'espera', label: t(`${P}.vigia.pedido`), text: i.toolAsk.text || t(`${P}.vigia.pedidoTexto`), sala: i.toolAsk.action.type === 'manutencao' ? 'saude' : 'analise' });
    if (inv.abertas > 0) out.push({ id: 'investigando', icon: 'search', estado: 'olho', label: t(`${P}.vigia.investigando`, { total: inv.abertas }), text: tp(`${P}.vigia.investigandoTexto`, inv.abertas), sala: 'investigacoes' });
    const e = i.settings && i.settings.extremo;
    if (e && e.on) out.push({ id: 'extremo', icon: 'fire', estado: 'risco', label: t(`${P}.vigia.extremo`), text: t(e.modo === 'sozinho' ? `${P}.vigia.extremoSozinho` : `${P}.vigia.extremoBotao`), sala: 'laboratorio' });
    if (finite(stats.testesHoje)) out.push({ id: 'testes-hoje', icon: 'timer', estado: 'olho', label: tp(`${P}.vigia.testesHoje`, stats.testesHoje), text: t(`${P}.vigia.testesHojeTexto`, { total: stats.testesHoje }), sala: 'laboratorio' });
    if (stats.memoria && finite(stats.memoria.bytes)) {
      const days = memoryDays(stats.desde, i.now || Date.now());
      out.push({ id: 'memoria', icon: 'book', estado: 'olho', label: t(`${P}.vigia.memoria`), text: days ? tp(`${P}.vigia.memoriaTexto`, days, { tamanho: fmtBytes(stats.memoria.bytes) }) : t(`${P}.vigia.memoriaComecando`, { tamanho: fmtBytes(stats.memoria.bytes) }), sala: 'investigacoes' });
    }
    return out;
  }

  /** A linha "agora" no alto de cada câmara: o que o Cortex faz ali neste momento, dito por ele. */
  function agora(sala, input) {
    const i = input || {};
    const stats = i.stats || {};
    const inv = stats.investigacoes || {};
    const testando = (i.rhythm && i.rhythm.testando) || stats.testando || null;
    const e = (i.settings && i.settings.extremo) || { on: false };
    if (stats.ativo === false) return t(`${P}.agora.desligado`);
    if (sala === 'investigacoes') {
      if (inv.aguardando > 0) return tp(`${P}.agora.pedidos`, inv.aguardando);
      if (testando === 'medir' || testando === 'intervir') return t(`${P}.agora.testando`);
      if (inv.abertas > 0) return tp(`${P}.agora.abertas`, inv.abertas);
      return t(`${P}.agora.nadaAberto`);
    }
    if (sala === 'analise') {
      if (testando === 'analise') return t(`${P}.agora.verificando`);
      if (i.toolAsk && i.toolAsk.action && i.toolAsk.action.type === 'analise') return t(`${P}.agora.queroVerificar`);
      const items = (i.proposals && Array.isArray(i.proposals.items)) ? i.proposals.items : [];
      const proved = items.filter((p) => p.status === 'provada').length;
      if (items.length) return proved ? tp(`${P}.agora.propostasProvadas`, items.length, { provadas: proved }) : tp(`${P}.agora.propostas`, items.length);
      return t(`${P}.agora.analiso`);
    }
    if (sala === 'conversa') {
      const c = i.conversa || {};
      if (c.busy) return c.model ? t(`${P}.agora.pensandoCom`, { modelo: c.model }) : t(`${P}.agora.pensando`);
      if (c.connected === false) return t(`${P}.agora.semIa`);
      return t(`${P}.agora.pergunte`);
    }
    if (sala === 'sessoes') return i.recording ? t(`${P}.agora.gravando`) : t(`${P}.agora.sessoes`);
    if (sala === 'laboratorio') {
      if (testando === 'intervir' || testando === 'proposta') return t(`${P}.agora.testandoAjuste`);
      const risky = i.riskyAsks || 0;
      if (e.on && e.modo === 'botao' && risky) return tp(`${P}.agora.arriscados`, risky);
      if (e.on && e.modo === 'sozinho') return t(`${P}.agora.extremoSozinho`);
      if (e.on) return t(`${P}.agora.extremoBotao`);
      return t(`${P}.agora.riscoBaixo`);
    }
    if (sala === 'saude') {
      const due = i.health && Array.isArray(i.health.next) ? i.health.next.filter((n) => n.due) : [];
      if (testando === 'saude') return t(`${P}.agora.cuidando`);
      if (due.length) return tp(`${P}.agora.cuidados`, due.length);
      return t(`${P}.agora.nadaNaFila`);
    }
    return '';
  }

  return { group, hypothesisState, belief, creatureOf, bestiary, instruments, needsPhrase, firstRun, canShowFirst, labEntry, parallax, seal, AMBIENT, ambientNext, question, memoryDays, vigilia, agora };
});
