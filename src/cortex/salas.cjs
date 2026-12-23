/*
 * Cortex — regras puras das salas que entraram na fase 1 (Sessões, Laboratório e Saúde). Sem disco nem relógio: o
 * cortex.cjs grava e lê a memória eterna; aqui só se decide o que guardar e como ler.
 *
 *  Sessões
 *   - sessionResumo(registro): o que fica para sempre de uma sessão gravada (jogo ou programa, duração, médias, 1% piores,
 *     travadas, FPS, o que o Nexo notou, com textos cortados). As séries pesadas (amostras de 1 s, linha do tempo,
 *     FPS por segundo) não entram: vão para a câmera, que a poda de sempre limpa.
 *   - sessionCard(evento, resumoExtra): o cartão da lista da sala a partir do evento 'sessao' (e do 'sessao-resumo' das
 *     sessões antigas que o Cortex só tinha pela metade).
 *
 *  Laboratório (registros 'laboratorio' e 'rodada', só de acréscimo)
 *   - labDelta(antes, depois): o que uma rodada mudou na memória do lab (evidência por ajuste que mudou ou é nova, e os
 *     valores novos que o PC recusou); null se nada mudou.
 *   - labFold(registros): a memória que o motor lê. Começa depois do último recomeço ({ recomeco: true }); o que veio do
 *     armazenamento local (origem 'migrada') é a base, e os deltas por cima, na ordem em que foram gravados. Por ajuste,
 *     vence a entrada com mais testes (n): a contagem só cresce de uma rodada para outra, então isso é o "último grava"
 *     de sempre, e um delta antigo calculado contra um estado vazio nunca regride a evidência migrada (n:9 → n:1).
 *   - labHeadline(resultado) / labRun(resultado, origem): a linha do histórico de cada rodada (o mesmo texto da sala).
 *
 *  Saúde (evento 'manutencao': { skill, target, origem, ok, code, resumo, declined?, cortada? })
 *   - healthDue({ skill, target, now, history, windowsLast, deep }): a habilidade está na hora? Otimizar unidade: no
 *     máximo 1x por semana por unidade e só se o Windows não otimizou nos últimos 7 dias. SFC: no máximo 1x por mês;
 *     com sinal (a verificação completa mais recente, depois do último SFC, viu programas fechando sozinhos, telas azuis ou erros de disco/sistema),
 *     no máximo 1x por semana (sinais: programas que fecharam sozinhos, telas azuis, erros de disco ou do sistema de
 *     arquivos, atualizações falhando). Recusar o UAC conta como tentativa: espera 7 dias na unidade e 30 dias no SFC (a
 *     cadência de cada uma); o "Agora não" do cartão segura o pedido por 7 dias. Corte (ou cancelamento pedido) não conta
 *     como feita, mas espera 3 dias.
 *   - defragLast(eventos): a última otimização que o Windows fez em cada unidade (eventos 258 do Defrag; o texto muda com
 *     o idioma, mas a letra vem sempre como "(C:)").
 *   - toolText(bytes): a saída de uma ferramenta do sistema resumida (o SFC escreve em UTF-16), no máximo 400 letras.
 */
'use strict';

const { t, fmtList, fmtNumber } = require('../i18n.js');

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const text = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : null);
const num = (v) => (finite(v) ? Math.round(v * 100) / 100 : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

/* ======================= Sessões ======================= */

const STAT_KEYS = ['n', 'avg', 'min', 'max', 'p50', 'p95', 'p99'];
function stats(s) {
  const o = obj(s);
  if (!o) return null;
  const out = {};
  for (const k of STAT_KEYS) if (finite(o[k])) out[k] = num(o[k]);
  return Object.keys(out).length ? out : null;
}
/** Números (e textos curtos) de um objeto pequeno, um nível só: o detalhe do gargalo, o FPS. */
function flat(o, depth = 1) {
  const src = obj(o);
  if (!src) return null;
  const out = {};
  for (const [k, v] of Object.entries(src).slice(0, 24)) {
    if (finite(v)) out[k.slice(0, 30)] = num(v);
    else if (typeof v === 'boolean') out[k.slice(0, 30)] = v;
    else if (typeof v === 'string') out[k.slice(0, 30)] = v.slice(0, 80);
    else if (depth > 0 && obj(v)) out[k.slice(0, 30)] = flat(v, depth - 1);
  }
  return out;
}
/** O FPS da sessão: os números, mais o que o sismógrafo guardou (a distribuição dos quadros e as mudanças de ritmo). */
function quadros(fps) {
  const out = flat(fps);
  if (!out) return null;
  const d = obj(fps.dist);
  if (d && finite(d.n) && Array.isArray(d.c)) out.dist = { d: 100, n: d.n, min: num(d.min), max: num(d.max), c: d.c.slice(0, 200).filter((c) => Array.isArray(c) && finite(c[0]) && finite(c[1])).map(([m, n]) => [m, n]) };
  const troca = (x) => ({ s: num(x.s), antes: num(x.antes), depois: num(x.depois), ...(finite(x.durou) ? { durou: x.durou } : {}) });
  if (Array.isArray(fps.trocas)) out.trocas = fps.trocas.slice(0, 12).filter(obj).map(troca);
  if (obj(fps.engasgos)) out.engasgos = troca(fps.engasgos);
  return out;
}
function finding(f) {
  const o = obj(f);
  if (!o || typeof o.id !== 'string') return null;
  return { id: o.id.slice(0, 40), severity: text(o.severity, 10) || 'info', title: text(o.title, 160) || '', detail: text(o.detail, 600) || '',
    evidence: list(o.evidence, 8).filter((e) => typeof e === 'string').map((e) => e.slice(0, 240)), limits: list(o.limits, 4).filter((e) => typeof e === 'string').map((e) => e.slice(0, 240)),
    confidence: finite(o.confidence) ? Math.round(o.confidence) : null };
}

/**
 * O resumo eterno de uma sessão gravada (o mesmo formato que a sala desenha). Aceita o registro da sala
 * ({ id, name, startedAt, endedAt, profile, auto, gameId, report, timeline?, fpsSeries? }); devolve null sem relatório.
 */
function sessionResumo(record) {
  const r = obj(record);
  const rep = r && obj(r.report);
  if (!rep || typeof r.id !== 'string' || !r.id) return null;
  const meta = obj(rep.meta) || {};
  const startedAt = finite(r.startedAt) ? r.startedAt : finite(meta.startedAt) ? meta.startedAt : null;
  const endedAt = finite(r.endedAt) ? r.endedAt : finite(meta.endedAt) ? meta.endedAt : null;
  const game = obj(rep.game) && typeof rep.game.name === 'string' ? rep.game.name.slice(0, 80) : null;
  const summary = {};
  for (const k of ['cpu', 'maxCore', 'mem', 'gpu', 'temp', 'gpuTemp']) { const s = stats(obj(rep.summary) && rep.summary[k]); if (s) summary[k] = s; }
  const b = obj(rep.bottleneck);
  const background = obj(rep.background) || {};
  const bg = (x) => (obj(x) && typeof x.name === 'string' ? { name: x.name.slice(0, 80), avg: num(x.avg), presence: num(x.presence) } : null);
  return {
    id: r.id.slice(0, 80), name: text(r.name, 80), startedAt, endedAt, durationS: finite(meta.durationS) ? Math.round(meta.durationS) : startedAt != null && endedAt != null ? Math.round((endedAt - startedAt) / 1000) : null,
    profile: text(r.profile, 20), auto: r.auto === true, gameId: text(r.gameId, 80), game, ...(obj(r.forja) ? { forja: flat(r.forja) } : {}),
    report: {
      meta: flat(meta), summary, game: game ? { name: game, seconds: finite(rep.game.seconds) ? Math.round(rep.game.seconds) : null } : null,
      foreground: list(rep.foreground, 8).filter((x) => obj(x) && typeof x.name === 'string').map((x) => ({ name: x.name.slice(0, 80), seconds: finite(x.seconds) ? Math.round(x.seconds) : 0, isGame: x.isGame === true })),
      findings: list(rep.findings, 12).map(finding).filter(Boolean),
      bottleneck: b ? { verdict: text(b.verdict, 30), label: text(b.label, 120), explain: text(b.explain, 400), limiter: text(b.limiter, 30), gpu: flat(b.gpu), cpu: flat(b.cpu) } : null,
      background: { cpu: bg(background.cpu), gpu: bg(background.gpu) },
      fps: quadros(rep.fps), overhead: flat(rep.overhead),
      conclusion: text(rep.conclusion, 400) || '', limits: text(rep.limits, 400) || ''
    }
  };
}

/** O cartão da lista da sala Sessões, de um evento 'sessao' (e o resumo migrado, se a sessão antiga não tinha). */
function sessionCard(event, extra = null) {
  const d = obj(event && event.data) || {};
  const resumo = obj(d.resumo) || obj(extra);
  const rep = resumo && obj(resumo.report);
  const fps = rep && obj(rep.fps);
  const findings = rep ? list(rep.findings, 12).filter((f) => obj(f) && f.severity !== 'info').slice(0, 3).map((f) => ({ title: text(f.title, 160) || '', severity: text(f.severity, 10) || 'warn' })) : [];
  return {
    id: text(d.id, 80), at: event && event.at, name: (resumo && resumo.name) || text(d.name, 80) || null, game: (resumo && resumo.game) || text(d.game, 80) || null,
    startedAt: (resumo && resumo.startedAt) ?? (finite(d.from) ? d.from : null), endedAt: (resumo && resumo.endedAt) ?? (finite(d.to) ? d.to : null),
    durationS: (resumo && resumo.durationS) ?? (finite(d.from) && finite(d.to) ? Math.round((d.to - d.from) / 1000) : null),
    profile: (resumo && resumo.profile) || null, auto: resumo ? resumo.auto === true : false,
    fpsAvg: fps && finite(fps.avgFps) ? fps.avgFps : obj(d.fps) && finite(d.fps.avg) ? d.fps.avg : null,
    conclusion: rep ? rep.conclusion || '' : '', findings, verdict: text(d.verdict, 30), hasResumo: Boolean(rep), migrada: d.migrada === true
  };
}

/*
 * A sessão foi de jogo? A mesma detecção do Cortex (isGame = createIsGame: biblioteca pelo nome do executável,
 * classifyForeground e os nomes que a sonda já aprendeu em 'cortex.jogos-vistos'), mais: o relatório nomeou o jogo,
 * a sessão automática do observador de jogos (gameId), programa em tela cheia ou janela sem borda que não é player nem
 * ferramenta conhecida, e primeiro plano nulo (regra global: nulo = jogo), inclusive sem amostra nenhuma de primeiro
 * plano (sonda desligada). `focus` = { probes, nulo, telaCheia: [{ name, n }] }, contado pela sala na gravação.
 */
let SessionRules = null;
function sessionIsGame(record, isGame = () => false) {
  const r = obj(record) || {};
  const rep = obj(r.report) || {};
  if (obj(rep.game) && rep.game.name) return true;
  if (typeof r.gameId === 'string' && r.gameId) return true;
  const fg = list(rep.foreground, 20).filter((x) => obj(x) && typeof x.name === 'string');
  const total = fg.reduce((s, x) => s + (finite(x.seconds) ? x.seconds : 0), 0);
  const safeIsGame = (name) => { try { return Boolean(isGame(name)); } catch { return false; } };
  if (fg.some((x) => x.isGame === true || ((finite(x.seconds) ? x.seconds : 0) >= 0.2 * total && safeIsGame(x.name)))) return true;
  const focus = obj(r.focus);
  if (focus && finite(focus.probes) && focus.probes > 0) {
    if (finite(focus.nulo) && focus.nulo >= 0.5 * focus.probes) return true;
    if (!SessionRules) SessionRules = require('../session.js');
    if (list(focus.telaCheia, 20).some((x) => obj(x) && typeof x.name === 'string' && finite(x.n) && x.n >= 0.3 * focus.probes && SessionRules.classifyForeground({ name: x.name, path: null, fullscreen: true }).isGame)) return true;
    return false;
  }
  return fg.length === 0; // sem nenhuma amostra de primeiro plano: conta como jogo (nulo = jogo)
}

/* ======================= Laboratório ======================= */

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function labDelta(before, after) {
  const b = obj(before) || {};
  const a = obj(after) || {};
  const ev = {};
  for (const [key, value] of Object.entries(obj(a.evidence) || {})) if (!same(value, (obj(b.evidence) || {})[key])) ev[key] = value;
  const had = new Set(Array.isArray(b.tabu) ? b.tabu : []);
  const tabu = (Array.isArray(a.tabu) ? a.tabu : []).filter((key) => typeof key === 'string' && !had.has(key));
  return Object.keys(ev).length || tabu.length ? { evidence: ev, tabu } : null;
}
function labFold(records) {
  const rows = (Array.isArray(records) ? records : []).filter((r) => r && obj(r.data)).sort((x, y) => x.id - y.id);
  let start = 0;
  rows.forEach((r, i) => { if (r.data.recomeco) start = i + 1; });
  const live = rows.slice(start);
  const ordered = [...live.filter((r) => r.data.origem === 'migrada'), ...live.filter((r) => r.data.origem !== 'migrada')];
  const evidence = {};
  const tabu = [];
  const n = (e) => (obj(e) && finite(e.n) ? e.n : 0);
  for (const r of ordered) {
    for (const [key, value] of Object.entries(obj(r.data.evidence) || {})) if (!(key in evidence) || n(value) >= n(evidence[key])) evidence[key] = value;
    for (const key of Array.isArray(r.data.tabu) ? r.data.tabu : []) if (typeof key === 'string' && !tabu.includes(key)) tabu.push(key);
  }
  return { evidence, tabu };
}
const signedPct = (v) => (finite(v) ? `${fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })}%` : '—');
/** A frase da rodada (a mesma do resultado na sala Laboratório). */
function labHeadline(result) {
  const r = obj(result) || {};
  if (r.restoreFailed) return t('cortex.salas.naoConseguiVoltarPlanoOriginal');
  if (r.status === 'cancelled') return t('cortex.salas.canceladoVoceTudoVoltouOriginal');
  if (r.status === 'aborted') return t('cortex.salas.interrompido', { motivo: text(r.reason, 160) || t('cortex.ciclo.motivoDesconhecido') });
  if (obj(r.combination) && r.combination.verdict === 'melhorou') return t('cortex.salas.ganhoRealConfirmado', { compositeDelta: signedPct(r.combination.compositeDelta) });
  if (list(r.arms, 64).some((arm) => obj(arm) && arm.verdict === 'melhorou')) return t('cortex.salas.houveSinalGanhoMasConfirmacao');
  return t('cortex.salas.nadaMudouAcimaRuidoNeste');
}
/** A linha do histórico de uma rodada (sem o registro completo, sem caminhos). */
function labRun(result, origem) {
  const r = obj(result) || {};
  return { at: finite(r.startedAt) ? r.startedAt : null, headline: labHeadline(r), verdict: (obj(r.combination) && text(r.combination.verdict, 20)) || (r.status === 'completed' ? 'sem-diferenca' : 'inconclusivo'),
    arms: list(r.arms, 64).length, combos: list(r.combos, 16).length, autonomy: r.autonomy === 'autonomo' ? 'autonomo' : 'assistido', adopted: Boolean(r.adopted), status: text(r.status, 20),
    restoreFailed: r.restoreFailed === true, goal: text(r.goal, 20), origem: text(origem, 20) || 'pessoa' };
}

/* ======================= Saúde ======================= */

const DAY_MS = 24 * 60 * 60 * 1000;
const CUT_WAIT_MS = 3 * DAY_MS;
const HEALTH_SKILLS = ['otimizar-unidade', 'sfc'];
// Achados da verificação completa que pedem o SFC antes do mês (os mesmos que o plano liga a "Reparar o Windows").
// 'crashes' são programas que fecharam sozinhos (não travamentos do sistema); 'tela-azul' é o travamento do sistema.
const SFC_SIGNALS = {
  get crashes() { return t('cortex.saude.sinal.crashes'); }, get 'tela-azul'() { return t('cortex.saude.sinal.telaAzul'); }, get 'disco-ntfs'() { return t('cortex.saude.sinal.ntfs'); },
  get 'disco-erros'() { return t('cortex.saude.sinal.disco'); }, get 'update-falhou'() { return t('cortex.saude.sinal.update'); }
};
const HEALTH_LABEL = { get 'otimizar-unidade'() { return t('cortex.saude.nome.unidade'); }, get sfc() { return t('cortex.saude.nome.sfc'); } };
function healthDue({ skill, target = null, now, history = [], windowsLast = {}, deep = null } = {}) {
  if (!HEALTH_SKILLS.includes(skill) || !finite(now)) return { due: false, at: null, why: '' };
  const all = (Array.isArray(history) ? history : []).filter((e) => e && obj(e.data) && e.data.skill === skill && (skill !== 'otimizar-unidade' || e.data.target === target) && finite(e.at));
  const isCut = (e) => e.data.cortada === true || e.data.status === 'cortada' || e.data.status === 'cancelamento-pedido';
  const mine = all.filter((e) => !isCut(e));
  const last = mine.reduce((m, e) => Math.max(m, e.at), -Infinity);
  // Cortada (ou cancelamento pedido): não conta como feita, mas espera CUT_WAIT antes de tentar de novo (m-5).
  const lastCut = all.filter(isCut).reduce((m, e) => Math.max(m, e.at), -Infinity);
  if (lastCut > -Infinity && lastCut + CUT_WAIT_MS > now && lastCut >= last) return { due: false, at: lastCut + CUT_WAIT_MS, why: t('cortex.saude.motivo.cortadaHaPouco') };
  if (skill === 'otimizar-unidade') {
    const win = obj(windowsLast) && finite(windowsLast[target]) ? windowsLast[target] : -Infinity;
    const at = Math.max(last, win) + 7 * DAY_MS;
    const why = win > last && win > -Infinity ? t('cortex.saude.motivo.windowsOtimizou') : '';
    return { due: at <= now, at: Number.isFinite(at) ? at : now, why: at <= now ? t('cortex.saude.motivo.maisDeUmaSemana') : why };
  }
  const monthly = last + 30 * DAY_MS;
  const d = obj(deep) && finite(deep.at) && deep.at > last ? deep : null;
  const signals = d ? list(d.data && d.data.findings, 200).filter((f) => obj(f) && SFC_SIGNALS[f.id] && f.severity !== 'ok' && f.severity !== 'info').map((f) => SFC_SIGNALS[f.id]) : [];
  if (signals.length) {
    const at = last + 7 * DAY_MS;
    return { due: at <= now, at: Number.isFinite(at) ? at : now, why: t('cortex.saude.motivo.verificacaoViu', { achados: fmtList([...new Set(signals)]) }) };
  }
  return { due: monthly <= now, at: Number.isFinite(monthly) ? monthly : now, why: monthly <= now ? (last > -Infinity ? t('cortex.saude.motivo.maisDeUmMes') : t('cortex.saude.motivo.nuncaConferidos')) : '' };
}
function defragLast(events) {
  const out = {};
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || !finite(e.t) || typeof e.m !== 'string') continue;
    const m = /\(([A-Za-z]):\)/.exec(e.m);
    if (!m) continue;
    const letter = m[1].toUpperCase();
    if (!(letter in out) || e.t > out[letter]) out[letter] = e.t;
  }
  return out;
}
function toolText(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes ?? ''), 'utf8');
  let zeros = 0;
  for (let i = 1; i < Math.min(buf.length, 400); i += 2) if (buf[i] === 0) zeros += 1;
  // O SFC escreve em UTF-16; o resto do console vem em UTF-8 ou na página de código OEM (850 em português).
  const raw = zeros > 20 || (buf.length < 40 && zeros > buf.length / 4) ? buf.toString('utf16le') : require('../../electron/console-text.cjs').decodeConsole(buf);
  const lines = raw.replace(/\r/g, '\n').split('\n').map((l) => l.replace(/[\u0000-\u001f]/g, '').trim()).filter((l) => l && !/^[\s.%\d]+$/.test(l));
  let out = '';
  for (let i = lines.length - 1; i >= 0 && out.length < 400; i -= 1) out = lines[i] + (out ? ` ${out}` : '');
  return out.slice(-400);
}

/** Data do systemd ("Tue 2026-12-01 00:12:03 -03") em ms, ou null ("n/a", vazio). */
function systemdLast(textValue) {
  const m = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?: ([+-]\d{2})(\d{2})?)?/.exec(String(textValue || ''));
  if (!m) return null;
  const tz = m[3] ? `${m[3]}:${m[4] || '00'}` : '';
  const t = new Date(`${m[1]}T${m[2]}${tz}`).getTime();
  return Number.isFinite(t) ? t : null;
}

/*
 * CPU (s) que o trabalho do Windows usou entre duas amostras do PowerShell ({ a, b }, cada uma uma lista, ou um objeto
 * só, de { id, name, cpu, shared }). Entrada com `shared` (o defragsvc num svchost dividido com outros serviços) não
 * conta: a CPU daquele svchost é dos outros serviços também (n2-3); fica só o defrag.exe ou um processo só do defragsvc.
 * O erro que sobra (o serviço trabalhando dentro do svchost dividido sem o defrag.exe) é limitado pelo teto da espera.
 * Processo novo no intervalo conta inteiro; o que saiu não conta; pid reusado (outro nome) não subtrai. Leitura
 * inválida → null (quem chama trata como "não sei").
 */
function workCpuUsed(sample) {
  if (!sample || typeof sample !== 'object') return null;
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const valid = (p) => p && typeof p === 'object' && Number.isFinite(Number(p.id)) && typeof p.cpu === 'number' && Number.isFinite(p.cpu);
  const a = list(sample.a); const b = list(sample.b);
  if (!a.every(valid) || !b.every(valid)) return null;
  const key = (p) => `${Number(p.id)}:${String(p.name || '').toLowerCase()}`;
  const before = new Map(a.map((p) => [key(p), p.cpu]));
  let total = 0;
  for (const p of b) {
    if (p.shared === true) continue;
    const prev = before.get(key(p));
    total += Math.max(0, p.cpu - (prev == null ? 0 : prev));
  }
  return Math.round(total * 100) / 100;
}

module.exports = { workCpuUsed, systemdLast, sessionIsGame, sessionResumo, sessionCard, labDelta, labFold, labHeadline, labRun, HEALTH_SKILLS, HEALTH_LABEL, SFC_SIGNALS, healthDue, defragLast, toolText };
