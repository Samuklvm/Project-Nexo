/*
 * Cortex · o que a pessoa escolhe: calibração e números da tela, "Até onde o Cortex pode ir" (settings/setSettings), a
 * Otimização extrema, o ponto de restauração e as respostas aos cartões (Pode testar / Agora não).
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Lab = require('../../lab.js');
const { t: txt } = require('../../i18n.js');
const Raciocinio = require('../raciocinio.js');
const {
  EXTREMO_MODOS, EXTREMO_OFF, PERMISSIONS, POINT_MAX_AGE, POINT_RENEW_MS, RISKS, finite, riskRank
} = require('./comum.cjs');

function instalarAjustes(cerebro) {
  const {
    closeToolAsks, config, deps, emit, engine, iaReady, interruptActive, log, map, memory, now, readPoint, rhythm,
    safe, setQuiet, statusOf, syncMap, testsToday
  } = cerebro;

  /**
   * Calibração (fase 3): a nota de Brier das previsões que o Cortex fez antes de cada teste, com a decomposição de
   * Murphy. 'fala' = o quanto ele acerta de verdade quando diz ~70% (a confiança calibrada), para a tela e a Conversa.
   */
  function calibration() {
    const pares = memory.list('previsao', { limit: 5000 }).map((r) => r.data).filter((d) => d && finite(d.p));
    const b = Raciocinio.calibrador(pares);
    if (!b.n) return { n: 0 };
    const r3 = (v) => (finite(v) ? Math.round(v * 1000) / 1000 : null);
    const fala70 = Raciocinio.calibrar(0.7, b);
    return { n: b.n, brier: r3(b.brier), confiabilidade: r3(b.confiabilidade), resolucao: r3(b.resolucao), incerteza: r3(b.incerteza), taxa: r3(b.taxa),
      fala70: Math.abs(fala70 - 0.7) < 1e-9 ? null : r3(fala70), faixas: b.faixas.map((f) => ({ de: f.de, n: f.n, previsto: r3(f.previsto), observado: r3(f.observado) })) };
  }

  function stats() {
    return safe('estatisticas', () => {
      const invs = memory.list('investigacao', { limit: 1000 });
      let abertas = 0; let aguardando = 0; let concluidas = 0;
      for (const r of invs) {
        const s = statusOf(r.id).status;
        if (s === 'concluida') concluidas += 1; else if (s === 'aguardando') aguardando += 1; else abertas += 1;
      }
      // desde: o primeiro minuto guardado (dias de memória na página); provadas: ligações que um experimento apoiou aqui.
      const first = memory.minutes({ limit: 1 })[0];
      safe('mapa', syncMap, null);
      const provadas = map.edges().filter((e) => map.state(e.id) === 'apoiada').length;
      // Uso total em disco (o banco, o -wal e as cópias de segurança), não só o arquivo vivo.
      const bytes = typeof memory.diskBytes === 'function' ? memory.diskBytes() : memory.sizeBytes();
      const tests = testsToday();
      return { ativo: true, ritmo: rhythm.state(), motivo: cerebro.lastRhythm.reason, memoria: { bytes, saude: memory.health() },
        investigacoes: { abertas, aguardando, concluidas }, ativosHoje: tests, testesHoje: tests, testando: cerebro.active ? cerebro.active.type : null, config: settings(),
        desde: first && finite(first.t) ? first.t : null, provadas, calibracao: safe('calibracao', calibration, null) };
    }, { ativo: true, ritmo: rhythm.state(), motivo: cerebro.lastRhythm.reason, erro: txt('cortex.ciclo.naoConseguiLerMemoriaAgora') });
  }

  /*
   * O que o motor recebe. confirmKnobs: ajustes que pedem reinício ou não têm volta garantida no catálogo; mesmo no
   * modo extremo "sozinho" eles esperam a pessoa (hoje o catálogo do lab não tem nenhum: todos vivem num plano de
   * energia temporário e voltam na hora).
   */
  const CONFIRM_KNOBS = [...Lab.SPACE || [], ...Lab.LINUX_SPACE || []].filter((k) => k && (k.reboot === true || k.revert === false)).map((k) => k.id);
  const pick = (c) => ({ permission: c.permission, maxRisk: c.maxRisk, extremo: { ...c.extremo }, confirmKnobs: CONFIRM_KNOBS });
  function settings() {
    const c = config();
    return { permission: c.permission, maxRisk: c.maxRisk, chosen: c.chosen, recommended: c.recommended, emUso: c.emUso, extremo: { ...c.extremo, ...(c.extremoAuto ? { auto: true } : {}) }, ...(iaReady() ? { semFrase: true } : {}),
      semInterrupcoes: { on: cerebro.quiet.on, desde: cerebro.quiet.desde, ultimo: cerebro.quiet.ultimo ? { ...cerebro.quiet.ultimo } : null }, ...(cerebro.pausa.on ? { pausa: { ...cerebro.pausa } } : {}) };
  }

  /** "Pausar 24/7": corta o teste em andamento (volta ao original) e não começa mais nada até a pessoa soltar. */
  function setPausa(on) {
    if (cerebro.pausa.on === on) return { ok: true, settings: settings() };
    const next = { on, desde: on ? now() : null };
    if (!memory.setMeta('cortex.pausa', JSON.stringify(next))) return { ok: false, reason: txt('cortex.ciclo.naoConseguiGravarEscolhaAgora'), settings: settings() };
    cerebro.pausa = next;
    if (on) { safe('cancelar', interruptActive, null); cerebro.cancelarPensamento(); }
    cerebro.mente.contar({ estado: 'VIGILANCIA_LOCAL', codigo: on ? 'pausou' : 'voltou' });
    emit({ settings: settings() });
    return { ok: true, settings: settings() };
  }

  /*
   * Escolha da pessoa na tela: { permission?, extremo?: { on, modo }, consent? }. Ligar o modo extremo pede a frase
   * (NexoLab.CONSENT_PHRASE) e uma permissão que mexe ("Só observar" nunca mexe, então desliga a chave). Trocar o jeito
   * com a chave já ligada, ou desligar, não pede nada. O patch antigo { permission: 'pedir', maxRisk: 'moderado'|'alto' }
   * (antes da chave) liga o modo extremo "só quando eu apertar", com a mesma frase.
   * Mudou a chave ou o jeito no meio de um teste arriscado do Cortex: o teste é cortado (e volta ao original).
   */
  function setSettings(patch = {}) {
    return safe('config', () => {
      const p = patch && typeof patch === 'object' ? patch : {};
      // Só a chave Sem interrupções: não mexe na permissão (nem marca a permissão como escolhida).
      const keys = Object.keys(p).filter((k) => p[k] !== undefined && p[k] !== null && p[k] !== '');
      if (typeof p.pausa === 'boolean') { const q = setPausa(p.pausa); if (!q.ok || keys.length === 1) return q; }
      if (typeof p.semInterrupcoes === 'boolean' && keys.length === 1) return setQuiet(p.semInterrupcoes);
      if (typeof p.semInterrupcoes === 'boolean') { const q = setQuiet(p.semInterrupcoes); if (!q.ok) return q; }
      const cur = config();
      const permission = PERMISSIONS.includes(p.permission) ? p.permission : cur.permission;
      let extremo = { ...cur.extremo };
      if (p.extremo && typeof p.extremo === 'object') {
        extremo = { on: p.extremo.on === true || (p.extremo.on === undefined && cur.extremo.on), modo: EXTREMO_MODOS.includes(p.extremo.modo) ? p.extremo.modo : cur.extremo.modo };
      } else if (RISKS.includes(p.maxRisk) && permission === 'pedir') { // o teto antigo só valia no "pedir"; no "sozinho" era sempre baixo
        extremo = riskRank(p.maxRisk) > riskRank('baixo') ? { on: true, modo: cur.extremo.on ? cur.extremo.modo : 'botao' } : { ...cur.extremo, on: false };
      }
      const wantsOn = extremo.on && !(cur.chosen && cur.extremo.on) && !iaReady(); // com a IA, ligar não pede a frase
      if (extremo.on && permission === 'observar') {
        if (p.extremo) return { ok: false, reason: txt('cortex.ciclo.soObservarCortexNaoMexe'), settings: settings() };
        extremo = { ...extremo, on: false };
      }
      if (wantsOn && extremo.on && String(p.consent || '').trim().toUpperCase() !== Lab.CONSENT_PHRASE) {
        return { ok: false, reason: txt('cortex.ciclo.ligarModoExtremoDigite', { CONSENTPHRASE: txt('common.fraseRisco') }), settings: settings() };
      }
      const emUso = permission !== 'observar' && (typeof p.emUso === 'boolean' ? p.emUso : cur.emUso === true);
      // A pessoa mexeu na chave do modo extremo: daqui em diante vale a escolha dela, com ou sem IA.
      const extremoEscolhido = Boolean(cerebro.stored && cerebro.stored.extremoEscolhido) || Boolean(p.extremo && typeof p.extremo === 'object') || RISKS.includes(p.maxRisk);
      // Sem a pessoa mexer na chave, o extremo automático da IA não é gravado: desconectou a IA, ele some.
      const keep = !extremoEscolhido && cur.extremoAuto ? (cerebro.stored && cerebro.stored.extremo ? { ...cerebro.stored.extremo } : { ...EXTREMO_OFF }) : extremo;
      const next = { permission, extremo: keep, chosen: true, emUso, ...(extremoEscolhido ? { extremoEscolhido: true } : {}) };
      if (!(memory.record('ajuste', { data: { origem: 'cortex.config', config: next } }) > 0) || !memory.setMeta('cortex.config', JSON.stringify(next))) {
        log('config', 'a configuração não gravou');
        return { ok: false, reason: txt('cortex.ciclo.naoConseguiGravarEscolhaAgora'), settings: settings() };
      }
      cerebro.stored = next;
      const after = config().extremo;
      // Teste arriscado em andamento e a chave mudou (desligou ou trocou de jeito): corta e volta ao original.
      if (cerebro.active && cerebro.active.type === 'intervir' && riskRank(cerebro.active.risk) > riskRank('baixo') && cerebro.forcing == null
        && (!after.on || after.modo !== cur.extremo.modo || (cur.permission === 'sozinho' && permission !== 'sozinho'))) safe('cancelar', interruptActive, null);
      else if (cerebro.active && cerebro.active.type === 'intervir' && riskRank(cerebro.active.risk) > riskRank('baixo') && cerebro.forcing != null && !after.on) safe('cancelar', interruptActive, null);
      // Rodada do plano em andamento e a permissão que a autorizou saiu (foi para "Só observar", ou deixou o "sozinho"): corta.
      if (cerebro.active && cerebro.active.type === 'proposta' && !cerebro.active.interrupted && (permission === 'observar' || (cur.permission === 'sozinho' && permission !== 'sozinho'))) safe('cancelar', interruptActive, null);
      // "Só observar" não pede manutenção nem teste do plano: os pedidos abertos saem.
      if (permission === 'observar') safe('pedido', () => closeToolAsks((a) => a.type === 'manutencao' || a.type === 'proposta', 'cancelado'), null);
      emit({ settings: settings() });
      return { ok: true, settings: settings() };
    }, { ok: false, reason: txt('cortex.ciclo.naoConseguiGravarEscolhaAgora') });
  }

  /*
   * Armar o modo extremo "sozinho": cria agora, com a pessoa na frente do PC (a janela de permissão do Windows pode
   * aparecer), o ponto de restauração que deixa o Cortex testar ajustes arriscados sozinho pelas próximas 24 h. O
   * Cortex nunca cria esse ponto sozinho; vencido, ele volta a pedir pelo cartão de sempre. -> { ok, reason? }
   */
  async function armExtremo() {
    const c = config();
    if (!c.extremo.on) return { ok: false, reason: txt('cortex.ciclo.modoExtremoEstaDesligado') };
    return createPoint('arriscado');
  }
  async function createPoint(risk) {
    let p = null;
    try { p = typeof deps.restorePoint === 'function' ? await deps.restorePoint() : null; } catch (e) { p = { ok: false, note: String((e && e.message) || e) }; }
    if (!p || p.ok !== true) {
      const note = p && p.note ? ` (${String(p.note).slice(0, 160)})` : '';
      log('ponto', `ponto de restauração não criado${note}`, 'aviso');
      return { ok: false, reason: txt({ moderado: 'cortex.ciclo.semPontoModerado', alto: 'cortex.ciclo.semPontoAlto' }[risk] || 'cortex.ciclo.semPontoArriscado', { note }) };
    }
    if (!memory.setMeta('cortex.ponto', JSON.stringify({ at: now(), note: typeof p.note === 'string' ? p.note.slice(0, 160) : null }))) {
      log('ponto', 'o ponto de restauração foi criado, mas a marca dele não gravou');
      return { ok: false, reason: txt('cortex.ciclo.naoConseguiGravarRespostaAgora') };
    }
    emit({ ponto: true });
    return { ok: true };
  }

  function answer(inv, yes) {
    return safe('pedido', () => {
      const ok = yes ? engine.approve(Number(inv)) : engine.deny(Number(inv));
      if (ok) emit({ inv: Number(inv) });
      return ok;
    }, false);
  }

  /**
   * "Pode testar": se o pedido é um ajuste acima do risco baixo, cria o ponto de restauração agora, com a pessoa na
   * frente do PC (o UAC pode aparecer), e guarda quando foi criado (meta 'cortex.ponto', vale 24 h). Sem o ponto, o
   * pedido não é aprovado e continua aberto. -> { ok, reason? }
   */
  async function approve(inv) {
    const closed = { ok: false, reason: txt('cortex.ciclo.essePedidoJaNaoEsta') };
    try {
      const id = Number(inv);
      const st = statusOf(id);
      if (st.status !== 'aguardando') return closed;
      const a = st.pedido || {};
      const info = a.type === 'intervir' ? Lab.knob(String(a.target).replace(/^ajuste:/, '')) : null;
      const point = info && info.risk !== 'baixo' ? readPoint() : null;
      // Sem ponto, ou com ele vencendo em menos de 2 h (o teste pode demorar a achar o PC parado): cria agora.
      if (info && info.risk !== 'baixo' && (!point || point.at + POINT_MAX_AGE - now() < POINT_RENEW_MS)) {
        const made = await createPoint(info.risk);
        if (!made.ok) return made;
      }
      return answer(id, true) ? { ok: true } : closed;
    } catch (e) {
      log('pedido', e);
      return { ok: false, reason: txt('cortex.ciclo.naoConseguiResponderPedidoAgora') };
    }
  }
  Object.assign(cerebro, { CONFIRM_KNOBS, answer, approve, armExtremo, calibration, pick, setSettings, settings, stats });
}

module.exports = { instalarAjustes };
