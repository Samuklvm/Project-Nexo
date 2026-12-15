/*
 * Cortex — o ciclo no processo principal. Recebe o que a tela observa (minutos, lentidões, sessões, resultados do lab),
 * grava tudo na memória eterna, abre investigações e dá um passo de cada uma por tique; executa as ações que o motor
 * pede (lembrar, esperar, medir, intervir) com o laboratório como braço; muda de ritmo (leve/profundo) e corta o que
 * estiver rodando quando a pessoa volta.
 *
 * Sem Electron aqui: tudo o que é do sistema vem injetado (createCortex deps). O main.cjs só monta as dependências.
 *
 *   createCortex({ memory, labRun, labCancel, bench, quiet?, sample?, restorePoint?, platform?, isGame?, rhythm, idleSec, gameInForeground, onBattery, busy, now, emit, log })
 *     memory     resultado de createMemory ({ ok, memory } | { ok: false, error }) ou a própria memória
 *     labRun     (opts) => Promise<resultado do NexoLab.run>   (o main já põe o signal de cancelamento)
 *     labCancel  () => void                                     (marca o signal da execução do Cortex)
 *     bench      (modo) => Promise<number>  (pontuação: maior = melhor);  quiet () => Promise<{ ok }> (opcional)
 *     sample     () => Promise<{ tempC, onBattery }> (opcional): medir e referência esperam na bateria ou acima de 80 °C
 *     restorePoint () => Promise<{ ok, note }> (opcional): só no "Pode testar" de ajuste acima do risco baixo
 *     platform   'win32' | 'linux' (padrão: process.platform): só ajustes de Lab.spaceFor e testes que existem aqui
 *     isGame     (nome do processo) => boolean (opcional): o culprit é um jogo? (biblioteca de jogos + session.js). Lentidão
 *                de processador/memória cujo culprit é o jogo fica na memória, mas não abre investigação (a carga do
 *                jogo é esperada); e os minutos de jogo não contam na pergunta "essa correlação tem explicação?".
 *     busy       () => boolean | Promise<boolean>  (lab da pessoa, análise profunda, teste com reinício, benchmark)
 *     emit       (canal, dados) => void   ('cortex:update' quando uma investigação ou o ritmo muda)
 *     log        ({ source: 'cortex', level, message, context: { etapa } }) => void
 *
 * Ritmo: no leve checa a cada 60 s e só consulta o primeiro plano com o PC parado há 10 min (depois de "tem jogo" ou
 * "não sei", espera 10 min para perguntar de novo, até a pessoa mexer); no profundo checa a
 * ociosidade a cada 5 s e o primeiro plano a cada 30 s. Leve: grava, abre/anexa, forja, lembra (consultas com limite) e
 * pensa, 1 passo por investigação. Profundo: também mede e intervém, minera correlações 1x/dia, faz a cópia de
 * segurança e a limpeza da câmera (o dia é marcado antes: o que falhar só tenta de novo amanhã; ~2 min depois de abrir
 * o app a cópia também é feita se a última tiver mais de 24 h, mesmo sem profundo, mas só com o PC livre: nada ocupado
 * e sem jogo em primeiro plano — jogo, ou consulta que falha, tenta de novo a cada 10 min; "não sei" (Wayland) deixa), e guarda referências dos testes (meta 'cortex.ref.<teste>', no máximo uma por tique
 * e só num tique sem outro passo andando, de todo teste do mapa que existe neste sistema, menos o ritmo de quadros, que
 * só vale na abertura, e a rede, que depende do roteador e não do PC parado). Referência recusada (bateria, processador
 * quente, outro programa usando o processador, teste que falhou) vai para o registro, no máximo 1 vez por dia por motivo
 * (meta 'cortex.ref-recusa.<motivo>'). Medir = 5 rodadas contra a referência; sem referência (ou com mais
 * de 30 dias) as rodadas viram a referência e o resultado é 'sem-referencia' (o motor grava 'invalido', sem prova, e
 * não conta como feito: o mesmo teste é refeito depois, já com a referência; referências não contam como teste concluído).
 * cancelActive(): o lab/benchmark/análise da pessoa corta o teste do Cortex. A fila de anomalias de eventos gravados
 * sobrevive a reiniciar (meta 'cortex.ultima-anomalia').
 * Configuração { permission, maxRisk, chosen } em memory.setMeta('cortex.config') e num registro 'ajuste' a cada escolha
 * da pessoa (setSettings vem da tela ou de um pedido claro na Conversa: chosen = true). Antes da primeira escolha, o
 * padrão segue o recomendado: IA na nuvem conectada (deps.iaConnected) → 'sozinho' (teto baixo, já testando, decisão
 * do Samuel em 08/12/2026); senão → 'observar'. A flag legada 'ia-local.aceita' não muda nada.
 * Sem interrupções (fatia 4, ideia 1): chave da pessoa, separada da permissão ('cortex.silencio' na memória). Ligada, o
 * Cortex não chama a atenção sozinho (a tela passa os avisos por src/cortex/portao.js e guarda tudo para um resumo);
 * o trabalho já autorizado continua, e um pedido guardado nunca vale como "sim". settings().semInterrupcoes =
 * { on, desde, ultimo: { desde, ate } | null } (o último período, para o resumo de quando ela volta).
 * emUso (só fora do "Só observar"): a pessoa pediu na Conversa para o Cortex continuar testando mesmo com ela usando o
 * PC. O ritmo deixa de exigir o PC parado (a ociosidade conta como suficiente), mas jogo em primeiro plano, bateria,
 * calor, outro programa pesado e o lab/benchmark/análise da pessoa continuam bloqueando e cortando. A verificação
 * completa (~10 min de carga) e as manutenções seguem exigindo o PC parado de verdade. 'sozinho' é sempre teto baixo
 * e não pede a frase; a frase (NexoLab.CONSENT_PHRASE) só é exigida para 'pedir' com teto acima de baixo.
 * Contagem: medições e experimentos de ajuste executados no dia (hora local) em memory meta 'cortex.testes', para exibição;
 * análises e manutenções não contam como testes, e a contagem não limita quantos podem ser feitos. Falha antes de medir ou de mexer (bateria, processador quente,
 * ajuste/teste que não existe neste sistema, sem ponto de restauração, guarda da pré-checagem do lab) não conta.
 * Bloqueio passageiro (bateria, processador quente, outro programa usando o processador, guarda do lab antes de medir por
 * bateria/calor/carga, ponto de restauração vencido) não é falha: a ação volta ao motor como 'interrompido' com o motivo
 * (não conta como feita) e, menos o do ponto (que pede a autorização de novo), segura testes e referências por
 * HOLD_MS (ctx.hold → pausa 'espera'). O "Pode testar" renova o ponto se faltar menos de 2 h para ele vencer.
 * Ajuste acima do risco baixo: só com o ponto de restauração criado no "Pode testar" (approve; meta 'cortex.ponto',
 * vale 24 h). O Cortex nunca cria ponto (nem abre o UAC) sozinho.
 * Curiosidade (correlação nova sem investigação do sintoma): só para sintoma que é problema — queda de clock, ou
 * temperatura acima do normal da máquina (pelo menos 5 min a HOT_C ou mais fora de jogo) — e só se a correlação continua
 * de pé sem os minutos de jogo (culprit = jogo, com 15 min de folga em volta). Carga alta (processador, memória, placa
 * de vídeo, disco) não é problema em si e nunca abre curiosidade. A relação nova fica no mapa de todo jeito.
 * Toda exceção vai para log com source 'cortex' e o Cortex segue; memória que não abre → Cortex desligado (no-op).
 *
 * Pedidos de instrumento (fora das investigações): no máximo um aberto por tipo ('analise', 'proposta'); pedido sem
 * resposta vence em TOOL_ASK_TTL (3 dias) e pode ser feito de novo. A autorização só é gasta por um teste que terminou.
 *
 * Habilidades da Análise e otimização (regras puras em skills.cjs):
 *   deepRun  () => Promise<relatório> (opcional): a análise profunda como instrumento. No profundo, num tique sem outro
 *            passo nem referência a fazer, sem análise nas últimas 24 h, no máximo 1 por dia sozinho (meta
 *            'cortex.analise.dia', marcado antes de rodar), na tomada e
 *            com o processador abaixo de HOT_C. 'observar' não roda (são ~10 min de carga, não uma medição curta);
 *            'pedir' pede antes (pedido sem investigação, origem 'instrumento'); 'sozinho' roda. A pessoa voltar (ritmo
 *            leve), ou o lab/benchmark/análise dela, corta pelo deepCancel.
 *            Enquanto roda (cerca de 10 min), a cada WATCH_MS (5 s, deps.watchMs nos testes) olha bateria, calor fora do
 *            normal por 15 s (Skills.heatCut: núcleo da placa de vídeo a 95 °C, ponto quente/junção da memória a 110 °C,
 *            processador acima do Tj máx. do modelo ou no Tj máx. com o clock desabando; HOT_C = 80 °C é só a trava de
 *            começar) pelos sensores (deps.deepHeat, sem o sample() a cada volta) e
 *            outro programa ocupando o PC (busy({ ignoreDeep: true }): a análise e os testes dela não contam); o
 *            primeiro que aparecer corta pelo deepCancel e segura testes por HOLD_MS. Todo corte (inclusive a pessoa
 *            voltando) vira uma pausa narrada: pensamento { step: { type: 'pausa', instrumento: 'analise', motivo } },
 *            registro com source 'cortex' e aviso para a tela; a verificação fica para amanhã (o dia já foi marcado).
 *            As travas são olhadas de novo logo antes de marcar o dia; se a análise da pessoa começou nesse meio tempo
 *            ("já está rodando"), o dia volta a ficar livre. Sem a janela do app (deepReady() falso: a carga da placa de
 *            vídeo é desenhada nela), não roda.
 *   deepCancel () => void (opcional).   deepReady () => boolean (opcional, padrão: pode).
 *   observeDeep(relatório, origem): os achados (da pessoa ou do Cortex) viram o evento 'analise-profunda' e relações
 *            do mapa (aresta nova do achado + 'visto'); lembrar 'driver_antigo'/'inicio_pesado' consulta essas análises.
 *   observeQuick(dados, retrato?): cada análise rápida vira o evento 'analise-rapida' (observações e programas mais
 *            pesados, só nomes e números) e um retrato 'maquina' (só se mudou). Abre curiosidade só com problema real
 *            visto nos minutos guardados dos últimos 30 min fora de jogo: processador a HOT_C ou mais por HOT_MINUTES, ou
 *            clock caindo (razão <= 0,75 com o processador acima de 50%) por HOT_MINUTES; nunca por carga alta.
 *   views(): as vistas da parte de análise a partir da memória eterna (lentidões recentes, quem mais atrapalha, a
 *            rotina na semana, o que aprendeu e observações); cache de 60 s.
 *   observePlan(plano): o plano do otimizador vira o evento 'plano-otimizador' (passos, sem os dados internos);
 *   observeOptimization(resultado, escopo): o que a pessoa aplicou (opt:run/opt:fix) e o "depois do reinício"
 *            (opt:after-boot-run) viram eventos 'otimizacao' / 'otimizacao-reinicio', que o Cortex lê.
 *   proposals(): os itens do plano como propostas do Cortex, com a evidência dele (achados da análise, lentidões,
 *            testes que ele fez, o que foi aplicado e conferido depois do reinício). Os ajustes de risco baixo do lab
 *            (energia, que valem na hora e voltam ao original) ele testa no profundo para PROVAR antes de recomendar:
 *            'sozinho' testa, 'pedir' pede antes, 'observar' não; um por tique, cada ajuste no máximo 1 vez em 30 dias,
 *            dentro do orçamento (conta 1). O resultado é o registro 'proposta' (e o evento 'lab', que a tela põe no
 *            Diário de alterações), com restoreFailed quando a volta ao original falhou (o cartão avisa e nunca
 *            recomenda aplicar). Teste cortado (a pessoa voltou) não conta como concluído nem gasta a autorização,
 *            como nas investigações. "Provada" só quando algum ajuste ganhou e nenhum testado piorou.
 *            Aplicar de vez continua sendo da pessoa (botão do plano, com Diário e volta).
 *   Lentidão de processador com culprit que não é jogo vira 'visto' em programa_pesado>cpu (com o nome); lembrar
 *   programa_pesado devolve o culpado mais frequente; a rotina, com pouco histórico de lentidões, olha a grade da
 *   semana (Skills.routineFromHabit).
 *
 * Salas da fase 1 (regras puras em salas.cjs):
 *   Sessões: observeSession guarda o resumo eterno de cada sessão (as séries vão para a câmera); sessionsPage pagina
 *            todas; sessionGet junta resumo e câmera; migrateSessions traz as do armazenamento local uma vez.
 *   Laboratório: labMemory/labRemember/labRestart/migrateLab (registros 'laboratorio' e 'rodada').
 *   Saúde: otimizar unidade e o SFC como habilidades. health = { platform, drives(), windowsLast(),
 *            canElevateSilently(), run(skill, alvo), cancel() } (opcional). No profundo, num tique sem outro passo,
 *            com a cadência de Salas.healthDue, um por tique, na tomada, abaixo de HOT_C,
 *            sem jogo e com o PC livre. 'observar' não roda nem pede; 'pedir' pede num cartão; 'sozinho' roda. Se a
 *            operação pede elevação e o app não consegue elevar sem perguntar (canElevateSilently falso), o Cortex
 *            nunca roda sozinho: vira um cartão (needsAdmin) mesmo em 'sozinho', e o "Pode fazer" devolve runNow para a
 *            tela rodar na hora, com a pessoa na frente (o UAC aparece para ela). O dia de cada habilidade é marcado
 *            antes de rodar (meta 'cortex.saude.dia.<skill>'); a pessoa voltando, a bateria ou o PC ocupado (vigia a
 *            cada WATCH_MS) cortam na hora (health.cancel): o corte não conta como teste concluído e vira uma pausa narrada.
 *            Cada resultado (do Cortex ou da pessoa, observeHealth) vira o evento kind: 'manutencao'.
 */
'use strict';
const Engine = require('./engine.js');
const Raciocinio = require('./raciocinio.js');
const Relations = require('./relations.js');
const Rhythm = require('./rhythm.js');
const Narrate = require('./narrate.js');
const Experiment = require('../experiment.js');
const Skills = require('./skills.cjs');
const Salas = require('./salas.cjs');
const Lab = require('../lab.js');
const Descoberta = require('./descoberta.js');
const Lembrancas = require('./lembrancas.js');
const Voz = require('./voz.js');
const Replay = require('./replay.js');
const CaixaPreta = require('./caixapreta.js');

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
const QUEUE_KINDS = ['lentidao', 'sessao']; // eventos que viram anomalia (e são relidos depois de reiniciar)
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
  if (!result || typeof result !== 'object') throw new Error('o laboratório não devolveu resultado');
  if (result.status === 'cancelled') return { observed: 'interrompido' };
  if (result.status !== 'completed') throw new Error(`o laboratório parou: ${result.reason || 'motivo desconhecido'}`);
  const arm = (Array.isArray(result.arms) ? result.arms : []).find((a) => a && a.knob === knob);
  if (!arm) throw new Error(`o laboratório não testou o ajuste ${knob}`);
  const observed = LAB_OBSERVED[arm.verdict];
  if (!observed) throw new Error(`medição ${arm.verdict || 'sem veredito'}: não vale como evidência`);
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

function createCortex(deps = {}) {
  const now = typeof deps.now === 'function' ? deps.now : Date.now;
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
  const memory = opened && opened.ok === true && opened.memory ? opened.memory : opened && opened.ok === undefined && typeof opened.record === 'function' ? opened : null;
  if (!memory) {
    log('abrir', (opened && opened.error) || 'memória ausente');
    return disabled((opened && opened.error) || 'memória ausente');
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
  const benchesHere = (PLATFORM_BENCHES[platform] || Lab.BENCHES).slice();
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
  let stored = safe('config', readStored, null);
  /** Sem interrupções: { on, desde, ultimo }. Fica fora do 'cortex.config' (ligar não conta como escolher a permissão). */
  function readQuiet() {
    let q = null;
    try { q = JSON.parse(memory.getMeta('cortex.silencio') || 'null'); } catch (_) { q = null; }
    const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const ultimo = q && q.ultimo && num(q.ultimo.desde) && num(q.ultimo.ate) ? { desde: num(q.ultimo.desde), ate: num(q.ultimo.ate) } : null;
    return q && q.on === true ? { on: true, desde: num(q.desde) || now(), ultimo } : { on: false, desde: null, ultimo };
  }
  let quiet = safe('silencio', readQuiet, { on: false, desde: null, ultimo: null });
  function setQuiet(on) {
    const cur = quiet;
    if (cur.on === on) return { ok: true, settings: settings() };
    const next = on ? { on: true, desde: now(), ultimo: cur.ultimo } : { on: false, desde: null, ultimo: { desde: cur.desde || now(), ate: now() } };
    if (!(memory.record('ajuste', { data: { origem: 'cortex.silencio', on } }) > 0) || !memory.setMeta('cortex.silencio', JSON.stringify(next))) {
      log('silencio', 'a chave Sem interrupções não gravou');
      return { ok: false, reason: 'Não consegui gravar a escolha agora.', settings: settings() };
    }
    quiet = next;
    emit({ settings: settings() });
    return { ok: true, settings: settings() };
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
    const base = stored || { permission: recommended, extremo: { ...EXTREMO_OFF }, chosen: false, emUso: false };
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

  let active = null; // { type, interrupted } da ação pesada em andamento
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
  const WAIT_WHAT = { sfc: 'conferir os arquivos do sistema', 'otimizar-unidade': 'otimizar a unidade' };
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
    recordHealth(stopped ? { skill: w.skill, target: p.target, ok: false, cortada: true, resumo: `Cortada: ${p.why}.` }
      : { skill: w.skill, target: p.target, ok: false, status: 'cancelamento-pedido', resumo: `Cancelamento pedido (${p.why}); o Windows pode levar alguns minutos para encerrar.` }, 'cortex');
    const text = stopped ? `Parei de ${p.what}: ${p.why}. Tento de novo outro dia.`
      : `Ao ${p.what}, ${p.why}. Pedi para o Windows parar; ele pode levar alguns minutos para encerrar, e eu não começo nada pesado até ele terminar.`;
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
      endWait(w, 'relogio', `O relógio do PC voltou para trás enquanto eu esperava o Windows terminar de ${WAIT_WHAT[w.skill] || 'trabalhar'}; considero a espera encerrada e volto ao meu trabalho.`);
      return false;
    }
    if (now() - w.since >= cap) {
      endWait(w, 'teto', `Esperei ${Math.round(cap / MIN)} min o Windows terminar de ${WAIT_WHAT[w.skill] || 'trabalhar'} depois que eu pedi para ele parar. Não sei se ele terminou, mas volto ao meu trabalho.`);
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

  function anomalyOf(inv) {
    const row = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === inv);
    return row && row.data ? row.data.anomaly : null;
  }

  /** Lentidões guardadas do mesmo sintoma (as mais recentes), mais a janela da anomalia atual. */
  function episodesFor(symptom, anomaly) {
    const t = now();
    const out = [];
    const win = anomaly && anomaly.window;
    if (win && finite(win.from) && finite(win.to)) out.push({ from: Math.max(win.from, win.to - WINDOW_MAX_MIN * MIN), to: win.to, current: true });
    // As 500 mais novas dos 30 dias (da mais nova para a mais antiga).
    const past = memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 500, order: 'desc' })
      .filter((e) => e.data && symptomOfEpisode(e.data) === symptom && finite(e.data.start) && finite(e.data.end))
      .map((e) => ({ from: Math.max(e.data.start, e.data.end - WINDOW_MAX_MIN * MIN), to: e.data.end, culprit: e.data.culprit || null }));
    for (const ep of past) {
      if (out.length >= EPISODES_MAX) break;
      if (out.some((o) => Math.abs(o.to - ep.to) < 5 * MIN)) continue; // a própria lentidão atual
      out.push(ep);
    }
    return out;
  }

  /** Num episódio: o sinal apareceu? começou a subir antes do sintoma? (null = sem minutos para dizer) */
  function lookEpisode(signal, ep) {
    const rows = memory.minutes({ from: ep.from - (BASE_MIN + LEAD_MIN) * MIN, to: ep.to, limit: ROWS_MAX });
    const inside = rows.filter((r) => r.t >= ep.from - LEAD_MIN * MIN);
    if (signal === 'programa_pesado') {
      const marked = inside.filter((r) => r.culprit && !isGame(r.culprit));
      const own = ep.culprit && !isGame(ep.culprit) ? ep.culprit : null;
      if (!marked.length && !own) return inside.length || ep.culprit ? { present: false } : null;
      const names = [...(own ? [own] : []), ...marked.map((r) => r.culprit)];
      return { present: true, before: marked.length ? marked[0].t < ep.from : null, names };
    }
    const col = COLUMN[signal];
    const base = rows.filter((r) => r.t < ep.from - LEAD_MIN * MIN).map((r) => valueOf(r, col)).filter(finite);
    const ins = inside.filter((r) => finite(valueOf(r, col)));
    if (base.length < 5 || !ins.length) return null;
    const mean = base.reduce((s, v) => s + v, 0) / base.length;
    const sd = Math.sqrt(base.reduce((s, v) => s + (v - mean) ** 2, 0) / base.length);
    const limit = mean + Math.max(2 * sd, MIN_RISE[col]);
    const first = ins.find((r) => valueOf(r, col) >= limit);
    return first ? { present: true, before: first.t < ep.from } : { present: false };
  }

  /** "Rotina": as lentidões deste sintoma costumam cair neste horário? */
  function lookRoutine(eps, symptom) {
    const cur = eps.find((e) => e.current) || eps[0];
    const past = eps.filter((e) => e !== cur);
    if (cur && past.length < 2) {
      // Pouco histórico de lentidões: a rotina da semana (minutos guardados) diz se este horário costuma ser pesado.
      const t = now();
      const habit = Skills.routineFromHabit(symptom, cur.to, memory.minuteBuckets({ from: t - 28 * DAY, to: t }));
      if (habit) return habit;
    }
    if (!cur || past.length < 2) throw new Error('pouco histórico de lentidões para dizer se é rotina');
    const hour = (t) => new Date(t).getHours();
    const near = past.filter((e) => Math.min(Math.abs(hour(e.to) - hour(cur.to)), 24 - Math.abs(hour(e.to) - hour(cur.to))) <= 1).length;
    const frac = near / past.length;
    return { observed: frac >= 0.5 ? 'presente' : 'ausente', significant: past.length >= 3 && (frac >= 0.8 || frac <= 0.2) };
  }

  function remember(target, symptom, anomaly) {
    const eps = episodesFor(symptom, anomaly);
    if (target === 'rotina') return lookRoutine(eps, symptom);
    const fromDeep = Skills.DEEP_SIGNALS.has(target);
    if (!COLUMN[target] && target !== 'programa_pesado' && !fromDeep) throw new Error(`não guardo "${target}" nos minutos`);
    const analyses = fromDeep ? memory.events({ kind: 'analise-profunda', from: now() - 60 * DAY, limit: 200, order: 'desc' }) : null;
    if (fromDeep && !analyses.length) throw new Error('ainda não há análise profunda guardada para saber disso');
    const looks = eps.map((ep) => (fromDeep ? Skills.lookDeep(target, ep, analyses) : lookEpisode(target, ep))).filter(Boolean);
    if (!looks.length) throw new Error('sem minutos guardados em volta das lentidões para comparar');
    const seen = looks.filter((l) => l.present);
    const frac = seen.length / looks.length;
    if (frac >= 0.5) {
      const timed = seen.filter((l) => l.before !== null && l.before !== undefined);
      const before = timed.filter((l) => l.before).length;
      const observed = timed.length ? (before * 2 >= timed.length ? 'antes' : 'depois') : 'presente';
      const out = { observed, significant: looks.length >= 3 && frac >= 0.8 };
      if (target === 'programa_pesado') { const name = Skills.topCulprit(seen.flatMap((l) => l.names || [])); if (name) out.culprit = name; } // "quem mais atrapalha"
      return out;
    }
    return { observed: 'ausente', significant: looks.length >= 3 && frac <= 0.2 };
  }

  const readRef = (mode) => { try { const r = JSON.parse(memory.getMeta(`cortex.ref.${mode}`) || 'null'); return r && Array.isArray(r.values) && finite(r.at) ? r : null; } catch (_) { return null; } };
  const freshRef = (ref, mode) => !!ref && now() - ref.at <= REF_MAX_AGE && (!RUN_SCOPED.has(mode) || ref.abertura === opening);
  function writeRef(mode, values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const ref = { values, median: sorted[Math.floor(sorted.length / 2)], at: now() };
    if (RUN_SCOPED.has(mode)) ref.abertura = opening;
    if (!memory.setMeta(`cortex.ref.${mode}`, JSON.stringify(ref))) { log('referencia', `a referência de ${mode} não gravou`); return false; }
    return true;
  }
  /**
   * Antes de medir: na tomada e com o processador abaixo do limite quente do lab. Nada mediu ainda, então a falha não
   * conta como teste concluído (e a referência só espera, sem marcar o dia como falho).
   */
  async function guardMeasure() {
    if (onBattery()) throw noCost('na bateria o Cortex não mede: espero o PC voltar para a tomada', 'bateria');
    if (typeof deps.sample !== 'function') return;
    const s = await Promise.resolve().then(deps.sample).catch(() => null);
    if (s && s.onBattery) throw noCost('na bateria o Cortex não mede: espero o PC voltar para a tomada', 'bateria');
    if (s && finite(s.tempC) && s.tempC >= HOT_C) throw noCost(`o processador está a ${Math.round(s.tempC)} °C; espero esfriar para medir (limite ${HOT_C} °C)`, 'quente');
  }

  /** Rodadas do teste; null se cortadas (a pessoa voltou, o lab/benchmark/análise dela começou, ficou ocupado ou foi para a bateria). */
  async function rounds(mode) {
    const quiet = typeof deps.quiet === 'function' ? deps.quiet : async () => ({ ok: true });
    const calm = await quiet();
    if (calm && calm.ok === false) throw noCost(calm.motivo === 'disco' ? 'o disco estava ocupado (atualização, antivírus ou outro programa); a medição fica para depois' : 'outro programa estava usando o processador; a medição fica para depois', 'ocupado');
    const out = [];
    const cut = async () => active.interrupted || !deep() || onBattery() || !!(await busy());
    for (let i = 0; i < BENCH_ROUNDS; i++) {
      if (await cut()) return null;
      out.push(Number(await bench(mode)));
      if (await cut()) return null;
    }
    return out;
  }

  /**
   * Medir = 5 rodadas agora contra a referência guardada deste teste (NexoExperiment, mesma regra de ruído). Sem
   * referência, ou com mais de 30 dias: as rodadas viram a referência e o resultado não vale como evidência.
   */
  async function measure(target) {
    const mode = String(target).replace(/^bench:/, '');
    if (!Lab.BENCHES.includes(mode)) throw noCost(`teste desconhecido: ${mode}`);
    if (!benchesHere.includes(mode)) throw noCost(`o teste "${mode}" não existe neste sistema`);
    await guardMeasure();
    const ref = readRef(mode);
    const values = await rounds(mode);
    if (!values) return { observed: 'interrompido' };
    if (!freshRef(ref, mode)) {
      if (!writeRef(mode, values)) throw new Error(`a referência de ${mode} não pôde ser guardada`); // senão mediria de novo para sempre
      return { observed: 'sem-referencia' };
    }
    const r = Experiment.compare(ref.values, values);
    const observed = r.verdict === 'melhorou' ? 'sobe' : r.verdict === 'piorou' ? 'desce' : r.verdict === 'sem-diferenca' ? 'igual' : null;
    if (!observed) throw new Error(`medição ${r.verdict}`);
    const evidenceId = memory.record('trecho', { data: { bench: mode, referencia: ref.values, referenciaEm: ref.at, agora: values, verdict: r.verdict, deltaPct: r.deltaPct, noisePct: r.noisePct } });
    const out = { observed, significant: observed !== 'igual' && r.confidence !== 'baixa' };
    if (evidenceId > 0) out.evidenceId = evidenceId;
    return out;
  }

  /**
   * Testes que um medir pode pedir: todo teste do mapa (causa → teste e ajuste → teste: o forjador prevê medir também o
   * teste ligado a um ajuste), que existe aqui e vale 30 dias. Antes só entravam os de causa → teste, e burst, latency e
   * timer nunca ganhavam referência.
   */
  const measurable = () => [...new Set(map.edges().flatMap((e) => [e.from, e.to]).filter((id) => String(id).startsWith('bench:')).map((id) => id.slice(6)))]
    .filter((b) => Lab.BENCHES.includes(b) && benchesHere.includes(b) && !RUN_SCOPED.has(b) && !NO_BACKGROUND_REF.has(b))
    .sort((a, b) => Lab.BENCHES.indexOf(a) - Lab.BENCHES.indexOf(b));
  /** Referência recusada: o porquê vai para o registro, no máximo 1 vez por dia por motivo (mesmo reabrindo o app). */
  function refusedRef(e, fallback = 'falhou') {
    const motivo = (e && e.motivo) || fallback;
    const key = `cortex.ref-recusa.${motivo}`;
    const day = today();
    if (memory.getMeta(key) === day) return;
    memory.setMeta(key, day);
    log('referencia', `referência não feita: ${(e && e.message) || e}`, 'aviso');
  }
  /**
   * No profundo, uma referência por tique: a que falta ou está velha. Também a de um teste que uma investigação aberta
   * vai medir: qualquer referência feita depois da anomalia vale o mesmo que a primeira medição dela (que viraria a
   * referência), e esperar por ela prendia a referência para sempre quando a investigação só esperava.
   */
  async function buildReference() {
    if (active || !deep() || held() || await heavyHeld() || await busy()) return;
    const day = today();
    const mode = measurable().find((b) => !freshRef(readRef(b), b) && memory.getMeta(`cortex.ref-falhou.${b}`) !== day);
    if (!mode) return;
    try { await guardMeasure(); } catch (e) { refusedRef(e); holdFor(e.motivo); return; } // na bateria ou quente: espera, sem marcar o dia
    active = { type: 'referencia', interrupted: false };
    testRan = true;
    try {
      const values = await rounds(mode);
      if (values && !writeRef(mode, values)) memory.setMeta(`cortex.ref-falhou.${mode}`, day);
    } catch (e) {
      if (!e.semCusto) memory.setMeta(`cortex.ref-falhou.${mode}`, day); // o teste falhou de verdade: tenta de novo amanhã
      refusedRef(e, e && e.motivo ? null : `falhou.${mode}`);
      holdFor(e && e.motivo);
    } finally { active = null; }
  }

  /** Bloqueio passageiro em vigor (motivo) ou null. */
  let hold = null;
  const held = () => (hold && now() < hold.until ? hold.motivo : null);
  /**
   * Cada bloqueio seguido do mesmo motivo espera o dobro (10 min, 20, 40... até 2 h). Um teste que roda de verdade
   * zera a sequência.
   */
  const holdStreak = new Map();
  function holdFor(motivo) {
    if (!motivo || motivo === 'ponto') return;
    const n = holdStreak.get(motivo) || 0;
    holdStreak.set(motivo, n + 1);
    hold = { motivo, until: now() + Math.min(HOLD_MS * 2 ** n, HOLD_MAX_MS) };
  }

  /** O ponto de restauração criado no "Pode testar" (meta 'cortex.ponto' = { at, note }), se ainda vale (24 h). */
  function readPoint() {
    try {
      const p = JSON.parse(memory.getMeta('cortex.ponto') || 'null');
      return p && finite(p.at) && p.at <= now() + MIN && now() - p.at <= POINT_MAX_AGE ? p : null;
    } catch (_) { return null; }
  }

  /**
   * Um braço do lab só com o ajuste pedido (sem combinações e sem adotar: no fim, volta ao original). A permissão
   * (sozinho, ou o pedido aprovado) é o consentimento: o lab confere a frase de novo. Grava o evento 'lab', avisa a tela
   * (Diário de alterações e volta que falhou) e alimenta o mapa.
   */
  async function labArm(knob, allowRisk, needsPoint, point, extra = {}) {
    const knobs = Array.isArray(knob) ? knob : [knob];
    const { combos = 0, autonomy = 'assistido', ...tag } = extra;
    let result;
    try {
      // Pessoa presente (o "Testar agora"): o registro de administrador pode pedir o UAC a ela.
      result = await labRun({ onlyKnobs: knobs, maxArms: knobs.length, combos, autonomy, allowRisk, presente: forcing !== null,
        consent: { acknowledged: true, phrase: Lab.CONSENT_PHRASE }, requireRestorePoint: needsPoint,
        restorePoint: point ? { ok: true, created: false, note: 'criado quando você autorizou o teste' } : null });
    } catch (e) { if (e && typeof e === 'object') e.semCusto = true; throw e; } // o lab nem começou (ex.: já estava rodando)
    safe('lab-mapa', () => {
      for (const k of knobs) {
        const arm = (result && Array.isArray(result.arms) ? result.arms : []).find((x) => x && x.knob === k) || null;
        const info = Lab.knob(k) || {};
        const slim = { origem: 'cortex', knob: k, ...(info.deep ? { label: info.label, risk: info.risk, profundo: true } : {}), status: result && result.status, verdict: arm ? arm.verdict : null, compositeDelta: arm ? arm.compositeDelta ?? null : null,
          restoreFailed: !!(result && result.restoreFailed), comecou: !!(result && result.baseline != null), ...(tag.rodada ? tag.rodada[k] || {} : tag) };
        memory.addEvent({ kind: 'lab', at: now(), data: slim });
        emit({ lab: slim }); // a tela (em qualquer página) registra no Diário de alterações e avisa se a volta falhou
      }
      // O modo extremo manteve a combinação confirmada: a tela põe no Diário de alterações, com volta em um clique.
      if (result && result.adopted) {
        // Ajustes do registro mantidos (laboratório profundo): cada um com o valor de antes, para o Diário reverter.
        const registry = (Array.isArray(result.adopted.registry) ? result.adopted.registry : []).slice(0, 16);
        const adotado = { origem: 'cortex', adotado: { name: String(result.adopted.name || 'Nexo — Ajustado').slice(0, 80), guid: result.adopted.guid || null, before: result.adopted.before || null, registry },
          knobs: (result.combination && Array.isArray(result.combination.knobs) ? result.combination.knobs : []).slice(0, 8), compositeDelta: result.combination && finite(result.combination.compositeDelta) ? result.combination.compositeDelta : null };
        memory.addEvent({ kind: 'lab', at: now(), data: { origem: 'cortex', adotado: adotado.adotado.name, knobs: adotado.knobs, compositeDelta: adotado.compositeDelta } });
        emit({ lab: adotado });
      }
      noteLab(result);
    }, null);
    return result;
  }

  async function intervene(action) {
    const c = config();
    if (c.permission !== 'pedir' && c.permission !== 'sozinho') throw noCost('a permissão atual não deixa mexer em ajustes');
    const knob = String(action.target).replace(/^ajuste:/, '');
    const info = Lab.knob(knob);
    if (!info) throw noCost(`ajuste fora do espaço do laboratório: ${knob}`);
    if (!knobsHere.includes(knob)) throw noCost(`o ajuste "${info.label || knob}" não existe neste sistema`);
    const allowRisk = c.maxRisk; // baixo, ou alto com o modo extremo ligado
    if (RISKS.indexOf(info.risk) > RISKS.indexOf(allowRisk)) throw noCost('ajuste acima do risco liberado (o modo extremo está desligado)');
    if (onBattery()) throw noCost('na bateria o Cortex não mexe em ajustes', 'bateria');
    // Acima do risco baixo: só com o ponto de restauração criado quando a pessoa autorizou (ela estava presente; o
    // Cortex nunca abre o UAC com o PC desacompanhado). No risco baixo, nenhum ponto é criado.
    const needsPoint = info.risk !== 'baixo';
    const point = needsPoint ? readPoint() : null;
    if (needsPoint && !point) throw noCost('sem um ponto de restauração recente: ele é criado quando você autoriza o teste e vale por 24 h', 'ponto');
    const result = await labArm(knob, allowRisk, needsPoint, point);
    if (active.interrupted) return { observed: 'interrompido' };
    try { return labOutcome(result, knob); } catch (e) {
      // Guarda da pré-checagem (quente, bateria, ocupado...): o lab parou antes de mexer e de medir.
      if (result && result.status === 'aborted' && result.baseline == null) {
        e.semCusto = true;
        if (LAB_PASSING_GUARDS.has(result.guard)) e.motivo = result.guard; // passa sozinha: tenta de novo depois
      }
      throw e;
    }
  }

  /**
   * A ação que o motor pede. null só para esperar (o resultado chega com a próxima lentidão igual).
   * O motor manda tudo num objeto só ({ type, target, cost, risk, inv, symptom }); `info` é opcional (testes).
   */
  let testRan = false; // um teste pesado (ou referência) rodou neste tique: no máximo um por tique
  async function act(action, info = {}) {
    const a = action || {};
    const inv = info.inv ?? a.inv;
    const symptom = info.symptom ?? a.symptom;
    if (a.type === 'lembrar') return remember(a.target, symptom, info.anomaly || anomalyOf(inv));
    if (a.type === 'esperar') return null;
    if (a.type !== 'medir' && a.type !== 'intervir') throw new Error(`ação desconhecida: ${a.type}`);
    if (a.type === 'intervir' && config().permission === 'observar') throw new Error('só observar: o Cortex não mexe em ajustes');
    // Teste pesado só no profundo (Review Focus 4), menos o "Testar agora" da pessoa naquela investigação.
    if (!deep() && !(forcing != null && forcing === inv)) return { observed: 'interrompido' };
    if (await heavyHeld()) return { observed: 'interrompido', motivo: 'ocupado', reason: 'o Windows ainda está terminando uma manutenção' };
    if (active) throw new Error('já há um teste do Cortex rodando');
    active = { type: a.type, risk: a.type === 'intervir' ? (Lab.knob(String(a.target).replace(/^ajuste:/, '')) || {}).risk || a.risk : null, interrupted: false };
    testRan = true;
    try {
      const o = a.type === 'medir' ? await measure(a.target) : await intervene(a);
      // Interrompido não mediu; 'sem-referencia' virou a referência do teste (referências não contam no orçamento).
      if (o && o.observed !== 'interrompido' && o.observed !== 'sem-referencia') { recordTest(); holdStreak.clear(); }
      return o;
    } catch (e) {
      if (!active.interrupted && !(e && e.semCusto)) recordTest(); // falhou depois de começar: o teste foi executado
      log(a.type, e, 'aviso'); // o motor registra 'falhou' (ou 'interrompido', se passageiro); aqui fica o porquê
      // Bloqueio passageiro: não é falha, a ação continua na investigação (e testes esperam HOLD_MS).
      if (e && e.semCusto && e.motivo && !active.interrupted) {
        holdFor(e.motivo);
        return { observed: 'interrompido', motivo: e.motivo, reason: String(e.message || e.motivo).slice(0, 200) };
      }
      throw e;
    } finally { active = null; }
  }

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
      if (stopped || active !== run || run.interrupted) return;
      const cut = await deepGuard(run).catch(() => null);
      if (stopped || active !== run || run.interrupted) return;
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
    if (typeof deps.deepRun !== 'function' || active || !deep() || held() || await heavyHeld() || await busy()) return;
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
    if (active || !deep() || await busy()) return; // a sonda do sensor é assíncrona: algo pode ter começado nesse meio tempo
    if (!memory.setMeta('cortex.analise.dia', day)) { log('analise', 'não gravou o dia da análise'); return; } // antes de rodar: o que falhar só amanhã
    const run = { type: 'analise', interrupted: false, cut: null };
    active = run;
    testRan = true;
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
    } finally { stopWatch(); active = null; }
  }
  /** Análise rápida: evento + retrato da máquina; curiosidade só com problema real nos minutos recentes (fora de jogo). */
  const QUICK_WINDOW_MS = 30 * MIN;
  function observeQuick(input, snapshot) {
    return safe('analise-rapida', () => {
      const data = Skills.quickEvent(input);
      if (!(memory.addEvent({ kind: 'analise-rapida', at: now(), data }) > 0)) { log('analise-rapida', 'a análise rápida não gravou'); return { ok: false }; }
      if (snapshot && typeof snapshot === 'object') memory.addMachine(machineOf(snapshot));
      const t = now();
      const rows = withoutGames(memory.minutes({ from: t - QUICK_WINDOW_MS, to: t, limit: 60 }));
      const hot = rows.filter((r) => finite(r.cpuTemp) && r.cpuTemp >= HOT_C).length >= HOT_MINUTES;
      const slow = rows.filter((r) => finite(r.clockRatio) && r.clockRatio <= 0.75 && finite(r.cpu) && r.cpu >= 50).length >= HOT_MINUTES;
      const open = new Set(memory.list('investigacao', { limit: 1000 }).filter((r) => !memory.latest('conclusao', { inv: r.id })).map((r) => r.data && r.data.symptom));
      const opened = [];
      for (const [symptom, real] of [['temp_cpu', hot], ['clock_queda', slow]]) {
        if (!real || open.has(symptom) || pending.some((p) => p.anomaly && p.anomaly.symptom === symptom)) continue;
        enqueue({ kind: 'curiosidade', symptom, at: t, window: { from: t - QUICK_WINDOW_MS, to: t }, data: { origem: 'analise-rapida' } });
        opened.push(symptom);
      }
      viewsCache = null;
      return { ok: true, curiosidades: opened };
    }, { ok: false });
  }

  /** Os minutos de dentro das lentidões (janelas juntadas; no máximo SLOW_ROWS_MAX), para tirar da grade da rotina. */
  const SLOW_ROWS_MAX = 6000;
  function slowMinutes(slow, from) {
    const wins = slow.map((e) => e.data).filter((d) => d && finite(d.start) && finite(d.end) && d.end >= from).map((d) => [Math.max(d.start, from), d.end]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const w of wins) { const last = merged[merged.length - 1]; if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]); else merged.push(w.slice()); }
    const out = [];
    for (const [a, b] of merged) {
      if (out.length >= SLOW_ROWS_MAX) break;
      out.push(...memory.minutes({ from: a, to: b, limit: Math.min(1440, SLOW_ROWS_MAX - out.length) }));
    }
    return out;
  }
  /** As vistas da parte de análise, da memória eterna (60 s de cache: a página pode redesenhar à vontade). */
  let viewsCache = null;
  function views() {
    if (viewsCache && now() - viewsCache.at < 60000) return viewsCache.data;
    const data = safe('vistas', () => {
      const t = now();
      const slow = memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' });
      // A grade vem agregada do SQL (blocos de 15 min); só os minutos de dentro das lentidões são lidos, para sair da média.
      const buckets = Skills.withoutRows(memory.minuteBuckets({ from: t - 28 * DAY, to: t }), slowMinutes(slow, t - 28 * DAY));
      const habit = { cpu: Skills.habitGrid(buckets, 'cpu'), mem: Skills.habitGrid(buckets, 'mem') };
      const ledger = Skills.ledger(slow, isGame);
      const episodes = slow.filter((e) => e.at >= t - 14 * DAY && e.data).slice(0, 8).map((e) => ({ kind: typeof e.data.kind === 'string' ? e.data.kind : null, start: finite(e.data.start) ? e.data.start : e.at, end: finite(e.data.end) ? e.data.end : e.at,
        peak: finite(e.data.peak) ? e.data.peak : null, minutes: finite(e.data.minutes) ? e.data.minutes : null, culprit: typeof e.data.culprit === 'string' ? e.data.culprit.slice(0, 80) : null, game: isGame(e.data.culprit) }));
      const first = memory.minutes({ limit: 1 })[0];
      const days = first && finite(first.t) ? Math.max(1, Math.ceil((t - first.t) / DAY)) : 0;
      const deepLast = memory.events({ kind: 'analise-profunda', from: t - 90 * DAY, limit: 1, order: 'desc' })[0] || null;
      const quickLast = memory.events({ kind: 'analise-rapida', from: t - 90 * DAY, limit: 1, order: 'desc' })[0] || null;
      const insights = [];
      const top = ledger[0];
      if (top && top.events >= 2) {
        insights.push({ category: 'cortex-culpado', severity: 'warn', confidence: Math.min(90, 40 + top.events * 10), title: `${top.name} aparece nas lentidões que o Cortex guardou`,
          summary: 'Na memória do Cortex, este programa estava em primeiro plano quando o processador ou a memória pesaram. Ele vira uma pista nas investigações de lentidão.',
          evidence: [`${top.events} lentidões nos últimos 30 dias, somando ${top.minutes} min.`], actions: [{ type: 'task-manager', label: 'Ver processos' }] });
      }
      if (deepLast && deepLast.data) {
        const problems = (deepLast.data.findings || []).filter((f) => ['alta', 'media'].includes(f.severity)).length;
        insights.push({ category: 'cortex-analise', severity: 'info', confidence: 80, title: deepLast.data.origem === 'cortex' ? 'O Cortex fez a verificação completa sozinho' : 'A verificação completa está na memória do Cortex',
          summary: 'Os achados dela viram pistas para as investigações: o Cortex sabe, por exemplo, se havia driver antigo ou programas demais no início quando uma lentidão aconteceu.',
          evidence: [`${problems} ${problems === 1 ? 'ponto para ajustar' : 'pontos para ajustar'} na última verificação.`], actions: [] });
      }
      return { learning: { days, coverage: habit.cpu.coverage, episodes: slow.length, culprits: ledger.length }, episodes, ledger: ledger.slice(0, 6), habit,
        quick: quickLast ? { at: quickLast.at, programs: (quickLast.data && quickLast.data.programs) || [] } : null,
        deep: deepLast ? { at: deepLast.at, origem: deepLast.data && deepLast.data.origem, signals: (deepLast.data && deepLast.data.signals) || [] } : null, insights };
    }, null);
    if (data) viewsCache = { at: now(), data };
    return data;
  }

  /* ---------- Propostas: o plano do otimizador com a evidência do Cortex ---------- */

  function observePlan(plan) {
    return safe('plano', () => {
      const data = Skills.planEvent(plan);
      if (!data.steps.length) return false;
      const last = memory.events({ kind: 'plano-otimizador', from: now() - DAY, limit: 1, order: 'desc' })[0];
      if (last && JSON.stringify(last.data) === JSON.stringify(data)) return false; // o mesmo plano de novo
      if (!(memory.addEvent({ kind: 'plano-otimizador', at: now(), data }) > 0)) { log('plano', 'o plano não gravou'); return false; }
      emit({ propostas: true });
      return true;
    }, false);
  }
  function observeOptimization(result, scope = 'aplicar') {
    return safe('otimizacao', () => {
      const r = result && typeof result === 'object' ? result : {};
      const status = typeof r.status === 'string' ? r.status.slice(0, 20) : null;
      if (scope === 'reinicio') {
        const comparison = {};
        for (const [k, v] of Object.entries(r.comparison && typeof r.comparison === 'object' ? r.comparison : {}).slice(0, 12)) {
          if (v && typeof v === 'object') comparison[k.slice(0, 30)] = { verdict: typeof v.verdict === 'string' ? v.verdict.slice(0, 20) : null, deltaPct: finite(v.deltaPct) ? Math.round(v.deltaPct * 10) / 10 : null };
        }
        return memory.addEvent({ kind: 'otimizacao-reinicio', at: now(), data: { status, comparison, desfeitos: Array.isArray(r.undone) ? r.undone.length : 0 } }) > 0;
      }
      const records = (Array.isArray(r.records) ? r.records : []).slice(0, 200).map((x) => ({ stepId: typeof x.stepId === 'string' ? x.stepId.slice(0, 80) : null, title: typeof x.title === 'string' ? x.title.slice(0, 140) : null, undone: !!x.undone })).filter((x) => x.stepId);
      const ok = memory.addEvent({ kind: 'otimizacao', at: now(), data: { status, records, id: typeof r.id === 'string' ? r.id.slice(0, 40) : null } }) > 0;
      if (ok) emit({ propostas: true });
      return ok;
    }, false);
  }

  const lastPlan = () => (memory.events({ kind: 'plano-otimizador', from: now() - 60 * DAY, limit: 1, order: 'desc' })[0] || null);
  /** Ajustes do lab de risco baixo, deste sistema, de um passo de laboratório do plano. */
  const lowKnobs = (step, maxRisk = 'baixo') => (step && step.method === 'medir' && Array.isArray(step.knobs) ? step.knobs : []).filter((k) => {
    const info = Lab.knob(k);
    return info && knobsHere.includes(k) && RISKS.indexOf(info.risk) <= RISKS.indexOf(maxRisk);
  });
  /** Rodada do modo extremo: até 6 ajustes de uma vez, com combinações entre os que ganharem (e tudo volta no fim). */
  const EXTREMO_ROUND = 6;
  const EXTREMO_COMBOS = 3;
  const PROPOSAL_AGAIN_MS = 30 * DAY;
  /*
   * O próximo ajuste a provar, sem teste do Cortex nos últimos 30 dias: primeiro os do último plano (risco baixo);
   * depois os que a IA achou na internet para este PC e que o Laboratório já sabe testar (descobertas), dentro do
   * risco liberado. Arriscado só com o ponto de restauração válido; ajuste que pede reinício nunca vem por aqui.
   */
  function nextProposalKnobs(max = 1, { admin = false } = {}) {
    const c = config();
    // Arriscado só com o extremo no "sozinho" (no "só quando eu apertar", o arriscado espera o "Testar agora").
    const extremo = c.extremo.on && c.extremo.modo === 'sozinho' && c.maxRisk !== 'baixo';
    const point = extremo ? readPoint() : null;
    // Retificação (ideia 4): ajuste que dependia de uma conclusão corrigida volta para a fila mesmo testado há pouco.
    const retestar = new Set(readRetestar());
    const tested = new Set(memory.list('proposta', { since: now() - PROPOSAL_AGAIN_MS, limit: 2000 }).map((r) => r.data && r.data.knob).filter((k) => !retestar.has(k)));
    const out = [];
    const take = (entry) => { if (!tested.has(entry.knob) && !out.some((x) => x.knob === entry.knob)) out.push(entry); return out.length >= max; };
    const allowed = (knob, risk) => risk === 'baixo' || (extremo && point && !CONFIRM_KNOBS.includes(knob) && RISKS.indexOf(risk) <= RISKS.indexOf(c.maxRisk));
    const plan = lastPlan();
    // O plano primeiro (no extremo, também os itens arriscados dele); depois o que a IA achou na internet.
    if (plan && plan.data) {
      for (const step of plan.data.steps || []) {
        for (const knob of lowKnobs(step, extremo ? c.maxRisk : 'baixo')) {
          const risk = (Lab.knob(knob) || {}).risk || 'baixo';
          if (allowed(knob, risk) && take({ step, knob, risk })) return out;
        }
      }
    }
    for (const idea of readDiscoveries().ideas) {
      const knob = idea && idea.ajuste;
      const info = knob ? Lab.knob(knob) : null;
      if (!info || !knobsHere.includes(knob)) continue;
      if (!allowed(knob, info.risk)) continue;
      if (take({ step: { id: `descoberta:${idea.key}` }, knob, risk: info.risk, idea })) return out;
    }
    // Laboratório profundo (0.11.15), só no modo extremo: os ajustes do registro do Raio-X que valem na hora. Os de
    // administrador (HKLM) só com o Nexo aberto como administrador: com o PC parado ninguém clicaria no UAC.
    if (c.extremo.on) {
      for (const knob of knobsHere) {
        const info = Lab.knob(knob);
        if (!info || !info.deep || (info.admin && !admin)) continue;
        if (!allowed(knob, info.risk)) continue;
        if (take({ step: { id: `profundo:${info.tweak || knob}` }, knob, risk: info.risk, deep: true })) return out;
      }
    }
    return out;
  }
  const nextProposalKnob = () => nextProposalKnobs(1)[0] || null;

  /* ---------- Descobertas na internet (rodada 0.11.14; src/cortex/descoberta.js) ---------- */
  const DESCOBERTA_EVERY = DAY;
  function readDiscoveries() {
    try {
      const v = JSON.parse(memory.getMeta('cortex.descobertas') || 'null');
      return v && Array.isArray(v.ideas) ? v : { at: 0, tried: 0, ideas: [] };
    } catch (_) { return { at: 0, tried: 0, ideas: [] }; }
  }
  let discovering = false;
  /** Com a IA conectada e o PC parado, no máximo uma vez por dia: busca, a IA lê e as ideias ficam guardadas. */
  async function discoveryInstrument() {
    if (discovering || active || typeof deps.discover !== 'function' || !iaReady() || !deep() || held() || await busy()) return;
    const cur = readDiscoveries();
    const tried = Number(cur.tried) || 0;
    // Relógio que voltou (tried no futuro) não trava a descoberta para sempre: vale como nunca tentada.
    if (tried <= now() && now() - tried < DESCOBERTA_EVERY) return;
    // Uma tentativa por dia, mesmo se falhar. Sem conseguir gravar a marca, nem tenta: senão buscaria a cada ciclo.
    if (!memory.setMeta('cortex.descobertas', JSON.stringify({ ...cur, tried: now() }))) { log('descoberta', 'a marca da tentativa não gravou', 'aviso'); return; }
    discovering = true;
    try {
      const knobs = knobsHere.map((id) => { const k = Lab.knob(id) || {}; return { id, label: k.label || id, risk: k.risk || 'baixo' }; });
      const out = await deps.discover({ knobs });
      if (!out || !out.ok) { log('descoberta', (out && out.reason) || 'sem resultado', 'aviso'); return; }
      const fresh = Array.isArray(out.ideas) ? out.ideas : [];
      const ideas = Descoberta.merge(cur.ideas, fresh);
      if (!memory.setMeta('cortex.descobertas', JSON.stringify({ at: now(), tried: now(), ideas }))) { log('descoberta', 'as descobertas não gravaram'); return; }
      if (fresh.length) memory.record('descoberta', { data: { ideias: fresh.map((i) => ({ titulo: i.titulo, ajuste: i.ajuste, fonte: i.fonte })), via: out.via || null } });
      emit({ descobertas: true });
    } catch (e) { log('descoberta', e, 'aviso'); } finally { discovering = false; }
  }
  /** As descobertas para a página: cada ideia com o que o Cortex fez com ela. */
  function discoveries() {
    return safe('descobertas', () => {
      const d = readDiscoveries();
      const c = config();
      const tests = memory.list('proposta', { limit: 2000 });
      const items = d.ideas.map((i) => {
        const info = i.ajuste ? Lab.knob(i.ajuste) : null;
        let status = 'ideia';
        let verdict = null;
        let delta = null;
        if (info && knobsHere.includes(i.ajuste)) {
          const t = tests.filter((r) => r.data && r.data.knob === i.ajuste).pop();
          if (t) { status = 'testado'; verdict = t.data.verdict || null; delta = finite(t.data.compositeDelta) ? t.data.compositeDelta : null; }
          else if (RISKS.indexOf(info.risk) > RISKS.indexOf(c.maxRisk)) status = 'acima-do-risco';
          else if (c.permission === 'observar') status = 'observando';
          else status = 'na-fila';
        }
        return { key: i.key, titulo: i.titulo, porque: i.porque, como: i.como, fonte: i.fonte, at: i.at, ajuste: info ? i.ajuste : null, label: info ? info.label || i.ajuste : null, risco: info ? info.risk : null, status, verdict, delta };
      });
      return { at: d.at || null, tried: d.tried || null, ativo: iaReady() && typeof deps.discover === 'function', items };
    }, { at: null, tried: null, ativo: false, items: [] });
  }
  /**
   * Testar itens do plano (e as descobertas) no lab: profundo, a permissão da pessoa. Normalmente um ajuste de risco
   * baixo por vez; no modo extremo com "sozinho", uma rodada de até 6 ajustes (os arriscados com o ponto de restauração)
   * com combinações entre os que ganharem. Sempre "assistido": no fim, tudo volta ao original.
   */
  async function proposalInstrument() {
    if (active || !deep() || held() || await heavyHeld() || await busy()) return;
    const c = config();
    if (c.permission === 'observar') return;
    // Modo extremo no "sozinho": rodada de vários ajustes com combinações, e a combinação confirmada fica (com volta no Diário).
    const round = c.permission === 'sozinho' && c.extremo.on && c.extremo.modo === 'sozinho' && c.maxRisk !== 'baixo';
    const batch = nextProposalKnobs(round ? EXTREMO_ROUND : 1, { admin: await canSilent() });
    const next = batch[0];
    if (!next) return;
    const action = { type: 'proposta', target: `ajuste:${next.knob}` };
    if (c.permission === 'pedir') {
      const st = toolState(action);
      const name = (Lab.knob(next.knob) || {}).label || next.knob;
      const ask = next.deep
        ? `Quero testar “${name}”, um ajuste do registro do Windows (Raio-X), com o PC parado: mede antes e depois e volta ao valor de antes no fim.`
        : next.idea
        ? `Achei na internet uma dica para este PC (“${next.idea.titulo}”) e o laboratório sabe provar: quero testar “${name}” com o PC parado, medindo antes e depois e voltando ao original no fim.`
        : `Quero testar “${name}”, um item do seu plano de otimização, com o PC parado: mede antes e depois e volta ao original no fim. Assim eu só recomendo aplicar o que ganhar de verdade neste PC.`;
      if (st !== 'sim') { if (st === null) askTool({ ...action, step: next.step.id }, ask); return; }
    }
    if (onBattery()) { holdFor('bateria'); return; }
    // Risco acima do baixo (só com o modo extremo): o ponto de restauração criado com a pessoa presente (24 h).
    const needsPoint = batch.some((b) => b.risk !== 'baixo');
    const point = needsPoint ? readPoint() : null;
    if (needsPoint && !point) return;
    const knobs = batch.map((b) => b.knob);
    const tagOf = (b) => ({ proposta: b.step.id, ...(b.idea ? { descoberta: b.idea.key } : {}), ...(round ? { extremo: true } : {}) });
    const run = { type: 'proposta', interrupted: false };
    active = run;
    testRan = true;
    let result = null;
    try {
      const extra = batch.length > 1
        ? { combos: EXTREMO_COMBOS, rodada: Object.fromEntries(batch.map((b) => [b.knob, tagOf(b)])) }
        : tagOf(next);
      if (round) extra.autonomy = 'autonomo';
      result = await labArm(batch.length > 1 ? knobs : next.knob, needsPoint ? c.maxRisk : 'baixo', needsPoint, point, extra);
    } catch (e) { log('proposta', e, 'aviso'); active = null; return; }
    try {
      const began = !!(result && result.baseline != null);
      const restoreFailed = !!(result && result.restoreFailed);
      const arms = result && Array.isArray(result.arms) ? result.arms : [];
      const dataOf = (b) => {
        const arm = arms.find((x) => x && x.knob === b.knob) || null;
        const benches = {};
        for (const [k, r] of Object.entries((arm && arm.results) || {}).slice(0, 12)) if (r) benches[k] = { verdict: r.verdict || null, deltaPct: finite(r.deltaPct) ? r.deltaPct : null, confidence: r.confidence || null };
        return { stepId: b.step.id, knob: b.knob, ...(b.idea ? { origem: 'descoberta', fonte: b.idea.fonte || null } : {}), ...(b.deep ? { origem: 'profundo' } : {}), ...(b.risk !== 'baixo' || b.idea ? { risco: b.risk } : {}), ...(round ? { extremo: true } : {}),
          status: result ? result.status : null, verdict: arm ? arm.verdict : null, compositeDelta: arm && finite(arm.compositeDelta) ? arm.compositeDelta : null, benches,
          guard: result && result.guard ? String(result.guard) : null, restoreFailed };
      };
      const save = () => {
        for (const b of batch) if (!(memory.record('proposta', { data: dataOf(b) }) > 0)) log('proposta', 'o resultado da proposta não gravou');
        const left = readRetestar().filter((k) => !batch.some((b) => b.knob === k));
        if (left.length !== readRetestar().length && !memory.setMeta(RETESTAR_KEY, JSON.stringify(left))) log('retificar', 'a lista para retestar não gravou');
        emit({ propostas: true });
      };
      if (run.interrupted || (result && result.status === 'cancelled')) { // a pessoa voltou: não conta como teste concluído
        if (restoreFailed) save(); // a volta que falhou nunca se perde (e o ajuste não é testado de novo por 30 dias)
        return;
      }
      if (result && result.status === 'aborted' && !began) { // guarda antes de medir (quente, bateria, ocupado): passa sozinha
        if (LAB_PASSING_GUARDS.has(result.guard)) holdFor(result.guard);
        if (restoreFailed) save();
        return;
      }
      if (c.permission === 'pedir') consumeTool(action); // só um teste que terminou gasta a autorização
      if (began) recordTest();
      save();
    } finally { active = null; }
  }

  const VERDICT_TEXT = { melhorou: 'melhorou', piorou: 'piorou', 'sem-diferenca': 'não mudou além do ruído', misto: 'deu resultado misto' };
  const pct = (v) => `${v > 0 ? '+' : ''}${(Math.round(v * 10) / 10).toFixed(1).replace('.', ',')}%`;
  /** As propostas para a página: cada item do último plano com a evidência que o Cortex tem neste PC. */
  function proposals() {
    return safe('propostas', () => {
      const plan = lastPlan();
      if (!plan || !plan.data) return { at: null, items: [] };
      const t = now();
      const deepLast = memory.events({ kind: 'analise-profunda', from: t - 90 * DAY, limit: 1, order: 'desc' })[0];
      const signals = new Set((deepLast && deepLast.data && deepLast.data.signals) || []);
      const ledger = Skills.ledger(memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' }), isGame);
      const tests = memory.list('proposta', { limit: 2000 });
      const applied = memory.events({ kind: 'otimizacao', from: plan.at - DAY, limit: 50, order: 'desc' });
      const afterBoot = memory.events({ kind: 'otimizacao-reinicio', from: plan.at - DAY, limit: 1, order: 'desc' })[0];
      const c = config();
      let ctxUso = null;
      const items = (plan.data.steps || []).filter((s) => s.method !== 'manual').slice(0, 40).map((step) => {
        const evidence = [];
        if (step.why) evidence.push(step.why);
        if (step.category === 'inicio' && signals.has('inicio_pesado')) evidence.push('A verificação completa achou programas demais abrindo com o sistema.');
        if (step.category === 'energia' && (signals.has('clock_queda') || signals.has('temp_cpu'))) evidence.push('A verificação completa viu o processador quente ou desacelerando.');
        const named = ledger.find((row) => step.title && step.title.toLowerCase().includes(row.name.toLowerCase().replace(/\.exe$/, '')));
        if (named) evidence.push(`${named.name} esteve em ${named.events} ${named.events === 1 ? 'lentidão guardada' : 'lentidões guardadas'} nos últimos 30 dias.`);
        const knobs = lowKnobs(step);
        const mine = tests.filter((r) => r.data && r.data.stepId === step.id);
        const knobName = (k) => (Lab.knob(k) || {}).label || k;
        let status = 'proposta';
        for (const r of mine.slice(-6)) {
          const name = knobName(r.data.knob);
          const delta = finite(r.data.compositeDelta) && r.data.compositeDelta !== 0 ? ` (${pct(r.data.compositeDelta)})` : '';
          if (r.data.restoreFailed) evidence.push(`Testei “${name}”, mas não consegui voltar ao original. O Nexo tenta de novo na próxima abertura; o aviso está no Diário de alterações.`);
          else evidence.push(r.data.verdict ? `Testei “${name}” com o PC parado: ${VERDICT_TEXT[r.data.verdict] || r.data.verdict}${delta}. Voltou ao original no fim.` : `Testei “${name}”, mas a medição parou antes do fim.`);
        }
        // O último teste de cada ajuste decide. Volta que falhou vence tudo; "provada" só sem nenhum ajuste testado piorando.
        const latest = new Map();
        for (const r of mine) latest.set(r.data.knob, r.data);
        const lastOf = [...latest.values()];
        const proved = lastOf.filter((d) => d.verdict === 'melhorou' && !d.restoreFailed).map((d) => knobName(d.knob));
        const worse = lastOf.some((d) => d.verdict === 'piorou');
        const restoreFailed = lastOf.some((d) => d.restoreFailed);
        if (restoreFailed) status = 'volta-falhou';
        else if (proved.length && !worse) status = 'provada';
        else if (proved.length) status = 'misto';
        else if (mine.length && knobs.every((k) => latest.has(k) && latest.get(k).verdict)) status = 'sem-ganho';
        // Ideia 6: o que o ajuste que ganhou piorou, pesado pelo uso da pessoa (e pelas respostas que ela já deu).
        let colateral = null;
        for (const d of lastOf) {
          if (!(d.verdict === 'melhorou' || d.verdict === 'misto') || d.restoreFailed || !d.benches) continue;
          const col = colateralDe(d.knob, d.benches, ctxUso || (ctxUso = contextosAgora()));
          for (const x of [...col.informar, ...col.usar]) evidence.push(x.texto);
          if (col.evitar) status = 'evitar';
          if (col.pergunta && !colateral) colateral = col.pergunta.texto;
        }
        const untested = (Array.isArray(step.knobs) ? step.knobs : []).filter((k) => !latest.has(k)).length;
        const done = applied.flatMap((e) => (e.data && e.data.records) || []).filter((r) => r.stepId === step.id);
        if (done.length) {
          status = done.every((r) => r.undone) ? 'desfeita' : 'aplicada';
          evidence.push(status === 'aplicada' ? 'Você aplicou pelo plano (fica no Diário de alterações, com volta).' : 'Foi aplicada e depois desfeita.');
          if (step.method === 'reiniciar' && afterBoot && afterBoot.data) evidence.push(afterBoot.data.status === 'completed' ? 'Conferi depois do reinício contra a medição de antes.' : 'A conferência depois do reinício ainda não foi completa.');
        }
        const testable = knobs.length > 0 && status !== 'aplicada' && status !== 'volta-falhou';
        const pendingKnobs = knobs.filter((k) => !mine.some((r) => r.data && r.data.knob === k && r.at >= t - PROPOSAL_AGAIN_MS));
        return { id: step.id, title: step.title, category: step.category, method: step.method, risk: step.risk, status, evidence: evidence.slice(0, 8),
          proved, untested, restoreFailed, testable, willTest: testable && pendingKnobs.length > 0 && c.permission !== 'observar', ...(colateral ? { colateral } : {}) };
      });
      return { at: plan.at, items, permission: c.permission };
    }, { at: null, items: [] });
  }

  /* ---------- Laboratório (sala do Cortex): a memória do lab na memória eterna ---------- */

  /*
   * A memória do laboratório (evidência por ajuste, valores recusados e rodadas) mora nos registros 'laboratorio' e
   * 'rodada', só de acréscimo. O motor do lab (o da pessoa e o do otimizador) lê labMemory() antes de rodar e
   * labRemember() grava o que a rodada mudou; o resultado concluído vira prova experimental no mapa (ajuste → teste,
   * com o valor e o efeito medido). Recomeçar do zero é um registro de recomeço: o motor esquece, nada é apagado.
   */
  /*
   * Antes da migração do 'nexo-lab-v1' dar certo (meta 'cortex.lab.migrado'), a memória eterna do lab NÃO vale: o
   * labMemory() responde ok:false (migrated:false) e o motor segue com a cópia local que a tela manda, como antes da
   * fusão; o labRemember não grava delta nem rodada (eles seriam calculados contra um estado vazio). O labForRun, no
   * começo de cada rodada, tenta migrar a cópia local primeiro.
   */
  const LAB_RUNS_SHOWN = 15;
  const labMigrated = () => !!safe('laboratorio', () => memory.getMeta('cortex.lab.migrado'), null);
  let labCache = null;
  function labMemory() {
    if (labCache) return labCache;
    const data = safe('laboratorio', () => {
      const migrated = labMigrated();
      const folded = Salas.labFold(memory.list('laboratorio', { limit: 100000 }));
      const clean = Lab.sanitizeMemory(folded.evidence, folded.tabu);
      const runs = memory.list('rodada', { limit: LAB_RUNS_SHOWN }).reverse().map((r) => ({ ...r.data, at: finite(r.data && r.data.at) ? r.data.at : r.at }));
      const marks = memory.list('laboratorio', { since: runs.length ? runs[runs.length - 1].at : 0, limit: 50 }).filter((r) => r.data && r.data.recomeco).map((r) => ({ at: r.at, recomeco: true }));
      const merged = [...runs, ...marks].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, LAB_RUNS_SHOWN);
      const totalRuns = memory.list('rodada', { limit: 100000 }).length;
      return migrated ? { ok: true, migrated: true, evidence: clean.evidence, tabu: clean.tabu, runs: merged, totalRuns }
        : { ok: false, migrated: false, evidence: {}, tabu: [], runs: merged, totalRuns };
    }, null);
    if (data && data.migrated) labCache = data;
    return data || { ok: false, migrated: false, evidence: {}, tabu: [], runs: [], totalRuns: 0 };
  }
  /** A memória para uma rodada: a eterna (migrando antes a cópia local, se preciso) ou, sem migração, a cópia local. */
  function labForRun(local) {
    const l = local && typeof local === 'object' ? local : {};
    if (!labMigrated()) migrateLab({ evidence: l.evidence, tabu: l.tabu, runs: l.runs });
    const stored = labMemory();
    if (stored.ok && stored.migrated) return { evidence: stored.evidence, tabu: stored.tabu, eternal: true };
    const clean = Lab.sanitizeMemory(l.evidence, l.tabu);
    return { evidence: clean.evidence, tabu: clean.tabu, eternal: false };
  }
  /** Grava o que uma rodada mudou (delta), a linha do histórico (só a do laboratório da pessoa) e a prova no mapa. */
  function labRemember(before, result, origem = 'pessoa') {
    return safe('laboratorio', () => {
      if (!result || typeof result !== 'object') return false;
      const clean = Lab.sanitizeMemory(result.evidence, result.tabu);
      const delta = Salas.labDelta(before, clean);
      const run = Salas.labRun(result, origem);
      if (labMigrated()) { // sem a migração, a cópia local (que a tela guarda) é a única memória do lab
        memory.batch(() => {
          if (delta && !(memory.record('laboratorio', { data: { origem, ...delta } }) > 0)) throw new Error('a memória do laboratório não gravou');
          if (origem === 'pessoa' && !(memory.record('rodada', { data: run }) > 0)) throw new Error('a rodada não gravou');
        });
      }
      labCache = null;
      if (result.status === 'completed') {
        const arms = (Array.isArray(result.arms) ? result.arms : []).slice(0, 64).map((arm) => ({ knob: arm && arm.knob, value: arm && arm.value, verdict: arm && arm.verdict, compositeDelta: arm && finite(arm.compositeDelta) ? arm.compositeDelta : null,
          results: Object.fromEntries(Object.entries((arm && arm.results) || {}).slice(0, 12).map(([b, r]) => [b, { verdict: r && r.verdict, confidence: r && r.confidence, deltaPct: r && finite(r.deltaPct) ? r.deltaPct : null }])) }));
        const data = { origem, status: result.status, arms, verdict: run.verdict, goal: run.goal };
        if (!(memory.addEvent({ kind: 'lab', at: now(), data }) > 0)) log('laboratorio', 'o evento do laboratório não gravou');
        noteLab(data); // prova experimental: ajuste → teste, com o valor e o efeito medido
      }
      emit({ laboratorio: { origem, verdict: run.verdict } });
      return true;
    }, false);
  }
  function labRestart() {
    return safe('laboratorio', () => {
      const ok = memory.record('laboratorio', { data: { recomeco: true } }) > 0;
      labCache = null;
      if (!ok) log('laboratorio', 'o recomeço do laboratório não gravou');
      return ok;
    }, false);
  }
  /*
   * Migração única do 'nexo-lab-v1' (evidência, bloqueios e até 15 rodadas), num lote atômico e idempotente. Junta,
   * nunca regride: registros já gravados e a cópia local se combinam no labFold (por ajuste, vence quem tem mais testes;
   * bloqueios em união). Um "Recomeçar do zero" feito antes da migração continua valendo: aí só as rodadas entram.
   */
  const MIGRATED_LAB = 'cortex.lab.migrado';
  function migrateLab(local) {
    try {
      if (memory.getMeta(MIGRATED_LAB)) return { ok: true, migrated: 0 };
      const l = local && typeof local === 'object' ? local : {};
      const restarted = memory.list('laboratorio', { limit: 100000 }).some((r) => r.data && r.data.recomeco);
      const clean = restarted ? { evidence: {}, tabu: [] } : Lab.sanitizeMemory(l.evidence, l.tabu);
      const runs = (Array.isArray(l.runs) ? l.runs : []).slice(0, LAB_RUNS_SHOWN).filter((r) => r && typeof r === 'object' && finite(r.at));
      memory.batch(() => {
        if ((Object.keys(clean.evidence).length || clean.tabu.length) && !(memory.record('laboratorio', { data: { origem: 'migrada', evidence: clean.evidence, tabu: clean.tabu } }) > 0)) throw new Error('a memória do laboratório não gravou');
        const known = new Set(memory.list('rodada', { limit: 100000 }).map((x) => x.data && x.data.at)); // já gravada pelo processo principal
        for (const r of runs.slice().reverse()) { // da mais antiga para a mais nova: a lista sai na ordem certa
          if (known.has(r.at)) continue;
          const data = { at: r.at, headline: String(r.headline || '').slice(0, 200), verdict: String(r.verdict || '').slice(0, 20), arms: finite(r.arms) ? r.arms : 0, combos: finite(r.combos) ? r.combos : 0,
            autonomy: r.autonomy === 'autonomo' ? 'autonomo' : 'assistido', adopted: r.adopted === true, origem: 'migrada' };
          if (!(memory.record('rodada', { data }) > 0)) throw new Error('a rodada migrada não gravou');
        }
        if (!memory.setMeta(MIGRATED_LAB, String(now()))) throw new Error('a marca da migração não gravou');
      });
      labCache = null;
      return { ok: true, migrated: runs.length };
    } catch (e) {
      labCache = null;
      log('laboratorio', `migração do laboratório: ${(e && e.message) || e}`);
      return { ok: false, migrated: 0 };
    }
  }

  /* ---------- Saúde (sala do Cortex): otimizar unidade e SFC como habilidades ---------- */

  const health = deps.health && typeof deps.health === 'object' ? deps.health : null;
  const healthPlatform = health && typeof health.platform === 'string' ? health.platform : platform;
  let silentCache = null;
  async function canSilent() {
    if (silentCache !== null) return silentCache;
    const v = await Promise.resolve().then(() => health.canElevateSilently && health.canElevateSilently()).catch(() => false);
    silentCache = v === true;
    return silentCache;
  }
  let windowsLastCache = null;
  async function windowsLast() {
    if (windowsLastCache && now() - windowsLastCache.at < DAY) return windowsLastCache.value;
    const v = await Promise.resolve().then(() => health.windowsLast && health.windowsLast()).catch(() => ({}));
    windowsLastCache = { at: now(), value: v && typeof v === 'object' ? v : {} };
    return windowsLastCache.value;
  }
  const healthHistory = () => memory.events({ kind: 'manutencao', from: now() - 60 * DAY, limit: 500, order: 'desc' });
  const lastDeep = () => memory.events({ kind: 'analise-profunda', from: now() - 60 * DAY, limit: 1, order: 'desc' })[0] || null;
  /** Os trabalhos de saúde deste PC e quando cada um fica na hora (a sala mostra; o tique pega o primeiro vencido). */
  let drivesCache = null; // as unidades mudam pouco: uma leitura por hora (o profundo tica a cada 15 s)
  async function healthJobs() {
    if (!drivesCache || now() - drivesCache.at >= 60 * MIN) drivesCache = { at: now(), value: await Promise.resolve().then(() => health.drives && health.drives()).catch(() => []) };
    const drives = drivesCache.value;
    const jobs = (Array.isArray(drives) ? drives : []).slice(0, 12).filter((d) => d && typeof d.letter === 'string' && d.letter).map((d) => ({ skill: 'otimizar-unidade', target: d.letter.slice(0, 120), media: d.media || null }));
    if (healthPlatform === 'win32') jobs.push({ skill: 'sfc', target: null });
    const history = healthHistory();
    const win = await windowsLast();
    const deepRow = lastDeep();
    return jobs.map((j) => ({ ...j, ...Salas.healthDue({ skill: j.skill, target: j.target, now: now(), history, windowsLast: win, deep: deepRow }) }));
  }
  const HEALTH_TEXT = {
    'otimizar-unidade': (target, admin) => {
      const win = /^[A-Z]$/.test(target);
      return `Quero otimizar a unidade ${target}${win ? ': (TRIM no SSD, desfragmentação no HD), como o Windows faz' : ' (TRIM pelo fstrim do sistema)'}${admin ? `. Ela pede permissão de administrador, então só faço com você aqui: ${win ? 'o Windows vai perguntar' : 'o sistema vai pedir a sua senha'}` : ' com o PC parado e sem jogo; paro na hora se você voltar'}.`;
    },
    sfc: (_target, admin) => `Quero conferir os arquivos do sistema (SFC do Windows, alguns minutos)${admin ? '. Ele pede permissão de administrador, então só faço com você aqui: o Windows vai perguntar' : ' com o PC parado e sem jogo; paro na hora se você voltar'}.`
  };
  const healthAction = (job, admin) => ({ type: 'manutencao', target: `${job.skill}:${job.target || ''}`, skill: job.skill, drive: job.target || null, ...(admin ? { needsAdmin: true } : {}) });
  /** Resultado de uma habilidade (do Cortex ou da pessoa) na memória eterna. */
  function recordHealth(r, origem) {
    const skill = Salas.HEALTH_SKILLS.includes(r && r.skill) ? r.skill : null;
    if (!skill) return false;
    const status = r.status === 'cancelamento-pedido' ? 'cancelamento-pedido' : r.cortada ? 'cortada' : r.declined ? 'recusada' : r.ok === true ? 'concluida' : 'falhou';
    const data = { skill, target: typeof r.target === 'string' ? r.target.slice(0, 120) : null, origem: origem === 'cortex' ? 'cortex' : 'pessoa', ok: r.ok === true, code: finite(r.code) ? r.code : null, status,
      resumo: typeof r.resumo === 'string' ? r.resumo.slice(0, 400) : null, ...(r.declined ? { declined: true } : {}), ...(status === 'cortada' ? { cortada: true } : {}), ...(finite(r.ms) ? { ms: Math.round(r.ms) } : {}),
      ...(origem === 'cortex' ? { modo: config().permission } : {}) };
    const id = memory.addEvent({ kind: 'manutencao', at: now(), data });
    if (!(id > 0)) log('saude', 'o resultado da manutenção não gravou');
    emit({ saude: { ...data, id: id > 0 ? id : null, permission: config().permission } }); // o id e o modo real vão para o Diário (m-6)
    return id > 0;
  }
  /** A pessoa rodou (botão da sala ou "Pode fazer" do cartão): entra na memória e fecha o pedido do mesmo alvo. */
  function observeHealth(result, origem = 'pessoa') {
    return safe('saude', () => {
      const ok = recordHealth(result, origem);
      if (ok && origem !== 'cortex') {
        const key = `${result.skill}:${typeof result.target === 'string' ? result.target : ''}`;
        consumeTool({ type: 'manutencao', target: key });
        closeToolAsks((a) => a.type === 'manutencao' && a.target === key, 'resolvido'); // a pessoa fez: o cartão pendente fecha (m-8)
      }
      return ok;
    }, false);
  }
  const HEALTH_PAUSE = { bateria: 'o PC foi para a bateria', ocupado: 'outro programa começou a usar o PC', voltou: 'você voltou ao PC' };
  function watchHealth(run) {
    const ms = finite(deps.watchMs) && deps.watchMs > 0 ? deps.watchMs : WATCH_MS;
    let timer = null; let stopped = false;
    const arm = () => { timer = setTimeout(check, ms); };
    async function check() {
      timer = null;
      if (stopped || active !== run || run.interrupted) return;
      const motivo = onBattery() ? 'bateria' : (await Promise.resolve().then(() => busy()).catch(() => false)) ? 'ocupado' : null;
      if (stopped || active !== run || run.interrupted) return;
      if (motivo) { run.cut = { motivo }; interruptActive(); return; }
      arm();
    }
    arm();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }
  async function healthInstrument() {
    if (!health || typeof health.run !== 'function' || active || !deep() || held() || await heavyHeld() || await busy()) return;
    const c = config();
    if (c.permission === 'observar') return;
    // O corte do SFC e da otimização não é garantido (o trabalho é de um serviço do Windows): só com uma janela parada
    // longa, nunca logo depois da pessoa mexer (I-2).
    const idle = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
    if (!(Number.isFinite(idle) && idle >= HEALTH_IDLE_SEC)) return;
    const day = today();
    const jobs = (await healthJobs()).filter((j) => j.due && memory.getMeta(`cortex.saude.dia.${j.skill}`) !== day);
    const job = jobs[0];
    if (!job) return;
    const silent = await canSilent();
    const action = healthAction(job, !silent);
    if (!silent) { // pede elevação e o app não consegue elevar em silêncio: nunca sozinho, vira um cartão
      if (toolState(action) === null) askTool(action, HEALTH_TEXT[job.skill](job.target, true));
      return;
    }
    if (c.permission === 'pedir') {
      const st = toolState(action);
      if (st !== 'sim') { if (st === null) askTool(action, HEALTH_TEXT[job.skill](job.target, false)); return; }
    }
    if (onBattery()) { holdFor('bateria'); return; }
    try { await guardMeasure(); } catch (e) { log('saude', `manutenção adiada: ${e.message}`, 'aviso'); holdFor(e.motivo); return; }
    if (active || !deep() || await busy()) return; // a leitura do sensor é assíncrona: algo pode ter começado
    if (!memory.setMeta(`cortex.saude.dia.${job.skill}`, day)) { log('saude', 'não gravou o dia da manutenção'); return; }
    const run = { type: 'saude', skill: job.skill, interrupted: false, cut: null };
    active = run;
    testRan = true;
    const stopWatch = watchHealth(run);
    const started = now();
    try {
      const result = await health.run(job.skill, job.target);
      if (run.interrupted || (result && result.cortada)) {
        const motivo = (run.cut && run.cut.motivo) || 'voltou';
        const why = HEALTH_PAUSE[motivo] || HEALTH_PAUSE.voltou;
        const what = job.skill === 'sfc' ? 'conferir os arquivos do sistema' : `otimizar a unidade ${job.target}`;
        // Matar o cliente não garante que o serviço do Windows parou. O Cortex solta a vez na hora (a pessoa não espera)
        // e não roda a conferência com ela de volta ao PC (n2-2): a espera, com o resultado pendente, segura o pesado até
        // a primeira conferência no ritmo profundo (ou até o teto).
        startWait(job.skill, { target: job.target, why, what, motivo });
        if (run.cut) holdFor(run.cut.motivo);
        return;
      }
      if (c.permission === 'pedir') consumeTool(action);
      recordHealth({ ...(result || {}), skill: job.skill, target: job.target, ms: now() - started }, 'cortex');
    } catch (e) {
      recordHealth({ skill: job.skill, target: job.target, ok: false, resumo: String((e && e.message) || e).slice(0, 300) }, 'cortex');
      log('saude', e, 'aviso');
    } finally { stopWatch(); active = null; }
  }
  /** A sala Saúde: o que foi feito (pelo Cortex ou pela pessoa) e quando cada habilidade volta a ficar na hora. */
  async function healthView() {
    try {
      const items = healthHistory().slice(0, 8).map((e) => ({ id: e.id, at: e.at, ...e.data }));
      const jobs = health ? await healthJobs() : [];
      const c = config();
      return { items, next: jobs.map((j) => ({ skill: j.skill, target: j.target, at: j.at, due: j.due, why: j.why })), permission: c.permission, needsAdmin: health ? !(await canSilent()) : null, ativo: Boolean(health) };
    } catch (e) { log('saude', e); return { items: [], next: [], permission: config().permission, needsAdmin: null, ativo: false }; }
  }

  /** Corta o que o Cortex estiver rodando (teste, lab ou análise). */
  /*
   * "Testar agora" (modo extremo "só quando eu apertar", na sala Laboratório): a pessoa está na frente do PC e manda o
   * pedido aberto daquela investigação rodar já, mesmo no ritmo leve. Travas de sempre: nenhum teste do Cortex
   * rodando, nada pesado ocupando o PC (lab, benchmark, análise), nenhum jogo em primeiro plano e na tomada (calor e
   * carga o lab confere antes de medir). Passou: aprova (o ponto de restauração é criado agora, com a pessoa ali) e dá
   * um passo forçado só nesta investigação. Travado: nada muda e o pedido continua aberto. -> { ok, reason?, status? }
   */
  let forcing = null;
  async function testNow(inv) {
    const id = Number(inv);
    try {
      if (statusOf(id).status !== 'aguardando') return { ok: false, reason: 'Esse pedido já não está mais aberto.' };
      if (active || ticking) return { ok: false, reason: 'O Cortex já está no meio de um teste. Espere ele terminar.' };
      if (await busy()) return { ok: false, reason: 'Tem outro teste ou programa pesado rodando agora. Tente de novo quando ele terminar.' };
      if (onBattery()) return { ok: false, reason: 'Na bateria o Cortex não testa ajustes. Ligue na tomada e tente de novo.' };
      let game = null;
      try { game = await gameInForeground(); } catch (_) { game = null; }
      if (game === true) return { ok: false, reason: 'Tem um jogo aberto na frente. Feche o jogo e tente de novo: o teste mede o PC parado.' };
      const approved = await approve(id);
      if (!approved.ok) return approved;
      ticking = true;
      forcing = id;
      let status = null;
      const stopWatch = watchForced();
      try { status = await engine.step(id); } finally { stopWatch(); forcing = null; ticking = false; emit({ inv: id }); }
      return { ok: true, status };
    } catch (e) {
      log('testar-agora', e);
      return { ok: false, reason: 'Não consegui começar o teste agora.' };
    }
  }

  /*
   * Enquanto o "Testar agora" roda no ritmo leve, o ritmo não vê um jogo abrindo (ele já está no leve, nada muda).
   * Este vigia olha a cada WATCH_MS: jogo em primeiro plano ou tirar da tomada cortam o teste e o ajuste volta.
   */
  function watchForced() {
    const ms = finite(deps.watchMs) && deps.watchMs > 0 ? deps.watchMs : WATCH_MS;
    let timer = null;
    let on = true;
    const look = async () => {
      if (!on) return;
      let game = null;
      try { game = await gameInForeground(); } catch (_) { game = null; }
      if (!on) return;
      if (game === true || safe('bateria', onBattery, false)) { safe('cancelar', interruptActive, null); return; }
      timer = setTimeout(look, ms);
      timer.unref?.();
    };
    timer = setTimeout(look, ms);
    timer.unref?.();
    return () => { on = false; clearTimeout(timer); };
  }

  function interruptActive() {
    if (!active) return false;
    active.interrupted = true;
    if (active.type === 'intervir' || active.type === 'proposta') safe('cancelar', () => deps.labCancel && deps.labCancel(), null);
    if (active.type === 'analise') safe('cancelar', () => deps.deepCancel && deps.deepCancel(), null);
    if (active.type === 'saude') safe('cancelar', () => health && health.cancel && health.cancel(active.skill), null);
    return true;
  }

  // ---------- motor ----------

  /*
   * Diário de alterações → ajustes mexidos (0.11.16): a tela manda cada registro do Diário como evento 'diario'
   * ({ actionId, title, detail, status, id, titles }). Um ajuste conta quando o id do registro é o dele ou quando o nome
   * dele (o mesmo do catálogo do laboratório) aparece no título, no detalhe ou na lista de títulos. Aplicado ou
   * revertido nos últimos DIARIO_DIAS dias: os dois mudaram o PC. O forjador pesa mais esses ajustes, sem podar nenhum.
   */
  const DIARIO_DIAS = 30;
  let mudadosCache = null;
  function mudados() {
    const t = now();
    if (mudadosCache && t - mudadosCache.at < 5 * MIN) return mudadosCache.value;
    const value = {};
    for (const e of memory.events({ kind: 'diario', from: t - DIARIO_DIAS * DAY, limit: 300 })) {
      const d = e.data || {};
      if (d.status !== 'applied' && d.status !== 'reverted') continue;
      for (const k of diarioKnobs(d, knobsHere)) value[k] = Math.max(value[k] || 0, e.at);
    }
    mudadosCache = { at: t, value };
    return value;
  }

  const changed = new Set();
  const engine = Engine.createEngine({
    store: memory, map, act, now,
    ctx: () => ({ ...pick(config()), activeToday: testsToday(), deep: deep() || forcing != null, onBattery: onBattery(), hold: held(), knobs: knobsHere, benches: benchesHere, mudados: safe('diario', mudados, {}) }),
    onThought: (_text, meta) => { if (meta && meta.inv != null) changed.add(meta.inv); }
  });

  // ---------- o que chega da tela ----------

  /*
   * Fila de anomalias à espera do próximo tique. As que vêm de eventos gravados (lentidão, sessão) sobrevivem a fechar o
   * app: o meta 'cortex.ultima-anomalia' = { id, at } marca o último evento tratado, e o start relê os depois dele.
   */
  const pending = [];
  const queued = new Set(); // ids de evento já na fila
  function enqueue(anomaly, eventId = null) {
    if (eventId != null) { if (queued.has(eventId)) return; queued.add(eventId); }
    pending.push({ anomaly, eventId });
    if (pending.length > QUEUE_MAX) { const old = pending.shift(); if (old.eventId != null) queued.delete(old.eventId); }
  }
  const readMark = () => { try { const m = JSON.parse(memory.getMeta('cortex.ultima-anomalia') || 'null'); return m && finite(m.id) ? m : { id: 0, at: 0 }; } catch (_) { return { id: 0, at: 0 }; } };
  function markDone(eventId, at) {
    const m = readMark();
    if (eventId <= m.id) return;
    if (!memory.setMeta('cortex.ultima-anomalia', JSON.stringify({ id: eventId, at: Math.max(m.at, at) }))) log('fila', 'a marca da fila não gravou');
  }

  /** Anomalias de um evento gravado (o mesmo texto que a tela mandou). */
  function anomaliesOf(kind, at, data, id) {
    if (kind === 'lentidao') {
      const symptom = symptomOfEpisode(data);
      if (!symptom) return [];
      if (GAME_LOAD.has(symptom) && isGame(data.culprit)) return []; // o jogo pesando: esperado (o evento já está na memória)
      const from = finite(data.start) ? data.start : at - 5 * MIN;
      const to = finite(data.end) ? data.end : at;
      const value = data.kind !== 'throttle' && finite(data.peak) ? data.peak : undefined;
      return [{ kind: 'lentidao', symptom, at: to, window: { from, to }, data: { value, culprit: typeof data.culprit === 'string' ? data.culprit.slice(0, 80) : null, eventId: id } }];
    }
    if (kind === 'sessao') {
      if (data.migrada) return []; // sessão antiga trazida do armazenamento local: fica na memória, não vira investigação agora
      const summary = { verdict: data.verdict, findings: (data.findings || []).map((f) => ({ id: f })) };
      // P5 com a detecção de jogo do Cortex (I-3): o booleano 'jogo' do evento; eventos antigos usam o nome do jogo.
      const game = typeof data.jogo === 'boolean' ? data.jogo : typeof data.game === 'string' && !!data.game;
      return symptomsOfSession(summary, { game }).map((symptom) => ({ kind: 'sessao', symptom, at: data.to, window: { from: data.from, to: data.to }, data: { session: data.id, verdict: data.verdict || null, game } }));
    }
    return [];
  }
  function queueEvent(id, kind, at, data) {
    if (!(id > 0)) return; // não gravou: não dá para marcar; abre só nesta sessão
    const list = anomaliesOf(kind, at, data, id);
    if (!list.length) { markDone(id, at); return; }
    list.forEach((an, i) => enqueue(an, i === list.length - 1 ? id : null));
  }
  /** Depois de reiniciar: relê os eventos gravados depois da marca e que ainda não abriram nada. */
  function reloadQueue() {
    const m = readMark();
    // Na ordem dos ids (a marca é o maior id tratado: fora de ordem, um evento mais antigo poderia ser pulado).
    const evs = QUEUE_KINDS.flatMap((kind) => memory.events({ kind, from: m.at, limit: 500 })).filter((e) => e.id > m.id && !queued.has(e.id)).sort((a, b) => a.id - b.id);
    for (const e of evs) queueEvent(e.id, e.kind, e.at, e.data || {});
  }

  function observeMinute(m) {
    safe('minuto', () => {
      if (!m || typeof m !== 'object') return;
      const row = { t: Number(m.t) };
      for (const k of ['cpu', 'mem', 'disk', 'gpu', 'temp', 'cpuTemp', 'clock', 'clockRatio']) row[k] = finite(m[k]) ? m[k] : null;
      row.culprit = typeof m.culprit === 'string' ? m.culprit.slice(0, 80) : null;
      memory.addMinute(row);
    }, null);
  }

  /**
   * Eventos de relação: grava os do lab; resultado que contradiz uma relação apoiada reabre a conclusão dela. Só de
   * sessão concluída: cancelada ou abortada no meio não prova nada.
   */
  function noteLab(result) {
    if (!result || result.status !== 'completed') return;
    const evs = labMapEvents(result, now());
    for (const ev of evs) {
      if (ev.kind === 'experimento-contra' && map.state(ev.edgeId) === 'apoiada') reopen(ev.edgeId);
      if (!(memory.record('relacao', { data: ev }) > 0)) log('lab-mapa', 'relação do lab não gravou');
    }
    syncMap();
  }

  function reopen(edgeId) {
    for (const c of memory.list('conclusao', { limit: 1000 })) {
      const d = c.data || {};
      if (!d.verdict || d.verdict.status !== 'apoiada' || !(d.events || []).some((e) => e.edgeId === edgeId && e.kind === 'experimento-a-favor')) continue;
      const anomaly = anomalyOf(c.inv);
      if (anomaly) enqueue({ ...anomaly, at: now(), data: { ...(anomaly.data || {}), reaberta: { inv: c.inv, edgeId } } });
    }
  }

  const cleanKind = (k) => (typeof k === 'string' && /^[a-z][a-z-]{0,39}$/.test(k) ? k : null);
  function observeEvent(e) {
    safe('evento', () => {
      const kind = e && cleanKind(e.kind);
      if (!kind) return;
      const at = finite(Number(e.at)) ? Number(e.at) : now();
      let data = e.data && typeof e.data === 'object' ? e.data : {};
      if (JSON.stringify(data).length > 64 * 1024) data = { truncado: true };
      const id = memory.addEvent({ kind, at, data });
      if (id < 0) log('evento', 'evento não gravou');
      if (kind === 'lentidao') {
        if (id > 0) queueEvent(id, kind, at, data);
        else anomaliesOf(kind, at, data, null).forEach((an) => enqueue(an));
        // "Quem mais atrapalha": programa (não jogo) em primeiro plano numa lentidão do processador é visto como programa pesado.
        const culprit = typeof data.culprit === 'string' ? data.culprit.slice(0, 80) : null;
        if (culprit && data.kind === 'cpu' && !isGame(culprit) && !(memory.record('relacao', { data: { edgeId: 'programa_pesado>cpu', kind: 'visto', at, culprit, origem: 'lentidao' } }) > 0)) log('evento', 'relação do culpado não gravou');
      } else if (kind === 'lab') noteLab(data); // um resultado do lab não abre investigação
      else if (kind === 'diario') mudadosCache = null; // o Diário mudou: a próxima investigação relê os ajustes mexidos
    }, null);
  }

  /*
   * Sessão gravada (sala Sessões): o evento 'sessao' leva o resumo eterno (Salas.sessionResumo: jogo, duração, médias,
   * 1% piores, travadas, FPS e o que o Nexo notou); as séries pesadas vão para a câmera (amostras de 1 s na sessão `id`,
   * linha do tempo e FPS por segundo em `id#serie`), com a poda de sempre. Sessão com travadas ou quadros caindo fora
   * da carga normal do jogo vira anomalia pela fila de sempre (P5 em symptomsOfSession).
   */
  const SERIE = (id) => `${id}#serie`;
  function putSerie(id, startedAt, record) {
    const timeline = Array.isArray(record && record.timeline) ? record.timeline.slice(0, 2000) : [];
    const fpsSeries = Array.isArray(record && record.fpsSeries) ? record.fpsSeries.slice(0, 7200).map((v) => (finite(v) ? Math.round(v * 10) / 10 : null)) : [];
    if (!timeline.length && !fpsSeries.length) return;
    memory.camera.put(SERIE(id), [{ t: finite(startedAt) ? startedAt : now(), timeline, fpsSeries }]);
  }
  /** O evento 'sessao' (o mesmo formato de antes, mais o jogo e o resumo eterno). */
  function sessionEventData(id, summary, record, extra = {}) {
    const resumo = record ? Salas.sessionResumo({ ...record, id }) : null;
    if (resumo && record && record.focus && typeof record.focus === 'object') resumo.focus = { probes: finite(record.focus.probes) ? record.focus.probes : 0, nulo: finite(record.focus.nulo) ? record.focus.nulo : 0 };
    const meta = (summary && summary.meta) || (resumo && resumo.report.meta) || {};
    const to = finite(meta.endedAt) ? meta.endedAt : resumo && finite(resumo.endedAt) ? resumo.endedAt : now();
    const from = finite(meta.startedAt) ? meta.startedAt : resumo && finite(resumo.startedAt) ? resumo.startedAt : to - 5 * MIN;
    const b = (summary && summary.bottleneck) || (resumo && resumo.report.bottleneck) || {};
    const findings = (summary && Array.isArray(summary.findings) ? summary.findings : resumo ? resumo.report.findings : []);
    const fps = (summary && summary.fps) || (resumo && resumo.report.fps) || null;
    const game = (summary && typeof summary.game === 'string' && summary.game) || (resumo && resumo.game) || null;
    const jogo = Boolean(game) || (record ? Salas.sessionIsGame(record, isGame) : false);
    return { id, from, to, name: typeof meta.name === 'string' ? meta.name.slice(0, 80) : null, game: game ? String(game).slice(0, 80) : null, jogo, verdict: b.verdict || (summary && summary.verdict) || null,
      findings: findings.map((f) => f && f.id).filter((x) => typeof x === 'string').slice(0, 20), fps: fps && typeof fps === 'object' ? { avg: fps.avgFps ?? null, p1Low: fps.p1LowFps ?? null } : null,
      ...(resumo ? { resumo } : {}), ...extra };
  }
  function observeSession(s) {
    safe('sessao', () => {
      if (!s || typeof s !== 'object') return;
      const id = String(s.id || '').slice(0, 80);
      if (!id) return;
      const summary = s.summary && typeof s.summary === 'object' ? s.summary : {};
      const record = s.record && typeof s.record === 'object' ? s.record : null;
      if (Array.isArray(s.samples) && s.samples.length) memory.camera.put(id, s.samples.slice(0, 20000));
      const data = sessionEventData(id, summary, record);
      if (record) putSerie(id, data.from, record);
      const to = data.to;
      const eventId = memory.addEvent({ kind: 'sessao', at: to, data });
      if (eventId > 0) queueEvent(eventId, 'sessao', to, data);
      else { log('sessao', 'resumo da sessão não gravou'); anomaliesOf('sessao', to, data, null).forEach((an) => enqueue(an)); }
    }, null);
  }

  /*
   * A lista da sala Sessões: TODAS as sessões da memória, das mais novas para as mais antigas, em páginas (cursor
   * { at, id } da última mostrada; cada leitura tem limite pequeno, nunca a lista inteira). Sessão antiga do Cortex
   * (só o resumo curto) que ganhou o resumo completo na migração vem junto do evento 'sessao-resumo' dela.
   */
  const PAGE_MAX = 50;
  function sessionsPage({ before = null, limit = 12 } = {}) {
    return safe('sessoes', () => {
      const n = Math.max(1, Math.min(PAGE_MAX, Math.floor(Number(limit) || 12)));
      const cur = before && finite(Number(before.at)) && finite(Number(before.id)) ? { at: Number(before.at), id: Number(before.id) } : null;
      const rows = memory.events({ kind: 'sessao', to: cur ? cur.at : undefined, limit: n + 10, order: 'desc' })
        .filter((e) => !cur || e.at < cur.at || e.id < cur.id).slice(0, n);
      const bare = rows.filter((e) => !(e.data && e.data.resumo));
      const extra = new Map();
      if (bare.length) {
        const ats = bare.map((e) => e.at);
        for (const e of memory.events({ kind: 'sessao-resumo', from: Math.min(...ats), to: Math.max(...ats), limit: PAGE_MAX + 10 })) if (e.data && e.data.id) extra.set(e.data.id, e.data.resumo);
      }
      const items = rows.map((e) => Salas.sessionCard(e, extra.get(e.data && e.data.id) || null)).filter((c) => c.id);
      const last = rows[rows.length - 1];
      return { items, next: rows.length === n && last ? { at: last.at, id: last.id } : null, total: memory.countEvents('sessao') };
    }, { items: [], next: null, total: 0 });
  }
  /** O relatório de uma sessão: o resumo eterno e, enquanto a câmera tiver, a linha do tempo e o FPS por segundo. */
  function sessionGet(id) {
    return safe('sessoes', () => {
      const key = String(id || '').slice(0, 80);
      if (!key) return null;
      const ev = memory.findEvent('sessao', 'id', key);
      if (!ev) return null;
      const resumo = (ev.data && ev.data.resumo) || ((memory.findEvent('sessao-resumo', 'id', key) || {}).data || {}).resumo || null;
      const serie = memory.camera.get(SERIE(key), { limit: 1 })[0] || null;
      return { card: Salas.sessionCard(ev, resumo), resumo, timeline: serie && Array.isArray(serie.timeline) ? serie.timeline : [], fpsSeries: serie && Array.isArray(serie.fpsSeries) ? serie.fpsSeries : [], serieGone: !serie };
    }, null);
  }
  /*
   * Migração única das sessões do armazenamento local (até 10) para a memória eterna. Idempotente: a marca
   * 'cortex.sessoes.migradas' e o id de cada sessão impedem duplicar; tudo num lote só (falha no meio não grava nada nem
   * marca, e a tela tenta de novo na próxima abertura; o armazenamento local nunca é apagado aqui). Sessão que o Cortex
   * já tinha só pela metade ganha um 'sessao-resumo'. Sessão migrada não abre investigação (é passado).
   */
  const MIGRATED_SESSIONS = 'cortex.sessoes.migradas';
  function migrateSessions(list) {
    try {
      if (memory.getMeta(MIGRATED_SESSIONS)) return { ok: true, migrated: 0 };
      const records = (Array.isArray(list) ? list : []).slice(0, 20).filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && r.id && r.report && typeof r.report === 'object');
      let migrated = 0;
      memory.batch(() => {
        for (const raw of records) {
          const id = raw.id.slice(0, 80);
          const have = memory.findEvent('sessao', 'id', id);
          if (have && have.data && have.data.resumo) continue;
          if (have) {
            if (memory.findEvent('sessao-resumo', 'id', id)) continue;
            const resumo = Salas.sessionResumo({ ...raw, id });
            if (!(memory.addEvent({ kind: 'sessao-resumo', at: have.at, data: { id, resumo, migrada: true } }) > 0)) throw new Error('o resumo migrado não gravou');
          } else {
            const data = sessionEventData(id, null, raw, { migrada: true });
            if (!(memory.addEvent({ kind: 'sessao', at: data.to, data }) > 0)) throw new Error('a sessão migrada não gravou');
          }
          putSerie(id, raw.startedAt, raw);
          migrated += 1;
        }
        if (!memory.setMeta(MIGRATED_SESSIONS, String(now()))) throw new Error('a marca da migração não gravou');
      });
      return { ok: true, migrated };
    } catch (e) {
      log('sessoes', `migração das sessões locais: ${(e && e.message) || e}`);
      return { ok: false, migrated: 0 };
    }
  }

  function importLegacy(data) {
    return safe('importar', () => {
      const d = data && typeof data === 'object' ? data : {};
      const r = memory.importLegacy({ history: Array.isArray(d.history) ? d.history.slice(-20000) : [], brain: d.brain && typeof d.brain === 'object' ? d.brain : null });
      // ok:false = a memória falhou (a tela tenta de novo na próxima abertura); ok:true com 0 = nada novo a importar.
      return r && r.ok === true ? { ok: true, imported: Number(r.imported) || 0 } : { ok: false };
    }, { ok: false });
  }

  // ---------- ritmo ----------

  let lastRhythm = { state: rhythm.state(), reason: 'começando no ritmo leve', at: now() };
  safe('ritmo', () => memory.setFlushMs(FLUSH_MS.leve), null);

  let lastGame = { value: null, at: -Infinity };
  let lastIdle = { sec: null, at: 0 }; // a última leitura de ociosidade (a tela usa no portão de interrupção)
  let leveBackoffUntil = 0;
  async function checkRhythm() {
    try {
      // Leitura que falha vira "sem leitura": o ritmo cai para o leve (nunca fica preso no profundo).
      const raw = Number(await Promise.resolve().then(idleSec).catch(() => Number.NaN));
      const validIdle = Number.isFinite(raw) && raw >= 0;
      lastIdle = { sec: validIdle ? raw : null, at: now() };
      // "Testar mesmo com você usando" (pedido na Conversa): a ociosidade conta como suficiente; o jogo continua mandando.
      const emUso = validIdle && safe('config', () => config().emUso, false);
      const idle = emUso ? Math.max(raw, ENTER_IDLE_SEC) : raw;
      // A verificação completa e as manutenções não entram no "mesmo usando": a pessoa voltar ainda corta as duas.
      if (emUso && raw < EXIT_IDLE_SEC && active && (active.type === 'analise' || active.type === 'saude') && !active.interrupted) {
        if (!active.cut) active.cut = { motivo: 'voltou' };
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
      lastRhythm = { state: r.state, reason: r.reason, at: now() };
      if (r.changed) onRhythmChange(r);
      return r;
    } catch (e) {
      log('ritmo', e);
      // Erro no meio do tique: na dúvida, a pessoa está presente. Sai do profundo em vez de manter o trabalho pesado.
      try {
        const r = rhythm.check({ idleSec: Number.NaN, gameInForeground: null });
        lastRhythm = { state: r.state, reason: r.reason, at: now() };
        if (r.changed) onRhythmChange(r);
        return r;
      } catch (e2) {
        log('ritmo', e2);
        return { state: rhythm.state(), changed: false, reason: lastRhythm.reason };
      }
    }
  }

  function onRhythmChange(r) {
    if (r.state === 'leve') {
      // No "Testar agora" a pessoa está na frente do PC de propósito: voltar a mexer não corta o teste dela. Jogo
      // aberto (ou não dar para saber) corta, como sempre.
      if (forcing != null) Promise.resolve().then(gameInForeground).then((g) => { if (asGame(g) !== false) interruptActive(); }, () => interruptActive());
      else interruptActive();
    }
    safe('ritmo', () => memory.setFlushMs(FLUSH_MS[r.state] || FLUSH_MS.leve), null);
    const step = { type: 'ritmo', state: r.state, reason: r.reason };
    if (!(memory.record('pensamento', { data: { step, text: Narrate.say(step) } }) > 0)) log('ritmo', 'pensamento do ritmo não gravou');
    emit({ rhythm: r.state, reason: r.reason });
    if (r.state === 'profundo' && running) later(() => tick(), 1000); // o trabalho pesado começa já, sem esperar o próximo tique
  }

  // ---------- tique ----------

  let ticking = false;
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
    await onceToday('cortex.correlacoes', 'correlacoes', mine);
    await onceToday('cortex.manutencao', 'manutencao', async () => { memory.camera.prune(); await memory.backupDaily(); });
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
    const fresh = Relations.mineCorrelations(rows, map.edges()).filter((e) => !tauto(e));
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
    if (ticking) return;
    ticking = true;
    try {
      if (await busy()) return;
      while (pending.length) {
        const { anomaly: an, eventId } = pending[0];
        const inv = await call('abrir', () => engine.open(an), -1);
        pending.shift();
        if (eventId != null) { queued.delete(eventId); markDone(eventId, an.at || now()); }
        if (inv > 0) changed.add(inv);
        else log('abrir', `investigação de ${an.symptom} não abriu`);
      }
      safe('jogos', archiveGames, null);
      if (deep()) await call('profundo', daily, null);
      const ids = await call('retomar', () => engine.resume(), []);
      let worked = false; // algum passo andou: a referência espera um tique sem mais nada a fazer
      testRan = false;
      for (const inv of ids) {
        if (await busy()) break;
        const status = await call('passo', () => engine.step(inv), null);
        if (status && status !== lastStatus.get(inv) && status !== 'falha-gravacao') changed.add(inv);
        if (status === 'falha-gravacao') log('passo', `a memória não gravou um passo (investigação ${inv})`);
        if (status === 'continua' || testRan) worked = true;
        if (status === 'concluida' && lastStatus.get(inv) !== 'concluida') { safe('voz', () => sentirConclusao(inv), null); retificarSeReaberta(inv); }
        if (testRan) { if (status === 'concluida') lastStatus.delete(inv); else if (status) lastStatus.set(inv, status); break; } // um teste pesado por tique
        if (status === 'concluida') lastStatus.delete(inv);
        else if (status) lastStatus.set(inv, status);
      }
      safe('mapa', syncMap, null);
      if (!worked && !testRan) await call('referencia', buildReference, null);
      if (!worked && !testRan) await call('analise', deepInstrument, null);
      if (!worked && !testRan) await call('proposta', proposalInstrument, null);
      if (!worked && !testRan) await call('saude', healthInstrument, null);
      // Fase 3 (0.11.16): aprender com o próprio erro e refletir são leituras da memória (baratos); o repouso usa a IA
      // grátis por fora, só com o PC parado.
      if (!worked && !testRan) { safe('replay', replayInstrument, null); safe('reflexao', refletirLocal, 0); }
      if (!testRan) repousoInstrument().catch((e) => log('repouso', e, 'aviso'));
      // A busca na internet não ocupa o PC (só rede e a IA na nuvem): corre por fora, no máximo uma vez por dia.
      if (!testRan) discoveryInstrument().catch((e) => log('descoberta', e, 'aviso'));
    } catch (e) {
      log('tique', e);
    } finally {
      ticking = false;
      for (const inv of changed) emit({ inv });
      changed.clear();
    }
  }

  // ---------- Cortex 2.0 (fase 3, 0.11.16): lembranças, reflexões, repouso, voz, replay, retificação, colateral ----------

  const rotulo = (key) => { try { return typeof deps.rotulo === 'function' ? String(deps.rotulo(key) || key) : String(key); } catch (_) { return String(key); } };
  const LEMBRAVEIS = ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'lembranca', 'descoberta', 'pensamento'];
  const REFLETE = ['conclusao', 'replay', 'retificacao', 'colateral', 'descoberta', 'pensamento'];
  /** A conclusão não tem texto próprio: usa o motivo dela ou o último pensamento da investigação. */
  function comTexto(r) {
    if (!r || r.kind !== 'conclusao') return r;
    const p = memory.latest('pensamento', { inv: r.inv });
    const texto = (r.data && typeof r.data.reason === 'string' && r.data.reason) || (p && p.data && p.data.text) || '';
    return { ...r, data: { ...(r.data || {}), texto } };
  }
  /**
   * Memória ponderada (item 14): o que vai no pacote da Conversa para esta pergunta. Candidatos = o que a busca de texto
   * completo acha (relevância) + o que é importante e recente (60 dias), e o Lembrancas.escolher pesa os três.
   */
  function lembrar(pergunta, { k = 6 } = {}) {
    return safe('lembrar', () => {
      const cands = new Map();
      const q = typeof pergunta === 'string' ? pergunta.slice(0, 400) : '';
      if (q && typeof memory.buscar === 'function') for (const r of memory.buscar(q, { limit: 30, kinds: LEMBRAVEIS })) cands.set(r.id, r);
      for (const kind of ['conclusao', 'retificacao', 'replay', 'reflexao', 'colateral', 'lembranca']) {
        for (const r of memory.list(kind, { since: now() - 60 * DAY, limit: 15 })) if (!cands.has(r.id)) cands.set(r.id, { ...r, rank: 0 });
      }
      return Lembrancas.escolher([...cands.values()].map(comTexto), { agora: now(), k: Math.max(1, Math.min(12, Number(k) || 6)) })
        .map((l) => ({ at: l.at, kind: l.kind, texto: l.texto, importancia: l.importancia }));
    }, []);
  }

  /* Voz com estado (item 17): o vetor PAD vive no meta 'cortex.pad' e volta sozinho ao temperamento. */
  const VOZ_KEY = 'cortex.pad';
  let voz = safe('voz', () => Voz.criar(JSON.parse(memory.getMeta(VOZ_KEY) || 'null'), now()), null) || Voz.criar(null, now());
  function sentir(tipo) {
    return safe('voz', () => {
      if (!Object.prototype.hasOwnProperty.call(Voz.EMPURRAO, tipo)) return null;
      voz = Voz.evento(voz, tipo, now());
      if (!memory.setMeta(VOZ_KEY, JSON.stringify(voz))) log('voz', 'o humor do Cortex não gravou', 'aviso');
      return Voz.tom(voz, now());
    }, null);
  }
  const tom = () => safe('voz', () => Voz.tom(voz, now()), null);
  /** O fim de uma investigação mexe no humor: causa provada anima, suspeita derrubada também ensina. */
  function sentirConclusao(inv) {
    const end = memory.latest('conclusao', { inv });
    const v = end && end.data && end.data.verdict;
    if (!v) return;
    if (v.status === 'apoiada') sentir('provou');
    else if (Array.isArray(v.refuted) && v.refuted.length) sentir('derrubou');
  }

  /* Reflexões (item 15): a importância somada desde a última passa de 150 = hora de pensar no que aprendeu. */
  const REFLEXAO_KEY = 'cortex.reflexao.em';
  function desdeReflexao() {
    const desde = Number(memory.getMeta(REFLEXAO_KEY)) || 0;
    const rows = REFLETE.flatMap((kind) => memory.list(kind, { since: desde + 1, limit: 200 })).sort((a, b) => a.id - b.id).map(comTexto);
    return { desde, rows, ...Lembrancas.reflexaoDevida(rows, desde) };
  }
  function guardarReflexoes(lista, via) {
    let n = 0;
    for (const r of lista) if (memory.record('reflexao', { data: { texto: r.texto, refs: Array.isArray(r.refs) ? r.refs.slice(0, 12) : [], via, importancia: r.importancia || 6 } }) > 0) n += 1;
    if (!memory.setMeta(REFLEXAO_KEY, String(now()))) log('reflexao', 'a marca da reflexão não gravou');
    if (n) sentir('refletiu');
    return n;
  }
  /** Sem IA (ou com a IA sem achar o PC parado há um dia), a reflexão local: o Cortex nunca fica sem pensar. */
  let devidaDesde = null; // quando a reflexão ficou devida (nesta abertura): com a IA, o repouso tem um dia para fazê-la
  function refletirLocal() {
    const d = desdeReflexao();
    if (!d.devida) { devidaDesde = null; return 0; }
    if (devidaDesde == null) devidaDesde = now();
    if (iaReady() && now() - devidaDesde < DAY) return 0;
    const n = guardarReflexoes(Lembrancas.refletirLocal(d.rows), 'local');
    if (n) emit({ repouso: true });
    return n;
  }

  /*
   * Pensamento contínuo (item 16): com o PC parado (10 min sem mexer), sem jogo, na tomada e sem teste do Cortex, ele
   * pensa sozinho com a IA grátis (deps.pensar nunca usa chave paga): reflete sobre as lembranças e prepara a resposta
   * da pergunta que a pessoa provavelmente fará. No máximo 6 por dia, 45 min entre um e outro.
   */
  const REPOUSO_KEY = 'cortex.repouso';
  let repousando = false;
  function readRepouso() { try { const r = JSON.parse(memory.getMeta(REPOUSO_KEY) || 'null'); return r && typeof r === 'object' ? r : {}; } catch (_) { return {}; } }
  async function repousoInstrument() {
    if (repousando || typeof deps.pensar !== 'function') return;
    const st = readRepouso();
    const feitosHoje = st.dia === today() ? Number(st.feitos) || 0 : 0;
    // A ociosidade da última volta do ritmo; velha (mais de 2 min) ou ausente, lê de novo.
    const idle = lastIdle.at && now() - lastIdle.at < 2 * MIN ? lastIdle.sec : safe('ocioso', () => Number(typeof deps.idleSec === 'function' ? deps.idleSec() : Number.NaN), Number.NaN);
    const base = { iaConectada: iaReady(), idleSec: finite(idle) ? idle : null, bateria: onBattery(), testando: !!active || forcing != null, feitosHoje, ultimoEm: Number(st.ultimoEm) || 0, agora: now() };
    if (!Lembrancas.repousoPode({ ...base, jogo: false }).pode) return; // o barato primeiro; o primeiro plano só se o resto deixar
    const game = await Promise.resolve().then(gameInForeground).catch(() => true);
    if (!Lembrancas.repousoPode({ ...base, jogo: asGame(game) !== false }).pode) return;
    repousando = true;
    try {
      if (!memory.setMeta(REPOUSO_KEY, JSON.stringify({ dia: today(), feitos: feitosHoje + 1, ultimoEm: now() }))) { log('repouso', 'a cota do repouso não gravou', 'aviso'); return; }
      const pacote = typeof deps.pacote === 'function' ? String(await Promise.resolve().then(deps.pacote).catch(() => '') || '') : '';
      let pensou = 0;
      const d = desdeReflexao();
      if (d.devida && d.rows.length) {
        const recentes = d.rows.slice(-30);
        const texto = await deps.pensar(Lembrancas.pedidoReflexao(recentes, { pacote })).catch((e) => { log('repouso', e, 'aviso'); return ''; });
        const daIa = Lembrancas.lerReflexao(texto, recentes);
        pensou += guardarReflexoes(daIa.length ? daIa : Lembrancas.refletirLocal(recentes), daIa.length ? 'ia' : 'local');
      }
      const pergunta = Lembrancas.perguntaProvavel({
        investigacoes: list({ limit: 10 }).map((i) => ({ sintoma: rotulo(i.symptom), status: i.status })),
        propostas: proposals().items
      });
      const resposta = Lembrancas.lerPreparada(await deps.pensar(Lembrancas.pedidoPreparada(pergunta, pacote)).catch((e) => { log('repouso', e, 'aviso'); return ''; }));
      if (resposta && memory.record('lembranca', { data: { tipo: 'preparada', pergunta, texto: resposta, importancia: 5 } }) > 0) pensou += 1;
      if (!pensou) sentir('ocioso');
      emit({ repouso: true });
    } catch (e) { log('repouso', e, 'aviso'); } finally { repousando = false; }
  }
  /** O que o Cortex pensou sozinho (para a Conversa): reflexões e respostas preparadas dos últimos 3 dias. */
  function repouso() {
    return safe('repouso', () => {
      const since = now() - 3 * DAY;
      const itens = [...memory.list('reflexao', { since, limit: 12 }).map((r) => ({ at: r.at, tipo: 'reflexao', texto: r.data.texto, via: r.data.via || null })),
        ...memory.list('lembranca', { since, limit: 12 }).filter((r) => r.data && r.data.tipo === 'preparada').map((r) => ({ at: r.at, tipo: 'preparada', pergunta: r.data.pergunta || null, texto: r.data.texto }))]
        .filter((x) => typeof x.texto === 'string' && x.texto).sort((a, b) => b.at - a.at).slice(0, 6);
      const st = readRepouso();
      return { itens, humor: tom(), hoje: st.dia === today() ? Number(st.feitos) || 0 : 0, max: Lembrancas.MAX_POR_DIA, ativo: iaReady() && typeof deps.pensar === 'function' };
    }, { itens: [], humor: null, hoje: 0, max: Lembrancas.MAX_POR_DIA, ativo: false });
  }

  /*
   * Ideia 2 (item 18): uma previsão confiante que saiu errada é reinvestigada por replay, no máximo uma a cada 30 min.
   * Quando a conclusão se apoiou nela, a investigação reabre e mede de novo (a anomalia leva { replay }).
   */
  const REPLAY_EVERY = 30 * MIN;
  let replayAt = -Infinity;
  function replayInstrument() {
    if (now() - replayAt < REPLAY_EVERY) return null;
    replayAt = now();
    const feitos = new Set(memory.list('replay', { limit: 2000 }).map((r) => r.ref));
    const previsoes = memory.list('previsao', { limit: 5000 });
    const erro = Replay.errosParaReplay(previsoes, feitos).find((p) => memory.latest('conclusao', { inv: p.inv })); // aberta: o motor ainda corrige sozinho
    if (!erro) return null;
    const regs = ['hipotese', 'crenca', 'experimento', 'conclusao'].flatMap((kind) => memory.list(kind, { inv: erro.inv, limit: 500 }));
    const caso = Replay.montarCaso(erro, regs);
    const b = Raciocinio.brier(previsoes.map((r) => r.data).filter((x) => x && finite(x.p)));
    const r = Replay.reavaliar(caso, { calibrar: (p) => (b.n >= 5 ? Raciocinio.calibrar(p, b) : p) });
    const id = memory.record('replay', { inv: erro.inv, ref: erro.id, data: { texto: r.texto, conclusao: r.conclusao, remedir: r.remedir, pAntes: r.pAntes, pAgora: r.pAgora, proxima: r.proxima, de: caso.desfecho.conclusao ? caso.desfecho.conclusao.id : null } });
    if (!(id > 0)) { log('replay', 'a reinvestigação não gravou'); return null; }
    sentir('errou');
    if (r.remedir) {
      const anomaly = anomalyOf(erro.inv);
      if (anomaly) enqueue({ ...anomaly, at: now(), data: { ...(anomaly.data || {}), replay: { previsao: erro.id, de: erro.inv, replay: id } } });
    }
    changed.add(erro.inv);
    return r;
  }

  /*
   * Ideia 4 (item 19): uma investigação reaberta (replay ou experimento contra) concluiu diferente da original. A
   * original fica como era; a retificação diz o que mudou e marca para retestar o que dependia dela.
   */
  const RETESTAR_KEY = 'cortex.retestar';
  function readRetestar() { try { const r = JSON.parse(memory.getMeta(RETESTAR_KEY) || '[]'); return Array.isArray(r) ? r.filter((k) => typeof k === 'string') : []; } catch (_) { return []; } }
  function retificarSeReaberta(inv) {
    return safe('retificar', () => {
      const head = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === inv);
      const an = head && head.data && head.data.anomaly;
      const origem = an && an.data && (an.data.replay || an.data.reaberta);
      if (!origem) return null;
      const deInv = origem.de != null ? origem.de : origem.inv;
      const original = memory.latest('conclusao', { inv: deInv });
      const nova = memory.latest('conclusao', { inv });
      if (!original || !nova || original.id === nova.id || memory.latest('retificacao', { ref: original.id })) return null;
      const dependentes = [
        ...memory.list('proposta', { limit: 500 }).filter((r) => r.data && r.data.knob).map((r) => ({ id: r.id, kind: 'proposta', knob: r.data.knob })),
        ...memory.list('ajuste', { limit: 500 }).filter((r) => r.data && r.data.knob).map((r) => ({ id: r.id, kind: 'ajuste', knob: r.data.knob }))
      ];
      const ret = Replay.retificar({ id: original.id, inv: deInv, verdict: original.data.verdict }, { id: nova.id, inv, verdict: nova.data.verdict }, dependentes, rotulo);
      if (!ret) return null;
      if (!(memory.record('retificacao', { inv, ref: original.id, data: { texto: ret.texto, de: ret.de, para: ret.para, acoes: ret.acoes.slice(0, 20) } }) > 0)) { log('retificar', 'a retificação não gravou'); return null; }
      const knobs = [...new Set(ret.acoes.filter((a) => a.acao === 'retestar' && a.knob).map((a) => a.knob))];
      if (knobs.length && !memory.setMeta(RETESTAR_KEY, JSON.stringify([...new Set([...readRetestar(), ...knobs])].slice(-40)))) log('retificar', 'a lista para retestar não gravou');
      emit({ inv });
      return ret;
    }, null);
  }

  /*
   * Ideia 6 (item 20): o ajuste ganhou no geral mas piorou algum teste. Contexto que a pessoa não usa só é informado;
   * resposta anterior vale (até a perda dobrar); o resto vira UMA pergunta por ajuste.
   */
  function contextosAgora() {
    const t = now();
    const ledger = safe('colateral', () => Skills.ledger(memory.events({ kind: 'lentidao', from: t - 30 * DAY, to: t, limit: 2000, order: 'desc' }), isGame), []) || [];
    const jogos = memory.events({ kind: 'sessao', from: t - 30 * DAY, limit: 1000 }).filter((e) => e && e.data && (e.data.jogo === true || (typeof e.data.game === 'string' && e.data.game))).length;
    const programas = [...ledger.map((r) => r.name), ...(typeof deps.programas === 'function' ? safe('colateral', deps.programas, []) || [] : [])];
    return Replay.contextosDaPessoa({ programas, jogos });
  }
  function colateralDe(knob, benches, contextos = contextosAgora()) {
    const respostas = memory.list('colateral', { limit: 500 }).map((r) => r.data).filter((d) => d && d.knob === knob && d.resposta);
    return Replay.colateral({ knob, label: (Lab.knob(knob) || {}).label || knob, benches, contextos, respostas });
  }
  /** As perguntas de efeito colateral em aberto (no máximo uma por ajuste), para a Conversa. */
  function colateralPerguntas() {
    const latest = new Map();
    for (const r of memory.list('proposta', { limit: 2000 })) if (r.data && r.data.knob) latest.set(r.data.knob, r.data);
    const ctx = contextosAgora();
    const out = [];
    for (const [knob, d] of latest) {
      if (!(d.verdict === 'melhorou' || d.verdict === 'misto') || d.restoreFailed || !d.benches) continue;
      const c = colateralDe(knob, d.benches, ctx);
      if (c.pergunta) out.push(c.pergunta);
    }
    return out.slice(0, 3);
  }
  /** A resposta da pessoa ('tudo-bem' | 'importa') vale para cada contexto da pergunta, com a perda medida. */
  function responderColateral(knob, resposta) {
    return safe('colateral', () => {
      if (typeof knob !== 'string' || !['tudo-bem', 'importa'].includes(resposta)) return { ok: false };
      const q = colateralPerguntas().find((p) => p.knob === knob);
      if (!q) return { ok: false, reason: 'Essa pergunta já foi respondida.' };
      let ok = true;
      for (const c of q.contextos) {
        const texto = resposta === 'importa' ? `A pessoa disse que ${c.contexto} importa mais que o ganho de “${(Lab.knob(knob) || {}).label || knob}”.` : `A pessoa aceitou perder ${c.perdaPct.toFixed(1).replace('.', ',')}% em ${c.contexto} pelo ganho de “${(Lab.knob(knob) || {}).label || knob}”.`;
        if (!(memory.record('colateral', { data: { knob, contexto: c.contexto, resposta, perdaPct: c.perdaPct, texto } }) > 0)) ok = false;
      }
      emit({ propostas: true, convites: true });
      return { ok };
    }, { ok: false });
  }

  /*
   * Ideia 7 (item 29): o Cortex convida pela Conversa. Cada pedido aberto vira um convite com objetivo, alvo, duração,
   * o que muda e como volta. "Testar agora" = approve + testNow; "Depois" esconde por 4 h; "Não" nega; "Parar" corta o
   * teste (vira interrompido, não conta).
   */
  const ADIADOS_KEY = 'cortex.convites.adiados';
  const ADIAR_MS = 4 * 60 * MIN;
  function readAdiados() { try { const r = JSON.parse(memory.getMeta(ADIADOS_KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch (_) { return {}; } }
  function convites() {
    return safe('convites', () => {
      const adiados = readAdiados();
      const out = [];
      for (const r of memory.list('investigacao', { limit: 200 }).reverse()) {
        const st = statusOf(r.id);
        if (st.status !== 'aguardando' || (finite(adiados[r.id]) && adiados[r.id] > now())) continue;
        const a = st.pedido || {};
        const target = String(a.target || '');
        const knob = target.startsWith('ajuste:') ? target.slice(7) : null;
        const info = knob ? Lab.knob(knob) : null;
        const name = info ? info.label || knob : rotulo(target.replace(/^[a-z]+:/, ''));
        out.push({ id: `inv:${r.id}`, tipo: 'teste', inv: r.id, objetivo: `Descobrir a causa de “${rotulo(r.data.symptom)}”.`, alvo: name,
          duracao: info ? 'cerca de 10 minutos' : 'de 1 a 3 minutos',
          alteracoes: info ? `Muda “${name}” só durante o teste.` : 'Não muda nada no PC: só mede.',
          volta: info ? 'Volta ao original no fim, mesmo se der errado (fica no Diário de alterações).' : 'Nada para voltar.',
          risco: info ? info.risk || 'baixo' : 'baixo' });
        if (out.length >= 5) break;
      }
      for (const q of colateralPerguntas()) out.push({ id: `colateral:${q.knob}`, tipo: 'colateral', knob: q.knob, texto: q.texto, contextos: q.contextos.map((c) => c.contexto) });
      return { itens: out, testando: active ? { tipo: active.type, inv: forcing } : null };
    }, { itens: [], testando: null });
  }
  /** -> { ok, reason? } escolha: 'agora' | 'depois' | 'nao' */
  async function responderConvite(inv, escolha) {
    const id = Number(inv);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, reason: 'Convite inválido.' };
    if (escolha === 'agora') return testNow(id);
    if (escolha === 'nao') return { ok: answer(id, false) };
    if (escolha === 'depois') {
      const a = readAdiados();
      for (const k of Object.keys(a)) if (!(finite(a[k]) && a[k] > now())) delete a[k];
      a[id] = now() + ADIAR_MS;
      const ok = memory.setMeta(ADIADOS_KEY, JSON.stringify(a));
      emit({ convites: true });
      return { ok };
    }
    return { ok: false, reason: 'Escolha inválida.' };
  }

  /*
   * Caixa-preta (fase 4, itens 22 a 28): o incidente (os últimos 2 minutos do anel) vira um evento 'incidente' com o
   * que ele mostra, e as amostras vão para a câmera (podada com o tempo; o evento fica). ctx: { driverMudouEm,
   * aberturasDesde } da Imunidade, para cruzar com o cache de shader.
   */
  function observeIncidente(inc, ctx = {}) {
    return safe('incidente', () => {
      if (!inc || !finite(inc.at) || !CaixaPreta.MOTIVO[inc.motivo]) return null;
      const amostras = Array.isArray(inc.amostras) ? inc.amostras.slice(-1200) : [];
      const sinais = CaixaPreta.analisar(amostras, inc, ctx || {}).map((x) => ({ id: x.id, nivel: x.nivel, texto: x.texto, valor: finite(x.valor) ? x.valor : null }));
      const extra = {};
      for (const k of ['de', 'para', 'quadroMs', 'silencioMs']) if (finite(inc[k])) extra[k] = Math.round(inc[k]);
      const data = { motivo: inc.motivo, jogo: inc.jogo === true, sinais, n: amostras.length, ...extra };
      const id = memory.addEvent({ kind: 'incidente', at: inc.at, data });
      if (!(id > 0)) { log('incidente', 'o incidente da caixa-preta não gravou'); return null; }
      if (amostras.length) memory.camera.put(`incidente:${id}`, amostras);
      sentir('travou');
      emit({ incidente: id });
      return { id, at: inc.at, ...data };
    }, null);
  }
  /** Os incidentes dos últimos 30 dias, do mais novo ao mais antigo (para a sala Sessões e a Conversa). */
  function incidentes({ limit = 12 } = {}) {
    return safe('incidente', () => memory.events({ kind: 'incidente', from: now() - 30 * DAY, limit: Math.max(1, Math.min(100, Number(limit) || 12)), order: 'desc' })
      .map((e) => ({ id: e.id, at: e.at, motivo: e.data.motivo, porque: CaixaPreta.MOTIVO[e.data.motivo] || e.data.motivo, jogo: e.data.jogo === true, sinais: Array.isArray(e.data.sinais) ? e.data.sinais : [], n: e.data.n || 0 })), []);
  }

  // ---------- leitura para a tela ----------

  function statusOf(inv) {
    const end = memory.latest('conclusao', { inv });
    if (end) return { status: 'concluida', verdict: end.data.verdict, fimAt: end.at };
    const asks = memory.list('pedido', { inv, limit: 1000 });
    const answered = new Set(asks.filter((r) => r.ref != null).map((r) => r.ref));
    const ask = asks.filter((r) => r.ref == null && !answered.has(r.id)).pop();
    if (ask) return { status: 'aguardando', pedido: ask.data.action };
    const exps = memory.list('experimento', { inv, limit: 1000 });
    const resolved = new Set(exps.filter((r) => r.prev != null).map((r) => r.prev));
    if (exps.some((r) => r.data.status === 'esperando' && !resolved.has(r.id))) return { status: 'esperando' };
    return { status: 'aberta' };
  }

  function list({ limit = 50 } = {}) {
    return safe('listar', () => memory.list('investigacao', { limit: Math.max(1, Math.min(500, Number(limit) || 50)) }).reverse().map((r) => {
      const last = memory.latest('pensamento', { inv: r.id });
      return { inv: r.id, at: r.at, symptom: r.data.symptom, kind: (r.data.anomaly && r.data.anomaly.kind) || null, ...statusOf(r.id), pensamento: last ? last.data.text : null };
    }), []);
  }

  function get(inv) {
    return safe('ler', () => {
      const id = Number(inv);
      const head = memory.list('investigacao', { limit: 1000 }).find((r) => r.id === id);
      if (!head) return null;
      const rows = (kind) => memory.list(kind, { inv: id, limit: 500 });
      const crenca = memory.latest('crenca', { inv: id });
      const end = memory.latest('conclusao', { inv: id });
      const need = memory.latest('necessidade', { inv: id });
      return { inv: id, at: head.at, symptom: head.data.symptom, anomaly: head.data.anomaly, ...statusOf(id),
        hipoteses: rows('hipotese').map((r) => r.data), crenca: crenca ? crenca.data.beliefs : null, crencas: rows('crenca').map((r) => ({ at: r.at, beliefs: r.data.beliefs })),
        experimentos: rows('experimento').map((r) => ({ id: r.id, at: r.at, ...r.data })), provas: rows('prova').map((r) => ({ id: r.id, at: r.at, ref: r.ref, ...r.data })),
        pedidos: rows('pedido').map((r) => ({ id: r.id, at: r.at, ref: r.ref, ...r.data })), pensamentos: rows('pensamento').map((r) => ({ at: r.at, text: r.data.text, type: r.data.step && r.data.step.type })),
        necessidade: need ? need.data : null, conclusao: end ? end.data : null };
    }, null);
  }

  /**
   * Calibração (fase 3): a nota de Brier das previsões que o Cortex fez antes de cada teste, com a decomposição de
   * Murphy. 'fala' = o quanto ele acerta de verdade quando diz ~70% (a confiança calibrada), para a tela e a Conversa.
   */
  function calibration() {
    const pares = memory.list('previsao', { limit: 5000 }).map((r) => r.data).filter((d) => d && finite(d.p));
    const b = Raciocinio.brier(pares);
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
      return { ativo: true, ritmo: rhythm.state(), motivo: lastRhythm.reason, memoria: { bytes, saude: memory.health() },
        investigacoes: { abertas, aguardando, concluidas }, ativosHoje: tests, testesHoje: tests, testando: active ? active.type : null, config: settings(),
        desde: first && finite(first.t) ? first.t : null, provadas, calibracao: safe('calibracao', calibration, null) };
    }, { ativo: true, ritmo: rhythm.state(), motivo: lastRhythm.reason, erro: 'não consegui ler a memória agora' });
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
      semInterrupcoes: { on: quiet.on, desde: quiet.desde, ultimo: quiet.ultimo ? { ...quiet.ultimo } : null } };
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
        if (p.extremo) return { ok: false, reason: 'No "Só observar" o Cortex não mexe em nada. Para ligar o modo extremo, escolha antes "Pedir antes de testar" ou "Testar sozinho".', settings: settings() };
        extremo = { ...extremo, on: false };
      }
      if (wantsOn && extremo.on && String(p.consent || '').trim().toUpperCase() !== Lab.CONSENT_PHRASE) {
        return { ok: false, reason: `Para ligar o modo extremo, digite "${Lab.CONSENT_PHRASE}".`, settings: settings() };
      }
      const emUso = permission !== 'observar' && (typeof p.emUso === 'boolean' ? p.emUso : cur.emUso === true);
      // A pessoa mexeu na chave do modo extremo: daqui em diante vale a escolha dela, com ou sem IA.
      const extremoEscolhido = Boolean(stored && stored.extremoEscolhido) || Boolean(p.extremo && typeof p.extremo === 'object') || RISKS.includes(p.maxRisk);
      // Sem a pessoa mexer na chave, o extremo automático da IA não é gravado: desconectou a IA, ele some.
      const keep = !extremoEscolhido && cur.extremoAuto ? (stored && stored.extremo ? { ...stored.extremo } : { ...EXTREMO_OFF }) : extremo;
      const next = { permission, extremo: keep, chosen: true, emUso, ...(extremoEscolhido ? { extremoEscolhido: true } : {}) };
      if (!(memory.record('ajuste', { data: { origem: 'cortex.config', config: next } }) > 0) || !memory.setMeta('cortex.config', JSON.stringify(next))) {
        log('config', 'a configuração não gravou');
        return { ok: false, reason: 'Não consegui gravar a escolha agora.', settings: settings() };
      }
      stored = next;
      const after = config().extremo;
      // Teste arriscado em andamento e a chave mudou (desligou ou trocou de jeito): corta e volta ao original.
      if (active && active.type === 'intervir' && riskRank(active.risk) > riskRank('baixo') && forcing == null
        && (!after.on || after.modo !== cur.extremo.modo || (cur.permission === 'sozinho' && permission !== 'sozinho'))) safe('cancelar', interruptActive, null);
      else if (active && active.type === 'intervir' && riskRank(active.risk) > riskRank('baixo') && forcing != null && !after.on) safe('cancelar', interruptActive, null);
      // Rodada do plano em andamento e a permissão que a autorizou saiu (foi para "Só observar", ou deixou o "sozinho"): corta.
      if (active && active.type === 'proposta' && !active.interrupted && (permission === 'observar' || (cur.permission === 'sozinho' && permission !== 'sozinho'))) safe('cancelar', interruptActive, null);
      // "Só observar" não pede manutenção nem teste do plano: os pedidos abertos saem.
      if (permission === 'observar') safe('pedido', () => closeToolAsks((a) => a.type === 'manutencao' || a.type === 'proposta', 'cancelado'), null);
      emit({ settings: settings() });
      return { ok: true, settings: settings() };
    }, { ok: false, reason: 'Não consegui gravar a escolha agora.' });
  }

  /*
   * Armar o modo extremo "sozinho": cria agora, com a pessoa na frente do PC (a janela de permissão do Windows pode
   * aparecer), o ponto de restauração que deixa o Cortex testar ajustes arriscados sozinho pelas próximas 24 h. O
   * Cortex nunca cria esse ponto sozinho; vencido, ele volta a pedir pelo cartão de sempre. -> { ok, reason? }
   */
  async function armExtremo() {
    const c = config();
    if (!c.extremo.on) return { ok: false, reason: 'O modo extremo está desligado.' };
    return createPoint('arriscado');
  }
  async function createPoint(risk) {
    let p = null;
    try { p = typeof deps.restorePoint === 'function' ? await deps.restorePoint() : null; } catch (e) { p = { ok: false, note: String((e && e.message) || e) }; }
    if (!p || p.ok !== true) {
      const note = p && p.note ? ` (${String(p.note).slice(0, 160)})` : '';
      log('ponto', `ponto de restauração não criado${note}`, 'aviso');
      return { ok: false, reason: `Não consegui criar o ponto de restauração do sistema${note}. Sem ele, o Cortex não testa ajustes de risco ${risk}.` };
    }
    if (!memory.setMeta('cortex.ponto', JSON.stringify({ at: now(), note: typeof p.note === 'string' ? p.note.slice(0, 160) : null }))) {
      log('ponto', 'o ponto de restauração foi criado, mas a marca dele não gravou');
      return { ok: false, reason: 'Não consegui gravar a resposta agora.' };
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
    const closed = { ok: false, reason: 'Esse pedido já não está mais aberto.' };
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
      return { ok: false, reason: 'Não consegui responder ao pedido agora.' };
    }
  }

  // ---------- abertura e relógios ----------

  const timers = new Set();
  let running = false; // relógios ligados (start com timers)
  function later(fn, ms) {
    if (!running) return;
    const h = setTimeout(() => { timers.delete(h); fn(); }, ms);
    if (h && h.unref) h.unref();
    timers.add(h);
  }
  function loopRhythm() { later(async () => { await checkRhythm(); loopRhythm(); }, RHYTHM_MS[rhythm.state()] || RHYTHM_MS.leve); }
  function loopTick() { later(async () => { await tick(); loopTick(); }, TICK_MS[rhythm.state()] || TICK_MS.leve); }

  /**
   * Uma vez (meta cortex.v01-arquivo): investigação aberta que as regras novas (P4: curiosidade só de problema; P5: carga
   * do jogo) recusariam ganha uma conclusão 'nao-resolvido' e um pensamento, só acrescentando. O motor a vê fechada e
   * a página a mostra concluída. Se alguma gravação falhar, a marca não é posta e a próxima partida completa.
   */
  const ARCHIVE_KEY = 'cortex.v01-arquivo';
  const ARCHIVE_TEXT = 'Deixei de investigar: isso é a carga normal do computador (ou do jogo), não um problema.';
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
    safe('fila', reloadQueue, null);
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
    await call('retomar', () => engine.resume(), []);
    if (withTimers && !running) {
      running = true; loopRhythm(); loopTick();
      later(() => call('copia', backupIfStale, null), finite(deps.backupDelayMs) ? deps.backupDelayMs : BACKUP_LATE_MS);
    }
  }

  /** O lab, o benchmark ou a análise profunda da pessoa vão começar: corta o teste do Cortex (não vira prova). */
  function cancelActive() { return interruptActive(); }

  function stop() {
    running = false;
    for (const h of timers) clearTimeout(h);
    timers.clear();
    interruptActive();
  }

  return {
    ativo: true,
    observeMinute, observeEvent, observeSession, importLegacy, tick, checkRhythm, start, stop, cancelActive,
    settings, setSettings, armExtremo, testNow, approve, deny: (inv) => answer(inv, false), list, get, stats,
    observeDeep, observeQuick, views, toolAsk, answerTool, observePlan, observeOptimization, proposals, discoveries,
    sessionsPage, sessionGet, migrateSessions,
    /** Imunidade (carência do cache de shader): sessões de jogo gravadas desde `t` (ms). */
    gameSessionsSince: (t) => safe('sessoes-desde', () => memory.events({ kind: 'sessao', from: Number(t) || 0, limit: 1000 }).filter((e) => e && e.data && e.data.game).length, null),
    labMemory, labForRun, labRemember, labRestart, migrateLab, observeHealth, healthView,
    // Fase 3 (0.11.16): memória ponderada, voz, repouso, convites e efeitos colaterais.
    lembrar, sentir, tom, repouso, convites, responderConvite, responderColateral,
    // Fase 4 (0.11.16): a caixa-preta.
    observeIncidente, incidentes,
    rhythm: () => ({ state: rhythm.state(), reason: lastRhythm.reason, at: lastRhythm.at, testando: active ? active.type : null, ociosoSeg: lastIdle.sec === null ? null : Math.round(lastIdle.sec), ociosoAt: lastIdle.at || null }),
    /** Só para os testes: a ação que o motor recebe. */
    _act: act
  };
}

/** Cortex desligado (a memória não abriu): tudo responde, nada acontece. */
function disabled(reason) {
  const nothing = () => undefined;
  return {
    ativo: false,
    observeMinute: nothing, observeEvent: nothing, observeSession: nothing, importLegacy: () => ({ ok: false }),
    tick: async () => {}, checkRhythm: async () => ({ state: 'leve', changed: false, reason: 'Cortex desligado' }), start: async () => {}, stop: nothing, cancelActive: () => false,
    settings: () => ({ ...DEFAULT_CONFIG, ativo: false, semInterrupcoes: { on: false, desde: null, ultimo: null } }), setSettings: () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }),
    approve: async () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }), deny: () => false,
    armExtremo: async () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }), testNow: async () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }), list: () => [], get: () => null,
    observeDeep: () => false, observeQuick: () => ({ ok: false }), views: () => null, toolAsk: () => null,
    observePlan: () => false, observeOptimization: () => false, proposals: () => ({ at: null, items: [] }), discoveries: () => ({ at: null, tried: null, ativo: false, items: [] }), answerTool: () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }),
    // Sem a memória, a sala Sessões mostra o armazenamento local (items null) e a migração espera a próxima abertura.
    sessionsPage: () => ({ items: null, next: null, total: 0 }), sessionGet: () => null, gameSessionsSince: () => null, migrateSessions: () => ({ ok: false, migrated: 0 }),
    // Sem a memória, o laboratório usa a cópia local que a tela manda (como antes) e a migração espera.
    labMemory: () => ({ ok: false, migrated: false, evidence: {}, tabu: [], runs: [], totalRuns: 0 }), labRemember: () => false,
    labForRun: (local) => { const l = local && typeof local === 'object' ? local : {}; const c = Lab.sanitizeMemory(l.evidence, l.tabu); return { evidence: c.evidence, tabu: c.tabu, eternal: false }; }, labRestart: () => false, migrateLab: () => ({ ok: false, migrated: 0 }),
    observeHealth: () => false, healthView: async () => ({ items: [], next: [], permission: 'observar', needsAdmin: null, ativo: false }),
    stats: () => ({ ativo: false, motivo: String(reason || 'memória indisponível') }),
    lembrar: () => [], sentir: () => null, tom: () => null, repouso: () => ({ itens: [], humor: null, hoje: 0, max: 0, ativo: false }),
    observeIncidente: () => null, incidentes: () => [],
    convites: () => ({ itens: [], testando: null }), responderConvite: async () => ({ ok: false, reason: 'O Cortex está desligado: a memória dele não abriu.' }), responderColateral: () => ({ ok: false }),
    rhythm: () => ({ state: 'leve', reason: 'Cortex desligado', at: null, testando: null }),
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

module.exports = { createCortex, symptomOfEpisode, symptomsOfSession, machineOf, labOutcome, labMapEvents, diarioKnobs };
