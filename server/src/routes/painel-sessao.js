/*
 * Entrada no painel do criador: link de uso único gerado no app, cookie da sessão do painel (8 h) e a página.
 */
import { ADMIN_LINK_MS, ADMIN_SESSION_MS, CAN, HttpError, SECURITY_HEADERS, json, page } from '../http.js';
import { randomId, signToken, verifyToken } from '../crypto.js';
import { PANEL_HTML, PANEL_LOCKED } from '../panel.js';

/** Sessão do painel do criador. */
export function createPainelSessao(deps) {
  const { now, roleOf, session } = deps;

  /* ---------- Painel do criador ---------- */
  async function adminLink(request, env, url) {
    const who = await session(request, env);
    if (!await roleOf(env, who.email)) throw new HttpError(403, 'Só o criador do Nexo e a equipe dele entram no painel.');
    const code = randomId(24);
    await env.DB.prepare('INSERT INTO admin_links (code, email, expires_at) VALUES (?, ?, ?)').bind(code, who.email, now() + ADMIN_LINK_MS).run();
    return json({ url: `${url.origin}/painel/entrar?c=${code}`, expiresIn: ADMIN_LINK_MS / 1000 });
  }

  /** Entrada no painel pelo link de uso único: confere, gasta o link e cria a sessão do painel (cookie de 8 h). */
  async function adminEnter(env, url) {
    const code = url.searchParams.get('c') || '';
    const row = /^[A-Za-z0-9_-]{20,64}$/.test(code) ? await env.DB.prepare('SELECT code, email, expires_at, used FROM admin_links WHERE code = ?').bind(code).first() : null;
    if (!row || row.used || row.expires_at < now() || !await roleOf(env, row.email)) return page(PANEL_LOCKED('O link expirou ou já foi usado. Abra de novo pelo Nexo.'), 'text/html; charset=utf-8', 403);
    const sid = randomId(24);
    await env.DB.batch([
      env.DB.prepare('UPDATE admin_links SET used = 1 WHERE code = ?').bind(code),
      env.DB.prepare('INSERT INTO admin_sessions (sid, email, expires_at) VALUES (?, ?, ?)').bind(sid, row.email, now() + ADMIN_SESSION_MS)
    ]);
    const cookie = await signToken({ sid, exp: now() + ADMIN_SESSION_MS }, env.SESSION_SECRET);
    return new Response(null, { status: 302, headers: { location: '/painel', 'set-cookie': `nexo_painel=${cookie}; Path=/painel; HttpOnly; Secure; SameSite=Strict; Max-Age=${ADMIN_SESSION_MS / 1000}`, 'cache-control': 'no-store', ...SECURITY_HEADERS } });
  }

  async function adminSession(request, env) {
    const cookie = (request.headers.get('cookie') || '').split(';').map((part) => part.trim()).find((part) => part.startsWith('nexo_painel='))?.slice('nexo_painel='.length);
    const payload = cookie ? await verifyToken(cookie, env.SESSION_SECRET, now()) : null;
    if (!payload?.sid) return null;
    const row = await env.DB.prepare('SELECT email, expires_at FROM admin_sessions WHERE sid = ?').bind(payload.sid).first();
    // O papel é conferido a cada pedido: tirar alguém da equipe corta o acesso na hora.
    const role = row && row.expires_at >= now() ? await roleOf(env, row.email) : null;
    if (!role) return null;
    return { email: row.email, sid: payload.sid, role, can: (action) => CAN[role].has(action) };
  }

  /** Página do painel: só abre com a sessão do painel; sem ela, mostra como entrar. */
  async function panelPage(request, env) {
    if (await adminSession(request, env)) return page(PANEL_HTML, 'text/html; charset=utf-8');
    return page(PANEL_LOCKED('Abra o painel pelo Nexo: Ajustes > Painel do criador.'), 'text/html; charset=utf-8', 401);
  }
  return { adminLink, adminEnter, adminSession, panelPage };
}
