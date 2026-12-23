/*
 * Processo principal · os servidores MCP internos (v0.11.19, fatia 19.3): monta os quatro servidores, o host, os hooks do
 * próprio Nexo, as habilidades e o leitor de registros longos, e deixa tudo em nx.mcp para a Conversa (jarvis.cjs).
 * As pastas que a IA pode ler nascem aqui, na abertura, e não mudam mais.
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarHooks } = require('../ia-tools/hooks.cjs');
const { registrarNativos } = require('../ia-tools/hooks-nativos.cjs');
const { criarSkills } = require('../ia-tools/skills-loader.cjs');
const { criarSubagente } = require('../ia-tools/subagente.cjs');
const { criarHost } = require('../mcp/mcp-host.cjs');
const { criarRaizes } = require('../mcp/raizes.cjs');
const { criarArquivos } = require('../mcp/servidores/arquivos.cjs');
const { criarAutomacao } = require('../mcp/servidores/automacao.cjs');
const { criarDocumentos } = require('../mcp/servidores/documentos.cjs');
const { criarTelemetria } = require('../mcp/servidores/telemetria.cjs');
const Imunidade = require('../../src/cortex/imunidade.js');
const { t } = require('../../src/i18n.js');

const FOCO_VALE_MS = 20000; // depois disso, o que se sabia do primeiro plano já é velho
const DIA = 86400000;
const PAGINAS = 5;

/** As pastas de registro liberadas, por sistema. */
function pastasLiberadas({ userData, platform, env }) {
  const nexo = { id: 'nexo', titulo: 'registro de erros do Nexo', pasta: path.join(userData, 'logs'), extensoes: ['.log'] };
  if (platform !== 'win32') return [nexo, { id: 'sistema', titulo: 'registros do Linux', pasta: '/var/log', extensoes: ['.log'] }];
  const windows = env.SystemRoot || String.raw`C:\Windows`;
  return [
    nexo,
    { id: 'drivers', titulo: 'instalação de dispositivos e drivers (setupapi)', pasta: path.join(windows, 'INF'), extensoes: ['.log'] },
    { id: 'reparo', titulo: 'verificação dos arquivos do Windows (CBS, usado pelo SFC)', pasta: path.join(windows, 'Logs', 'CBS'), extensoes: ['.log'] },
    { id: 'dism', titulo: 'reparo da imagem do Windows (DISM)', pasta: path.join(windows, 'Logs', 'DISM'), extensoes: ['.log'] }
  ];
}

module.exports = function instalar(nx) {
  const { cortexGameInForeground, errorLog, getSystemSnapshot } = nx;
  const { redact } = errorLog;
  const log = (etapa, message) => { try { errorLog.record({ source: 'principal', level: 'aviso', message: `MCP interno: ${String(message).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } };

  // O primeiro plano, pelo que a sonda e o pulso já leram: nada aqui dispara uma leitura nova.
  const foco = { em: 0, jogo: null };
  const emJogo = () => (Date.now() - foco.em < FOCO_VALE_MS ? foco.jogo : null);
  nx.emJogo = emJogo; // true, false ou null (ainda não sei): electron/ipc/ia.cjs decide com isso se a IA do PC pode trabalhar
  nx.focoDeJogo = (jogo) => {
    if (typeof jogo !== 'boolean') return;
    nx.travadas?.foco(jogo);
    const entrou = jogo && emJogo() !== true;
    foco.em = Date.now();
    foco.jogo = jogo;
    if (entrou) { hooks.jogoNaFrente(); void nx.ia?.jogoAbriu(); } // a IA deste PC devolve a memória da placa
  };

  const subagente = criarSubagente({
    pensar: async (mensagens, { sinal, esquema }) => (await nx.ia.ask(mensagens, { signal: sinal, esquema, freeOnly: true, fundo: false, maxTokens: 500, intencao: 'resumo' })).text
  });
  const hooks = registrarNativos(criarHooks({ log, motivoDoErro: () => t('system.ia.hook.falhou') }), { redigir: redact, emJogo, tipoNaFrente: () => nx.porTipo?.naFrente() ?? null, soltar: () => subagente.parar('jogo') });
  const skills = criarSkills({ fs, path, pasta: path.join(__dirname, '..', 'skills'), log });

  function raizes() {
    const pecas = { fs, path, home: os.homedir() };
    try { return criarRaizes(pecas, pastasLiberadas({ userData: app.getPath('userData'), platform: process.platform, env: process.env })); } catch (e) { log('raizes', e.message); return criarRaizes(pecas, []); }
  }
  /** Os eventos de um tipo, do mais novo ao mais antigo. */
  async function eventos(tipo, dias) {
    const out = [];
    let cursor;
    for (let i = 0; i < PAGINAS; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- cada página começa onde a anterior parou
      const p = await nx.cortex.paginaDaMemoria({ o: 'eventos', tipo, de: Date.now() - dias * DIA, cursor, linhas: 5000 });
      out.push(...(p?.linhas || []));
      cursor = p?.proximo;
      if (!cursor) break;
    }
    return out.reverse();
  }
  const espiar = () => { try { return nx.imunidade?.peek?.() || null; } catch { return null; } };
  async function agora() {
    const s = await getSystemSnapshot();
    const calor = Object.fromEntries(Object.entries(s.temperatureReadings || {}).filter(([, v]) => Array.isArray(v))
      .map(([grupo, lista]) => [grupo, lista.filter((r) => Number.isFinite(r?.celsius)).slice(0, 6).map((r) => ({ nome: String(r.name || r.label || '').slice(0, 40), celsius: r.celsius }))]));
    return { cpuPct: s.cpuUsage ?? null, memoriaPct: s.memoryPercent ?? null, processador: s.cpuModel, sistema: s.operatingSystem, ligadoHaHoras: Math.round((s.uptimeSeconds || 0) / 360) / 10, temperaturas: calor };
  }

  const host = criarHost({
    redigir: redact, hooks, log, versao: app.getVersion(),
    // Nenhum servidor interno precisa que a IA pense por ele: sem consentFor, o pedido é negado.
    servidores: [
      criarTelemetria({ agora, paginaDaMemoria: (pedido) => nx.cortex.paginaDaMemoria(pedido) }),
      criarDocumentos({
        consultar: (comando, args) => nx.cortex.consultar(comando, args), eventos, erros: async () => (await errorLog.list({ limit: 100 }))?.groups || [],
        telasAzuis: () => { const d = espiar(); return d ? d.dumps || [] : null; },
        shader: () => { const d = espiar(); return d ? Imunidade.shader(d.shaders || [], { driverMudouEm: d.driverMudouEm, aberturasDesde: d.aberturasDesde }) : null; }
      }),
      criarArquivos({ fs, path, raizes: raizes() }),
      criarAutomacao({ jogo: () => cortexGameInForeground() })
    ]
  });
  app.on('before-quit', () => { subagente.parar('saindo'); void host.fechar(); });
  nx.mcp = Object.freeze({ hooks, host, skills, subagente });
};
module.exports.pastasLiberadas = pastasLiberadas;
