/*
 * Cortex · ciclo do pensamento 24 horas (v0.11.19, fatia 19.1): de tempos em tempos ele escolhe uma pergunta da agenda
 * e a leva a uma IA grátis (deps.pensar nunca usa chave paga). O ritmo é de src/cortex/pensamento24h.cjs, a fila de
 * src/cortex/agenda.cjs e os números de src/cortex/curiosidades.cjs. Uma pergunta por vez. As que valem
 * mais vão a várias IAs que se conferem (enxame.cjs), e cada chamada entra na conta do dia.
 *
 * Enquanto a IA responde, a cada 5 s ele confere se pode continuar: jogo aberto, pouca bateria, calor ou "Pausar 24/7"
 * cortam a chamada no meio, e a pergunta volta para a fila.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Agenda = require('../agenda.cjs');
const Arvore = require('../arvore.cjs');
const Cientista = require('../cientista.cjs');
const Lembrancas = require('../lembrancas.js');
const Mind = require('../mind.js');
const Ritmo = require('../pensamento24h.cjs');
const { curiosidades, linhaDaSessao, linhasDaSurpresa } = require('../curiosidades.cjs');
const { t: txt } = require('../../i18n.js');
const { DAY, FG_LEVE_BACKOFF_MS, MIN, finite } = require('./comum.cjs');

const ESTADO = 'cortex.repouso'; // o mesmo meta do repouso da 0.11.16: a conta do dia continua valendo
const VIGIA_MS = 5000;
const JOGO_A_CADA = 2; // a consulta do primeiro plano pode custar um PowerShell: a cada duas voltas da vigia
const LEITURA_VALE = 5 * MIN; // carga da bateria e temperatura vêm com o minuto
const URGENTE_VALE = 6 * 60 * MIN; // o jogo que acabou ou a surpresa de ontem não são mais urgentes
const SEM_ASSUNTO = 10 * MIN;
const MOTIVO = Object.freeze({ 'pos-jogo': 'jogo', surpresa: 'surpresa', forense: 'travada', reflexao: 'reflexao', contexto: 'contexto', sintese: 'sintese', hipotese: 'hipotese', investigacao: 'investigar', preparar: 'preparar', curiosidade: 'curiosidade' });

function instalarPensamento(cerebro) {
  const { asGame, deps, emit, gameInForeground, iaReady, list, log, map, memory, mente, now, onBattery, proposals, rotulo, safe, today } = cerebro;

  function lerEstado() {
    let r = null;
    try { r = JSON.parse(memory.getMeta(ESTADO) || 'null'); } catch (_) { r = null; }
    const st = r && typeof r === 'object' ? r : {};
    const hoje = st.dia === today();
    return { feitos: hoje ? Number(st.feitos) || 0 : 0, urgentes: (hoje && st.urgentes) || {}, ultimoEm: Number(st.ultimoEm) || 0, agenda: st.agenda || {} };
  }
  const gravar = (st) => memory.setMeta(ESTADO, JSON.stringify({ dia: today(), ...st }));

  /** O que diz se dá para pensar agora, fora o jogo (a única leitura que pode ser cara). */
  function agora(st, urgente) {
    const idle = cerebro.lastIdle.at && now() - cerebro.lastIdle.at < 2 * MIN ? cerebro.lastIdle.sec : safe('ocioso', () => Number(typeof deps.idleSec === 'function' ? deps.idleSec() : Number.NaN), Number.NaN);
    const l = cerebro.leitura && now() - cerebro.leitura.t < LEITURA_VALE ? cerebro.leitura : {};
    return {
      pausado: cerebro.pausa.on, iaConectada: iaReady(), idleSec: finite(idle) ? idle : null, testando: !!cerebro.active || cerebro.forcing != null,
      bateria: onBattery(), nivelBateria: l.bateria, tempC: l.cpuTemp, feitosHoje: st.feitos, ultimoEm: st.ultimoEm, agora: now(), urgente,
      folga: safe('folga', () => (typeof deps.iaFolga === 'function' ? deps.iaFolga() : null), null)
    };
  }

  // ---------- as perguntas ----------

  /** A última sessão de jogo das últimas horas, se ela ainda não foi pensada e cabe na conta do dia. */
  function posJogo(st) {
    if (!Ritmo.cabeUrgente('pos-jogo', st.urgentes)) return null;
    const [e] = memory.events({ kind: 'sessao', from: now() - URGENTE_VALE, limit: 1, order: 'desc' });
    const chave = e?.data?.jogo && !e.data.migrada ? `pos-jogo:${e.id}` : null;
    return chave && !st.agenda[chave] ? { e, chave } : null;
  }
  function doJogo({ e, chave }) {
    const antes = memory.events({ kind: 'sessao', to: e.at - 1, limit: 60, order: 'desc' }).filter((s) => s.data?.jogo && s.data.game === e.data.game).slice(0, 5);
    const dados = [{ ev: `mem:${e.id}`, t: `agora: ${linhaDaSessao(e)}` }, ...antes.map((s) => ({ ev: `mem:${s.id}`, t: `antes: ${linhaDaSessao(s)}` }))];
    return { chave, tipo: 'pos-jogo', marca: String(e.id), pergunta: txt('cortex.curiosidade.posJogo', { jogo: e.data.game || txt('cortex.curiosidade.umJogo') }), dados };
  }
  /** A maior surpresa do pulso nas últimas horas que ainda não foi pensada e cabe na conta do dia. */
  function surpresa(st) {
    if (!Ritmo.cabeUrgente('surpresa', st.urgentes)) return null;
    const novas = memory.events({ kind: 'surpresa', from: now() - URGENTE_VALE, limit: 20, order: 'desc' })
      .filter((e) => e.data?.bits >= Ritmo.SURPRESA_BITS && e.data.medidas?.length && !st.agenda[`surpresa:${e.id}`]);
    return novas.sort((a, b) => b.data.bits - a.data.bits)[0] || null;
  }
  function daSurpresa(e) {
    const nome = (campo) => txt(`cortex.medida.${campo}`);
    const dados = linhasDaSurpresa(e, {
      nome,
      minutos: memory.minutes({ from: e.at - 15 * MIN, to: e.at + 5 * MIN, limit: 30 }),
      diario: memory.events({ kind: 'diario', from: e.at - DAY, to: e.at, limit: 20, order: 'desc' }).filter((x) => ['applied', 'reverted'].includes(x.data?.status)).map((x) => x.data.title)
    });
    return { chave: `surpresa:${e.id}`, tipo: 'surpresa', marca: String(e.id), bits: e.data.bits, pergunta: txt('cortex.curiosidade.surpresa', { medida: nome(e.data.medidas[0].campo) }), dados };
  }
  function dasInvestigacoes() {
    return list({ limit: 20 }).filter((i) => i.status === 'aberta' || i.status === 'esperando').slice(0, 3).map((i) => {
      const passos = memory.list('pensamento', { inv: i.inv, limit: 8 }).filter((r) => r.data?.text);
      return { chave: `investigacao:${i.inv}`, tipo: 'investigacao', marca: String(passos.at(-1)?.id ?? 0), pergunta: txt('cortex.curiosidade.investigacao', { sintoma: rotulo(i.symptom) }), dados: passos.map((r) => ({ ev: `mem:${r.id}`, t: String(r.data.text).slice(0, 240) })) };
    }).filter((c) => c.dados.length);
  }
  function dasCuriosidades() {
    const sintomaDe = new Map(memory.list('investigacao', { limit: 500 }).map((r) => [r.id, rotulo(r.data?.symptom)]));
    return curiosidades({
      agora: now(),
      minutos: memory.minutes({ from: now() - 14 * DAY, limit: 14 * 1440 }),
      sessoes: memory.events({ kind: 'sessao', from: now() - 60 * DAY, limit: 60, order: 'desc' }).reverse(),
      conclusoes: memory.list('conclusao', { limit: 60 }).map((c) => ({ sintoma: sintomaDe.get(c.inv) || '', derrubadas: (c.data?.verdict?.refuted || []).map((k) => rotulo(k)) })).filter((c) => c.sintoma),
      relacoes: map.edges().filter((e) => e.origem === 'correlacao' && map.state(e.id) !== 'derrubada').map((e) => ({ de: rotulo(e.from), para: rotulo(e.to), r: e.weight, atraso: e.lag }))
    }).map((c) => ({ chave: `curiosidade:${c.id}`, tipo: 'curiosidade', marca: Agenda.marca(c.marca), pergunta: txt(`cortex.curiosidade.${c.id}`), dados: c.dados }));
  }
  function candidatas(st) {
    const jogo = posJogo(st);
    const s = surpresa(st);
    const d = cerebro.desdeReflexao();
    const pergunta = Lembrancas.perguntaProvavel({ investigacoes: list({ limit: 10 }).map((i) => ({ sintoma: rotulo(i.symptom), status: i.status })), imunidade: safe('imunidade', () => cerebro.deps.imunidade?.() || null, null), propostas: proposals().items });
    return [
      ...(jogo ? [doJogo(jogo)] : []),
      ...(s ? [daSurpresa(s)] : []),
      ...safe('forense', cerebro.perguntasForenses, []),
      ...(d.devida && d.rows.length ? [{ chave: 'reflexao', tipo: 'reflexao', marca: String(d.rows.at(-1).id), recentes: d.rows.slice(-30) }] : []),
      ...safe('contexto', cerebro.perguntasDeContexto, []),
      ...safe('sintese', cerebro.perguntasDeSintese, []),
      ...safe('hipotese', cerebro.perguntasDeHipotese, []),
      ...dasInvestigacoes(),
      { chave: 'preparar', tipo: 'preparar', marca: `${pergunta}:${Math.floor(now() / (4 * 60 * MIN))}`, pergunta },
      ...safe('curiosidades', dasCuriosidades, [])
    ];
  }

  // ---------- perguntar e guardar ----------

  function mensagensDe(c, pacote) {
    if (c.tipo === 'reflexao') return Lembrancas.pedidoReflexao(c.recentes, { pacote });
    if (c.tipo === 'contexto') return Cientista.pedidoSintese(pacote, c.achados);
    if (c.tipo === 'sintese') return Arvore.pedidoSintese(c.galho);
    if (c.tipo === 'hipotese') return Mind.pedidoHipoteses(c.caso, { pacote });
    if (c.tipo === 'preparar') return Lembrancas.pedidoPreparada(c.pergunta, pacote);
    return Agenda.pedidoAchado(c.pergunta, c.dados, { pacote });
  }
  /** A pergunta vai a uma IA, a várias ou ao exame em passos, conforme o esforço que ela merece agora. */
  function perguntar(c, mensagens, { folga, cortado }) {
    const motivo = MOTIVO[c.tipo];
    const esforco = cerebro.esforcoDe(c, { folga });
    if (c.tipo === 'forense') return cerebro.investigarTravada(c, { motivo, cortado, chamadas: esforco.passos });
    if (esforco.vozes > 1 || esforco.conferentes) return cerebro.responderJunto(c, mensagens, esforco, { motivo, cortado });
    return deps.pensar(mensagens, { motivo });
  }
  /** resposta: o texto de uma IA, ou o que o enxame ou o exame decidiram. -> quantas lembranças novas ela deixou */
  function guardar(c, resposta, mensagens) {
    if (c.tipo === 'reflexao') {
      const daIa = Lembrancas.lerReflexao(resposta, c.recentes);
      return cerebro.guardarReflexoes(daIa.length ? daIa : Lembrancas.refletirLocal(c.recentes), daIa.length ? 'ia' : 'local', c.recentes);
    }
    if (c.tipo === 'contexto') return cerebro.guardarContexto(c, resposta, mensagens);
    if (c.tipo === 'sintese') return cerebro.guardarSintese(c, resposta);
    if (c.tipo === 'hipotese') return cerebro.guardarHipoteses(c, resposta, mensagens);
    let achado;
    if (c.tipo === 'preparar') achado = { texto: Lembrancas.lerPreparada(resposta) };
    else if (c.tipo === 'forense') achado = resposta; // o investigador já conferiu os números com tudo o que leu
    else achado = Agenda.lerAchado(typeof resposta === 'string' ? resposta : resposta.texto, mensagens);
    const cortes = achado.cortes?.map((x) => x.texto) || (achado.motivo === 'numero' ? [String(achado.recusada || resposta?.texto || resposta).slice(0, 200)] : []);
    if (cortes.length) mente.contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', cortes });
    if (!achado.texto) return 0;
    const data = { tipo: c.tipo === 'preparar' ? 'preparada' : 'achado', pergunta: c.pergunta, texto: achado.texto, importancia: 5, ...(c.tipo === 'preparar' ? {} : { chave: c.chave, folhas: Arvore.eventoDe(c.chave), ...(achado.provas?.length ? { provas: achado.provas } : {}) }) };
    return memory.record('lembranca', { data }) > 0 ? 1 : 0;
  }

  /** Confere enquanto a IA responde. -> { parar(), motivo } */
  function vigiar() {
    const v = { motivo: null, parar: () => clearInterval(h) };
    let volta = 0;
    const cortar = (motivo) => { if (v.motivo) return; v.motivo = motivo; v.parar(); cerebro.cancelarPensamento(); };
    const h = setInterval(() => {
      volta += 1;
      const porque = Ritmo.impedimento({ ...agora(lerEstado(), false), idleSec: 0, testando: false, jogo: false });
      if (porque) { cortar(porque); return; }
      if (volta % JOGO_A_CADA === 0) Promise.resolve().then(gameInForeground).then((g) => { if (asGame(g) !== false) cortar('jogo'); }, () => cortar('jogo'));
    }, finite(deps.vigiaMs) ? deps.vigiaMs : VIGIA_MS);
    h.unref?.();
    return v;
  }
  /** Corta a pergunta em andamento (a pessoa pausou, abriu um jogo, a bateria acabou). */
  const cancelarPensamento = () => safe('cancelar-pensar', () => { if (typeof deps.cancelarPensar === 'function') deps.cancelarPensar(); }, null);

  let pensando = false;
  // Jogo na frente ou nada novo a perguntar: não procura de novo a cada tique.
  let jogoAte = 0;
  let semAssuntoAte = 0;
  async function pensamentoInstrument() {
    if (pensando || typeof deps.pensar !== 'function') return;
    const st = lerEstado();
    const urgente = posJogo(st) !== null || surpresa(st) !== null;
    const e = agora(st, urgente);
    if (now() < jogoAte || (now() < semAssuntoAte && !urgente) || !Ritmo.podePensar({ ...e, jogo: false }).pode) return;
    pensando = true;
    let vigia = null;
    let conta = null;
    try {
      const jogo = asGame(await Promise.resolve().then(gameInForeground).catch(() => true));
      if (jogo !== false) { jogoAte = now() + (urgente ? Ritmo.URGENTE_MS : FG_LEVE_BACKOFF_MS); return; }
      const c = Agenda.escolher(candidatas(st), st.agenda, now());
      if (!c) { semAssuntoAte = now() + SEM_ASSUNTO; return; }
      const urgentes = Agenda.TIPOS[c.tipo].urgente ? { ...st.urgentes, [c.tipo]: (Number(st.urgentes[c.tipo]) || 0) + 1 } : st.urgentes;
      conta = { feitos: st.feitos + 1, urgentes, ultimoEm: now() };
      if (!gravar({ ...conta, agenda: st.agenda })) { log('pensamento', 'a conta do pensamento não gravou', 'aviso'); return; }
      const pacote = typeof deps.pacote === 'function' ? String(await Promise.resolve().then(deps.pacote).catch(() => '') || '') : '';
      vigia = vigiar();
      const mensagens = c.tipo === 'forense' ? [] : mensagensDe(c, pacote);
      const resposta = await perguntar(c, mensagens, { folga: e.folga, cortado: () => Boolean(vigia.motivo) });
      if (resposta?.chamadas > 1) conta.feitos += resposta.chamadas - 1; // cada voz e cada passo gastam cota igual
      gravar({ ...conta, agenda: Agenda.anotar(st.agenda, c, now()) });
      if (!guardar(c, resposta, mensagens)) cerebro.sentir('ocioso');
      emit({ repouso: true });
    } catch (e2) {
      if (conta && e2?.chamadas > 0) gravar({ ...conta, feitos: conta.feitos + e2.chamadas, agenda: st.agenda });
      if (!vigia?.motivo && !cerebro.pausa.on) log('pensamento', e2, 'aviso'); // cortada de propósito não é erro
    } finally { vigia?.parar(); pensando = false; }
  }
  /** Quantos hoje e quando o próximo pode vir (para a tela). */
  function pensamentoHoje() {
    const st = lerEstado();
    const r = Ritmo.podePensar({ ...agora(st, false), jogo: false });
    return { hoje: st.feitos, max: Ritmo.MAX_POR_DIA, motivo: r.motivo, proximo: r.em };
  }
  Object.assign(cerebro, { cancelarPensamento, pensamentoHoje, pensamentoInstrument });
}

module.exports = { MOTIVO, instalarPensamento };
