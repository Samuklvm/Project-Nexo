/*
 * API do painel do criador (/painel/api/*): resumo, erros, telemetria, equipe, chaves e o conector do Claude,
 * com permissão por papel e proteção contra CSRF. Os dados de leitura também servem às ferramentas do Claude (MCP).
 */
import { CAN, DAY, EMAIL, HttpError, ROLES, adminEmails, json, readJson } from '../http.js';
import { randomId, sha256Hex } from '../crypto.js';
import { RE, STATUSES, clampInt, dayOf, text } from '../validate.js';
import { vigias } from '../vigias.js';
import { aggregateTelemetry } from '../telemetria.js';
import { detalheDe } from '../admin/audit.js';

/** API do painel e os dados que ela (e o MCP) leem. */
export function createPainel(deps) {
  const { adminSession, cron, now, oauth, queries, extraRoutes = new Map(), audit = null, selfAudit = new Set() } = deps;

  /* ----- API do painel: cada função recebe { request, env, url, admin, need } ----- */

  /** Números da página inicial do painel (sem quem está olhando): erros abertos, instalações ativas, versões e usuários novos. */
  async function summaryData(env) {
    const since7 = now() - 7 * DAY;
    const [open7, reporters, active7, active30, versions] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM error_groups WHERE status IN ('aberto','reaberto') AND level = 'erro'").first(),
      // Só quem teve ERRO: os avisos dos vigias (desde a 0.11.4) não contam como "PC com erro".
      env.DB.prepare("SELECT COUNT(DISTINCT r.install_id) AS n FROM error_reports r JOIN error_groups g ON g.signature = r.signature WHERE r.last_at >= ? AND g.level = 'erro'").bind(since7).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT install_id) AS n FROM telemetry WHERE day >= ?').bind(dayOf(since7)).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT install_id) AS n FROM telemetry WHERE day >= ?').bind(dayOf(now() - 30 * DAY)).first(),
      env.DB.prepare('SELECT version, COUNT(DISTINCT install_id) AS n FROM telemetry WHERE day >= ? GROUP BY version ORDER BY n DESC LIMIT 10').bind(dayOf(since7)).all()
    ]);
    const accounts = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    const warnings = await env.DB.prepare("SELECT COUNT(*) AS n FROM error_groups WHERE status IN ('aberto','reaberto') AND level = 'aviso'").first();
    // Usuários novos = instalações vistas pela primeira vez (um código aleatório por instalação; atualizar não conta).
    const startOfToday = Date.parse(`${dayOf(now())}T00:00:00Z`);
    const [new1, new7, new30, newAccounts7, firstDays] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM installs WHERE first_seen >= ?').bind(startOfToday).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM installs WHERE first_seen >= ?').bind(now() - 7 * DAY).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM installs WHERE first_seen >= ?').bind(now() - 30 * DAY).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').bind(now() - 7 * DAY).first(),
      env.DB.prepare("SELECT strftime('%Y-%m-%d', first_seen / 1000, 'unixepoch') AS day, COUNT(*) AS n, GROUP_CONCAT(DISTINCT first_version) AS versions, GROUP_CONCAT(DISTINCT platform) AS platforms FROM installs WHERE first_seen >= ? GROUP BY day ORDER BY day").bind(now() - 30 * DAY).all()
    ]);
    const recent = await env.DB.prepare('SELECT first_seen, last_seen, first_version, last_version, platform, via FROM installs ORDER BY first_seen DESC LIMIT 15').all();
    return { openErrors: open7?.n || 0, avisosAbertos: warnings?.n || 0, reportingInstalls7: reporters?.n || 0, activeInstalls7: active7?.n || 0, activeInstalls30: active30?.n || 0, accounts: accounts?.n || 0, versions: versions.results || [],
      newUsers: { today: new1?.n || 0, days7: new7?.n || 0, days30: new30?.n || 0, accounts7: newAccounts7?.n || 0, perDay: firstDays.results || [], recent: recent.results || [] } };
  }
  /** Números da página inicial do painel: erros abertos, instalações ativas, versões e usuários novos. */
  async function adminSummary({ env, admin }) {
    return json({ ...(await summaryData(env)), admin: admin.email, role: admin.role, permissions: [...CAN[admin.role]] });
  }

  /** Usuários no período: instalações novas por dia, ativas por dia (telemetria), contas e as últimas instalações. */
  async function usersData(env, days) {
    const from = now() - days * DAY;
    const [perDay, active, accounts, newAccounts, total, recent] = await Promise.all([
      env.DB.prepare("SELECT strftime('%Y-%m-%d', first_seen / 1000, 'unixepoch') AS day, COUNT(*) AS n, GROUP_CONCAT(DISTINCT first_version) AS versions, GROUP_CONCAT(DISTINCT platform) AS platforms FROM installs WHERE first_seen >= ? GROUP BY day ORDER BY day").bind(from).all(),
      env.DB.prepare('SELECT day, COUNT(DISTINCT install_id) AS n FROM telemetry WHERE day >= ? GROUP BY day ORDER BY day').bind(dayOf(from)).all(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM users').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').bind(from).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM installs').first(),
      env.DB.prepare('SELECT first_seen, last_seen, first_version, last_version, platform, via FROM installs ORDER BY first_seen DESC LIMIT 15').all()
    ]);
    return { instalacoesVistas: total?.n || 0, novosPorDia: perDay.results || [], ativosPorDia: active.results || [], contas: accounts?.n || 0, contasNovas: newAccounts?.n || 0, ultimas: recent.results || [] };
  }

  /** Lista dos erros agrupados (abertos e reabertos primeiro), com filtro de status e, se pedido, os avisos. */
  async function errorListData(env, { status = null, avisos = false, limite = 300 } = {}) {
    const { results = [] } = await env.DB.prepare(`SELECT g.signature, g.source, g.level, g.message, g.context, g.first_at, g.last_at, g.status, g.fixed_in, g.note,
        COUNT(r.install_id) AS installs, COALESCE(SUM(r.count), 0) AS occurrences, COUNT(r.email) AS emails, GROUP_CONCAT(DISTINCT r.version) AS versions, GROUP_CONCAT(DISTINCT r.platform) AS platforms
      FROM error_groups g LEFT JOIN error_reports r ON r.signature = g.signature
      WHERE (? IS NULL OR g.status = ?) AND (? = 1 OR g.level = 'erro')
      GROUP BY g.signature ORDER BY CASE g.status WHEN 'reaberto' THEN 0 WHEN 'aberto' THEN 1 ELSE 2 END, g.last_at DESC LIMIT ?`).bind(status, status, avisos ? 1 : 0, clampInt(limite, 1, 300, 300)).all();
    return results;
  }
  async function adminErrorList({ env, url }) {
    const status = STATUSES.has(url.searchParams.get('status')) ? url.searchParams.get('status') : null;
    return json({ groups: await errorListData(env, { status, avisos: url.searchParams.get('avisos') === '1' }) });
  }

  /** Um erro com os PCs que mandaram; os e-mails só aparecem para quem tem a permissão "emails". */
  /** Um erro e os relatórios dele (com e-mail: quem chama decide o que mostra). null se não existe. */
  async function errorDetailRows(env, signature) {
    // Colunas listadas uma a uma: coluna nova numa migração futura não sai sozinha pelo painel nem pelo conector.
    const group = await env.DB.prepare('SELECT signature, source, level, message, stack, context, first_at, last_at, status, fixed_in, note FROM error_groups WHERE signature = ?').bind(signature).first();
    if (!group) return null;
    const { results = [] } = await env.DB.prepare('SELECT email, email_verified, version, platform, count, first_at, last_at FROM error_reports WHERE signature = ? ORDER BY last_at DESC LIMIT 500').bind(signature).all();
    return { group, results };
  }
  async function adminErrorDetail({ env, admin }, signature) {
    const detail = await errorDetailRows(env, signature);
    if (!detail) throw new HttpError(404, 'Erro não encontrado.');
    const { group, results } = detail;
    const byEmail = new Map();
    if (admin.can('emails')) for (const row of results) if (row.email) byEmail.set(row.email, Boolean(byEmail.get(row.email)) || row.email_verified === 1);
    const emails = [...byEmail.keys()];
    const emailInfo = [...byEmail].map(([email, confirmed]) => ({ email, confirmed }));
    return json({ group, reports: results.map(({ email, email_verified, ...row }) => ({ ...row, hasEmail: Boolean(email), emailConfirmed: Boolean(email) && email_verified === 1 })), emails, emailInfo, emailsHidden: !admin.can('emails') });
  }

  /** Muda o status de um erro; "corrigido" exige a versão da correção. */
  async function adminErrorStatus({ request, env, need }, signature) {
    need('status');
    const body = await readJson(request);
    const status = STATUSES.has(body.status) ? body.status : null;
    if (!status) throw new HttpError(400, 'Status inválido.');
    const validVersion = RE.version.test(String(body.fixedIn || '')) ? body.fixedIn : null;
    const fixedIn = status === 'corrigido' ? validVersion : null;
    if (status === 'corrigido' && !fixedIn) throw new HttpError(400, 'Diga em qual versão foi corrigido (ex.: 0.8.2).');
    await env.DB.prepare('UPDATE error_groups SET status = ?, fixed_in = ?, note = ? WHERE signature = ?').bind(status, fixedIn, text(body.note, 500) || null, signature).run();
    return json({ ok: true });
  }

  /** Fotos diárias da contagem no período (as mais velhas primeiro). */
  async function dailyStats(env, days) {
    const { results = [] } = await env.DB.prepare('SELECT day, data FROM daily_stats WHERE day >= ? ORDER BY day').bind(dayOf(now() - days * DAY)).all();
    return results.map((row) => { let data = null; try { data = JSON.parse(row.data); } catch { data = null; } return { day: row.day, data }; });
  }

  /** O Claude marca um erro (pelo conector): muda e registra antes/depois em claude_actions. null se o erro não existe. */
  async function markErrorByClaude(env, grantId, signature, { status, fixedIn, note }) {
    const pick = 'SELECT status, fixed_in, note FROM error_groups WHERE signature = ?';
    const before = await env.DB.prepare(pick).bind(signature).first();
    if (!before) return null;
    const after = { status, fixed_in: status === 'corrigido' ? fixedIn : null, note: note === undefined ? before.note ?? null : note };
    await env.DB.batch([
      env.DB.prepare('UPDATE error_groups SET status = ?, fixed_in = ?, note = ? WHERE signature = ?').bind(after.status, after.fixed_in, after.note, signature),
      env.DB.prepare('INSERT INTO claude_actions (at, grant_id, tool, target, before, after) VALUES (?, ?, ?, ?, ?, ?)').bind(now(), grantId, 'nexo_marcar_erro', signature, JSON.stringify({ ...before }), JSON.stringify(after))
    ]);
    return { antes: { ...before }, depois: after };
  }

  /** O que o Claude mudou, do mais novo ao mais velho (com a mensagem do erro, para ler fácil). */
  async function claudeHistory(env, limite = 30) {
    const { results = [] } = await env.DB.prepare(`SELECT a.at, a.grant_id, a.tool, a.target, a.before, a.after, g.message FROM claude_actions a
      LEFT JOIN error_groups g ON g.signature = a.target ORDER BY a.id DESC LIMIT ?`).bind(clampInt(limite, 1, 200, 30)).all();
    const parse = (value) => { try { return JSON.parse(value); } catch { return null; } };
    return results.map((row) => ({ em: row.at, ferramenta: row.tool, alvo: row.target, mensagem: row.message || null, antes: parse(row.before), depois: parse(row.after), conexao: row.grant_id }));
  }

  /** Contagem exata para o painel: funil, retenção, séries de 30 dias, GitHub (impreciso), a contagem antiga e os últimos PCs (sem código). */
  async function adminContagem({ env }) {
    const [funil, retencao, porDia, github, old, recent] = await Promise.all([
      queries.funil(env), queries.retencao(env), queries.porDia(env, 30), cron.githubTotal(env), usersData(env, 30),
      env.DB.prepare('SELECT first_seen, last_seen, last_version, platform, days_active, installs FROM pcs ORDER BY first_seen DESC LIMIT 15').all()
    ]);
    return json({
      funil, retencao, porDia,
      github: { ...(github || { dia: null, total: null, porTag: [] }), impreciso: true },
      antigo: { instalacoesVistas: old.instalacoesVistas, novos30: old.novosPorDia.reduce((sum, row) => sum + (Number(row.n) || 0), 0) },
      // Só o dia (UTC): a hora exata deixaria cruzar um PC com a instalação vista pela telemetria.
      ultimos: (recent.results || []).map((row) => ({ primeira: new Date(row.first_seen).toISOString().slice(0, 10), ultima: new Date(row.last_seen).toISOString().slice(0, 10), versao: row.last_version, sistema: row.platform, dias: row.days_active, reinstalou: row.installs >= 2 }))
    });
  }

  /** Conexões do Claude e o que ele fez (só o dono). */
  async function adminClaude({ env, need }) {
    need('chaves');
    const today = dayOf(now());
    const { results = [] } = await env.DB.prepare(`SELECT g.grant_id, g.email, g.created_at, g.last_used, g.calls, g.revoked, c.name, r.count AS today,
        EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.grant_id AND t.kind = 'renovacao' AND t.used = 0 AND t.expires_at > ?) AS viva
      FROM oauth_grants g LEFT JOIN oauth_clients c ON c.client_id = g.client_id LEFT JOIN rate r ON r.key = 'mcp:' || g.grant_id AND r.day = ?
      ORDER BY g.revoked, g.created_at DESC LIMIT 50`).bind(now(), today).all();
    return json({
      conexoes: results.map((row) => ({ id: row.grant_id, cliente: row.name || 'Claude', autorizadoPor: row.email, criadoEm: row.created_at, ultimoUso: row.last_used, chamadas: row.calls, chamadasHoje: row.today || 0, revogada: row.revoked === 1, estado: row.revoked === 1 ? 'revogada' : row.viva ? 'ativa' : 'expirada' })),
      acoes: await claudeHistory(env, 30)
    });
  }

  /** Revoga uma conexão do Claude (os tokens dela param na hora). */
  async function adminClaudeRevoke({ request, env, need }) {
    need('chaves');
    const body = await readJson(request);
    await oauth.revokeGrant(env, String(body.id || '').slice(0, 40));
    return json({ ok: true });
  }

  /** Telemetria agregada dos últimos dias (padrão 30, até 120). */
  async function telemetryRows(env, days) {
    const { results = [] } = await env.DB.prepare('SELECT install_id, day, version, platform, data FROM telemetry WHERE day >= ? ORDER BY day').bind(dayOf(now() - days * DAY)).all();
    return results;
  }
  async function adminTelemetry({ env, url }) {
    return json(aggregateTelemetry(await telemetryRows(env, clampInt(url.searchParams.get('dias'), 1, 120, 30))));
  }

  /** Equipe do painel (só o dono). */
  async function adminTeamList({ env, need }) {
    need('equipe');
    const { results = [] } = await env.DB.prepare('SELECT email, role, added_by, added_at FROM team ORDER BY added_at').all();
    return json({ owners: adminEmails(env), members: results, roles: { colaborador: ROLES.colaborador, leitura: ROLES.leitura } });
  }

  /** Adiciona alguém à equipe ou muda o papel dessa pessoa (até 50 pessoas). */
  async function adminTeamAdd({ request, env, admin, need }) {
    need('equipe');
    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido.');
    if (!['colaborador', 'leitura'].includes(body.role)) throw new HttpError(400, 'Papel inválido.');
    if (adminEmails(env).includes(email)) throw new HttpError(400, 'Esse e-mail já é dono do painel.');
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM team').first();
    if ((count?.n || 0) >= 50) throw new HttpError(409, 'A equipe chegou a 50 pessoas.');
    await env.DB.prepare('INSERT INTO team (email, role, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET role = excluded.role').bind(email, body.role, admin.email, now()).run();
    return json({ ok: true });
  }

  /** Tira alguém da equipe e encerra as sessões do painel dessa pessoa na hora. */
  async function adminTeamRemove({ request, env, need }) {
    need('equipe');
    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM team WHERE email = ?').bind(email),
      env.DB.prepare('DELETE FROM admin_sessions WHERE email = ?').bind(email)
    ]);
    return json({ ok: true });
  }

  /** Chaves de acesso para ferramentas (só o dono). */
  async function adminKeyList({ env, need }) {
    need('chaves');
    const { results = [] } = await env.DB.prepare('SELECT id, label, scope, created_by, created_at, last_used, revoked FROM tool_keys ORDER BY created_at DESC').all();
    return json({ keys: results });
  }

  /** Cria uma chave só de leitura dos erros (até 10 ativas); o segredo aparece só nesta resposta. */
  async function adminKeyCreate({ request, env, admin, need }) {
    need('chaves');
    const body = await readJson(request);
    const label = text(body.label, 60).trim() || 'Chave sem nome';
    const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM tool_keys WHERE revoked = 0').first();
    if ((active?.n || 0) >= 10) throw new HttpError(409, 'Já existem 10 chaves ativas. Revogue uma antes.');
    const secret = `nexo_${randomId(30)}`;
    const id = randomId(9);
    await env.DB.prepare('INSERT INTO tool_keys (id, label, key_hash, scope, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, label, await sha256Hex(secret), 'erros:ler', admin.email, now()).run();
    // A chave aparece só agora; depois, nem o painel consegue mostrar de novo.
    return json({ id, label, key: secret, scope: 'erros:ler' });
  }

  /** Revoga uma chave de acesso. */
  async function adminKeyRevoke({ request, env, need }) {
    need('chaves');
    const body = await readJson(request);
    await env.DB.prepare('UPDATE tool_keys SET revoked = 1 WHERE id = ?').bind(String(body.id || '').slice(0, 40)).run();
    return json({ ok: true });
  }

  /** Sai do painel: apaga a sessão e o cookie. */
  async function adminLogout({ env, admin }) {
    await env.DB.prepare('DELETE FROM admin_sessions WHERE sid = ?').bind(admin.sid).run();
    return json({ ok: true }, 200, { 'set-cookie': 'nexo_painel=; Path=/painel; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
  }

  /** Rotas fixas da API do painel: "MÉTODO caminho" → função. */
  const ADMIN_ROUTES = new Map([
    ['GET resumo', adminSummary],
    ['GET erros', adminErrorList],
    ['GET telemetria', adminTelemetry],
    ['GET equipe', adminTeamList],
    ['POST equipe', adminTeamAdd],
    ['POST equipe/remover', adminTeamRemove],
    ['GET chaves', adminKeyList],
    ['POST chaves', adminKeyCreate],
    ['POST chaves/revogar', adminKeyRevoke],
    ['GET claude', adminClaude],
    ['GET contagem', adminContagem],
    ['GET versoes', async ({ env }) => json(await queries.versoes(env))],
    ['GET vigias', async ({ env, url }) => json(await vigias(env, { dias: clampInt(url.searchParams.get('dias'), 1, 120, 7), agora: now() }))],
    ['POST claude/revogar', adminClaudeRevoke],
    ['POST sair', adminLogout]
  ]);
  /** Rotas de um erro só (erros/<assinatura>). */
  const ADMIN_ERROR_ROUTES = new Map([['GET', adminErrorDetail], ['POST', adminErrorStatus]]);

  /** API do painel do criador, com permissão por papel (dono, colaborador, leitura) e proteção contra CSRF. */
  async function adminApi(request, env, url, rest) {
    const admin = await adminSession(request, env);
    if (!admin) throw new HttpError(401, 'Abra o painel pelo Nexo.');
    const need = (action) => { if (!admin.can(action)) throw new HttpError(403, 'O seu papel no painel não permite isso.'); };
    // Contra CSRF (pedidos que mudam algo): mesmo site e um cabeçalho que formulário de outro site não consegue mandar.
    const origin = request.headers.get('origin');
    const crossSite = request.headers.get('x-nexo-painel') !== '1' || (origin && origin !== url.origin);
    if (request.method !== 'GET' && crossSite) throw new HttpError(403, 'Pedido recusado.');
    const context = { request, env, url, admin, need };
    const handler = ADMIN_ROUTES.get(`${request.method} ${rest}`) || extraRoutes.get(`${request.method} ${rest}`);
    // Auditoria (Admin 2.0): toda mudança que deu certo, com só os campos conhecidos do corpo (nunca segredo).
    const copia = request.method === 'POST' && audit && !selfAudit.has(rest) ? request.clone() : null;
    const auditar = async (resposta, action, target = null) => {
      if (!copia || !resposta.ok) return;
      let corpo = null;
      try { corpo = JSON.parse(await copia.text()); } catch { corpo = null; }
      await audit.registrar(env, { actor: admin.email, role: admin.role, action, target, detail: detalheDe(corpo) }).catch(() => {});
    };
    if (handler) {
      const resposta = await handler(context);
      await auditar(resposta, rest);
      return resposta;
    }
    const detail = /^erros\/([0-9a-f]{16})$/.exec(rest || '');
    const errorHandler = detail && ADMIN_ERROR_ROUTES.get(request.method);
    if (errorHandler) {
      const resposta = await errorHandler(context, detail[1]);
      await auditar(resposta, 'erros/status', detail[1]);
      return resposta;
    }
    throw new HttpError(404, 'Não encontrado.');
  }
  return { adminApi, summaryData, usersData, errorListData, errorDetailRows, telemetryRows, markErrorByClaude, claudeHistory, dailyStats };
}
