/*
 * Cortex · o que é comum a todos os ciclos: constantes de tempo e limites, a configuração padrão e as funções puras
 * (sintomas de um episódio ou de uma sessão, a máquina do retrato, o resultado do laboratório, os ajustes do Diário).
 * Também o Cortex desligado (quando a memória não abre). Nada aqui guarda estado.
 */
'use strict';

const Lab = require('../../lab.js');
const { t: txt } = require('../../i18n.js');

const MIN = 60000;
const DAY = 1440 * MIN;
const EXIT_IDLE_SEC = 5; // o mesmo limiar de saída do ritmo (rhythm.js): abaixo disso a pessoa está usando o PC
const ENTER_IDLE_SEC = 600; // o mesmo limiar de entrada do ritmo (rhythm.js): abaixo disso nem olha o primeiro plano
const RHYTHM_MS = { leve: 60000, profundo: 5000 };
const TICK_MS = { leve: 60000, profundo: 15000 };
const FLUSH_MS = { leve: 60000, profundo: 5000 }; // leve: lotes maiores, disco o mínimo possível
const BENCH_ROUNDS = 5;
const REF_MAX_AGE = 30 * DAY; // referência mais velha que isso é refeita
const FG_DEEP_MS = 30000; // no profundo, o primeiro plano (PowerShell) só a cada 30 s; a ociosidade pega a volta antes
// No leve, depois de "tem jogo" ou "não sei", 10 min sem perguntar de novo: a ociosidade do Windows ignora o controle,
// e quem joga com ele parece parado o tempo todo (a consulta pesaria a cada minuto durante o jogo).
const FG_LEVE_BACKOFF_MS = 10 * MIN;
const QUEUE_KINDS = ['lentidao', 'sessao', 'incidente', 'surpresa', 'tela-azul']; // eventos que viram anomalia (e são relidos depois de reiniciar)
const MINE_DAYS = 14;
const GAME_PAD_MIN = 15; // minutos em volta de um minuto com o jogo de culprit que ainda contam como "jogando"
const HOT_MINUTES = 5; // minutos quentes (>= HOT_C) fora de jogo para a temperatura contar como acima do normal
// Sintomas que podem virar curiosidade (os outros sinais dos minutos são carga, e carga alta não é problema em si).
const CURIOUS = { clock_queda: null, temp: 'temp', temp_cpu: 'cpuTemp' };
// Lentidões que o próprio jogo explica (carga esperada); calor e queda de clock durante o jogo continuam abrindo.
const GAME_LOAD = new Set(['cpu', 'mem']);
const BACKUP_LATE_MS = 2 * MIN; // depois de abrir: cópia de segurança se a última tiver mais de 24 h (só disco)
const BACKUP_RETRY_MS = 10 * MIN; // PC ocupado ou com jogo na hora da cópia: tenta de novo depois disso
const QUEUE_MAX = 50;
const LOG_QUIET_MS = 10 * MIN; // o mesmo erro da mesma etapa não enche o registro (o profundo checa a cada 5 s)
const PERMISSIONS = ['observar', 'pedir', 'sozinho'];
const WATCH_MS = 5000;
const HEALTH_IDLE_SEC = 1200; // a manutenção sozinha só começa com o PC parado há 20 min (o corte dela não é garantido) // a verificação do Cortex olha bateria, calor e PC ocupado nesse intervalo (como as rodadas do benchmark)
const RISKS = ['baixo', 'moderado', 'alto'];
const EXTREMO_MODOS = ['sozinho', 'botao'];
const EXTREMO_OFF = Object.freeze({ on: false, modo: 'botao' });
const DEFAULT_CONFIG = { permission: 'observar', maxRisk: 'baixo', chosen: false, recommended: 'observar', emUso: false, extremo: { ...EXTREMO_OFF } };
const riskRank = (r) => RISKS.indexOf(r);
const HOT_C = 80; // o mesmo limite da pré-checagem do laboratório: processador mais quente que isso, espera esfriar
const POINT_MAX_AGE = DAY; // o ponto de restauração criado no "Pode testar" vale por 24 h
const POINT_RENEW_MS = 2 * 60 * MIN; // no "Pode testar", ponto que vence em menos de 2 h é refeito
const HOLD_MAX_MS = 120 * MIN; // teto da espera crescente depois de bloqueios seguidos
const HOLD_MS = 10 * MIN; // depois de um bloqueio passageiro, testes e referências esperam isso antes de tentar de novo
const LAB_PASSING_GUARDS = new Set(['bateria', 'quente', 'ocupado']); // guardas do lab (antes de medir) que passam sozinhas
const PLATFORM_BENCHES = { linux: ['single', 'multi', 'burst', 'frames', 'latency', 'timer', 'memory', 'disk'] }; // rede depende de um roteador acessível e continua indisponível no Linux
// Ritmo de quadros: o trabalho por quadro é calibrado a cada abertura do app (main.cjs), então a referência dele só vale
// na mesma abertura (e não entra nas referências guardadas por 30 dias).
const RUN_SCOPED = new Set(['frames']);
// Testes que não viram referência guardada sozinhos: a rede mede o roteador (muda com quem mais está na rede).
const NO_BACKGROUND_REF = new Set(['network']);
/**
 * Falha antes de medir ou mexer em qualquer coisa: o PC não trabalhou, então não gasta o orçamento do dia. `motivo`
 * (bateria, quente, ocupado) marca um bloqueio passageiro: o mesmo teste dá certo depois.
 */
function noCost(message, motivo) { const e = new Error(message); e.semCusto = true; if (motivo) e.motivo = motivo; return e; }

// ---------- regras puras (exportadas para os testes) ----------

const EPISODE_SYMPTOM = { cpu: 'cpu', memory: 'mem', thermal: 'temp', throttle: 'clock_queda' };
/** Sintoma de uma lentidão fechada pelo brain.js (pelo `kind` do episódio). */
function symptomOfEpisode(episode) {
  return (episode && EPISODE_SYMPTOM[episode.kind]) || null;
}

/**
 * Sintomas que um resumo de sessão abre: o gargalo do NexoBottleneck, as travadas e os quadros caindo. Limite de
 * quadros, equilibrado e 'gpu' (placa no limite com desempenho real: o normal num jogo) não.
 * Com { game: true } (a sessão teve jogo), vale a regra P5: a carga do próprio jogo não abre — processador, memória e
 * a placa no teto de energia (ou junto com o processador) são o jogo trabalhando, e FPS baixo com a placa no máximo é o
 * jogo pesado para ela. Calor, clock baixo da placa, memória de vídeo cheia e travadas continuam abrindo.
 */
const SESSION_GAME_LOAD = new Set(['cpu-thread', 'cpu-total', 'memoria', 'gpu-energia', 'gpu-e-cpu']);
function symptomsOfSession(summary, { game = false } = {}) {
  if (!summary || typeof summary !== 'object') return [];
  const verdict = (summary.bottleneck && summary.bottleneck.verdict) ?? summary.verdict ?? null;
  const ids = new Set((Array.isArray(summary.findings) ? summary.findings : []).map((f) => f && f.id));
  const out = [];
  const gameLoad = game && SESSION_GAME_LOAD.has(verdict);
  if (verdict === 'gpu-calor' || verdict === 'cpu-calor') out.push('temp');
  else if (gameLoad) { /* a carga do jogo: esperada */ } else if (typeof verdict === 'string' && verdict.startsWith('gpu') && verdict !== 'gpu') out.push('gpu');
  else if (verdict === 'cpu-thread' || verdict === 'cpu-total') out.push('cpu');
  else if (verdict === 'memoria') out.push('mem');
  if (ids.has('fps-stutter')) out.push('travadas');
  if (ids.has('fps-low') && !(game && (verdict === 'gpu' || verdict === 'gpu-energia'))) out.push('quadros_ruins');
  return out;
}

/** Só o que é estável no retrato do sistema (o mesmo do canal system:snapshot): nada de uso, livre ou nome do PC. */
function machineOf(snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const text = (v) => (typeof v === 'string' ? v.slice(0, 120) : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const drives = (Array.isArray(s.drives) ? s.drives : []).slice(0, 16).map((d) => ({
    driveLetter: text(d && d.driveLetter), fileSystem: text(d && d.fileSystem), sizeBytes: num(d && d.sizeBytes), model: text(d && d.model)
  }));
  return { operatingSystem: text(s.operatingSystem), cpuModel: text(s.cpuModel), logicalCpuCount: num(s.logicalCpuCount), memoryTotalBytes: num(s.memoryTotalBytes), drives };
}

const LAB_OBSERVED = { melhorou: 'sobe', piorou: 'desce', 'sem-diferenca': 'igual', misto: 'igual' };
/** Resultado do NexoLab.run (um braço só) no vocabulário do motor. Cancelado = interrompido; guarda/erro/inconclusivo lançam. */
function labOutcome(result, knob) {
  if (!result || typeof result !== 'object') throw new Error(txt('cortex.ciclo.laboratorioNaoDevolveuResultado'));
  if (result.status === 'cancelled') return { observed: 'interrompido' };
  if (result.status !== 'completed') throw new Error(txt('cortex.ciclo.laboratorioParou', { motivo: result.reason || txt('cortex.ciclo.motivoDesconhecido') }));
  const arm = (Array.isArray(result.arms) ? result.arms : []).find((a) => a && a.knob === knob);
  if (!arm) throw new Error(txt('cortex.ciclo.laboratorioNaoTestouAjuste', { knob }));
  const observed = LAB_OBSERVED[arm.verdict];
  if (!observed) throw new Error(txt('cortex.ciclo.medicaoSemEvidencia'));
  const strong = (observed === 'sobe' || observed === 'desce') && arm.verdict !== 'misto'
    && ((result.combination && result.combination.verdict === arm.verdict) || Object.values(arm.results || {}).some((r) => r && r.verdict === arm.verdict && r.confidence && r.confidence !== 'baixa'));
  return { observed, significant: !!strong };
}

/** Eventos do mapa de um resultado do lab: em cada braço, cada teste medido apoia ou derruba a aresta ajuste → teste. */
function labMapEvents(result, at) {
  const out = [];
  for (const arm of (result && Array.isArray(result.arms) ? result.arms : []).slice(0, 64)) {
    if (!arm || typeof arm.knob !== 'string' || !Lab.knob(arm.knob)) continue;
    for (const [bench, r] of Object.entries(arm.results && typeof arm.results === 'object' ? arm.results : {})) {
      if (!Lab.BENCHES.includes(bench) || !r) continue;
      const sure = r.confidence && r.confidence !== 'baixa';
      const kind = (r.verdict === 'melhorou' || r.verdict === 'piorou') && sure ? 'experimento-a-favor' : r.verdict === 'sem-diferenca' && sure ? 'experimento-contra' : null;
      if (kind) out.push({ edgeId: `ajuste:${arm.knob}>bench:${bench}`, kind, at, value: finite(arm.value) ? arm.value : null, deltaPct: finite(r.deltaPct) ? Math.round(r.deltaPct * 10) / 10 : null, origem: 'laboratorio' });
    }
  }
  return out;
}

// ---------- lembrar: consultas à memória ----------

const COLUMN = { cpu: 'cpu', mem: 'mem', disk: 'disk', gpu: 'gpu', temp: 'temp', temp_cpu: 'cpuTemp', clock_queda: 'clockRatio' };
const MIN_RISE = { cpu: 15, mem: 10, disk: 15, gpu: 15, temp: 8, cpuTemp: 8, clockRatio: 0.1 };
const EPISODES_MAX = 12;
const ROWS_MAX = 400;
const BASE_MIN = 60; // minutos de referência antes da janela de cada lentidão
const LEAD_MIN = 10; // quanto antes do sintoma ainda conta como "começou antes"
const WINDOW_MAX_MIN = 120; // janelas longas (curiosidade de 14 dias) olham só o fim
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const valueOf = (row, col) => (finite(row[col]) ? (col === 'clockRatio' ? 1 - row[col] : row[col]) : null);

/** Cortex desligado (a memória não abriu): tudo responde, nada acontece. */
const MEMORIA_FECHADA = new Set(['abrindo', 'semPasta', 'ilegivel', 'naoAbriu']);
/** Por que a memória não está aberta, no idioma de agora (o erro técnico vai para o registro). */
function porqueDaMemoria(opened) {
  const { motivo, detalhe } = opened || {};
  return MEMORIA_FECHADA.has(motivo) ? txt(`cortex.memoria.${motivo}`, { detalhe }) : txt('cortex.ciclo.memoriaIndisponivel');
}
function disabled(opened) {
  const nothing = () => undefined;
  return {
    ativo: false,
    observeMinute: nothing, observeEvent: nothing, observeSession: nothing, importLegacy: () => ({ ok: false }),
    tick: async () => {}, checkRhythm: async () => ({ state: 'leve', changed: false, reason: txt('cortex.ciclo.cortexDesligado') }), start: async () => {}, stop: nothing, cancelActive: () => false,
    settings: () => ({ ...DEFAULT_CONFIG, ativo: false, semInterrupcoes: { on: false, desde: null, ultimo: null } }), setSettings: () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }),
    approve: async () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }), deny: () => false,
    armExtremo: async () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }), testNow: async () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }), list: () => [], get: () => null,
    observeDeep: () => false, observeQuick: () => ({ ok: false }), views: () => null, toolAsk: () => null,
    horasLigado: () => [], observePlan: () => false, observeOptimization: () => false, proposals: () => ({ at: null, items: [] }), discoveries: () => ({ at: null, tried: null, ativo: false, items: [] }), answerTool: () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }),
    // Sem a memória, a sala Sessões mostra o armazenamento local (items null) e a migração espera a próxima abertura.
    sessionsPage: () => ({ items: null, next: null, total: 0 }), sessionGet: () => null, gameSessionsSince: () => null, migrateSessions: () => ({ ok: false, migrated: 0 }),
    // Sem a memória, o laboratório usa a cópia local que a tela manda (como antes) e a migração espera.
    labMemory: () => ({ ok: false, migrated: false, evidence: {}, tabu: [], runs: [], totalRuns: 0 }), labRemember: () => false,
    labForRun: (local) => { const l = local && typeof local === 'object' ? local : {}; const c = Lab.sanitizeMemory(l.evidence, l.tabu); return { evidence: c.evidence, tabu: c.tabu, eternal: false }; }, labRestart: () => false, migrateLab: () => ({ ok: false, migrated: 0 }),
    observeHealth: () => false, healthView: async () => ({ items: [], next: [], permission: 'observar', needsAdmin: null, ativo: false }),
    stats: () => ({ ativo: false, motivo: porqueDaMemoria(opened) }),
    lembrar: () => [], vetoresPendentes: () => [], guardarVetores: () => 0, sintesePronta: () => null, retrato: () => null, jornal: () => null, jornalLido: () => false, sentir: () => null, tom: () => null, repouso: () => ({ itens: [], humor: null, proximo: null, hoje: 0, max: 0, ativo: false }),
    observeIncidente: () => null, incidentes: () => [], linhaDoTempo: () => null, observeWhea: () => 0, antesDaParada: () => [], consultar: async () => ({ erro: porqueDaMemoria(opened) }), paginaDaMemoria: () => ({ erro: porqueDaMemoria(opened) }),
    coordenador: () => ({ hoje: 0, max: 0, foco: null, ativo: false }), coordenar: async () => null, encerrarParadas: () => 0,
    metodos: () => ({ itens: [], max: 0, catalogo: [] }), adotarMetodo: () => false, ajustarMetodos: () => false, testarMetodo: async () => null,
    convites: () => ({ itens: [], testando: null }), responderConvite: async () => ({ ok: false, reason: txt('cortex.ciclo.cortexEstaDesligadoMemoriaDele') }), responderColateral: () => ({ ok: false }),
    rhythm: () => ({ state: 'leve', reason: txt('cortex.ciclo.cortexDesligado'), at: null, testando: null }),
    _act: async () => null
  };
}

/**
 * Ajustes (ids do catálogo do laboratório, só os de `knobs`) que um registro do Diário mexeu: o id do registro, ou o
 * nome do ajuste no título, no detalhe ou na lista de títulos (sem acento e sem maiúsculas; nome curto demais não vale,
 * para "Boost" não casar com qualquer frase).
 */
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const knobNameCache = new Map();
function diarioKnobs(d, knobs) {
  const out = new Set();
  if (!d || typeof d !== 'object' || !Array.isArray(knobs)) return out;
  if (typeof d.id === 'string' && knobs.includes(d.id)) out.add(d.id);
  const text = semAcento([d.title, d.detail, ...(Array.isArray(d.titles) ? d.titles : [])].filter((x) => typeof x === 'string').join(' | '));
  if (!text) return out;
  const hits = [];
  for (const id of knobs) {
    if (!knobNameCache.has(id)) knobNameCache.set(id, semAcento((Lab.knob(id) || {}).label));
    const name = knobNameCache.get(id);
    if (name.length >= 8 && text.includes(name)) hits.push({ id, name });
  }
  // Nome que é pedaço de outro nome achado ("… dos núcleos" contém "…") só conta se aparecer sozinho no texto.
  for (const h of hits) {
    const longer = hits.filter((o) => o !== h && o.name.includes(h.name));
    if (!longer.length || text.split(h.name).length - 1 > longer.reduce((n, o) => n + text.split(o.name).length - 1, 0)) out.add(h.id);
  }
  return out;
}

/** A sessão guardada é de jogo? Com `jogo` ({ id, nome }), é deste jogo? */
function sessaoDoJogo(data, jogo) {
  if (!data?.game || !jogo) return Boolean(data?.game);
  return (Boolean(jogo.id) && data.resumo?.gameId === jogo.id) || (Boolean(jogo.nome) && data.game.toLowerCase() === jogo.nome.toLowerCase());
}

module.exports = {
  sessaoDoJogo,
  MIN, DAY, EXIT_IDLE_SEC, ENTER_IDLE_SEC, RHYTHM_MS, TICK_MS, FLUSH_MS, BENCH_ROUNDS, REF_MAX_AGE, FG_DEEP_MS,
  FG_LEVE_BACKOFF_MS, QUEUE_KINDS, MINE_DAYS, GAME_PAD_MIN, HOT_MINUTES, CURIOUS, GAME_LOAD, BACKUP_LATE_MS,
  BACKUP_RETRY_MS, QUEUE_MAX, LOG_QUIET_MS, PERMISSIONS, WATCH_MS, HEALTH_IDLE_SEC, RISKS, EXTREMO_MODOS,
  EXTREMO_OFF, DEFAULT_CONFIG, riskRank, HOT_C, POINT_MAX_AGE, POINT_RENEW_MS, HOLD_MAX_MS, HOLD_MS,
  LAB_PASSING_GUARDS, PLATFORM_BENCHES, RUN_SCOPED, NO_BACKGROUND_REF, noCost, EPISODE_SYMPTOM, symptomOfEpisode,
  SESSION_GAME_LOAD, symptomsOfSession, machineOf, LAB_OBSERVED, labOutcome, labMapEvents, COLUMN, MIN_RISE,
  EPISODES_MAX, ROWS_MAX, BASE_MIN, LEAD_MIN, WINDOW_MAX_MIN, finite, valueOf, disabled, semAcento, knobNameCache,
  diarioKnobs
};
