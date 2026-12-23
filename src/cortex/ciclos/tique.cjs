/*
 * Cortex · o ritmo e o tique: leve ou profundo conforme a pessoa usa o PC (com o jogo em primeiro plano), o passo de
 * cada investigação por tique, o que roda uma vez por dia, a mineração de relações e a cópia de segurança.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Narrate = require('../narrate.js');
const Relations = require('../relations.js');
const { t: txt } = require('../../i18n.js');
const {
  BACKUP_RETRY_MS, CURIOUS, DAY, ENTER_IDLE_SEC, EXIT_IDLE_SEC, FG_DEEP_MS, FG_LEVE_BACKOFF_MS, FLUSH_MS,
  GAME_PAD_MIN, HOT_C, HOT_MINUTES, MIN, MINE_DAYS, finite
} = require('./comum.cjs');

function instalarTique(cerebro) {
  const {
    archiveGames, asGame, buildReference, busy, call, changed, config, deep, deepInstrument, deps,
    discoveryInstrument, emit, engine, enqueue, gameInForeground, healthInstrument, idleSec, interruptActive,
    isGame, later, log, map, memory, now, proposalInstrument, rhythm, safe, syncMap,
    today
  } = cerebro;

  // ---------- ritmo ----------

  cerebro.lastRhythm = { state: rhythm.state(), reason: txt('cortex.ciclo.comecandoRitmoLeve'), at: now() };
  safe('ritmo', () => memory.setFlushMs(FLUSH_MS.leve), null);

  let lastGame = { value: null, at: -Infinity };
  cerebro.lastIdle = { sec: null, at: 0 }; // a última leitura de ociosidade (a tela usa no portão de interrupção)
  let leveBackoffUntil = 0;
  async function checkRhythm() {
    try {
      // Leitura que falha vira "sem leitura": o ritmo cai para o leve (nunca fica preso no profundo).
      const raw = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
      const validIdle = Number.isFinite(raw) && raw >= 0;
      cerebro.lastIdle = { sec: validIdle ? raw : null, at: now() };
      safe('jornal', () => cerebro.presenca(cerebro.lastIdle.sec), null); // voltou depois de horas? o Jornal do Guardião (0.11.19)
      // "Testar mesmo com você usando" (pedido na Conversa): a ociosidade conta como suficiente; o jogo continua mandando.
      const emUso = validIdle && safe('config', () => config().emUso, false);
      const idle = emUso ? Math.max(raw, ENTER_IDLE_SEC) : raw;
      // A verificação completa e as manutenções não entram no "mesmo usando": a pessoa voltar ainda corta as duas.
      if (emUso && raw < EXIT_IDLE_SEC && cerebro.active && (cerebro.active.type === 'analise' || cerebro.active.type === 'saude') && !cerebro.active.interrupted) {
        if (!cerebro.active.cut) cerebro.active.cut = { motivo: 'voltou' };
        interruptActive();
      }
      // Com a pessoa usando o PC (leve e pouco parado) nem consulta o primeiro plano: o ritmo fica leve de todo jeito.
      let game = false;
      if (!deep() && !(validIdle && idle >= ENTER_IDLE_SEC)) leveBackoffUntil = 0; // a pessoa mexeu: zera a espera
      const parked = !deep() && validIdle && idle >= ENTER_IDLE_SEC;
      const ask = deep() ? now() - lastGame.at >= FG_DEEP_MS : parked && now() >= leveBackoffUntil;
      if (ask) {
        try { game = await gameInForeground(); } catch (e) { log('primeiro-plano', e, 'aviso'); game = null; }
        if (game !== true && game !== false) game = null;
        lastGame = { value: game, at: now() };
        if (!deep()) leveBackoffUntil = game === false ? 0 : now() + FG_LEVE_BACKOFF_MS;
      } else if (deep() || parked) game = lastGame.value; // entre consultas, vale a última
      const r = rhythm.check({ idleSec: validIdle ? idle : Number.NaN, gameInForeground: game });
      cerebro.lastRhythm = { state: r.state, reason: r.reason, at: now() };
      if (r.changed) onRhythmChange(r);
      return r;
    } catch (e) {
      log('ritmo', e);
      // Erro no meio do tique: na dúvida, a pessoa está presente. Sai do profundo em vez de manter o trabalho pesado.
      try {
        const r = rhythm.check({ idleSec: Number.NaN, gameInForeground: null });
        cerebro.lastRhythm = { state: r.state, reason: r.reason, at: now() };
        if (r.changed) onRhythmChange(r);
        return r;
      } catch (e2) {
        log('ritmo', e2);
        return { state: rhythm.state(), changed: false, reason: cerebro.lastRhythm.reason };
      }
    }
  }

  function onRhythmChange(r) {
    if (r.state === 'leve') {
      // No "Testar agora" a pessoa está na frente do PC de propósito: voltar a mexer não corta o teste dela. Jogo
      // aberto (ou não dar para saber) corta, como sempre.
      if (cerebro.forcing != null) Promise.resolve().then(gameInForeground).then((g) => { if (asGame(g) !== false) interruptActive(); }, () => interruptActive());
      else interruptActive();
    }
    safe('ritmo', () => memory.setFlushMs(FLUSH_MS[r.state] || FLUSH_MS.leve), null);
    const step = { type: 'ritmo', state: r.state, reason: r.reason };
    if (!(memory.record('pensamento', { data: { step, text: Narrate.say(step) } }) > 0)) log('ritmo', 'pensamento do ritmo não gravou');
    emit({ rhythm: r.state, reason: r.reason });
    if (r.state === 'profundo' && cerebro.running) later(() => tick(), 1000); // o trabalho pesado começa já, sem esperar o próximo tique
  }

  // ---------- tique ----------

  cerebro.ticking = false;
  const lastStatus = new Map();

  /*
   * Trabalho de uma vez por dia. O dia é marcado ANTES de rodar (no meta e aqui, se o meta não gravar): o que falhar
   * vai para o registro e só tenta de novo amanhã, em vez de a cada tique de 15 s.
   */
  const triedToday = new Map();
  async function onceToday(key, etapa, fn) {
    const day = today();
    if (triedToday.get(key) === day || memory.getMeta(key) === day) return;
    triedToday.set(key, day);
    memory.setMeta(key, day);
    await call(etapa, fn, null);
  }

  async function daily() {
    // Com o PCMCI+ rodando no worker, as correlações do dia esperam: é ele que diz quais são eco de um terceiro sinal.
    if (!cerebro.causalRodando()) await onceToday('cortex.correlacoes', 'correlacoes', mine);
    await onceToday('cortex.patamar', 'lacos', cerebro.notarPatamar);
    await onceToday('cortex.manutencao', 'manutencao', async () => {
      memory.camera.prune();
      await memory.backupDaily();
      if (typeof memory.manutencao === 'function') memory.manutencao(); // resumo por hora + checkpoint TRUNCATE (0.11.18)
    });
  }

  /** Os minutos fora de jogo: tira os que têm o jogo de culprit e os GAME_PAD_MIN em volta deles. */
  function withoutGames(rows) {
    const games = rows.filter((r) => isGame(r.culprit) && finite(r.t)).map((r) => r.t).sort((a, b) => a - b);
    if (!games.length) return rows;
    const pad = GAME_PAD_MIN * MIN;
    const near = (t) => {
      let lo = 0; let hi = games.length - 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (Math.abs(games[mid] - t) <= pad) return true; if (games[mid] < t) lo = mid + 1; else hi = mid - 1; }
      return false;
    };
    return rows.filter((r) => !finite(r.t) || !near(r.t));
  }
  // Mesma ordem do sort() padrão (por código de caractere), explícita; localeCompare mudaria com o idioma do PC.
  const pairOf = (a, b) => [a, b].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)).join('|');
  /**
   * A correlação nova vale uma pergunta? Só se o sintoma é problema (queda de clock; temperatura acima do normal da
   * máquina fora de jogo) e se ela continua de pé sem os minutos de jogo (senão estar jogando já explica).
   */
  function curious(edge, calm, calmPairs) {
    if (!Object.prototype.hasOwnProperty.call(CURIOUS, edge.to)) return false;
    if (!calmPairs.has(pairOf(edge.from, edge.to))) return false;
    const col = CURIOUS[edge.to];
    return !col || calm.filter((r) => finite(r[col]) && r[col] >= HOT_C).length >= HOT_MINUTES;
  }

  /** Correlações novas dos últimos 14 dias viram relações (e as sem explicação, sobre um problema, curiosidades). */
  function mine() {
    const t = now();
    const rows = memory.minutes({ from: t - MINE_DAYS * DAY, to: t, limit: MINE_DAYS * 1440 });
    const tauto = (e) => pairOf(e.from, e.to) === 'temp|temp_cpu'; // no Windows temp == cpuTemp: a "correlação" é a mesma medida duas vezes
    const fresh = Relations.mineCorrelations(rows, map.edges()).filter((e) => !tauto(e) && !cerebro.soEco(e)); // o PCMCI+ da noite diz quais eram só eco de um terceiro sinal
    const calm = fresh.length ? withoutGames(rows) : rows;
    const calmPairs = new Set((calm === rows ? fresh : Relations.mineCorrelations(calm, map.edges()).filter((e) => !tauto(e))).map((e) => pairOf(e.from, e.to)));
    const open = new Set(memory.list('investigacao', { limit: 1000 }).filter((r) => !memory.latest('conclusao', { inv: r.id })).map((r) => r.data && r.data.symptom));
    for (const edge of fresh) {
      if (!(memory.record('relacao', { data: { edgeId: edge.id, kind: 'correlacao', at: t, edge } }) > 0)) { log('correlacoes', 'relação nova não gravou'); continue; }
      // Curiosidade: o padrão sem explicação vira pergunta (se já houver uma investigação do sintoma, ela usa o mapa novo).
      if (!open.has(edge.to) && curious(edge, calm, calmPairs)) {
        open.add(edge.to);
        enqueue({ kind: 'curiosidade', symptom: edge.to, at: t, window: { from: t - MINE_DAYS * DAY, to: t }, data: { edgeId: edge.id, lag: edge.lag, r: edge.weight } });
      }
    }
    syncMap();
  }

  /**
   * Cópia de segurança sem esperar o profundo (no Wayland o primeiro plano é "não sei" e o profundo nunca vem). Só com
   * o PC livre: ocupado, jogo em primeiro plano ou consulta que falha → tenta de novo em BACKUP_RETRY_MS.
   */
  async function backupIfStale() {
    const last = typeof memory.lastBackupAt === 'function' ? memory.lastBackupAt() : null;
    if (finite(last) && now() - last < DAY) return;
    // Consulta do primeiro plano que falha conta como "pode ser jogo"; null ("não sei", Wayland) também, a não ser que o PC esteja parado há ENTER_IDLE_SEC.
    let free = false;
    if (!(await busy())) {
      const game = await Promise.resolve().then(gameInForeground).catch(() => true);
      const idle = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
      free = game === false || (game === null && idle >= ENTER_IDLE_SEC);
    }
    if (!free) {
      later(() => call('copia', backupIfStale, null), finite(deps.backupRetryMs) ? deps.backupRetryMs : BACKUP_RETRY_MS);
      return;
    }
    memory.camera.prune(); // a câmera vai dentro da cópia: poda antes
    await memory.backupDaily();
  }

  async function tick() {
    if (cerebro.ticking || cerebro.pausa.on) return; // pausado: a memória segue anotando, mas nada é pensado nem testado
    cerebro.ticking = true;
    try {
      if (await busy()) return;
      await cerebro.abrirFila();
      safe('jogos', archiveGames, null);
      if (deep()) {
        cerebro.causalInstrument().catch((e) => log('causal', e, 'aviso')); // uma vez por noite, num worker (0.11.20)
        await call('profundo', daily, null);
      }
      const ids = await call('retomar', () => engine.resume(), []);
      let worked = false; // algum passo andou: a referência espera um tique sem mais nada a fazer
      cerebro.testRan = false;
      for (const inv of ids) {
        if (await busy()) break;
        const status = await call('passo', () => engine.step(inv), null);
        if (status && status !== lastStatus.get(inv) && status !== 'falha-gravacao') changed.add(inv);
        if (status === 'falha-gravacao') log('passo', `a memória não gravou um passo (investigação ${inv})`);
        if (status === 'continua' || cerebro.testRan) worked = true;
        if (status === 'concluida' && lastStatus.get(inv) !== 'concluida') { safe('voz', () => cerebro.sentirConclusao(inv), null); cerebro.retificarSeReaberta(inv); }
        if (cerebro.testRan) { if (status === 'concluida') lastStatus.delete(inv); else if (status) lastStatus.set(inv, status); break; } // um teste pesado por tique
        if (status === 'concluida') lastStatus.delete(inv);
        else if (status) lastStatus.set(inv, status);
      }
      safe('mapa', syncMap, null);
      if (!worked && !cerebro.testRan) await call('referencia', buildReference, null);
      if (!worked && !cerebro.testRan) await call('analise', deepInstrument, null);
      if (!worked && !cerebro.testRan) await call('proposta', proposalInstrument, null);
      if (!worked && !cerebro.testRan) await call('saude', healthInstrument, null);
      // Fase 3 (0.11.16): aprender com o próprio erro e refletir são leituras da memória (baratos). O pensamento 24 horas
      // (0.11.19) usa a IA grátis por fora e decide sozinho quando.
      if (!worked && !cerebro.testRan) { safe('replay', cerebro.replayInstrument, null); safe('reflexao', cerebro.refletirLocal, 0); }
      if (deep()) safe('cientista', cerebro.cientistaInstrument, null); // uma vez por noite, só leitura: não espera a fila de testes (0.11.19)
      if (!cerebro.testRan) cerebro.pensamentoInstrument().catch((e) => log('pensamento', e, 'aviso'));
      // 0.11.17 (item 28): o coordenador científico encerra casos parados e, com a IA e o PC parado, escolhe o próximo passo.
      if (!worked && !cerebro.testRan) { safe('coordenador', cerebro.encerrarParadas, 0); cerebro.coordenadorInstrument().catch((e) => log('coordenador', e, 'aviso')); }
      // Item 29: o catálogo não separou uma investigação? A IA projeta um método novo (teste ativo: um por tique, no profundo).
      if (!worked && !cerebro.testRan) await call('metodo', cerebro.metodoInstrument, null);
      // A busca na internet não ocupa o PC (só rede e a IA na nuvem): corre por fora, no máximo uma vez por dia.
      if (!cerebro.testRan) discoveryInstrument().catch((e) => log('descoberta', e, 'aviso'));
    } catch (e) {
      log('tique', e);
    } finally {
      cerebro.ticking = false;
      for (const inv of changed) emit({ inv });
      changed.clear();
    }
  }
  Object.assign(cerebro, { backupIfStale, checkRhythm, tick, withoutGames });
}

module.exports = { instalarTique };
