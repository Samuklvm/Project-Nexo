/*
 * Processo principal · imunidade: o vigia de ameaças e os canais da tela (nunca desliga VBS, HVCI, Secure Boot ou o
 * Windows Update).
 */
const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const NexoLab = require('../../src/lab.js');
const { createShaderHeal } = require('../heal/gpu-shader-heal.cjs');
const { createImunidade, hashLite } = require('../imunidade.cjs');
const { createBateria } = require('../imunidade/bateria.cjs');
const { createDiscoUrgente } = require('../imunidade/disco-urgente.cjs');
const { createErrosDeMemoria } = require('../imunidade/erros-de-memoria.cjs');
const { createSsdLinux } = require('../imunidade/ssd-linux.cjs');
const { hexLog } = require('../imunidade/windows.cjs');
const { itemDoDiario } = require('../linux/ajustes-lab.cjs');
const Imunidade = require('../../src/cortex/imunidade.js');
const Externos = require('../external-whitelist.cjs');
const Fontes = require('../../src/cortex/fontes-descoberta.js');

const DISCO_URGENTE_MS = 30 * 60000;
const SHADER_PRESO = 'shader.preso';
const TERMINAR_SHADER_MS = 3 * 60000; // depois que o Nexo abre, com o início do PC já calmo

module.exports = function instalar(nx) {
  const {
    IS_LINUX, cortexGameInForeground, cortexInv, errorLog, getSystemSnapshot, labRecover, labState, labSystem,
    registerIpcHandler
  } = nx;
  /*
   * Imunidade (fase 3): coleta só de leitura (NVMe, telas azuis, drivers, cache de shader, Windows Update); a análise é a
   * pura (src/cortex/imunidade.js), na tela. Ações a pedido: adiar o Windows Update (com volta) e limpar os arquivos de
   * dentro de um cache de shader quando o oráculo libera.
   */
  /** Os jogos da Steam instalados, com a pasta steamapps em que cada um mora (uma por disco). */
  function jogosSteam() {
    return nx.library.list().filter((g) => g.installed && g.source === 'steam').map((g) => nx.library.get(g.id)).filter((g) => g?.appid && g.installDir)
      .map((g) => ({ appid: String(g.appid), nome: g.name, steamapps: path.dirname(path.dirname(g.installDir)) }));
  }
  const { readdir, readFile } = fs.promises;
  const bateria = createBateria({ readDir: readdir, readFile, coletor: async () => (await nx.runCode(nx.coletor, ['--battery'], 15000)).stdout });
  const ssdLinux = IS_LINUX ? createSsdLinux({ run: nx.runCode }) : null;
  /** A leitura leve do disco: no Windows só com o serviço de ajustes, que já guarda a última resposta por um minuto. */
  async function discosAgora() {
    if (ssdLinux) return (await ssdLinux.ler() || []).map((d) => ({ id: hashLite(d.serial), nome: d.nome, log: d.log }));
    const lida = await nx.leituras.saude();
    return (lida?.discos || []).filter((d) => d.hex).map((d) => ({ id: `n${d.n}`, nome: nx.tr('imunidade.urgente.disco', { numero: Number(d.n) }), log: hexLog(d.hex) }));
  }
  const discoUrgente = createDiscoUrgente({
    ler: discosAgora,
    avisar: (disco) => nx.notifyOnce(`disco-urgente-${disco.id}`, nx.tr('imunidade.urgente.titulo'), nx.tr('imunidade.urgente.texto', { disco: disco.nome || nx.tr('imunidade.urgente.semNome') }))
  });
  const imunidade = createImunidade({
    platform: IS_LINUX ? 'linux' : process.platform, userData: app.getPath('userData'),
    gameSessionsSince: async (t, jogo) => (await nx.cortex.gameSessionsSince?.(t, jogo)) ?? null, gameRunning: () => cortexGameInForeground(),
    jogosSteam, raizSteam: () => nx.library.steamRoot(), conexao: () => nx.conexaoPlaca.estado(),
    leituras: nx.leituras, bateria, ssdLinux, errosDeMemoria: IS_LINUX ? createErrosDeMemoria({ readDir: readdir, readFile, stat: fs.promises.stat }) : null,
    perigosos: nx.perigosos, antesDaParada: (horas) => nx.cortex.antesDaParada(horas),
    // O Cortex lembra do que o Windows apaga depois: os avisos de hardware (0.11.19) e as telas azuis, que viram investigação (0.11.20).
    aoLer: (d) => {
      discoUrgente.avaliar(d.nvme);
      if (d.eventos?.whea?.length) nx.cortex.observeWhea(d.eventos.whea);
      if (d.platform === 'win32' && d.dumps?.length) for (const tela of telasAzuis(d)) nx.cortex.observeEvent(tela);
    }
  });
  /** As telas azuis lidas, na forma de evento do Cortex: só o código, o nome do driver e os sinais em volta. */
  function telasAzuis(d) {
    return Imunidade.autopsia(d.dumps, d.eventos || {}).casos.map((c) => ({
      kind: 'tela-azul', at: c.at,
      data: { gravadoEm: c.gravadoEm, codigo: c.codigo, nome: c.nome, suspeito: c.suspeito, area: c.area, sinais: [...(c.whea ? [{ id: 'whea' }] : []), ...(c.suspeito ? [{ id: 'driver' }] : [])] }
    }));
  }
  setInterval(() => { void discoUrgente.conferir(); }, DISCO_URGENTE_MS).unref();
  let resumido = { de: '', resumo: null };
  /** A última leitura em poucas linhas, para a Conversa e para o Cortex (nunca coleta na hora). O Cortex pede a cada 2 s: a conta só é refeita quando a leitura ou o idioma muda. */
  function resumoImunidade() {
    const d = imunidade.peek?.();
    if (!d?.at) return null;
    const de = `${d.at}:${nx.i18nMain?.locale}`;
    if (resumido.de === de) return resumido.resumo;
    resumido = { de, resumo: null };
    try {
      const nvme = (d.nvme || []).map((disk) => (disk.log ? { ...Imunidade.nvme(disk.log, disk.historico || []), id: disk.id, nome: disk.nome } : null)).filter(Boolean);
      const r = { nvme, autopsia: d.platform === 'win32' ? Imunidade.autopsia(d.dumps || [], d.eventos || {}) : null, circulo: Imunidade.emCirculo(d.windowsUpdate?.historico?.eventos, d.windowsUpdate?.historico?.cbs), drivers: Imunidade.drivers(d.drivers || {}), bateria: Imunidade.bateria(d.baterias), memoria: Imunidade.memoria(d.memoria) };
      const vida = nvme.filter((x) => Number.isFinite(x.vida)).map((x) => nx.tr('jarvis.vida', { nome: x.nome || 'SSD', vida: x.vida }));
      resumido.resumo = { at: d.at, avisos: Imunidade.avisos(r).map((a) => a.texto).slice(0, 4), ssd: vida.slice(0, 2), telasAzuis: r.autopsia ? r.autopsia.casos.length : null };
    } catch { /* leitura estranha: a Conversa segue sem ela */ }
    return resumido.resumo;
  }
  registerIpcHandler('imunidade:scan', async (_event, options) => imunidade.scan({ force: options?.force === true }));
  registerIpcHandler('imunidade:forja', async (_event, jogo) => imunidade.forja({ id: String(jogo?.id || '').slice(0, 80), nome: String(jogo?.nome || '').slice(0, 80) }));
  registerIpcHandler('imunidade:adiar', async (_event, horas) => imunidade.adiar(Number(horas) || 2));
  registerIpcHandler('imunidade:desfazer', async () => imunidade.desfazer());
  const shader = createShaderHeal({
    apagar: imunidade.limparShader,
    guardado: () => nx.abrirEstado().load(SHADER_PRESO)?.value ?? null, guardar: (pedido) => nx.abrirEstado().save(SHADER_PRESO, pedido)
  });
  /** O oráculo roda de novo aqui (não vale o que a tela diz): carência pós-driver e jogo aberto. */
  async function podeLimparShader() {
    const data = await imunidade.scan();
    return Imunidade.shader(data.shaders, { driverMudouEm: data.driverMudouEm, aberturasDesde: data.aberturasDesde }).podeLimpar;
  }
  registerIpcHandler('imunidade:limpar-shader', async (_event, id) => shader.limpar(String(id || '').slice(0, 20), await podeLimparShader()));
  setTimeout(() => {
    if (!Object.keys(nx.abrirEstado().load(SHADER_PRESO)?.value || {}).length) return; // sem nada preso, não vale uma leitura inteira
    podeLimparShader().then(shader.terminar).then(({ apagados, faltam }) => nx.crumb('shader', 'limpeza terminada', `apagados=${apagados} faltam=${faltam}`)).catch((error) => errorLog.record({ source: 'principal', level: 'aviso', message: `cache de shader: ${error.message}` }));
  }, TERMINAR_SHADER_MS).unref();
  registerIpcHandler('cortex:migrate-sessions', async (_event, list) => nx.cortex.migrateSessions(Array.isArray(list) ? list.slice(0, 20) : []));
  registerIpcHandler('cortex:import-legacy', async (_event, data) => nx.cortex.importLegacy(data));
  registerIpcHandler('cortex:list', async (_event, options) => nx.narrarLista(await nx.cortex.list({ limit: Number(options?.limit) || 50 })));
  registerIpcHandler('cortex:get', async (_event, inv) => nx.narrarDetalhe(await nx.cortex.get(cortexInv(inv))));
  registerIpcHandler('cortex:stats', async () => nx.cortex.stats());
  registerIpcHandler('cortex:settings', async () => nx.cortex.settings());
  // A permissão única do "Testar sozinho": pedida ao ligar o modo, com a pessoa ali, ou pelo botão da tela.
  registerIpcHandler('cortex:solo-state', async () => nx.modoSozinho.estado());
  registerIpcHandler('cortex:solo-allow', async () => nx.modoSozinho.liberar());
  registerIpcHandler('cortex:set-settings', async (_event, patch) => nx.modoSozinho.mudar({
    permission: String(patch?.permission || '').slice(0, 20), maxRisk: String(patch?.maxRisk || '').slice(0, 20), consent: String(patch?.consent || '').slice(0, 40),
    ...(typeof patch?.emUso === 'boolean' ? { emUso: patch.emUso } : {}),
    ...(typeof patch?.semInterrupcoes === 'boolean' ? { semInterrupcoes: patch.semInterrupcoes } : {}),
    ...(typeof patch?.pausa === 'boolean' ? { pausa: patch.pausa } : {}), // "Pausar 24/7", da Caixa de Vidro
    ...(patch?.extremo && typeof patch.extremo === 'object' ? { extremo: { ...(typeof patch.extremo.on === 'boolean' ? { on: patch.extremo.on } : {}), modo: String(patch.extremo.modo || '').slice(0, 10) } } : {})
  }, (novo) => nx.cortex.setSettings(novo)));
  // Modo extremo: o ponto de restauração que deixa o Cortex testar o arriscado sozinho por 24 h (criado com a pessoa ali)
  // e o "Testar agora" do Laboratório (um pedido aberto roda já, com as travas de sempre).
  registerIpcHandler('cortex:arm-extremo', async () => nx.cortex.armExtremo());
  registerIpcHandler('cortex:test-now', async (_event, inv) => nx.cortex.testNow(cortexInv(inv)));
  registerIpcHandler('cortex:cancel-active', async () => ({ ok: await nx.cortex.cancelActive() }));
  // Fase 3 (0.11.16): o que o Cortex pensou sozinho, os convites pela Conversa e as perguntas de efeito colateral.
  registerIpcHandler('cortex:repouso', async () => nx.cortex.repouso());
  registerIpcHandler('cortex:jornal', async () => nx.cortex.jornal());
  registerIpcHandler('cortex:jornal-lido', async () => ({ ok: await nx.cortex.jornalLido() }));
  registerIpcHandler('cortex:convites', async () => nx.cortex.convites());
  registerIpcHandler('cortex:convite', async (_event, inv, escolha) => nx.cortex.responderConvite(cortexInv(inv), ['agora', 'depois', 'nao'].includes(escolha) ? escolha : null));
  registerIpcHandler('cortex:colateral', async (_event, knob, resposta) => nx.cortex.responderColateral(String(knob || '').slice(0, 80), resposta === 'tudo-bem' || resposta === 'importa' ? resposta : null));
  registerIpcHandler('cortex:approve', async (_event, inv) => nx.cortex.approve(cortexInv(inv)));
  registerIpcHandler('cortex:deny', async (_event, inv) => ({ ok: await nx.cortex.deny(cortexInv(inv)) }));
  registerIpcHandler('cortex:rhythm', async () => nx.cortex.rhythm());
  registerIpcHandler('cortex:tool-ask', async () => nx.cortex.toolAsk());
  // Análise rápida da tela: vira evento e retrato da máquina na memória do Cortex (só nomes e números).
  registerIpcHandler('cortex:quick', async (_event, data) => nx.cortex.observeQuick(data, await getSystemSnapshot().catch(() => null)));
  registerIpcHandler('cortex:views', async () => nx.cortex.views());
  registerIpcHandler('cortex:proposals', async () => nx.cortex.proposals());
  registerIpcHandler('cortex:discoveries', async () => nx.cortex.discoveries());
  // A fonte de uma descoberta: só uma página dos sites que o Cortex consulta (nunca um endereço livre vindo da IA).
  registerIpcHandler('cortex:open-fonte', async (_event, link) => {
    if (!Fontes.fonteDe(link)) throw new Error(nx.tr('imunidade.memoria.link'));
    await nx.abrirExterno(String(link), Externos.REGRAS.descobertas);
    return { ok: true };
  });
  registerIpcHandler('cortex:tool-answer', async (_event, options) => nx.cortex.answerTool(cortexInv(options?.id), options?.yes === true));
  // Cópia da memória do Cortex: a pessoa escolhe onde salvar; a memória viva nunca é sobrescrita.
  registerIpcHandler('cortex:export', async () => {
    if (!nx.cortexMemory) return { ok: false, reason: nx.tr('imunidade.memoria.desligado') };
    const day = new Date();
    const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const picked = await dialog.showSaveDialog(nx.mainWindow, {
      title: nx.tr('imunidade.memoria.exportar'), defaultPath: path.join(app.getPath('documents'), `nexo-cortex-memoria-${stamp}.db`),
      filters: [{ name: nx.tr('imunidade.memoria.tipo'), extensions: ['db'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
    try {
      return { ok: true, file: await nx.cortexMemory.backup(picked.filePath) };
    } catch (error) {
      errorLog.record({ source: 'cortex', level: 'erro', message: `Não consegui exportar a memória: ${error?.message || error}`, context: { etapa: 'exportar' } });
      return { ok: false, reason: nx.tr('imunidade.memoria.falhou', { motivo: String(error?.message || error) }) };
    }
  });
  registerIpcHandler('lab:recover', async () => labRecover());
  registerIpcHandler('lab:adopt', async (_event, config) => {
    if (labState.running) throw new Error(nx.tr('cortex.ocupado.laboratorio'));
    const clean = {};
    for (const [id, value] of Object.entries(config && typeof config === 'object' ? config : {})) if (NexoLab.knob(id) && Number.isInteger(value)) clean[id] = value;
    return labSystem.adoptCurrent(clean);
  });
  // O que a tela manda veio do Diário: só passam os formatos que uma adoção grava, e a casca confere cada arquivo de novo.
  registerIpcHandler('lab:desfazer', async (_event, { itens, mesmoAssim } = {}) => {
    if (labState.running) throw new Error(nx.tr('cortex.ocupado.laboratorio'));
    const certos = (Array.isArray(itens) ? itens : []).slice(0, 2048).filter(itemDoDiario);
    if (!labSystem.desfazer || !certos.length || certos.length !== itens.length) throw new Error(nx.tr('cortex.diario.valorAnteriorNaoFoiGuardado'));
    return labSystem.desfazer(certos, mesmoAssim === true);
  });
  Object.assign(nx, { imunidade, resumoImunidade });
};
