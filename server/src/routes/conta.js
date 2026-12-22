/*
 * Rotas da conta: papel no painel, sessão do app (Bearer), login com o Google, sair, ver e apagar a conta (LGPD)
 * e as cópias criptografadas de cada PC (/v1/sync).
 */
import { CAN, DAY, HttpError, SESSION_DAYS, adminEmails, json, readJson } from '../http.js';
import { open, randomId, seal, sha256Hex, signToken, verifyToken } from '../crypto.js';
import { verifyGoogleIdToken } from '../google.js';
import { LIMITS, RE, text } from '../validate.js';

/** Conta e sincronização. deps: o que o servidor compartilha (relógio, fetch, limites). */
export function createConta(deps) {
  const { fetchImpl, ipKey, limit, now, extraWipe = () => [] } = deps;

  /** Papel no painel: dono (segredo ADMIN_EMAILS), colaborador ou leitura (aba Equipe), ou nenhum. */
  async function roleOf(env, email) {
    const normalized = String(email || '').toLowerCase();
    if (!normalized) return null;
    if (adminEmails(env).includes(normalized)) return 'dono';
    const row = await env.DB.prepare('SELECT role FROM team WHERE email = ?').bind(normalized).first();
    return row && CAN[row.role] && row.role !== 'dono' ? row.role : null;
  }

  /** Sessão do app (Authorization: Bearer). Devolve null sem token; lança 401 com token inválido. */
  async function session(request, env, { required = true } = {}) {
    const header = request.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      if (required) throw new HttpError(401, 'Entre com a sua conta Google no Nexo.');
      return null;
    }
    const payload = await verifyToken(token, env.SESSION_SECRET, now());
    if (!payload?.sid) throw new HttpError(401, 'Sessão inválida. Entre de novo.');
    const row = await env.DB.prepare('SELECT s.sid, s.uid, s.device_id, s.expires_at, s.revoked, u.email, u.name FROM sessions s JOIN users u ON u.uid = s.uid WHERE s.sid = ?').bind(payload.sid).first();
    if (!row || row.revoked || row.expires_at <= now()) throw new HttpError(401, 'Sessão encerrada. Entre de novo.');
    return { sid: row.sid, uid: row.uid, deviceId: row.device_id, email: row.email, name: row.name };
  }

  /* ---------- Conta ---------- */
  async function login(request, env) {
    await limit(env, await ipKey(request, env), 60);
    const body = await readJson(request);
    const deviceId = RE.deviceId.test(String(body.deviceId || '')) ? body.deviceId : null;
    const google = await verifyGoogleIdToken(body.idToken, { clientIds: env.GOOGLE_CLIENT_IDS, fetchImpl, now: now() });
    const subjectHash = await sha256Hex(`google:${google.sub}`);
    const uid = `u_${subjectHash.slice(0, 32)}`;
    const at = now();
    await env.DB.prepare('INSERT INTO users (uid, google_sub, email, name, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET email = excluded.email, name = excluded.name, last_seen = excluded.last_seen')
      .bind(uid, google.sub, google.email, google.name, at, at).run();
    const sid = randomId(18);
    const expiresAt = at + SESSION_DAYS * DAY;
    await env.DB.prepare('INSERT INTO sessions (sid, uid, device_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(sid, uid, deviceId, at, expiresAt).run();
    const token = await signToken({ sid, exp: expiresAt }, env.SESSION_SECRET);
    const role = await roleOf(env, google.email);
    return json({ token, expiresAt, user: { email: google.email, name: google.name }, admin: Boolean(role), role });
  }

  async function logout(request, env) {
    const who = await session(request, env);
    await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE sid = ?').bind(who.sid).run();
    return json({ ok: true });
  }

  async function me(request, env) {
    const who = await session(request, env);
    const devices = await env.DB.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE uid = ?').bind(who.uid).first();
    const role = await roleOf(env, who.email);
    return json({ email: who.email, name: who.name, devices: devices?.n || 0, admin: Boolean(role), role });
  }

  /** Apaga tudo da conta. Os relatórios de erro ficam, mas sem o e-mail. */
  async function deleteMe(request, env) {
    const who = await session(request, env);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM snapshots WHERE uid = ?').bind(who.uid),
      env.DB.prepare('DELETE FROM sessions WHERE uid = ?').bind(who.uid),
      env.DB.prepare('UPDATE error_reports SET email = NULL WHERE email = ?').bind(who.email),
      env.DB.prepare('UPDATE ingest_raw SET email = NULL WHERE email = ?').bind(who.email),
      env.DB.prepare('DELETE FROM users WHERE uid = ?').bind(who.uid),
      ...extraWipe(env, who.uid) // Sync 2.0 (src/routes/sync-v2.js)
    ]);
    return json({ ok: true, deleted: true });
  }

  /* ---------- Sincronização ---------- */
  async function listDevices(request, env) {
    const who = await session(request, env);
    const { results = [] } = await env.DB.prepare('SELECT device_id, name_enc, sections, size, app_version, updated_at FROM snapshots WHERE uid = ? ORDER BY updated_at DESC').bind(who.uid).all();
    // Os nomes são decifrados em paralelo (cada um é independente); um nome ou lista ilegível não derruba a lista.
    const devices = await Promise.all(results.map(async (row) => {
      let name = 'PC';
      try { name = await open(row.name_enc, { dataKey: env.DATA_KEY, uid: who.uid }); } catch { /* nome ilegível: segue */ }
      let sections = [];
      try { sections = JSON.parse(row.sections || '[]'); } catch { /* lista ilegível: segue vazia */ }
      return { deviceId: row.device_id, name, sections: Array.isArray(sections) ? sections : [], size: row.size, appVersion: row.app_version, updatedAt: row.updated_at, current: row.device_id === who.deviceId };
    }));
    return json({ devices });
  }

  /** Guarda (cifrada) a cópia de um PC da conta, com limite de tamanho e de PCs. */
  async function putDevice(request, env, deviceId) {
    const who = await session(request, env);
    if (!RE.deviceId.test(deviceId)) throw new HttpError(400, 'PC inválido.');
    await limit(env, `sync:${who.uid}`, 400);
    const body = await readJson(request);
    const sections = body.sections && typeof body.sections === 'object' && !Array.isArray(body.sections) ? body.sections : null;
    if (!sections) throw new HttpError(400, 'Nada para guardar.');
    const names = Object.keys(sections);
    if (!names.length || names.length > LIMITS.sections || !names.every((name) => RE.section.test(name))) throw new HttpError(400, 'Seções inválidas.');
    const plain = JSON.stringify(sections);
    if (plain.length > LIMITS.snapshot) throw new HttpError(413, 'Os dados deste PC passaram de 1 MB.');
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE uid = ? AND device_id != ?').bind(who.uid, deviceId).first();
    if ((count?.n || 0) >= 20) throw new HttpError(409, 'Limite de 20 PCs por conta. Apague um PC antigo no Nexo.');
    const name = text(body.name, LIMITS.deviceName) || 'PC';
    const version = RE.version.test(String(body.appVersion || '')) ? body.appVersion : null;
    const at = now();
    const keys = { dataKey: env.DATA_KEY, uid: who.uid };
    await env.DB.prepare('INSERT INTO snapshots (uid, device_id, name_enc, data_enc, sections, size, app_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid, device_id) DO UPDATE SET name_enc = excluded.name_enc, data_enc = excluded.data_enc, sections = excluded.sections, size = excluded.size, app_version = excluded.app_version, updated_at = excluded.updated_at')
      .bind(who.uid, deviceId, await seal(name, keys), await seal(sections, keys), JSON.stringify(names), plain.length, version, at).run();
    return json({ ok: true, updatedAt: at, size: plain.length });
  }

  async function getDevice(request, env, deviceId, url) {
    const who = await session(request, env);
    if (!RE.deviceId.test(deviceId)) throw new HttpError(400, 'PC inválido.');
    const row = await env.DB.prepare('SELECT name_enc, data_enc, updated_at, app_version FROM snapshots WHERE uid = ? AND device_id = ?').bind(who.uid, deviceId).first();
    if (!row) throw new HttpError(404, 'Este PC não tem dados guardados.');
    const keys = { dataKey: env.DATA_KEY, uid: who.uid };
    const all = await open(row.data_enc, keys);
    const only = (url.searchParams.get('only') || '').split(',').filter((name) => RE.section.test(name));
    const sections = only.length ? Object.fromEntries(Object.entries(all).filter(([name]) => only.includes(name))) : all;
    return json({ deviceId, name: await open(row.name_enc, keys).catch(() => 'PC'), updatedAt: row.updated_at, appVersion: row.app_version, sections });
  }

  async function deleteDevice(request, env, deviceId) {
    const who = await session(request, env);
    if (!RE.deviceId.test(deviceId)) throw new HttpError(400, 'PC inválido.');
    await env.DB.prepare('DELETE FROM snapshots WHERE uid = ? AND device_id = ?').bind(who.uid, deviceId).run();
    return json({ ok: true });
  }
  return { roleOf, session, login, logout, me, deleteMe, listDevices, putDevice, getDevice, deleteDevice };
}
