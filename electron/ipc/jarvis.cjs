/*
 * Processo principal · a Conversa (Jarvis): o contexto que a IA recebe do PC e os canais da conversa com a tela.
 * 0.11.17: a IA opera o app e o PC por ferramentas (electron/ia-tools/), e a tela responde aos cartões por conversa:acao.
 */
const { app, shell, dialog } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const Imunidade = require('../../src/cortex/imunidade.js');
const { createConversa } = require('../conversa.cjs');
const { createNexoExecutor } = require('../ia-tools/montar.cjs');
const Externos = require('../external-whitelist.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const {
    connectionsView, errorLog, getSystemSnapshot, ia, imunidade, library, registerIpcHandler, saveConnections,
    steamAccount
  } = nx;
  // ---- IA na nuvem (fatia 2: a sala Conversa do Cortex; electron/conversa.cjs + src/ia/conversa.js) ----
  // O pacote do que o Cortex sabe AGORA: só os resumos que a memória já guarda, com rótulos de gente. Nunca o nome do PC.
  const { rotulo: conversaLabel } = require('../../src/cortex/rotulos.cjs');
  function hottest(readings) {
    let max = null;
    for (const group of Object.values(readings || {})) {
      for (const r of Array.isArray(group) ? group : []) if (Number.isFinite(r?.celsius) && (max === null || r.celsius > max)) max = r.celsius;
    }
    return max;
  }
  /** A Imunidade em poucas linhas para a Conversa: só a última leitura (nunca coleta na hora da pergunta). */
  function conversaImunidade() {
    const d = imunidade.peek?.();
    if (!d || !d.at) return null;
    try {
      const nvme = (d.nvme || []).map((disk) => (disk.log ? { ...Imunidade.nvme(disk.log, disk.historico || []), id: disk.id, nome: disk.nome } : null)).filter(Boolean);
      const r = { nvme, autopsia: d.platform === 'win32' ? Imunidade.autopsia(d.dumps || [], d.eventos || {}) : null, drivers: Imunidade.drivers(d.drivers || {}) };
      const vida = nvme.filter((x) => Number.isFinite(x.vida)).map((x) => t('jarvis.vida', { nome: x.nome || 'SSD', vida: x.vida }));
      return { at: d.at, avisos: Imunidade.avisos(r).map((a) => a.texto).slice(0, 4), ssd: vida.slice(0, 2), telasAzuis: r.autopsia ? r.autopsia.casos.length : null };
    } catch { return null; }
  }
  let vivo = null; // os avisos da pergunta em andamento para a Caixa de Vidro (uma pergunta por vez)
  /** As lembranças para esta pergunta: por palavra e, com o modelo baixado, também por sentido (0.11.19). */
  async function lembrar(extra) {
    const pergunta = typeof extra?.pergunta === 'string' ? extra.pergunta : '';
    return nx.cortex.lembrar(pergunta, await nx.embeddings.daPergunta(pergunta));
  }
  async function conversaContext(extra = {}) {
    const snap = await getSystemSnapshot().catch(() => null);
    // o Cortex pode morar no processo auxiliar: tudo dele vem por promessa
    const [statsLidas, viewsLidas, lista, propostas, lembrancas, incidentes, voz, sintese, retrato] = await Promise.all([
      nx.cortex.stats(), nx.cortex.views(), nx.cortex.list({ limit: 10 }), nx.cortex.proposals(),
      lembrar(extra), nx.cortex.incidentes({ limit: 5 }), nx.cortex.tom(),
      extra?.semSintese ? null : nx.cortex.sintesePronta(), nx.cortex.retrato()
    ]);
    if (lembrancas?.length) vivo?.lembrou(lembrancas.length);
    const stats = statsLidas || {};
    const views = viewsLidas || {};
    const inv = stats.investigacoes || {};
    return {
      pc: snap ? { os: snap.operatingSystem, cpu: snap.cpuModel, threads: snap.logicalCpuCount, ramGb: snap.memoryTotalBytes / 1073741824, cpuUse: snap.cpuUsage, memUse: snap.memoryPercent, tempMax: hottest(snap.temperatureReadings) } : {},
      stats: { desde: stats.desde, provadas: stats.provadas, abertas: inv.abertas, aguardando: inv.aguardando, concluidas: inv.concluidas, permission: stats.config?.permission, calibracao: stats.calibracao && stats.calibracao.n >= 5 ? { n: stats.calibracao.n, taxa: stats.calibracao.taxa, brier: stats.calibracao.brier, fala70: stats.calibracao.fala70 } : null },
      investigacoes: (lista || []).map((i) => ({ at: i.at, sintoma: conversaLabel(i.symptom), status: i.status, veredito: i.verdict?.status, vencedor: i.verdict?.winner ? conversaLabel(i.verdict.winner) : null, pensamento: i.pensamento })),
      culpados: views.ledger || [],
      propostas: (propostas?.items || []).map((p) => ({ title: p.title, status: p.status })),
      analise: views.deep ? { at: views.deep.at, sinais: (views.deep.signals || []).map(conversaLabel) } : null,
      aprendizado: views.learning ? { days: views.learning.days, episodes: views.learning.episodes } : null,
      // 0.11.16: a Imunidade (última leitura) e o sismógrafo da temperatura (vem da tela, onde ele mora).
      imunidade: conversaImunidade(),
      sismografo: extra && extra.sismografo ? extra.sismografo : null,
      // Fase 3: as lembranças que mais pesam para esta pergunta (recência × importância × relevância) e o humor do Cortex.
      lembrancas: lembrancas || [],
      sintese, // 0.11.19: o resumo que ele preparou com o PC parado
      retrato, // 0.11.19: o que é normal neste PC, só com contas
      questionado: extra && typeof extra.trace === 'string' ? nx.menteViva.contar(extra.trace) : null, // "Questionar no Chat"
      incidentes: (incidentes || []).map((i) => ({ at: i.at, porque: i.porque, jogo: i.jogo, sinais: i.sinais.map((x) => x.texto) })),
      voz
    };
  }
  const executor = createNexoExecutor(nx, { app, shell, aoAgir: (acao) => vivo?.agiu(acao) });
  const conversa = createConversa({
    fs, path, dir: app.getPath('userData'), ia, context: conversaContext, localeName: () => nx.i18nMain?.name || '',
    executor, permission: () => nx.cortex.settings()?.permission || 'observar',
    log: (etapa, message, level = 'aviso') => { try { errorLog.record({ source: 'principal', level, message: `Conversa: ${String(message).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } }
  });
  nx.falaDaConversa = conversa.fala; // a IA relê uma fala que recebeu só em resumo (do-host.cjs)
  registerIpcHandler('conversa:get', async (_event, id) => conversa.get(typeof id === 'string' ? id.slice(0, 40) : undefined));
  registerIpcHandler('conversa:new', async () => conversa.nova());
  registerIpcHandler('conversa:send', async (event, id, text, options) => {
    const minha = vivo ? null : nx.menteViva.conversa(); // já respondendo outra: o send recusa esta logo abaixo
    vivo = vivo || minha;
    return conversa.send(typeof id === 'string' ? id.slice(0, 40) : null, String(text || '').slice(0, 4000), {
      refazer: options?.refazer === true, // 0.11.16: editar a última pergunta
      imagem: typeof options?.imagem === 'string' && options.imagem ? options.imagem : null, // 0.11.19: conferida em vision-bridge.cjs
      extra: { ...(options?.sismografo && typeof options.sismografo === 'object' ? { sismografo: options.sismografo } : {}), ...(typeof options?.trace === 'string' ? { trace: options.trace.slice(0, 40) } : {}) },
      onStep: (step) => { try { if (!event.sender.isDestroyed()) event.sender.send('conversa:step', { step: String(step?.step || ''), model: step?.model ? String(step.model).slice(0, 120) : null, via: step?.via || null }); } catch { /* janela fechou */ } },
      // Fatia 3: a resposta chegando ao vivo (só o que entra a mais; a tela junta).
      onDelta: (add) => { try { if (!event.sender.isDestroyed()) event.sender.send('conversa:delta', { add: String(add || '').slice(0, 4000) }); } catch { /* janela fechou */ } },
      // 0.11.16: o raciocínio chegando ("Pensando… N s"), que a tela mostra recolhido.
      onThought: (add) => { try { if (!event.sender.isDestroyed()) event.sender.send('conversa:thought', { add: String(add || '').slice(0, 4000) }); } catch { /* janela fechou */ } }
    }).finally(() => { if (minha) { minha.fim(); vivo = null; } });
  });
  // O cartão de uma ação da IA: confirmar, recusar ou desfazer (a matriz e o schema conferem de novo no executor).
  registerIpcHandler('conversa:acao', async (_event, id, index, actionId, op) => conversa.acao(
    String(id || '').slice(0, 40), Number(index), String(actionId || '').slice(0, 40),
    ['confirmar', 'recusar', 'desfazer'].includes(op) ? op : ''
  ));
  // 0.11.19: voltar atrás, trazer de volta, desfazer os ajustes daquele trecho e resumir o começo.
  registerIpcHandler('conversa:ponto', async (_event, id, op, alvo) => conversa.ponto(String(id || '').slice(0, 40), String(op || '').slice(0, 20), typeof alvo === 'string' ? alvo.slice(0, 40) : alvo));
  registerIpcHandler('conversa:cancel', async () => ({ ok: conversa.cancel() }));
  registerIpcHandler('conversa:delete', async (_event, id) => conversa.apagar(String(id || '').slice(0, 40)));
  registerIpcHandler('conversa:rename', async (_event, id, titulo) => conversa.renomear(String(id || '').slice(0, 40), String(titulo || '').slice(0, 200)));
  registerIpcHandler('conversa:preview', async () => conversa.preview());
  registerIpcHandler('conversa:rate', async (_event, id, index, voto) => {
    const out = await conversa.rate(String(id || '').slice(0, 40), Number(index), voto === 'bom' || voto === 'ruim' ? voto : null);
    if (voto === 'bom' || voto === 'ruim') nx.cortex.sentir(voto === 'bom' ? 'elogio' : 'critica'); // a voz do Cortex sente o 👍/👎
    return out;
  });
  registerIpcHandler('conversa:pin', async (_event, id, on) => conversa.fixar(String(id || '').slice(0, 40), on === true));
  registerIpcHandler('conversa:model', async (_event, id, prefer) => conversa.escolher(typeof id === 'string' ? id.slice(0, 40) : null, String(prefer || '').slice(0, 30)));
  // Exportar a conversa em Markdown: a pessoa escolhe onde salvar.
  registerIpcHandler('conversa:export', async (_event, id) => {
    const { titulo, markdown } = await conversa.exportar(String(id || '').slice(0, 40));
    const name = String(titulo).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'conversa';
    const picked = await dialog.showSaveDialog(nx.mainWindow, {
      title: t('jarvis.exportarConversa'), defaultPath: path.join(app.getPath('documents'), `cortex-${name}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, cancelled: true };
    await fs.writeFile(picked.filePath, markdown, 'utf8');
    return { ok: true, file: picked.filePath };
  });
  // Link de uma resposta da IA: só https, sem usuário/senha nem porta. A tela já mostrou o site e a pessoa clicou de novo.
  registerIpcHandler('conversa:open-link', async (_event, url) => {
    try { await nx.abrirExterno(url, Externos.REGRAS.link); } catch { throw new Error(t('jarvis.soAbroLinksHttpsComuns')); }
    return { ok: true };
  });
  registerIpcHandler('steam:connect', async (_event, steamId) => {
    const detected = await steamAccount.detect(library.steamRoot());
    const user = detected.users.find((item) => item.steamId === String(steamId));
    if (!user) throw new Error(t('jarvis.essaContaNaoEntrouSteam'));
    const same = nx.connections.steam?.steamId === user.steamId ? nx.connections.steam : null;
    nx.connections.steam = { steamId: user.steamId, personaName: user.personaName, apiKey: same?.apiKey || null, pass: same?.pass || null, avatarFile: same?.avatarFile || null, visible: same?.visible ?? null, at: Date.now() };
    await saveConnections();
    return connectionsView();
  });
  registerIpcHandler('steam:disconnect', async () => {
    if (nx.connections.steam?.avatarFile) await fs.rm(nx.connections.steam.avatarFile, { force: true }).catch(() => {});
    nx.connections.steam = null; nx.ownedCache = { at: 0, key: null, games: [] }; await saveConnections(); return connectionsView();
  });
  Object.assign(nx, { conversaContext, conversaLabel });
};
