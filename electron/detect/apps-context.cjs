/*
 * Contexto do que a pessoa está fazendo (v0.11.17, item 46): chamada de voz/vídeo, gravação/transmissão e compilação,
 * só pelos nomes dos processos e pela árvore (nada de abrir processo nem olhar a tela). Serve para o Cortex e o Jarvis
 * não testarem nada pesado no meio de uma reunião, de uma live ou de um build.
 * "certeza": 'alta' quando o processo só existe durante a atividade (ex.: CptHost.exe do Zoom em reunião);
 *            'media' quando o app costuma estar aberto à toa (Discord, Teams).
 */
const { base, ancestralCom } = require('./process-tree.cjs');

const CATALOGO = Object.freeze({
  chamada: [
    { app: 'Zoom', nomes: ['cpthost'], certeza: 'alta' },
    { app: 'Zoom', nomes: ['zoom'], certeza: 'media' },
    { app: 'Microsoft Teams', nomes: ['ms-teams', 'teams'], certeza: 'media' },
    { app: 'Discord', nomes: ['discord', 'discordptb', 'discordcanary'], certeza: 'media' },
    { app: 'Skype', nomes: ['skype'], certeza: 'media' },
    { app: 'Slack', nomes: ['slack'], certeza: 'media' },
    { app: 'WhatsApp', nomes: ['whatsapp'], certeza: 'media' },
    { app: 'Google Meet', nomes: ['meet'], certeza: 'media' }
  ],
  gravacao: [
    { app: 'OBS Studio', nomes: ['obs64', 'obs32', 'obs'], certeza: 'media' },
    { app: 'Streamlabs', nomes: ['streamlabs obs', 'streamlabs desktop'], certeza: 'media' },
    { app: 'XSplit', nomes: ['xsplit.core', 'xsplitbroadcaster'], certeza: 'media' },
    { app: 'Medal', nomes: ['medal'], certeza: 'media' },
    { app: 'Bandicam', nomes: ['bdcam', 'bandicam'], certeza: 'media' },
    { app: 'Xbox Game Bar', nomes: ['gamebarftserver'], certeza: 'alta' },
    { app: 'NVIDIA ShadowPlay', nomes: ['nvsphelper64', 'nvsphelper'], certeza: 'media' },
    { app: 'AMD ReLive', nomes: ['amdow', 'amdrsserv'], certeza: 'media' },
    { app: 'FFmpeg', nomes: ['ffmpeg'], certeza: 'alta' },
    { app: 'GPU Screen Recorder', nomes: ['gpu-screen-recorder'], certeza: 'alta' },
    { app: 'SimpleScreenRecorder', nomes: ['simplescreenrecorder'], certeza: 'media' },
    { app: 'Kooha', nomes: ['kooha'], certeza: 'media' }
  ],
  compilacao: [
    { app: 'MSVC', nomes: ['cl', 'link', 'msbuild', 'vbcscompiler'], certeza: 'alta' },
    { app: 'GCC/Clang', nomes: ['cc1', 'cc1plus', 'gcc', 'g++', 'clang', 'clang++', 'ld', 'ld.lld', 'lld-link'], certeza: 'alta' },
    { app: 'Rust', nomes: ['rustc'], certeza: 'alta' },
    { app: 'Make/Ninja', nomes: ['make', 'ninja', 'cmake'], certeza: 'alta' },
    { app: 'Unreal', nomes: ['unrealbuildtool', 'shadercompileworker'], certeza: 'alta' },
    { app: 'Unity', nomes: ['unity.compiler', 'bee_backend'], certeza: 'alta' },
    { app: 'Java/Gradle', nomes: ['javac'], certeza: 'alta' },
    { app: 'Go', nomes: ['compile', 'go-build'], certeza: 'media' },
    { app: '.NET', nomes: ['csc', 'dotnet-build'], certeza: 'alta' }
  ]
});
// "compile" e "link" são nomes genéricos: só contam com um pai de compilação conhecido.
const PRECISA_PAI = new Set(['compile', 'link', 'ld']);
const PAIS_DE_BUILD = new Set(['go', 'cargo', 'msbuild', 'make', 'ninja', 'cmake', 'devenv', 'gcc', 'clang', 'rustc', 'cl', 'node', 'gradle', 'java']);

/** Índice nome -> entrada do catálogo (montado uma vez). */
const INDICE = (() => {
  const m = new Map();
  for (const [tipo, itens] of Object.entries(CATALOGO)) for (const item of itens) for (const nome of item.nomes) m.set(nome, { tipo, ...item });
  return m;
})();

/**
 * contexto(procs, arvore?) -> { chamada: [...], gravacao: [...], compilacao: [...], ocupado, resumo }
 * Cada item: { app, certeza, pids }. `ocupado` é true quando há algo de certeza alta (não testar nada pesado agora).
 */
function contexto(procs, arvore = null) {
  const achados = { chamada: new Map(), gravacao: new Map(), compilacao: new Map() };
  for (const p of procs || []) {
    const nome = base(p.nome || p.name);
    const item = INDICE.get(nome);
    if (!item) continue;
    if (PRECISA_PAI.has(nome) && !(arvore && ancestralCom(arvore, p.pid, PAIS_DE_BUILD, 3))) continue;
    const chave = item.app;
    const atual = achados[item.tipo].get(chave);
    if (atual) {
      atual.pids.push(p.pid);
      if (item.certeza === 'alta') atual.certeza = 'alta';
    } else achados[item.tipo].set(chave, { app: item.app, certeza: item.certeza, pids: [p.pid] });
  }
  const out = {};
  for (const tipo of Object.keys(achados)) out[tipo] = [...achados[tipo].values()];
  const alto = (tipo) => out[tipo].some((i) => i.certeza === 'alta');
  out.ocupado = alto('chamada') || alto('gravacao') || alto('compilacao');
  out.resumo = Object.keys(achados).filter((tipo) => out[tipo].length).map((tipo) => `${tipo}: ${out[tipo].map((i) => i.app).join(', ')}`).join(' · ') || null;
  return out;
}

module.exports = { CATALOGO, contexto };
