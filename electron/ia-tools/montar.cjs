/*
 * Monta as ferramentas da IA com as peças de verdade do processo principal (0.11.17, itens 22 a 25): o Cortex, as
 * medições, a Imunidade, o doutor da rede, a Biblioteca, o Sync 2.0, as conexões de IA, os servidores internos (nx.mcp) e o PC. Tudo é lido de nx na
 * hora da chamada (as peças nascem em ordens diferentes no main.cjs).
 *
 * A trava de saúde (guard): nenhuma mudança roda com o Cortex testando, uma medição ou o laboratório no ar.
 */
'use strict';

const { execFile } = require('child_process');
const fsSync = require('fs');
const Imunidade = require('../../src/cortex/imunidade.js');
const { analyze: analyzeNet } = require('../net-doctor.cjs');
const { createAppTools } = require('./app-control.cjs');
const { createPcTools } = require('./pc-actions.cjs');
const { createDeteccaoTools } = require('./deteccao.cjs');
const { createExecutor } = require('./executor.cjs');
const { anotar } = require('../mcp/acoes.cjs');
const { createBarramento, createDescobrir } = require('../mcp/app-registry.cjs');
const { createLeituras } = require('../mcp/leituras.cjs');
const { createLeiturasDaMemoria } = require('../mcp/leituras-memoria.cjs');
const Externos = require('../external-whitelist.cjs');
const { createFerramentasDoHost } = require('./do-host.cjs');

const FOLDERS = { downloads: 'downloads', documentos: 'documents', 'area-de-trabalho': 'desktop', imagens: 'pictures', musicas: 'music', videos: 'videos' };

/** Roda um programa por caminho, com argumentos em lista; código de saída diferente de 0 volta no resultado (não estoura). */
function runFile(file, args, { timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      resolve({ code: error ? (Number.isInteger(error.code) ? error.code : 1) : 0, stdout: String(stdout || '') });
    });
  });
}

function folders(app) {
  const out = {};
  for (const [id, name] of Object.entries(FOLDERS)) { try { out[id] = app.getPath(name); } catch { /* pasta que o sistema não tem */ } }
  return out;
}

/** A Imunidade em avisos (a mesma análise pura que a tela usa), a partir da coleta só de leitura. */
async function imunidadeAvisos(nx) {
  const d = await nx.imunidade.scan({ force: false });
  if (!d) return { avisos: [] };
  const nvme = (d.nvme || []).map((disk) => (disk.log ? { ...Imunidade.nvme(disk.log, disk.historico || []), id: disk.id, nome: disk.nome } : null)).filter(Boolean);
  const r = { nvme, autopsia: d.platform === 'win32' ? Imunidade.autopsia(d.dumps || [], d.eventos || {}) : null, circulo: Imunidade.emCirculo(d.windowsUpdate?.historico?.eventos, d.windowsUpdate?.historico?.cbs), drivers: Imunidade.drivers(d.drivers || {}), bateria: Imunidade.bateria(d.baterias), memoria: Imunidade.memoria(d.memoria) };
  return { avisos: Imunidade.avisos(r).map((a) => a.texto) };
}

async function topProcesses(nx) {
  const r = await nx.getTopProcesses();
  const rows = [...(r?.byCpu || []), ...(r?.byMemory || [])];
  const seen = new Set();
  return rows.filter((p) => p && p.name && !seen.has(p.name) && seen.add(p.name)).map((p) => ({
    name: p.name, cpu: Number.isFinite(p.cpuPercent) ? Math.round(p.cpuPercent) : (Number.isFinite(p.cpu) ? Math.round(p.cpu) : null),
    memMb: Number.isFinite(p.memoryBytes) ? Math.round(p.memoryBytes / 1048576) : null
  }));
}

function createNexoExecutor(nx, { app, shell, aoAgir }) {
  const call = (fn) => (...args) => fn(...args);
  const appTools = createAppTools({
    cortex: {
      settings: call(() => nx.cortex.settings()), setSettings: call((patch) => nx.modoSozinho.mudar(patch, (novo) => nx.cortex.setSettings(novo))), testNow: call((inv) => nx.cortex.testNow(inv)),
      cancelActive: call(() => nx.cortex.cancelActive()), list: call((o) => nx.cortex.list(o)), stats: call(() => nx.cortex.stats()), proposals: call(() => nx.cortex.proposals())
    },
    bench: {
      cpu: async (mode, ms) => { await nx.yieldCortex(); return nx.runCpuBench(mode, ms); },
      local: async (mode, ms) => { await nx.yieldCortex(); return nx.runLabBench(mode, ms); },
      busy: () => Boolean(nx.activeBench || nx.labState?.running)
    },
    imunidade: { scan: () => imunidadeAvisos(nx) },
    rede: {
      diagnose: async () => {
        const measured = await nx.netDoctor.measure();
        const r = analyzeNet(measured);
        return { summary: r.summary || null, problems: r.problems ?? null, warnings: r.warnings ?? null };
      }
    },
    biblioteca: { list: () => nx.library.list() },
    sync: { status: async () => (typeof nx.sync2Status === 'function' ? nx.sync2Status() : null) },
    conexoes: { state: () => nx.ia.state() }
  });
  const pcTools = createPcTools({
    platform: process.platform, env: process.env, run: runFile, exists: (file) => fsSync.existsSync(file),
    openExternal: (url) => nx.abrirExterno(url, Externos.REGRAS.link), openPath: (dir) => shell.openPath(dir), folders: folders(app), topProcesses: () => topProcesses(nx)
  });
  const guard = () => {
    if (nx.flags && !nx.flags.valor('ia.ferramentas')) return nx.tr('cortex.tools.disabled');
    const testando = nx.cortex.rhythm?.()?.testando;
    if (testando) return nx.tr('system.ia.acao.cortexTestando');
    if (nx.activeBench) return nx.tr('system.ia.acao.medicaoRodando');
    if (nx.labState?.running) return nx.tr('system.ia.acao.labMedindo');
    return null;
  };
  const log = (etapa, message) => { try { nx.errorLog.record({ source: 'principal', level: 'aviso', message: `Ferramenta: ${String(message).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } };
  const leituras = createLeituras({ canal: (...args) => nx.chamarCanal(...args) });
  const daMemoria = createLeiturasDaMemoria({ consultar: (comando, args) => nx.cortex.consultar(comando, args) });
  const deteccao = createDeteccaoTools({ detector: { contexto: (o) => nx.detector.contexto(o), vanguard: () => nx.detector.vanguard() } });
  const descobrir = createDescobrir({ porNome: (nome) => executor.ferramenta(nome) });
  const executor = createExecutor({
    tools: [...appTools, ...pcTools, ...deteccao, ...leituras, ...daMemoria, ...createFerramentasDoHost({ ...nx.mcp, fala: (n) => nx.falaDaConversa(n) }), descobrir].map(anotar), guard, hooks: nx.mcp.hooks, permission: () => nx.cortex.settings()?.permission || 'observar',
    log
  });
  // A Conversa fala com o barramento MCP interno: 12 meta-ferramentas, política por conversa (0.11.18, fatia 18.5c).
  return createBarramento({ executor, log, aoAgir, habilidades: () => nx.mcp.skills.resumo(), versao: app.getVersion?.() || '0' });
}

module.exports = { FOLDERS, createNexoExecutor, runFile };
