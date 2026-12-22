/*
 * Servidor do Nexo Device Care.
 *
 *  /v1/auth/google   login com o id_token do Google → sessão do Nexo (1 ano, revogável)
 *  /v1/me            conta: ver e APAGAR TUDO (direito da pessoa, LGPD)
 *  /v1/sync          uma cópia criptografada por PC; trazer dados de outro PC é escolha da pessoa no app
 *  /v2/sync          Sync 2.0: deltas cifrados ponta a ponta, cofre de contas e aprovação de PC (src/routes/sync-v2.js)
 *  /v1/ingest        envio único do app: CBOR + X-Payload-BLAKE3, uma gravação e fila (src/routes/ingest.js)
 *  /v1/errors        relatórios de erro agrupados (com o e-mail só de quem está logado e aceitou)
 *  /v1/telemetry     um pacote por dia, anônimo (código aleatório do PC), só para quem ligou
 *  /v1/test-library  Biblioteca Global de Métodos de Teste, anônima (src/routes/test-library.js)
 *  /v1/cdn           as listas públicas que o fluxo cdn.yml copia para a CDN (src/routes/cdn.js)
 *  /v1/flags         feature flags e kill switches; /v1/canary rollout canário (src/routes/admin2.js)
 *  /v1/steam/*       "Entrar com a Steam" (OpenID oficial) e jogos/conquistas da conta pela chave do criador (src/steam.js)
 *  /painel           painel do criador (entrada por link de uso único gerado no app do criador)
 *
 * Nada aqui registra o conteúdo dos pedidos em log.
 */
import { sha256Hex } from './crypto.js';
import { dayOf, text } from './validate.js';
import { vigias } from './vigias.js';
import { PANEL_ADMIN2_JS, PANEL_CSS, PANEL_JS, PANEL_WALLPAPER } from './panel.js';
import { createSteam } from './steam.js';
import { createTools } from './tools.js';
import { createOAuth } from './oauth.js';
import { createMcp } from './mcp.js';
import { createContagem, createCron, createQueries } from './contagem.js';
import { CONNECT_CSS, CONNECT_JS } from './connect-page.js';

import { DAY, HttpError, SECURITY_HEADERS, SERVER_VERSION, json, page, readJson, ROLES, CAN } from './http.js';
import { createConta } from './routes/conta.js';
import { createSyncV2 } from './routes/sync-v2.js';
import { createRelatos } from './routes/relatos.js';
import { createPainelSessao } from './routes/painel-sessao.js';
import { createPainel } from './routes/painel.js';
import { createTestLibrary } from './routes/test-library.js';
import { createCdn } from './routes/cdn.js';
import { createAdmin2, SELF_AUDIT } from './routes/admin2.js';
import { createTools2 } from './tools-admin2.js';
import { aggregateTelemetry } from './telemetria.js';
import { createIngest, FILA_CRON } from './routes/ingest.js';
import { createLongoPrazo } from './longo-prazo.js';

export { SERVER_VERSION, ROLES } from './http.js';
export { aggregateTelemetry } from './telemetria.js';

/** Cria o servidor do Nexo (sincronização, relatórios de erro, telemetria, Steam e painel do criador). */
export function createApp({ fetchImpl = (...args) => fetch(...args), now = () => Date.now(), extraTools = [] } = {}) {
  /** Limite diário por chave (pessoa, PC ou IP com hash). */
  /**
   * Contador do dia ATÔMICO: um só comando soma e devolve o total (antes, ler e depois gravar deixava dois pedidos ao
   * mesmo tempo passarem do limite, ex.: as 100 análises pesadas do Claude). Passou do limite: recusa.
   */
  async function allow(env, key, max) {
    const day = dayOf(now());
    const row = await env.DB.prepare(`INSERT INTO rate (key, day, count) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate.day = excluded.day THEN rate.count + 1 ELSE 1 END, day = excluded.day
      RETURNING count`).bind(key, day).first();
    return Number(row?.count) <= max;
  }
  async function limit(env, key, max) { if (!await allow(env, key, max)) throw new HttpError(429, 'Muitos pedidos hoje. Tente amanhã.'); }
  const steam = createSteam({ fetchImpl, now, limit, json });
  // O IP nunca é guardado: só um resumo com o segredo do servidor (sem ele, não dá para voltar ao IP), apagado em um dia.
  const ipKey = async (request, env) => {
    const mixed = await sha256Hex(`${env.SESSION_SECRET}|${request.headers.get('cf-connecting-ip') || 'local'}`);
    return `ip:${mixed.slice(0, 20)}`;
  };
  // Cada grupo de rotas mora no seu arquivo (src/routes/*.js); a ordem importa: quem depende vem depois.
  // O Sync 2.0 nasce antes da conta para o "apagar tudo" (LGPD) levar as tabelas dele junto; a sessão chega depois.
  let sessionRef = null;
  const syncV2 = createSyncV2({ session: (...args) => sessionRef(...args), limit, now });
  const { roleOf, session, login, logout, me, deleteMe, listDevices, putDevice, getDevice, deleteDevice } = createConta({ fetchImpl, ipKey, limit, now, extraWipe: syncV2.wipeStatements });
  sessionRef = session;
  const relatos = createRelatos({ ipKey, limit, now, session });
  const { forgetErrorEmail, postErrors, postTelemetry, toolErrors } = relatos;
  const { adminLink, adminEnter, adminSession, panelPage } = createPainelSessao({ now, roleOf, session });
  // Biblioteca Global de Métodos de Teste (0.11.17, itens 30 e 31): anônima; a revogação é do painel.
  const testLibrary = createTestLibrary({ ipKey, limit, now, adminSession });
  const cdn = createCdn({ ipKey, limit, now });
  const oauth = createOAuth({ now, limit, ipKey, json, readJson, page, adminSession, roleOf, ROLE_NAMES: ROLES, CAN });
  const contagem = createContagem({ now, limit, ipKey, json, readJson, HttpError });
  const ingest = createIngest({ ipKey, limit, now, relatos, contagem });
  const longoPrazo = createLongoPrazo({ now });
  const queries = createQueries({ now });
  const cron = createCron({ now, fetchImpl, queries });
  // Painel Admin 2.0 (frota, triagem, sync, flags, canário, exportar para o Claude, auditoria): src/routes/admin2.js.
  let detailRef = null;
  const admin2 = createAdmin2({ now, limit, ipKey, fetchImpl, errorDetailRows: (...args) => detailRef(...args) });
  const { adminApi, summaryData, usersData, errorListData, errorDetailRows, telemetryRows, markErrorByClaude, claudeHistory, dailyStats } = createPainel({ adminSession, cron, now, oauth, queries, extraRoutes: admin2.ADMIN_ROUTES, audit: admin2.audit, selfAudit: SELF_AUDIT });
  detailRef = errorDetailRows;
  // Ferramentas do Claude: as do Nexo e, só nos testes, as que o teste injeta.
  const mcp = createMcp({ tools: [...createTools({ summaryData, usersData, errorListData, errorDetailRows, telemetryRows, aggregateTelemetry, markErrorByClaude, claudeHistory, queries, githubTotal: cron.githubTotal, dailyStats, porMes: longoPrazo.porMes, vigias: (env, dias) => vigias(env, { dias, agora: now() }) }), ...createTools2(admin2.dados), ...extraTools], serverVersion: SERVER_VERSION, bearer: oauth.bearer, limit, json, now, emptyHeaders: { 'cache-control': 'no-store', ...SECURITY_HEADERS } });

  /** Rotas fixas: "MÉTODO caminho" → função (request, env, url). */
  const ROUTES = new Map([
    ['POST /v1/auth/google', login],
    ['POST /v1/auth/logout', logout],
    ['GET /v1/me', me],
    ['DELETE /v1/me', deleteMe],
    ['GET /v1/sync', listDevices],
    ['POST /v1/ingest', ingest.ingest],
    ['POST /v1/errors', postErrors],
    ['POST /v1/errors/forget-email', forgetErrorEmail],
    ['POST /v1/telemetry', postTelemetry],
    // Contagem exata de usuários (src/contagem.js).
    ['POST /v1/pulse', (request, env) => contagem.pulse(request, env)],
    ['POST /v1/install', (request, env) => contagem.install(request, env)],
    ['POST /v1/optout', (request, env) => contagem.optout(request, env)],
    ['POST /v1/admin/link', adminLink],
    ['GET /v1/tools/errors', toolErrors],
    // Conector do Claude: descoberta e registro do OAuth (src/oauth.js).
    ['GET /.well-known/oauth-protected-resource', (_request, _env, url) => oauth.protectedResource(url)],
    ['GET /.well-known/oauth-protected-resource/mcp', (_request, _env, url) => oauth.protectedResource(url)],
    ['GET /.well-known/oauth-authorization-server', (_request, _env, url) => oauth.serverMetadata(url)],
    ['POST /oauth/register', (request, env) => oauth.register(request, env)],
    ['POST /mcp', (request, env) => mcp.handle(request, env)],
    ['GET /mcp', (request, env) => mcp.handle(request, env)],
    ['POST /oauth/token', (request, env) => oauth.token(request, env)],
    ['POST /oauth/revoke', (request, env) => oauth.revoke(request, env)],
    // Autorização pelo painel (embaixo de /painel para o cookie do painel valer nos pedidos do próprio site).
    ['GET /painel/conectar', (_request, env, url) => oauth.authorizePage(url, env)],
    ['GET /painel/conectar.js', () => page(CONNECT_JS, 'text/javascript; charset=utf-8')],
    ['GET /painel/conectar.css', () => page(CONNECT_CSS, 'text/css; charset=utf-8', 200, { 'cache-control': 'public, max-age=3600' })],
    ['GET /painel/api/conectar/quem', (request, env, url) => oauth.who(request, env, url)],
    ['POST /painel/api/conectar', (request, env, url) => oauth.approve(request, env, url)],
    ['GET /painel/entrar', (_request, env, url) => adminEnter(env, url)],
    ['GET /painel', panelPage],
    ['GET /painel/app.js', () => page(PANEL_JS, 'text/javascript; charset=utf-8')],
    ['GET /painel/admin2.js', () => page(PANEL_ADMIN2_JS, 'text/javascript; charset=utf-8')],
    ['GET /painel/app.css', () => page(PANEL_CSS, 'text/css; charset=utf-8')],
    // Papel de parede do painel (público como o CSS: é só arte, sem dado nenhum).
    ['GET /painel/fundo.svg', () => page(PANEL_WALLPAPER, 'image/svg+xml; charset=utf-8', 200, { 'cache-control': 'public, max-age=86400' })]
  ]);
  /** Cópia de um PC (/v1/sync/<id>): função (request, env, deviceId, url). */
  const DEVICE_ROUTES = new Map([['PUT', putDevice], ['GET', getDevice], ['DELETE', deleteDevice]]);

  /** Encaminha cada pedido para a rota certa; o que não existe vira 404. */
  async function route(request, env) {
    const url = new URL(request.url);
    let end = url.pathname.length;
    while (end > 1 && url.pathname[end - 1] === '/') end -= 1; // tira as barras do fim sem regex
    const path = url.pathname.slice(0, end) || '/';
    const { method } = request;
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: SECURITY_HEADERS });
    if (path === '/' || path === '/health') return json({ ok: true, service: 'nexo-api', version: SERVER_VERSION });
    const key = `${method} ${path}`;
    const handler = ROUTES.get(key) || syncV2.ROUTES.get(key) || testLibrary.ROUTES.get(key) || cdn.ROUTES.get(key) || admin2.ROUTES.get(key);
    if (handler) return handler(request, env, url);
    const device = /^\/v1\/sync\/([^/]+)$/.exec(path);
    const deviceHandler = device && DEVICE_ROUTES.get(method);
    if (deviceHandler) return deviceHandler(request, env, decodeURIComponent(device[1]), url);
    if (path.startsWith('/painel/api/')) return adminApi(request, env, url, path.slice('/painel/api/'.length));
    if (path.startsWith('/v1/steam/')) {
      const answer = await steam.route(request, env, url, path, method);
      if (answer) return answer;
    }
    throw new HttpError(404, 'Não encontrado.');
  }

  return {
    async fetch(request, env) {
      try {
        return await route(request, env);
      } catch (error) {
        const status = Number(error?.status) || 500;
        if (status >= 500) console.error('nexo-api', error?.name || 'Error');
        return json({ error: status >= 500 ? 'Erro interno do servidor.' : error.message, ...(status < 500 && error?.code ? { code: String(error.code).slice(0, 40) } : {}) }, status);
      }
    },
    /** Cron: a fila do /v1/ingest de 2 em 2 minutos (e o resumo de longo prazo quando ela está vazia); a limpeza, uma vez por dia. */
    async scheduled(event, env) {
      if (event?.cron === FILA_CRON) {
        if (!await ingest.drain(env)) await longoPrazo.resumir(env);
        return;
      }
      const at = now();
      // Contagem: cada parte por si (uma falha não impede as outras nem as limpezas).
      try { await cron.fotoDiaria(env); } catch (error) { console.error('nexo-cron foto', error?.name || 'Error'); }
      try { await cron.downloadsGithub(env); } catch (error) { console.error('nexo-cron github', error?.name || 'Error'); }
      try { await admin2.cron(env); } catch (error) { console.error('nexo-cron canario', error?.name || 'Error'); }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM error_reports WHERE last_at < ?').bind(at - 180 * DAY),
        env.DB.prepare('DELETE FROM error_seen WHERE last_at < ?').bind(at - 180 * DAY),
        env.DB.prepare("DELETE FROM error_groups WHERE last_at < ? AND status != 'aberto' AND signature NOT IN (SELECT signature FROM error_reports)").bind(at - 180 * DAY),
        env.DB.prepare('DELETE FROM telemetry WHERE day < ?').bind(dayOf(at - 120 * DAY)),
        env.DB.prepare('DELETE FROM installs WHERE last_seen < ?').bind(at - 400 * DAY),
        env.DB.prepare('DELETE FROM sessions WHERE expires_at < ? OR revoked = 1').bind(at),
        env.DB.prepare('DELETE FROM admin_links WHERE expires_at < ?').bind(at),
        env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(at),
        env.DB.prepare('DELETE FROM rate WHERE day < ?').bind(dayOf(at - DAY)),
        // Cópia de PC sem atualizar há um ano some; conta sem sessão nem cópia (só nome e e-mail) some junto.
        env.DB.prepare('DELETE FROM snapshots WHERE updated_at < ?').bind(at - 365 * DAY),
        env.DB.prepare('DELETE FROM users WHERE last_seen < ? AND uid NOT IN (SELECT uid FROM sessions) AND uid NOT IN (SELECT uid FROM snapshots)').bind(at - 30 * DAY),
        // Conector do Claude: códigos e tokens vencidos, conexões revogadas há 30 dias, clientes sem conexão e ações velhas.
        env.DB.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').bind(at),
        env.DB.prepare('DELETE FROM oauth_tokens WHERE expires_at < ? OR grant_id IN (SELECT grant_id FROM oauth_grants WHERE revoked = 1)').bind(at),
        env.DB.prepare('DELETE FROM oauth_grants WHERE revoked = 1 AND revoked_at < ?').bind(at - 30 * DAY),
        // Conexão parada até a renovação vencer (30 dias sem uso): sai também.
        env.DB.prepare("DELETE FROM oauth_grants WHERE revoked = 0 AND created_at < ? AND grant_id NOT IN (SELECT grant_id FROM oauth_tokens WHERE kind = 'renovacao' AND expires_at >= ?)").bind(at - DAY, at),
        env.DB.prepare('DELETE FROM oauth_clients WHERE created_at < ? AND client_id NOT IN (SELECT client_id FROM oauth_grants)').bind(at - 7 * DAY),
        env.DB.prepare('DELETE FROM claude_actions WHERE at < ?').bind(at - 180 * DAY),
        ...cron.limpeza(env),
        ...ingest.limpeza(env, at),
        ...longoPrazo.limpeza(env, at),
        ...testLibrary.limpeza(env, at),
        ...admin2.limpeza(env)
      ]);
    }
  };
}
