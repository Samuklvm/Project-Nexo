/*
 * O Cortex do lado de dentro do processo auxiliar (v0.11.18, itens 1 e 17). Aqui moram o createCortex e a memória
 * eterna: com a flag app.utilityWorker ligada, este é o único processo que escreve no memoria.db.
 *
 * O que o Cortex precisa do app (benchmark, laboratório, sensores, IA, manutenção) volta pela ponte como pedido
 * 'dep.<nome>'. O que ele lê sem esperar (ociosidade, bateria, IA conectada, jogos conhecidos) vem no 'ambiente', que o
 * app manda a cada 2 s. Ambiente velho conta como "pessoa no PC": na dúvida, o Cortex não testa.
 *
 * criarLado({ enviar }) → { receber(msg), fechar() }
 */
'use strict';

const { createCortex } = require('../../src/cortex/cortex.cjs');
const { createMemory } = require('../../src/cortex/memory.cjs');
const { createRhythm } = require('../../src/cortex/rhythm.js');
const { rotulo } = require('../../src/cortex/rotulos.cjs');
const Session = require('../../src/session.js');
const Textos = require('../../src/i18n.js');
const { createIsGame } = require('../cortex-host.cjs');
const { criarPonte } = require('./ponte.cjs');
const { t } = require('../../src/i18n.js');

const AMBIENTE_VELHO_MS = 10000;
const ESPELHO_MS = 1000;
/** O que o app pode pedir à memória sem passar pelo Cortex: o meta, a cópia que a pessoa exporta e a volta do sync. */
const MEMORIA = Object.freeze(['getMeta', 'setMeta', 'backup', 'reimportar', 'cura']);
/** Dependências que são só um pedido e a resposta. */
const PEDIDOS = ['bench', 'busy', 'causal', 'deepHeat', 'deepRun', 'desempatar', 'discover', 'gameInForeground', 'labRun', 'pacote', 'pensar', 'pensarEmGrupo', 'quiet', 'restorePoint', 'sample'];

function criarLado({ enviar, now = Date.now, criarMemoria = createMemory, criarCortex = createCortex }) {
  let aberta = null; // o resultado de createMemory
  let cortex = null;
  let ambiente = null;
  let ambienteEm = 0;
  let biblioteca = new Map(); // executável de jogo da biblioteca (minúsculo, sem extensão) → 'game' | 'app'
  let ultimoEspelho = '';
  let relogio = null;

  const isGame = createIsGame({
    matchName: (nome) => { const kind = biblioteca.get(String(nome).trim().toLowerCase().replace(/\.exe$/, '')); return kind ? { kind } : null; },
    classify: (fg) => Session.classifyForeground(fg)
  });
  const fresco = () => (ambiente && now() - ambienteEm <= AMBIENTE_VELHO_MS ? ambiente : null);

  function receberAmbiente(novo) {
    if (!novo || typeof novo !== 'object') return;
    ambiente = novo;
    ambienteEm = now();
    if (Textos.supported(novo.idioma) && novo.idioma !== Textos.locale) Textos.setLanguage(novo.idioma); // os textos deste processo saem no idioma da tela
    if (Array.isArray(novo.biblioteca)) biblioteca = new Map([...novo.biblioteca].reverse()); // nome repetido: vale o primeiro, como no matchName
    for (const nome of Array.isArray(novo.vistos) ? novo.vistos : []) isGame.learn(nome);
  }

  /** settings() e rhythm() que o app lê sem esperar: vão quando mudam. */
  function espelhar() {
    if (!cortex) return null;
    const espelho = { ativo: cortex.ativo !== false, settings: cortex.settings(), rhythm: cortex.rhythm() };
    const texto = JSON.stringify(espelho);
    if (texto !== ultimoEspelho) { ultimoEspelho = texto; ponte.avisar('espelho', [espelho]); }
    return espelho;
  }

  function dependencias({ plataforma, tem = [], saude = [] }) {
    const pedir = (nome) => (...args) => ponte.pedir(`dep.${nome}`, args);
    const deps = {
      memory: aberta, rhythm: createRhythm(), now, platform: plataforma, isGame, rotulo,
      idleSec: () => fresco()?.ociosoSeg ?? 0,
      onBattery: () => fresco()?.bateria === true,
      iaConnected: () => ambiente?.ia === true,
      iaFolga: () => fresco()?.folga || null,
      deepReady: () => fresco()?.janela === true,
      imunidade: () => ambiente?.imunidade || null,
      labCancel: () => { ponte.avisar('dep.labCancel'); },
      deepCancel: () => { ponte.avisar('dep.deepCancel'); },
      cancelarPensar: () => { ponte.avisar('dep.cancelarPensar'); },
      health: { platform: plataforma, ...Object.fromEntries(saude.map((nome) => [nome, (...args) => ponte.pedir(`saude.${nome}`, args)])) },
      compositor: require('../forge/test-composer.cjs').createTestComposer({ pensar: (mensagens) => ponte.pedir('dep.pensarCodigo', [mensagens]) }),
      emit: (canal, dados) => { ponte.avisar('emitir', [canal, dados]); espelhar(); },
      viver: (evento) => { ponte.avisar('viver', [evento]); },
      log: (entrada) => { ponte.avisar('registrar', [entrada]); }
    };
    for (const nome of PEDIDOS) if (tem.includes(nome)) deps[nome] = pedir(nome);
    return deps;
  }

  function abrir(config) {
    if (cortex) throw new Error('o Cortex já está aberto');
    receberAmbiente(config.ambiente);
    aberta = criarMemoria({ dir: config.dir, log: (etapa, msg, level = 'aviso') => ponte.avisar('registrar', [{ source: 'principal', level, message: `Memória: ${String(msg).slice(0, 300)}`, context: { etapa, vigia: 'memoria' } }]) });
    cortex = criarCortex(dependencias(config));
    relogio = setInterval(espelhar, ESPELHO_MS);
    return { memoria: aberta.ok === true, erro: aberta.ok ? null : aberta.error || null, espelho: espelhar() };
  }

  async function atender(nome, args) {
    if (nome === 'ambiente') return receberAmbiente(args[0]);
    if (nome === 'abrir') return abrir(args[0] || {});
    if (nome === 'largar') return fechar();
    if (!cortex) throw new Error(t('cortexMotor.cortexAindaEstaAbrindo'));
    if (nome === 'comecar') { await cortex.start({ snapshot: () => ponte.pedir('dep.snapshot'), version: args[0] }); espelhar(); return true; }
    if (nome.startsWith('memoria.')) {
      const metodo = nome.slice(8);
      if (!MEMORIA.includes(metodo) || !aberta.ok) throw new Error(t('cortexMotor.memoriaIndisponivel'));
      return aberta.memory[metodo](...args);
    }
    const metodo = nome.startsWith('cortex.') ? nome.slice(7) : '';
    if (!metodo || metodo.startsWith('_') || !Object.prototype.hasOwnProperty.call(cortex, metodo) || typeof cortex[metodo] !== 'function') return undefined;
    try { return await cortex[metodo](...args); } finally { espelhar(); }
  }

  const ponte = criarPonte({ enviar, atender });

  /** Corta o teste em andamento e fecha o banco: o que estava na fila de minutos é gravado aqui. */
  function fechar() {
    if (relogio) clearInterval(relogio);
    relogio = null;
    ultimoEspelho = '';
    try { cortex?.stop(); } catch { /* segue para fechar o banco */ }
    cortex = null;
    try { if (aberta?.ok) aberta.memory.close(); } finally { aberta = null; }
  }

  return { receber: ponte.receber, fechar };
}

module.exports = { MEMORIA, PEDIDOS, criarLado };
