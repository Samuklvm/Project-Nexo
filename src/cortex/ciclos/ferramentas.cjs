/*
 * Cortex · instrumentos que precisam de licença: pedidos de ferramenta (com validade e negativa por 7 dias) e a
 * análise profunda (vigiada, com pausa narrada quando a pessoa volta, o PC vai para a bateria ou fica ocupado).
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Skills = require('../skills.cjs');
const { DAY, ENTER_IDLE_SEC, MIN, WATCH_MS, finite } = require('./comum.cjs');

function instalarFerramentas(cerebro) {
  const {
    busy, config, deep, deps, emit, guardMeasure, heavyHeld, held, holdFor, idleSec, interruptActive, log, map,
    memory, now, onBattery, safe, syncMap, today
  } = cerebro;

  // ---------- instrumentos fora das investigações: pedidos, análise profunda ----------

  /*
   * Pedido de instrumento (sem investigação): registro 'pedido' com inv null e origem 'instrumento'; a resposta é outro
   * 'pedido' com ref = o pedido. No máximo um aberto por vez e um pedido do mesmo tipo por dia; "Agora não" segura o
   * mesmo pedido por 7 dias. Aprovado e já usado: meta 'cortex.instrumento.usado' = o maior id de pedido consumido.
   */
  const TOOL_DENY_MS = 7 * DAY;
  const TOOL_APPROVED_TTL = 3 * DAY; // aprovação de manutenção que nenhuma janela parada usou vence (e pode ser pedida de novo)
  const TOOL_ASK_TTL = 3 * DAY; // pedido sem resposta vence (e pode ser feito de novo)
  const openAsk = (a) => !a.answer && now() - a.at < TOOL_ASK_TTL;
  function toolAsks() {
    const rows = memory.list('pedido', { limit: 2000 }).filter((r) => r.inv == null && r.data && r.data.origem === 'instrumento');
    const answers = new Map(rows.filter((r) => r.ref != null).map((r) => [r.ref, r]));
    return rows.filter((r) => r.ref == null).map((r) => ({ id: r.id, at: r.at, action: r.data.action, answer: answers.get(r.id) || null }));
  }
  const toolKey = (a) => `${a && a.type}:${a && a.target}`;
  /*
   * Aprovação gasta por ferramenta (n-1): meta 'cortex.instrumento.usado.<tipo>:<alvo>'. O contador único antigo
   * ('cortex.instrumento.usado') só vale para quem ainda não tem o próprio.
   */
  const usedKey = (action) => `cortex.instrumento.usado.${toolKey(action)}`;
  const usedTool = (action) => { const own = memory.getMeta(usedKey(action)); return own != null ? Number(own) || 0 : Number(memory.getMeta('cortex.instrumento.usado')) || 0; };
  /** 'sim' (aprovado e ainda não usado) | 'esperando' (pedido aberto) | 'nao' (negado há menos de 7 dias) | null. */
  function toolState(action) {
    const mine = toolAsks().filter((a) => toolKey(a.action) === toolKey(action));
    const last = mine[mine.length - 1];
    if (!last) return null;
    if (!last.answer) return openAsk(last) ? 'esperando' : null;
    // O prazo de 3 dias só vale para as ferramentas da Saúde (n-3): verificação e propostas aprovadas esperam a janela.
    if (last.answer.data.status === 'aprovado') return last.id > usedTool(action) && (action.type !== 'manutencao' || now() - last.answer.at < TOOL_APPROVED_TTL) ? 'sim' : null;
    return now() - last.answer.at < TOOL_DENY_MS ? 'nao' : null;
  }
  /** Pede (uma vez por dia por tipo, um aberto por tipo: a verificação não bloqueia as propostas). */
  function askTool(action, text) {
    if (toolAsks().some((a) => openAsk(a) && a.action && a.action.type === action.type)) return false;
    const key = `cortex.instrumento.pedido.${String(action.type)}`;
    if (memory.getMeta(key) === today()) return false;
    const id = memory.record('pedido', { data: { origem: 'instrumento', action, status: 'pendente', text } });
    if (!(id > 0)) { log('pedido', 'o pedido do instrumento não gravou'); return false; }
    memory.setMeta(key, today());
    emit({ instrumento: { id, action } });
    return true;
  }
  /** Fecha os pedidos abertos que já não fazem sentido (a pessoa fez pela sala; o modo virou "Só observar"). */
  function closeToolAsks(match, status) {
    for (const a of toolAsks().filter((x) => openAsk(x) && x.action && match(x.action))) {
      if (!(memory.record('pedido', { ref: a.id, data: { origem: 'instrumento', action: a.action, status } }) > 0)) log('pedido', 'o pedido não fechou');
      else emit({ instrumento: { id: a.id, status } });
    }
  }
  function consumeTool(action) {
    const mine = toolAsks().filter((a) => toolKey(a.action) === toolKey(action) && a.answer && a.answer.data.status === 'aprovado');
    const last = mine[mine.length - 1];
    if (last && last.id > usedTool(action)) memory.setMeta(usedKey(action), String(last.id));
  }
  /** O pedido aberto, para a página ({ id, at, action, text }) ou null. */
  function toolAsk() {
    return safe('pedido', () => {
      const open = toolAsks().filter(openAsk)[0]; // um de cada vez na página: o mais antigo
      if (!open) return null;
      const row = memory.list('pedido', { limit: 2000 }).find((r) => r.id === open.id);
      return { id: open.id, at: open.at, action: open.action, text: row && row.data ? row.data.text || null : null };
    }, null);
  }
  function answerTool(id, yes) {
    return safe('pedido', () => {
      const ask = toolAsks().find((a) => a.id === Number(id));
      if (!ask || !openAsk(ask)) return { ok: false, reason: 'Esse pedido já não está mais aberto.' };
      const done = memory.record('pedido', { ref: ask.id, data: { origem: 'instrumento', action: ask.action, status: yes ? 'aprovado' : 'negado' } });
      if (!(done > 0)) return { ok: false, reason: 'Não consegui gravar a resposta agora.' };
      emit({ instrumento: { id: ask.id, status: yes ? 'aprovado' : 'negado' } });
      // Manutenção que pede administrador: o Cortex nunca roda; a tela roda agora, com a pessoa na frente.
      // A aprovação é gasta na hora (I-4): o Cortex nunca vai usá-la, o resultado da pessoa entra pelo observeHealth, e se
      // o "Fazer agora" não chegar a rodar (a tela fechou), o cartão volta no próximo dia em que a tarefa estiver na hora.
      if (yes && ask.action && ask.action.type === 'manutencao' && ask.action.needsAdmin) { consumeTool(ask.action); return { ok: true, runNow: { skill: ask.action.skill, target: ask.action.drive || null } }; }
      return { ok: true };
    }, { ok: false, reason: 'Não consegui responder ao pedido agora.' });
  }

  const DEEP_TOOL = { type: 'analise', target: 'analise-profunda' };
  const DEEP_ASK = 'Quero fazer a verificação completa do PC (cerca de 10 minutos de testes pesados) na próxima vez que ele ficar parado e sem jogo. Ela só mede, não muda nada, e eu paro na hora se você voltar.';
  /** Os achados da análise profunda (da pessoa ou do Cortex) entram na memória e no mapa deste PC. */
  function observeDeep(report, origem = 'pessoa') {
    return safe('analise', () => {
      if (!report || typeof report !== 'object' || report.cancelled || !Array.isArray(report.findings)) return false;
      const data = Skills.deepEvent(report, origem);
      const recent = memory.events({ kind: 'analise-profunda', from: now() - 2 * DAY, limit: 50, order: 'desc' });
      if (data.reportAt != null && recent.some((e) => e.data && e.data.reportAt === data.reportAt)) return false; // o mesmo relatório
      const at = data.reportAt != null && data.reportAt <= now() + MIN ? data.reportAt : now(); // quando a análise foi feita
      if (!(memory.addEvent({ kind: 'analise-profunda', at, data }) > 0)) { log('analise', 'a análise profunda não gravou'); return false; }
      for (const rel of Skills.deepRelations(data, map.edges(), now())) if (!(memory.record('relacao', { data: rel }) > 0)) log('analise', 'relação da análise não gravou');
      syncMap();
      emit({ analise: { origem: data.origem, achados: data.findings.length, sinais: data.signals } });
      return true;
    }, false);
  }
  /**
   * O que corta a verificação no meio: bateria e outro programa (na hora; a própria análise e os testes dela não contam)
   * e calor fora do normal que dure Skills.HEAT_SUSTAIN_MS (Skills.heatCut: núcleo da placa de vídeo a 95 °C, ponto
   * quente ou junção da memória a 110 °C, processador acima do Tj máx. dele ou no Tj máx. com o clock desabando; 80 °C
   * é só a trava de começar). Com deps.deepHeat (os sensores que a verificação já lê), não chama o sample() a cada volta.
   * -> null | { motivo, kind?, tempC?, limit?, clockMHz? }
   */
  async function deepGuard(run) {
    if (onBattery()) return { motivo: 'bateria' };
    const h = typeof deps.deepHeat === 'function' ? await Promise.resolve().then(deps.deepHeat).catch(() => null) : null;
    let hot = h ? Skills.heatCut(h) : null;
    let read = !!(h && [h.cpu, h.gpu, h.gpuHot].some(finite));
    // Sem os sensores (ou sem a temperatura do processador neles), o sample() de sempre, com as mesmas regras.
    if (!(h && finite(h.cpu)) && typeof deps.sample === 'function') {
      const sm = await Promise.resolve().then(deps.sample).catch(() => null);
      if (sm && sm.onBattery) return { motivo: 'bateria' };
      if (sm && finite(sm.tempC)) read = true;
      if (!hot && sm) hot = Skills.heatCut({ cpu: sm.tempC, cpuTjMax: sm.tjMax });
    }
    if (hot) {
      if (run.hotSince == null) run.hotSince = now();
      if (now() - run.hotSince >= Skills.HEAT_SUSTAIN_MS) return { motivo: 'quente', ...hot };
    } else if (read) run.hotSince = null; // só uma leitura válida abaixo do limite zera; leitura que falhou não é "esfriou"
    if (await Promise.resolve().then(() => busy({ ignoreDeep: true })).catch(() => false)) return { motivo: 'ocupado' };
    return null;
  }
  /** Vigia a verificação do Cortex a cada WATCH_MS; devolve a função que para de vigiar. */
  function watchDeep(run) {
    const ms = finite(deps.watchMs) && deps.watchMs > 0 ? deps.watchMs : WATCH_MS;
    let timer = null; let stopped = false;
    // Sem unref: o relógio só existe enquanto a verificação roda e é sempre desligado no fim (stopWatch).
    const arm = () => { timer = setTimeout(check, ms); };
    async function check() {
      timer = null;
      if (stopped || cerebro.active !== run || run.interrupted) return;
      const cut = await deepGuard(run).catch(() => null);
      if (stopped || cerebro.active !== run || run.interrupted) return;
      if (cut) { run.cut = cut; interruptActive(); return; }
      arm();
    }
    arm();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }
  const DEEP_PAUSE = { bateria: 'o PC foi para a bateria', ocupado: 'outro programa começou a usar o PC', voltou: 'você voltou ao PC' };
  /** A verificação foi cortada: pausa narrada (pensamento), registro e aviso para a tela. */
  function deepPaused(cut) {
    const motivo = (cut && cut.motivo) || 'voltou';
    const text = motivo === 'quente' ? Skills.heatText(cut)
      : `Pausei a verificação completa: ${DEEP_PAUSE[motivo] || DEEP_PAUSE.voltou}. Nada foi guardado dela; tento de novo amanhã.`;
    if (!(memory.record('pensamento', { data: { step: { type: 'pausa', instrumento: 'analise', motivo }, text } }) > 0)) log('analise', 'a pausa da verificação não gravou');
    log('analise', text, 'aviso');
    emit({ pausa: { instrumento: 'analise', motivo, text } });
  }
  /** A análise profunda como instrumento: no profundo, no máximo 1 por dia sozinho, com todas as travas (antes e durante). */
  async function deepInstrument() {
    if (typeof deps.deepRun !== 'function' || cerebro.active || !deep() || held() || await heavyHeld() || await busy()) return;
    if (typeof deps.deepReady === 'function' && !safe('analise', deps.deepReady, false)) return; // sem a janela, a carga da placa de vídeo não acontece
    const c = config();
    if (c.permission === 'observar') return;
    if (c.emUso) { // "testar mesmo com você usando" não vale para os ~10 min de carga: só com o PC parado de verdade
      const idle = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
      if (!(Number.isFinite(idle) && idle >= ENTER_IDLE_SEC)) return;
    }
    const day = today();
    const prevDay = memory.getMeta('cortex.analise.dia');
    if (prevDay === day) return;
    if (memory.events({ kind: 'analise-profunda', from: now() - DAY, limit: 1 }).length) return; // já há uma recente
    if (c.permission === 'pedir') {
      const st = toolState(DEEP_TOOL);
      if (st !== 'sim') { if (st === null) askTool(DEEP_TOOL, DEEP_ASK); return; }
    }
    try { await guardMeasure(); } catch (e) { log('analise', `análise profunda adiada: ${e.message}`, 'aviso'); holdFor(e.motivo); return; }
    if (cerebro.active || !deep() || await busy()) return; // a sonda do sensor é assíncrona: algo pode ter começado nesse meio tempo
    if (!memory.setMeta('cortex.analise.dia', day)) { log('analise', 'não gravou o dia da análise'); return; } // antes de rodar: o que falhar só amanhã
    const run = { type: 'analise', interrupted: false, cut: null };
    cerebro.active = run;
    cerebro.testRan = true;
    const stopWatch = watchDeep(run);
    try {
      const report = await deps.deepRun();
      if (run.interrupted || !report || report.cancelled) {
        if (run.cut) holdFor(run.cut.motivo);
        deepPaused(run.cut);
        return;
      }
      if (c.permission === 'pedir') consumeTool(DEEP_TOOL);
      observeDeep(report, 'cortex');
    } catch (e) {
      if (/já está rodando/i.test(String((e && e.message) || e))) { memory.setMeta('cortex.analise.dia', prevDay); holdFor('ocupado'); } // a da pessoa começou antes: o dia não se perde
      log('analise', e, 'aviso');
    } finally { stopWatch(); cerebro.active = null; }
  }
  Object.assign(cerebro, {
    answerTool, askTool, closeToolAsks, consumeTool, deepInstrument, observeDeep, toolAsk, toolState
  });
}

module.exports = { instalarFerramentas };
