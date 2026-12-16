/*
 * Sync 2.0 (/v2/sync): deltas por cursor, cofre de contas e aprovação de PC novo. O app manda tudo já cifrado ponta a
 * ponta; aqui só se guarda, se ordena (seq) e se confere. Nada do conteúdo é lido nem vai para log.
 *
 *  POST /v2/sync/vault/init        primeiro PC: cria o cofre da conta (hash da prova de posse da chave)
 *  POST /v2/sync/devices/register  PC entra: com a prova certa já entra aprovado; sem ela fica pendente
 *  GET  /v2/sync/devices           PCs da conta (nome, estado, chave pública para o código de conferência)
 *  POST /v2/sync/devices/approve   PC aprovado aprova outro (manda a chave-mestra embrulhada para ele)
 *  POST /v2/sync/devices/revoke    tira um PC do sync
 *  GET  /v2/sync/devices/me        estado deste PC e a chave embrulhada para ele
 *  POST /v2/sync/deltas            lote de deltas (Gzip aceito; LWW pelo HLC; carimbo > hora + 5 s é travado)
 *  GET  /v2/sync/deltas            o que mudou desde ?cursor= (paginado), ou um balde inteiro (?bucket=)
 *  GET  /v2/sync/vault             cofre de contas (só PC aprovado)
 *  GET  /v2/sync/merkle            árvore de Merkle (16 baldes) para a conferência de integridade
 *  POST /v2/sync/cursor            até onde este PC já baixou (para o painel "último cursor por PC")
 *  GET  /v2/sync/status            números do sync da conta
 */
import { HttpError, json } from '../http.js';
import { open, seal, sha256Hex } from '../crypto.js';
import { LIMITS, RE, text } from '../validate.js';

/** Ordem por unidade de código (igual em qualquer idioma do sistema: a mesma do servidor e da assinatura). */
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const SKEW_MAX_MS = 5000;
const HLC = /^([0-9a-z]{9})-([0-9a-z]{4})-([A-Za-z0-9_-]{4,64})$/;
const TAG = /^[0-9a-f]{32}$/;
const HASH = /^[0-9a-f]{64}$/;
const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const MAX_DELTAS = 500;
const MAX_BLOB = 96 * 1024;
const MAX_BODY = 4 * 1024 * 1024;
const MAX_ROWS = 100000;
const PAGE = 500;
const BUCKETS = '0123456789abcdef'.split('');

/** Carimbo HLC travado em `agora + 5 s` (um PC com relógio adiantado não leva a conta para o futuro). */
export function clampHlc(hlc, now) {
  const match = HLC.exec(String(hlc || ''));
  if (!match) return null;
  const limit = Math.floor(now) + SKEW_MAX_MS;
  return Number.parseInt(match[1], 36) > limit ? `${limit.toString(36).padStart(9, '0')}-${match[2]}-${match[3]}` : hlc;
}

/** Corpo do pedido: JSON puro ou Gzip (Content-Encoding), com teto depois de descomprimir (contra bomba de zip). */
async function readBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY) throw new HttpError(413, 'Lote grande demais.');
  const hash = request.headers.get('x-payload-blake3');
  if (hash && !HASH.test(hash)) throw new HttpError(400, 'X-Payload-BLAKE3 inválido.');
  let stream = request.body;
  if (!stream) return {};
  if (/gzip/i.test(request.headers.get('content-encoding') || '')) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      // eslint-disable-next-line no-await-in-loop -- leitura em pedaços, com teto
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BODY) throw new HttpError(413, 'Lote grande demais.');
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Corpo estragado (Gzip não confere).');
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  try { return total ? JSON.parse(new TextDecoder().decode(bytes)) : {}; } catch { throw new HttpError(400, 'JSON inválido.'); }
}

/** Mesma conta do app (electron/sync/integrity.cjs): baldes pela 1ª letra da etiqueta, folhas "etiqueta:hlc" em ordem. */
async function merkleOf(rows) {
  const groups = Object.fromEntries(BUCKETS.map((b) => [b, []]));
  for (const row of rows) groups[row.tag[0]]?.push(`${row.tag}:${row.hlc}`);
  const hex = async (value) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const buckets = {};
  for (const b of BUCKETS) buckets[b] = await hex(groups[b].sort(byCodeUnit).join('\n')); // eslint-disable-line no-await-in-loop
  return { root: await hex(BUCKETS.map((b) => buckets[b]).join('')), buckets };
}

export function createSyncV2({ session, limit, now }) {
  const deviceOf = async (env, who, deviceId) => env.DB.prepare('SELECT device_id, status, public_key, wrapped_key, approved_by FROM sync_devices WHERE uid = ? AND device_id = ?').bind(who.uid, deviceId).first();
  /** Só PC aprovado mexe nos dados. O PC é o da sessão (login feito naquele PC). */
  async function approved(request, env) {
    const who = await session(request, env);
    if (!who.deviceId) throw new HttpError(403, 'Esta sessão não tem PC. Entre de novo pelo Nexo.');
    const device = await deviceOf(env, who, who.deviceId);
    if (!device || device.status !== 'aprovado') throw new HttpError(403, 'Este PC ainda não foi aprovado no sync.');
    await env.DB.prepare('UPDATE sync_devices SET last_seen = ? WHERE uid = ? AND device_id = ?').bind(now(), who.uid, who.deviceId).run();
    return who;
  }
  const keyCheckOf = async (env, uid) => (await env.DB.prepare("SELECT key_check FROM sync_cursors WHERE uid = ? AND device_id = '*'").bind(uid).first())?.key_check || null;
  const validKey = (value) => typeof value === 'string' && value.length >= 60 && value.length <= 400 && B64URL.test(value);

  async function upsertDevice(env, who, body, status, extra = {}) {
    const keys = { dataKey: env.DATA_KEY, uid: who.uid };
    await env.DB.prepare(`INSERT INTO sync_devices (uid, device_id, name_enc, public_key, status, wrapped_key, approved_by, app_version, created_at, approved_at, last_seen)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid, device_id) DO UPDATE SET name_enc = excluded.name_enc, public_key = excluded.public_key, status = excluded.status,
      wrapped_key = excluded.wrapped_key, approved_by = excluded.approved_by, app_version = excluded.app_version, approved_at = excluded.approved_at, last_seen = excluded.last_seen`)
      .bind(who.uid, who.deviceId, await seal(text(body.name, LIMITS.deviceName) || 'PC', keys), body.publicKey, status, extra.wrapped || null, extra.by || null,
        RE.version.test(String(body.appVersion || '')) ? body.appVersion : null, now(), status === 'aprovado' ? now() : null, now()).run();
  }

  async function initVault(request, env) {
    const who = await session(request, env);
    await limit(env, `sync2:${who.uid}`, 3000);
    const body = await readBody(request);
    if (!who.deviceId || !validKey(body.publicKey) || !B64URL.test(String(body.proof || '')) || String(body.proof).length > 100) throw new HttpError(400, 'Pedido de cofre inválido.');
    if (await keyCheckOf(env, who.uid)) throw new HttpError(409, 'Esta conta já tem um cofre. Use as 24 palavras ou peça a aprovação de outro PC.');
    await env.DB.prepare("INSERT INTO sync_cursors (uid, device_id, cursor, key_check, updated_at) VALUES (?, '*', 0, ?, ?) ON CONFLICT(uid, device_id) DO UPDATE SET key_check = excluded.key_check")
      .bind(who.uid, await sha256Hex(`prova|${body.proof}`), now()).run();
    await upsertDevice(env, who, body, 'aprovado', { by: who.deviceId });
    return json({ ok: true, status: 'aprovado', serverTime: now() });
  }

  async function register(request, env) {
    const who = await session(request, env);
    await limit(env, `sync2:${who.uid}`, 3000);
    const body = await readBody(request);
    if (!who.deviceId || !validKey(body.publicKey)) throw new HttpError(400, 'PC inválido.');
    const check = await keyCheckOf(env, who.uid);
    if (!check) throw new HttpError(404, 'Esta conta ainda não tem cofre de sync.');
    const current = await deviceOf(env, who, who.deviceId);
    if (current?.status === 'revogado') throw new HttpError(403, 'Este PC foi tirado do sync. Aprove-o de novo em outro PC.');
    const proofOk = typeof body.proof === 'string' && body.proof.length <= 100 && await sha256Hex(`prova|${body.proof}`) === check;
    if (body.proof && !proofOk) throw new HttpError(403, 'As palavras de recuperação não conferem com o cofre desta conta.');
    const keepApproved = current?.status === 'aprovado' && current.public_key === body.publicKey;
    const status = proofOk || keepApproved ? 'aprovado' : 'pendente';
    await upsertDevice(env, who, body, status, { by: proofOk ? who.deviceId : current?.approved_by, wrapped: keepApproved ? current.wrapped_key : null });
    return json({ ok: true, status, serverTime: now() });
  }

  async function listDevices(request, env) {
    const who = await session(request, env);
    const { results = [] } = await env.DB.prepare('SELECT d.device_id, d.name_enc, d.public_key, d.status, d.app_version, d.created_at, d.approved_at, d.last_seen, c.cursor FROM sync_devices d LEFT JOIN sync_cursors c ON c.uid = d.uid AND c.device_id = d.device_id WHERE d.uid = ? ORDER BY d.created_at').bind(who.uid).all();
    const keys = { dataKey: env.DATA_KEY, uid: who.uid };
    const devices = await Promise.all(results.map(async (row) => ({
      deviceId: row.device_id, name: await open(row.name_enc, keys).catch(() => 'PC'), publicKey: row.public_key, status: row.status, appVersion: row.app_version,
      createdAt: row.created_at, approvedAt: row.approved_at, lastSeen: row.last_seen, cursor: row.cursor ?? 0, current: row.device_id === who.deviceId
    })));
    return json({ devices, hasVault: Boolean(await keyCheckOf(env, who.uid)), serverTime: now() });
  }

  async function approve(request, env) {
    const who = await approved(request, env);
    const body = await readBody(request);
    const target = RE.deviceId.test(String(body.deviceId || '')) ? body.deviceId : null;
    const wrapped = body.wrapped;
    if (!target || !wrapped || !validKey(wrapped.eph) || typeof wrapped.box !== 'string' || !B64URL.test(wrapped.box) || wrapped.box.length > 400) throw new HttpError(400, 'Aprovação inválida.');
    if (body.publicKey && typeof body.publicKey !== 'string') throw new HttpError(400, 'Aprovação inválida.');
    const row = await deviceOf(env, who, target);
    if (!row) throw new HttpError(404, 'Esse PC não pediu para entrar.');
    if (body.publicKey && body.publicKey !== row.public_key) throw new HttpError(409, 'A chave desse PC mudou; confira o código de novo.');
    await env.DB.prepare("UPDATE sync_devices SET status = 'aprovado', wrapped_key = ?, approved_by = ?, approved_at = ? WHERE uid = ? AND device_id = ?").bind(JSON.stringify({ eph: wrapped.eph, box: wrapped.box }), who.deviceId, now(), who.uid, target).run();
    return json({ ok: true });
  }

  async function revoke(request, env) {
    const who = await approved(request, env);
    const body = await readBody(request);
    const target = RE.deviceId.test(String(body.deviceId || '')) ? body.deviceId : null;
    if (!target || target === who.deviceId) throw new HttpError(400, 'Escolha outro PC para tirar.');
    await env.DB.prepare("UPDATE sync_devices SET status = 'revogado', wrapped_key = NULL WHERE uid = ? AND device_id = ?").bind(who.uid, target).run();
    return json({ ok: true });
  }

  async function mine(request, env) {
    const who = await session(request, env);
    const row = who.deviceId ? await deviceOf(env, who, who.deviceId) : null;
    let wrapped = null;
    try { wrapped = row?.wrapped_key ? JSON.parse(row.wrapped_key) : null; } catch { wrapped = null; }
    return json({ deviceId: who.deviceId, status: row?.status || 'novo', publicKey: row?.public_key || null, wrapped, hasVault: Boolean(await keyCheckOf(env, who.uid)), serverTime: now() });
  }

  /** Um lote de deltas: valida tudo antes de gravar; reserva os números de seq de uma vez (atômico). */
  async function pushDeltas(request, env) {
    const who = await approved(request, env);
    await limit(env, `sync2:${who.uid}`, 3000);
    const body = await readBody(request);
    const deltas = Array.isArray(body.deltas) ? body.deltas : null;
    if (!deltas || !deltas.length || deltas.length > MAX_DELTAS) throw new HttpError(400, `Lote vazio ou com mais de ${MAX_DELTAS} deltas.`);
    const at = now();
    const clean = deltas.map((delta) => {
      const hlc = clampHlc(delta?.hlc, at);
      const kind = delta?.kind === 'cofre' ? 'cofre' : 'dados';
      if (!hlc || !TAG.test(String(delta.tag || '')) || !UUID7.test(String(delta.event || '')) || !HASH.test(String(delta.b3 || '')) || typeof delta.blob !== 'string' || !B64URL.test(delta.blob) || delta.blob.length > MAX_BLOB) throw new HttpError(400, 'Delta inválido.');
      return { ...delta, hlc, kind, size: delta.blob.length, deleted: delta.deleted === true ? 1 : 0 };
    });
    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM sync_deltas WHERE uid = ?').bind(who.uid).first();
    if ((total?.n || 0) + clean.length > MAX_ROWS) throw new HttpError(409, 'O sync desta conta passou do limite de registros.');
    const reserved = await env.DB.prepare("INSERT INTO sync_cursors (uid, device_id, cursor, updated_at) VALUES (?, '*', ?, ?) ON CONFLICT(uid, device_id) DO UPDATE SET cursor = sync_cursors.cursor + excluded.cursor, updated_at = excluded.updated_at RETURNING cursor")
      .bind(who.uid, clean.length, at).first();
    const first = Number(reserved.cursor) - clean.length + 1;
    const statements = clean.map((delta, index) => { const table = delta.kind === 'cofre' ? 'vault_blobs' : 'sync_deltas'; return env.DB.prepare(`INSERT INTO ${table} (uid, tag, seq, event, device_id, hlc, deleted, blob, b3, size, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid, tag) DO UPDATE SET seq = excluded.seq, event = excluded.event, device_id = excluded.device_id, hlc = excluded.hlc, deleted = excluded.deleted, blob = excluded.blob, b3 = excluded.b3, size = excluded.size, at = excluded.at
      WHERE excluded.hlc > ${table}.hlc`).bind(who.uid, delta.tag, first + index, delta.event, who.deviceId, delta.hlc, delta.deleted, delta.blob, delta.b3, delta.size, at); });
    const results = await env.DB.batch(statements);
    const accepted = results.reduce((sum, result) => sum + (Number(result?.meta?.changes) || 0), 0);
    // O HLC que passou da trava volta para quem mandou: o PC corrige a cópia local e todos ficam com o mesmo valor.
    const adjusted = Object.fromEntries(clean.filter((delta, i) => delta.hlc !== deltas[i].hlc).map((delta) => [delta.event, delta.hlc]));
    return json({ ok: true, accepted, ignored: clean.length - accepted, clamped: Object.keys(adjusted).length, adjusted, serverTime: at });
  }

  const rowOut = (row) => ({ tag: row.tag, seq: row.seq, event: row.event, device: row.device_id, hlc: row.hlc, deleted: row.deleted === 1, blob: row.blob, b3: row.b3, kind: row.kind });
  async function pullFrom(env, who, table, url) {
    const kind = table === 'vault_blobs' ? 'cofre' : 'dados';
    const bucket = url.searchParams.get('bucket');
    if (bucket !== null) {
      if (!BUCKETS.includes(bucket)) throw new HttpError(400, 'Balde inválido.');
      const { results = [] } = await env.DB.prepare(`SELECT tag, seq, event, device_id, hlc, deleted, blob, b3 FROM ${table} WHERE uid = ? AND substr(tag, 1, 1) = ? ORDER BY seq`).bind(who.uid, bucket).all();
      return json({ deltas: results.map((row) => rowOut({ ...row, kind })), cursor: null, more: false, serverTime: now() });
    }
    const cursor = Math.max(0, Number.parseInt(url.searchParams.get('cursor') || '0', 10) || 0);
    const size = Math.min(PAGE, Math.max(1, Number.parseInt(url.searchParams.get('limit') || String(PAGE), 10) || PAGE));
    const { results = [] } = await env.DB.prepare(`SELECT tag, seq, event, device_id, hlc, deleted, blob, b3 FROM ${table} WHERE uid = ? AND seq > ? ORDER BY seq LIMIT ?`).bind(who.uid, cursor, size + 1).all();
    const page = results.slice(0, size);
    return json({ deltas: page.map((row) => rowOut({ ...row, kind })), cursor: page.length ? page[page.length - 1].seq : cursor, more: results.length > size, serverTime: now() });
  }
  const pullDeltas = async (request, env, url) => pullFrom(env, await approved(request, env), 'sync_deltas', url);
  const pullVault = async (request, env, url) => pullFrom(env, await approved(request, env), 'vault_blobs', url);

  async function merkle(request, env) {
    const who = await approved(request, env);
    const { results = [] } = await env.DB.prepare('SELECT tag, hlc FROM sync_deltas WHERE uid = ?').bind(who.uid).all();
    return json({ ...(await merkleOf(results)), records: results.length, serverTime: now() });
  }

  async function reportCursor(request, env) {
    const who = await approved(request, env);
    const body = await readBody(request);
    const cursor = Number.parseInt(body.cursor, 10);
    if (!Number.isFinite(cursor) || cursor < 0) throw new HttpError(400, 'Cursor inválido.');
    await env.DB.prepare('INSERT INTO sync_cursors (uid, device_id, cursor, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(uid, device_id) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at').bind(who.uid, who.deviceId, cursor, now()).run();
    return json({ ok: true });
  }

  async function status(request, env) {
    const who = await session(request, env);
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM sync_deltas WHERE uid = ?').bind(who.uid).first();
    const vault = await env.DB.prepare('SELECT COUNT(*) AS n FROM vault_blobs WHERE uid = ?').bind(who.uid).first();
    const head = await env.DB.prepare("SELECT cursor FROM sync_cursors WHERE uid = ? AND device_id = '*'").bind(who.uid).first();
    return json({ records: rows?.n || 0, bytes: rows?.bytes || 0, vault: vault?.n || 0, head: head?.cursor || 0, hasVault: Boolean(await keyCheckOf(env, who.uid)), serverTime: now() });
  }

  /** Apaga tudo do Sync 2.0 da conta (junto com o "apagar tudo" da LGPD). */
  const wipeStatements = (env, uid) => ['sync_deltas', 'vault_blobs', 'sync_cursors', 'sync_devices'].map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE uid = ?`).bind(uid));

  const ROUTES = new Map([
    ['POST /v2/sync/vault/init', initVault], ['POST /v2/sync/devices/register', register], ['GET /v2/sync/devices', listDevices],
    ['POST /v2/sync/devices/approve', approve], ['POST /v2/sync/devices/revoke', revoke], ['GET /v2/sync/devices/me', mine],
    ['POST /v2/sync/deltas', pushDeltas], ['GET /v2/sync/deltas', pullDeltas], ['GET /v2/sync/vault', pullVault],
    ['GET /v2/sync/merkle', merkle], ['POST /v2/sync/cursor', reportCursor], ['GET /v2/sync/status', status]
  ]);
  return { ROUTES, wipeStatements, clampHlc };
}
