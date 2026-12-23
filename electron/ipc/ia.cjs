/*
 * Processo principal · conexões de IA: a visão das conexões e os canais da IA (chaves, modelos, provedores).
 */
const { app, net, powerMonitor, safeStorage } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const http = require('http');
const { createIa } = require('../ia.cjs');
const Externos = require('../external-whitelist.cjs');
const { encerrarTravado } = require('../ia/encerrar-travado.cjs');

module.exports = function instalar(nx) {
  const { discord, errorLog, fileUrl, integrationConfig, library, registerIpcHandler, steamAccount } = nx;

  // ---- Conexões: IPC ----
  async function connectionsView() {
    const config = await integrationConfig();
    const steamRoot = library.steamRoot();
    const detected = await steamAccount.detect(steamRoot).catch(() => ({ users: [] }));
    const steam = nx.connections.steam;
    const steamUser = steam ? detected.users.find((user) => user.steamId === steam.steamId) : null;
    return {
      steam: { installed: Boolean(steamRoot), connected: Boolean(steam), steamId: steam?.steamId || null, personaName: steam?.personaName || null, avatar: fileUrl(steamUser?.avatarFile || steam?.avatarFile, 'a'), hasKey: Boolean(steam?.apiKey), owned: nx.ownedCache.key === steam?.steamId ? nx.ownedCache.games.length : null,
        signedIn: Boolean(steam?.pass), visible: steam?.visible ?? null, loginAvailable: Boolean(await nx.serverUrl().catch(() => null)),
        detected: detected.users.map((user) => ({ steamId: user.steamId, personaName: user.personaName, avatar: fileUrl(user.avatarFile, 'a'), mostRecent: user.mostRecent })) },
      xbox: { configured: Boolean(config.xboxClientId), connected: Boolean(nx.connections.xbox), gamertag: nx.connections.xbox?.gamertag || null, avatar: fileUrl(nx.connections.xbox?.pictureFile, 'x'), titles: nx.connections.xbox?.titles?.length || 0, at: nx.connections.xbox?.at || null },
      discord: { configured: Boolean(config.discordAppId), ...nx.connections.discord, ready: discord.isReady() }
    };
  }
  registerIpcHandler('connections:get', connectionsView);
  /** O disjuntor das chaves pagas (ia/teto-gasto.cjs): 80% do teto do mês, teto cheio ou o teto de tokens do dia. */
  function avisarTeto({ nivel, gasto, teto }) {
    const vars = { gasto: `US$ ${gasto.toFixed(2)}`, teto: `US$ ${teto.toFixed(2)}` };
    const titulo = nx.tr('system.ia.teto.titulo', null, 'Chaves pagas no Nexo');
    const texto = {
      alerta: () => nx.tr('system.ia.teto.alerta', vars, 'Você já usou {gasto} dos {teto} deste mês. Quando o teto acabar, o Nexo segue só com as IAs grátis.'),
      bloqueado: () => nx.tr('system.ia.teto.bloqueado', vars, 'O teto de {teto} deste mês não cobre mais uma resposta paga. O Nexo segue com as IAs grátis.'),
      dia: () => nx.tr('system.ia.teto.dia', null, 'O limite de tokens de hoje das chaves pagas acabou. O Nexo segue com as IAs grátis até amanhã.')
    }[nivel];
    if (texto) nx.notifyOnce(`ia-teto-${nivel}-${vars.teto}-${new Date().toISOString().slice(0, nivel === 'dia' ? 10 : 7)}`, titulo, texto());
  }
  const ia = createIa({
    fs, path, dir: app.getPath('userData'), fetch: (url, init) => net.fetch(url, init), safeStorage,
    openExternal: (url) => nx.abrirLogin(url), createServer: http.createServer,
    home: os.homedir(), user: (() => { try { return os.userInfo().username; } catch { return ''; } })(),
    tr: (chave, vars, texto) => nx.tr(chave, vars, texto),
    aoTeto: avisarTeto,
    // O que diz se a IA deste PC pode trabalhar agora (ia/local-quando.cjs). Nada aqui dispara leitura nova.
    estadoPC: () => ({ jogo: nx.emJogo?.() ?? null, ociosoS: powerMonitor?.getSystemIdleTime?.(), bateria: Boolean(powerMonitor?.isOnBatteryPower?.()), livre: os.freemem() }),
    // 0.11.20: a conta de um modelo local na placa de vídeo, e o processo dele que travou ao sair (ia/placa-local.cjs).
    memoriaDaPlaca: () => nx.memoriaDaPlaca(),
    encerrarTravado: () => encerrarTravado({ fs, powershell: nx.runPowerShellCode }),
    // A lista de modelos já lida pelo fluxo da CDN (ia/catalogo.cjs). O nx.cdn nasce depois deste módulo (utility.cjs).
    catalogoCdn: () => nx.cdn?.ler('ai-catalog.json') ?? null,
    log: (etapa, e, level = 'erro') => { try { errorLog.record({ source: 'principal', level, message: `IA na nuvem: ${String((e && e.message) || e).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } }
  });
  ia.connectedNow(); // já lê a chave guardada, para o Cortex saber logo se há IA (o recomendado muda com ela)
  registerIpcHandler('ia:get', async () => ia.state());
  registerIpcHandler('ia:connect', async () => ia.connectOAuth());
  registerIpcHandler('ia:set-key', async (_event, key) => ia.setKey(String(key || '').slice(0, 300)));
  registerIpcHandler('ia:disconnect', async () => ia.disconnect());
  registerIpcHandler('ia:set-groq-key', async (_event, key) => ia.setGroqKey(String(key || '').slice(0, 300)));
  registerIpcHandler('ia:disconnect-groq', async () => ia.disconnectGroq());
  registerIpcHandler('ia:set-provider-key', async (_event, id, key) => ia.setProviderKey(String(id || '').slice(0, 20), String(key || '').slice(0, 300)));
  registerIpcHandler('ia:disconnect-provider', async (_event, id) => ia.disconnectProvider(String(id || '').slice(0, 20)));
  registerIpcHandler('ia:set-byok', async (_event, patch) => ia.setByok({ capUsd: Number(patch?.capUsd), tokensDia: Number(patch?.tokensDia), desempate: typeof patch?.desempate === 'boolean' ? patch.desempate : undefined, model: patch?.model && typeof patch.model === 'object' ? Object.fromEntries(Object.entries(patch.model).slice(0, 4).map(([k, v]) => [String(k).slice(0, 20), String(v).slice(0, 60)])) : undefined }));
  registerIpcHandler('ia:set-paid', async (_event, patch) => ia.setPaid({ on: patch?.on === true ? true : patch?.on === false ? false : undefined, capUsd: Number(patch?.capUsd) }));
  registerIpcHandler('ia:refresh-models', async () => ia.refreshModels(true));
  registerIpcHandler('ia:dismiss-change', async () => ia.dismissChange());
  registerIpcHandler('ia:raio-x', async () => ia.raioX());
  registerIpcHandler('ia:perfilar', async () => ia.perfilar());
  registerIpcHandler('ia:descobrir', async () => ia.descobrir());
  // Micro-benchmark em segundo plano: 10 min depois de abrir e uma vez por dia (o perfilador limita a 6 modelos/dia).
  const perfilarFundo = () => ia.perfilar().catch((e) => { try { errorLog.record({ source: 'principal', level: 'aviso', message: `IA na nuvem: perfilador: ${String((e && e.message) || e).slice(0, 200)}`, context: { etapa: 'ia.perfilar' } }); } catch { /* registro indisponível */ } });
  setTimeout(perfilarFundo, 10 * 60 * 1000).unref?.();
  setInterval(perfilarFundo, 24 * 3600 * 1000).unref?.();
  registerIpcHandler('ia:test', async () => {
    const out = await ia.test();
    return { text: String(out.text).slice(0, 600), model: out.model, via: out.via, ms: out.ms, state: out.state };
  });
  Object.assign(nx, { connectionsView, ia });
};
