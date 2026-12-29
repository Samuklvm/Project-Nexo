/*
 * Cortex — o orquestrador (createCortex): lê as dependências, a configuração e o estado de cada abertura, instala os
 * ciclos (src/cortex/ciclos/*.cjs) num estado comum e devolve a interface que o processo principal usa.
 * A documentação completa do Cortex está no topo de src/cortex/cortex.cjs.
 */
'use strict';

const Lab = require('../lab.js');
const { t: txt } = require('../i18n.js');
const Relations = require('./relations.js');
const Rhythm = require('./rhythm.js');
const {
  BACKUP_LATE_MS, CURIOUS, EXTREMO_MODOS, EXTREMO_OFF, GAME_LOAD, LOG_QUIET_MS, MIN, PERMISSIONS,
  PLATFORM_BENCHES, RHYTHM_MS, TICK_MS, diarioKnobs, disabled, finite, labMapEvents, labOutcome, machineOf,
  riskRank, sessaoDoJogo, symptomOfEpisode, symptomsOfSession
} = require('./ciclos/comum.cjs');
const { instalarInvestigacao } = require('./ciclos/investigacao.cjs');
const { instalarMedicao } = require('./ciclos/medicao.cjs');
const { instalarFerramentas } = require('./ciclos/ferramentas.cjs');
const { instalarObservacao } = require('./ciclos/observacao.cjs');
const { instalarLacos } = require('./ciclos/lacos.cjs');
const { instalarPropostas } = require('./ciclos/propostas.cjs');
const { instalarDescoberta } = require('./ciclos/descoberta.cjs');
const { instalarLaboratorio } = require('./ciclos/laboratorio.cjs');
const { instalarSaude } = require('./ciclos/saude.cjs');
const { instalarFluidez } = require('./ciclos/fluidez.cjs');
const { instalarSessoes } = require('./ciclos/sessoes.cjs');
const { instalarTique } = require('./ciclos/tique.cjs');
const { instalarProcedencia } = require('./ciclos/procedencia.cjs');
const { instalarRepouso } = require('./ciclos/repouso.cjs');
const { instalarForense } = require('./ciclos/forense.cjs');
const { instalarLinhaDoTempo } = require('./ciclos/linha-do-tempo.cjs');
const { instalarPensamento } = require('./ciclos/pensamento.cjs');
const { instalarSintese } = require('./ciclos/sintese.cjs');
const { instalarEnxame } = require('./ciclos/enxame.cjs');
const { instalarCausal } = require('./ciclos/causal.cjs');
const { instalarCientista } = require('./ciclos/cientista.cjs');
const { instalarJornal } = require('./ciclos/jornal.cjs');
const { instalarReplay } = require('./ciclos/replay.cjs');
const { instalarAjustes } = require('./ciclos/ajustes.cjs');
const { instalarCoordenador } = require('./ciclos/coordenador-ia.cjs');
const { instalarMetodos } = require('./ciclos/metodos.cjs');
const { criarMente } = require('./ciclos/mente.cjs');

function createCortex(origem = {}) {
  const cerebro = {}; // estado e funções que os ciclos (src/cortex/ciclos/*.cjs) dividem
  const now = typeof origem.now === 'function' ? origem.now : Date.now;
  // A Caixa de Vidro (0.11.18): conta o que o Cortex faz; sem quem olhe (viver), tudo passa direto.
  const mente = criarMente({ viver: origem.viver, now, rotulo: origem.rotulo });
  const deps = mente.acompanharTudo(origem);
  const sink = typeof deps.log === 'function' ? deps.log : () => {};
  const lastLog = new Map();
  function log(etapa, error, level = 'erro') {
    const message = String((error && error.message) || error || 'falha sem detalhe').slice(0, 400);
    const key = `${etapa}|${message}`;
    const t = now();
    if (lastLog.has(key) && t - lastLog.get(key) < LOG_QUIET_MS) return;
    lastLog.set(key, t);
    if (lastLog.size > 200) lastLog.clear();
    try { sink({ source: 'cortex', level, message, context: { etapa } }); } catch (_) { /* registro indisponível */ }
  }

  const opened = deps.memory;
  const aberta = opened && opened.ok === true && opened.memory ? opened.memory : opened && opened.ok === undefined && typeof opened.record === 'function' ? opened : null;
  const memory = aberta && mente.espiar(aberta);
  if (!memory) {
    log('abrir', (opened && opened.error) || 'memória ausente');
    return disabled(opened);
  }

  const rhythm = deps.rhythm || Rhythm.createRhythm();
  // Sem a dependência: o mais conservador (ocupado não, pessoa presente, jogo "não sei", sem lab nem benchmark).
  const rawBusy = typeof deps.busy === 'function' ? deps.busy : () => false;
  const busy = rawBusy;
  const idleSec = typeof deps.idleSec === 'function' ? deps.idleSec : () => Number.NaN;
  const gameInForeground = typeof deps.gameInForeground === 'function' ? deps.gameInForeground : async () => null;
  // Jogo na frente: true, false ou null ("não dá para saber"); qualquer outra resposta conta como null.
  const asGame = (g) => (g === true || g === false ? g : null);
  const bench = typeof deps.bench === 'function' ? deps.bench : async () => { throw new Error('sem benchmark'); };
  const labRun = typeof deps.labRun === 'function' ? deps.labRun : async () => { throw new Error('sem laboratório'); };
  // O que existe neste sistema: ajustes (Lab.spaceFor) e testes. Ajuste do Windows no Linux nem vira hipótese.
  const platform = typeof deps.platform === 'string' && deps.platform ? deps.platform : process.platform;
  // Com o laboratório profundo (Windows), os ajustes do registro do Raio-X também são braços do Cortex.
  const knobsHere = Lab.spaceFor(platform, { deep: true }).map((k) => k.id);
  // `aperto` só existe na rodada do Linux que a pessoa começa: aqui viraria uma referência que nunca chega.
  const benchesHere = (PLATFORM_BENCHES[platform] || Lab.BENCHES).filter((bench) => bench !== 'aperto');
  const onBattery = () => !!(typeof deps.onBattery === 'function' && safe('bateria', deps.onBattery, false));
  const isGame = (name) => typeof name === 'string' && !!name && typeof deps.isGame === 'function' && !!safe('jogo', () => deps.isGame(name), false);
  const opening = `${now()}-${Math.random().toString(36).slice(2, 10)}`; // esta abertura do app (referências de frames)
  const emit = (payload) => { try { if (typeof deps.emit === 'function') deps.emit('cortex:update', payload); } catch (e) { log('avisar', e); } };
  const call = async (etapa, fn, fallback) => { try { return await fn(); } catch (e) { log(etapa, e); return fallback; } };
  const safe = (etapa, fn, fallback) => { try { return fn(); } catch (e) { log(etapa, e); return fallback; } };

  // ---------- configuração e contagem diária ----------

  /** A escolha guardada da pessoa (null = ainda não escolheu). */
  function readStored() {
    let c = null;
    try { c = JSON.parse(memory.getMeta('cortex.config') || 'null'); } catch (_) { c = null; }
    if (!c || !PERMISSIONS.includes(c.permission) || c.chosen === false) return null;
    return { permission: c.permission, extremo: readExtremo(c), chosen: true, emUso: c.emUso === true, ...(c.extremoEscolhido === true ? { extremoEscolhido: true } : {}) };
  }
  /*
   * Modo extremo guardado. A escolha antiga "pedir com teto acima de baixo" (antes da fase 1.5) já era "o Cortex pode
   * pedir ajustes arriscados com você na frente": vira o modo extremo "só quando eu apertar".
   */
  function readExtremo(c) {
    if (c.permission === 'observar') return { ...EXTREMO_OFF };
    const e = c.extremo;
    if (e && typeof e === 'object') return { on: e.on === true, modo: EXTREMO_MODOS.includes(e.modo) ? e.modo : 'botao' };
    if (c.permission === 'pedir' && riskRank(c.maxRisk) > riskRank('baixo')) return { on: true, modo: 'botao' };
    return { ...EXTREMO_OFF };
  }
  cerebro.stored = safe('config', readStored, null);
  /** Sem interrupções: { on, desde, ultimo }. Fica fora do 'cortex.config' (ligar não conta como escolher a permissão). */
  function readQuiet() {
    let q = null;
    try { q = JSON.parse(memory.getMeta('cortex.silencio') || 'null'); } catch (_) { q = null; }
    const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const ultimo = q && q.ultimo && num(q.ultimo.desde) && num(q.ultimo.ate) ? { desde: num(q.ultimo.desde), ate: num(q.ultimo.ate) } : null;
    return q && q.on === true ? { on: true, desde: num(q.desde) || now(), ultimo } : { on: false, desde: null, ultimo };
  }
  cerebro.quiet = safe('silencio', readQuiet, { on: false, desde: null, ultimo: null });
  /** "Pausar 24/7" (0.11.18): { on, desde }. Vale também depois de reiniciar, até a pessoa soltar. */
  function readPausa() { try { const p = JSON.parse(memory.getMeta('cortex.pausa') || 'null'); return p && p.on === true ? { on: true, desde: finite(p.desde) ? p.desde : now() } : { on: false, desde: null }; } catch (_) { return { on: false, desde: null }; } }
  cerebro.pausa = safe('pausa', readPausa, { on: false, desde: null });
  function setQuiet(on) {
    const cur = cerebro.quiet;
    if (cur.on === on) return { ok: true, settings: cerebro.settings() };
    const next = on ? { on: true, desde: now(), ultimo: cur.ultimo } : { on: false, desde: null, ultimo: { desde: cur.desde || now(), ate: now() } };
    if (!(memory.record('ajuste', { data: { origem: 'cortex.silencio', on } }) > 0) || !memory.setMeta('cortex.silencio', JSON.stringify(next))) {
      log('silencio', 'a chave Sem interrupções não gravou');
      return { ok: false, reason: txt('cortex.ciclo.naoConseguiGravarEscolhaAgora'), settings: cerebro.settings() };
    }
    cerebro.quiet = next;
    emit({ settings: cerebro.settings() });
    return { ok: true, settings: cerebro.settings() };
  }
  /** IA na nuvem conectada: o recomendado vira "Testar sozinho" (e, sem escolha da pessoa, é o que vale). */
  const iaReady = () => safe('config', () => typeof deps.iaConnected === 'function' && deps.iaConnected() === true, false);
  /*
   * Com a IA conectada (decisão do Samuel, 08/12/2026): o modo extremo "sozinho" já vem ligado, sem a frase. Vale
   * enquanto a pessoa não mexeu na chave do modo extremo; se ela desligou (ou escolheu "só quando eu apertar"), a
   * escolha dela fica. As travas continuam: PC parado, tomada, volta ao original, ponto de restauração criado com a
   * pessoa presente e ajuste que pede reinício esperando a confirmação dela.
   */
  const IA_EXTREMO = Object.freeze({ on: true, modo: 'sozinho' });
  function config() {
    const ia = iaReady();
    const recommended = ia ? 'sozinho' : 'observar';
    const base = cerebro.stored || { permission: recommended, extremo: { ...EXTREMO_OFF }, chosen: false, emUso: false };
    const auto = ia && !base.extremoEscolhido && !(base.extremo && base.extremo.on);
    // Teto de risco efetivo: só a chave do modo extremo passa do baixo (e nunca no "Só observar").
    const extremo = base.permission === 'observar' ? { ...EXTREMO_OFF } : auto ? { ...IA_EXTREMO } : base.extremo;
    const emUso = base.permission !== 'observar' && base.emUso === true;
    return { ...base, extremo, emUso, maxRisk: extremo.on ? 'alto' : 'baixo', recommended, ...(auto && base.permission !== 'observar' ? { extremoAuto: true } : {}) };
  }

  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(now()); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  function testsToday() {
    try {
      const v = JSON.parse(memory.getMeta('cortex.testes') || 'null');
      return v && v.dia === today() && finite(v.n) ? v.n : 0;
    } catch (_) { return 0; }
  }
  function recordTest() {
    if (!memory.setMeta('cortex.testes', JSON.stringify({ dia: today(), n: testsToday() + 1 }))) log('contagem', 'não gravou a contagem diária de testes');
  }

  // ---------- mapa de relações (semente + o que a memória já provou) ----------

  let live = null;
  let lastRelacao = 0;
  function loadMap() {
    const rows = memory.list('relacao', { limit: 100000 });
    const extra = rows.map((r) => r.data && r.data.edge).filter((e) => e && typeof e.id === 'string');
    live = Relations.createMap([...Relations.seedEdges(), ...extra], rows.map((r) => r.data));
    lastRelacao = rows.length ? rows[rows.length - 1].id : 0;
  }
  /** Aplica no mapa os registros 'relacao' novos (do motor e do Cortex). Aresta nova (correlação) refaz o mapa. */
  function syncMap() {
    const fresh = memory.list('relacao', { limit: 1000 }).filter((r) => r.id > lastRelacao);
    if (!fresh.length) return;
    if (fresh.some((r) => r.data && r.data.edge)) { loadMap(); return; }
    for (const r of fresh) live.apply(r.data);
    lastRelacao = fresh[fresh.length - 1].id;
  }
  safe('mapa', loadMap, null);
  if (!live) live = Relations.createMap(Relations.seedEdges(), []);
  const map = { state: (id) => live.state(id), causesOf: (s) => live.causesOf(s), apply: (e) => live.apply(e), edges: () => live.edges() };

  // ---------- ações ----------

  cerebro.active = null; // { type, interrupted } da ação pesada em andamento
  mente.vigiarTrabalho(cerebro);
  const deep = () => rhythm.state() === 'profundo';

  /*
   * Espera "o Windows ainda está terminando" (I-2/N-1): depois de um corte de manutenção que o Windows não confirmou, o
   * trabalho dele (TrustedInstaller/TiWorker, defragsvc) pode continuar. Enquanto a espera vale, só o trabalho PESADO
   * do Cortex fica parado (medir, intervir, referências, verificação completa, propostas e manutenção); as
   * investigações, a fila, as correlações e a cópia de segurança diária seguem. A espera:
   *  - fica no meta 'cortex.saude.espera' (reabrir o app não a apaga);
   *  - tem teto: WAIT_CAP_MS depois do corte (90 min no SFC, 30 min na unidade), e ao vencer é narrada uma vez;
   *  - só confere no ritmo profundo, no máximo a cada WAIT_CHECK_MS (5 min): nada de PowerShell com a pessoa usando o PC;
   *  - health.stillRunning mede a CPU que o trabalho do Windows usou no intervalo; leitura que falha é "não sei", e
   *    WAIT_FAILS (3) falhas seguidas soltam a espera.
   */
  const WAIT_KEY = 'cortex.saude.espera';
  const WAIT_CAP_MS = { sfc: 90 * MIN, 'otimizar-unidade': 30 * MIN };
  const WAIT_CHECK_MS = 5 * MIN;
  const WAIT_FAILS = 3;
  /** A frase da tarefa: uma para o SFC, outra para a unidade (cortex.saude.<qual>.sfc | .unidade). */
  const waitText = (qual, skill, vars) => txt(`cortex.saude.${qual}.${skill === 'sfc' ? 'sfc' : 'unidade'}`, vars);
  function readWait() { try { const w = JSON.parse(memory.getMeta(WAIT_KEY) || 'null'); return w && finite(w.since) && typeof w.skill === 'string' ? w : null; } catch (_) { return null; } }
  function writeWait(w) { if (!memory.setMeta(WAIT_KEY, w ? JSON.stringify(w) : null)) log('saude', 'a espera da manutenção não gravou'); }
  /*
   * O corte grava a espera com o resultado pendente (`pendente`): a conferência (verifyStopped) não roda com a pessoa de
   * volta ao PC (n2-2), só na primeira conferência no ritmo profundo. Aí grava 'cortada' (o Windows parou mesmo) ou
   * 'cancelamento-pedido'. Se o teto vencer antes, ou o relógio voltar, fica 'cancelamento-pedido'.
   */
  function startWait(skill, pendente = null) { writeWait({ skill, since: now(), checkedAt: now(), fails: 0, ...(pendente ? { pendente } : {}) }); }
  function settlePending(w, stopped) {
    const p = w.pendente;
    if (!p) return;
    delete w.pendente;
    const vars = { unidade: p.target || '', porque: txt(`cortex.saude.porque.${['bateria', 'ocupado'].includes(p.motivo) ? p.motivo : 'voltou'}`) };
    cerebro.recordHealth(stopped ? { skill: w.skill, target: p.target, ok: false, cortada: true, resumo: txt('cortex.saude.cortada', vars) }
      : { skill: w.skill, target: p.target, ok: false, status: 'cancelamento-pedido', resumo: txt('cortex.saude.cancelamentoPedido', vars) }, 'cortex');
    const text = waitText(stopped ? 'parei' : 'pediParar', w.skill, vars);
    if (!(memory.record('pensamento', { data: { step: { type: 'pausa', instrumento: 'saude', motivo: p.motivo, parou: stopped }, text } }) > 0)) log('saude', 'a pausa da manutenção não gravou');
  }
  function endWait(w, motivo, text) {
    settlePending(w, false);
    writeWait(null);
    if (!(memory.record('pensamento', { data: { step: { type: 'espera-fim', instrumento: 'saude', motivo }, text } }) > 0)) log('saude', 'o fim da espera não gravou');
    log('saude', text, 'aviso');
  }
  async function heavyHeld() {
    const w = readWait();
    if (!w) return false;
    const cap = WAIT_CAP_MS[w.skill] || 30 * MIN;
    // Relógio que voltou (hora gravada no futuro): a espera vale como vencida (n2-1).
    if (w.since > now() + MIN || (finite(w.checkedAt) && w.checkedAt > now() + MIN)) {
      endWait(w, 'relogio', waitText('relogio', w.skill));
      return false;
    }
    if (now() - w.since >= cap) {
      endWait(w, 'teto', waitText('teto', w.skill, { min: Math.round(cap / MIN) }));
      return false;
    }
    if (!deep() || now() - (finite(w.checkedAt) ? w.checkedAt : 0) < WAIT_CHECK_MS) return true;
    w.checkedAt = now();
    if (w.pendente) { // a conferência do corte, agora com o PC parado
      const hv = deps.health && typeof deps.health.verifyStopped === 'function' ? deps.health : null;
      const stopped = hv ? await Promise.resolve().then(() => hv.verifyStopped(w.skill)).catch(() => false) === true : false;
      settlePending(w, stopped);
      if (stopped) { writeWait(null); return false; }
      writeWait(w);
      return true;
    }
    const h = deps.health && typeof deps.health.stillRunning === 'function' ? deps.health : null;
    let still = null;
    if (h) { try { still = await h.stillRunning(w.skill); } catch (_) { still = null; } } else still = false;
    if (still === false) { writeWait(null); return false; }
    if (still === true) { w.fails = 0; writeWait(w); return true; }
    w.fails = (finite(w.fails) ? w.fails : 0) + 1;
    if (w.fails >= WAIT_FAILS) { writeWait(null); log('saude', `não consegui ler o trabalho do Windows ${WAIT_FAILS} vezes seguidas; paro de esperar`, 'aviso'); return false; }
    writeWait(w);
    return true;
  }
  Object.assign(cerebro, {
    archiveGames, asGame, bench, benchesHere, busy, call, config, deep, deps, emit, gameInForeground, heavyHeld,
    iaReady, idleSec, isGame, knobsHere, labRun, later, log, map, memory, mente, now, onBattery, opening, platform,
    recordTest, rhythm, safe, setQuiet, startWait, syncMap, testsToday, today
  });
  // Cada ciclo se instala no estado comum, na ordem em que as partes do antigo cortex.cjs rodavam.
  instalarInvestigacao(cerebro);
  instalarMedicao(cerebro);
  instalarProcedencia(cerebro);
  instalarFerramentas(cerebro);
  instalarObservacao(cerebro);
  instalarLacos(cerebro);
  instalarPropostas(cerebro);
  instalarDescoberta(cerebro);
  instalarLaboratorio(cerebro);
  instalarSaude(cerebro);
  instalarFluidez(cerebro);
  instalarSessoes(cerebro);
  instalarTique(cerebro);
  instalarRepouso(cerebro);
  instalarSintese(cerebro);
  instalarCausal(cerebro);
  instalarCientista(cerebro);
  instalarJornal(cerebro);
  instalarForense(cerebro);
  instalarLinhaDoTempo(cerebro);
  instalarEnxame(cerebro);
  instalarPensamento(cerebro);
  instalarReplay(cerebro);
  instalarAjustes(cerebro);
  instalarCoordenador(cerebro);
  instalarMetodos(cerebro);

  // ---------- abertura e relógios ----------

  const timers = new Set();
  cerebro.running = false; // relógios ligados (start com timers)
  function later(fn, ms) {
    if (!cerebro.running) return;
    const h = setTimeout(() => { timers.delete(h); fn(); }, ms);
    if (h && h.unref) h.unref();
    timers.add(h);
  }
  function loopRhythm() { later(async () => { await cerebro.checkRhythm(); loopRhythm(); }, RHYTHM_MS[rhythm.state()] || RHYTHM_MS.leve); }
  function loopTick() { later(async () => { await cerebro.tick(); loopTick(); }, TICK_MS[rhythm.state()] || TICK_MS.leve); }

  /**
   * Uma vez (meta cortex.v01-arquivo): investigação aberta que as regras novas (P4: curiosidade só de problema; P5: carga
   * do jogo) recusariam ganha uma conclusão 'nao-resolvido' e um pensamento, só acrescentando. O motor a vê fechada e
   * a página a mostra concluída. Se alguma gravação falhar, a marca não é posta e a próxima partida completa.
   */
  const ARCHIVE_KEY = 'cortex.v01-arquivo';
  const ARCHIVE_TEXT = txt('cortex.ciclo.deixeiInvestigarIssoCargaNormal');
  const GAME_CHECK_MS = 2 * MIN;
  let gameCheckedAt = -Infinity;
  /** A investigação já recebeu prova de uma lentidão de programa que não é jogo? Então ela não é só "do jogo": nunca arquivar. */
  function hasRealSlowdown(inv) {
    const carries = (r) => { const an = r.data && r.data.anomaly; return !!an && an.kind === 'lentidao' && !isGame(an.data && an.data.culprit); };
    return memory.list('prova', { inv, limit: 1000 }).some(carries) || memory.list('experimento', { inv, limit: 1000 }).some(carries);
  }
  function archive(rows, refused) {
    let ok = true;
    for (const r of rows) {
      if (memory.latest('conclusao', { inv: r.id }) || !refused(r.data && r.data.anomaly) || hasRealSlowdown(r.id)) continue;
      const done = memory.record('conclusao', { inv: r.id, data: { verdict: { status: 'nao-resolvido', winner: null, refuted: [] }, missing: [], leading: null, events: [], reason: ARCHIVE_TEXT } });
      if (!(done > 0)) { ok = false; continue; }
      if (!(memory.record('pensamento', { inv: r.id, data: { step: { type: 'arquivada' }, text: ARCHIVE_TEXT } }) > 0)) ok = false;
    }
    return ok;
  }
  /**
   * P4, uma vez (meta cortex.v01-arquivo): curiosidade aberta de carga (cpu/mem/gpu/disk) ganha uma conclusão
   * 'nao-resolvido' e um pensamento, só acrescentando. Se alguma gravação falhar, a marca não é posta e a próxima partida completa.
   */
  function archiveOld() {
    if (memory.getMeta(ARCHIVE_KEY)) return;
    const ok = archive(memory.list('investigacao', { limit: 100000 }), (an) => an && an.kind === 'curiosidade' && !Object.prototype.hasOwnProperty.call(CURIOUS, an.symptom));
    if (ok && !memory.setMeta(ARCHIVE_KEY, String(now()))) log('arquivo', 'a marca do arquivamento não gravou');
  }
  /**
   * P5, regra permanente (partida e tique, no máximo a cada 2 min): lentidão de cpu/mem aberta cujo culpado o Cortex
   * reconhece como jogo agora. O jogo só é conhecido depois (a biblioteca escaneia e a sonda ensina nomes), então não dá
   * para decidir uma vez só na partida.
   */
  function archiveGames() {
    if (now() - gameCheckedAt < GAME_CHECK_MS) return;
    gameCheckedAt = now();
    archive(memory.list('investigacao', { limit: 1000 }), (an) => !!an && an.kind === 'lentidao' && GAME_LOAD.has(an.symptom) && isGame(an.data && an.data.culprit));
  }

  async function start({ snapshot, version, timers: withTimers = true } = {}) {
    safe('arquivo', archiveOld, null);
    safe('jogos', archiveGames, null);
    safe('fila', cerebro.reloadQueue, null);
    if (typeof snapshot === 'function') {
      await call('maquina', async () => { const s = await snapshot(); if (s) memory.addMachine(machineOf(s)); }, null);
    }
    if (typeof version === 'string' && version) {
      safe('versao', () => {
        const before = memory.getMeta('versao');
        if (before === version) return;
        memory.addEvent({ kind: 'atualizacao-nexo', at: now(), data: { de: before, para: version } });
        memory.setMeta('versao', version);
      }, null);
    }
    await call('retomar', () => cerebro.engine.resume(), []);
    if (withTimers && !cerebro.running) {
      cerebro.running = true; loopRhythm(); loopTick();
      later(() => call('copia', cerebro.backupIfStale, null), finite(deps.backupDelayMs) ? deps.backupDelayMs : BACKUP_LATE_MS);
    }
  }

  /** O lab, o benchmark ou a análise profunda da pessoa vão começar: corta o teste do Cortex (não vira prova). */
  function cancelActive() { return cerebro.interruptActive(); }

  function stop() {
    cerebro.running = false;
    for (const h of timers) clearTimeout(h);
    timers.clear();
    cerebro.interruptActive();
  }

  return {
    ativo: true,
    observeMinute: cerebro.observeMinute, observeEvent: cerebro.observeEvent, observeSession: cerebro.observeSession, importLegacy: cerebro.importLegacy, tick: cerebro.tick, checkRhythm: cerebro.checkRhythm, start, stop, cancelActive,
    settings: cerebro.settings, setSettings: cerebro.setSettings, armExtremo: cerebro.armExtremo, testNow: cerebro.testNow, approve: cerebro.approve, deny: (inv) => cerebro.answer(inv, false), list: cerebro.list, get: cerebro.get, stats: cerebro.stats,
    observeDeep: cerebro.observeDeep, observeQuick: cerebro.observeQuick, views: cerebro.views, horasLigado: cerebro.horasLigado, toolAsk: cerebro.toolAsk, answerTool: cerebro.answerTool, observePlan: cerebro.observePlan, observeOptimization: cerebro.observeOptimization, proposals: cerebro.proposals, discoveries: cerebro.discoveries,
    sessionsPage: cerebro.sessionsPage, sessionGet: cerebro.sessionGet, migrateSessions: cerebro.migrateSessions,
    /** Imunidade (carência do cache de shader): sessões de jogo gravadas desde `t` (ms). */
    gameSessionsSince: (t, jogo) => safe('sessoes-desde', () => memory.events({ kind: 'sessao', from: Number(t) || 0, limit: 1000 }).filter((e) => sessaoDoJogo(e?.data, jogo)).length, null),
    labMemory: cerebro.labMemory, labForRun: cerebro.labForRun, labRemember: cerebro.labRemember, labRestart: cerebro.labRestart, migrateLab: cerebro.migrateLab, observeHealth: cerebro.observeHealth, healthView: cerebro.healthView,
    // Fase 3 (0.11.16): memória ponderada, voz, repouso, convites e efeitos colaterais.
    lembrar: cerebro.lembrar, vetoresPendentes: cerebro.vetoresPendentes, guardarVetores: cerebro.guardarVetores, sintesePronta: cerebro.sintesePronta, retrato: cerebro.retrato, jornal: cerebro.jornal, jornalLido: cerebro.jornalLido, sentir: cerebro.sentir, tom: cerebro.tom, repouso: cerebro.repouso, convites: cerebro.convites, responderConvite: cerebro.responderConvite, responderColateral: cerebro.responderColateral,
    // Fase 4 (0.11.16): a caixa-preta.
    observeIncidente: cerebro.observeIncidente, incidentes: cerebro.incidentes, linhaDoTempo: cerebro.linhaDoTempo, observeWhea: cerebro.observeWhea, antesDaParada: cerebro.antesDaParada, consultar: cerebro.consultar, paginaDaMemoria: cerebro.paginaDaMemoria,
    // 0.11.17 (item 28): o coordenador científico da IA.
    coordenador: cerebro.coordenador, coordenar: cerebro.coordenadorInstrument, encerrarParadas: cerebro.encerrarParadas,
    // 0.11.17 (item 29): métodos novos de teste projetados pela IA e a biblioteca local deles.
    metodos: cerebro.metodos, adotarMetodo: cerebro.adotarMetodo, ajustarMetodos: cerebro.ajustarMetodos, testarMetodo: cerebro.metodoInstrument,
    rhythm: () => ({ state: rhythm.state(), reason: cerebro.lastRhythm.reason, at: cerebro.lastRhythm.at, testando: cerebro.active ? cerebro.active.type : null, ociosoSeg: cerebro.lastIdle.sec === null ? null : Math.round(cerebro.lastIdle.sec), ociosoAt: cerebro.lastIdle.at || null }),
    /** Só para os testes: a ação que o motor recebe. */
    _act: cerebro.act
  };
}

module.exports = { createCortex, symptomOfEpisode, symptomsOfSession, machineOf, labOutcome, labMapEvents, diarioKnobs };
