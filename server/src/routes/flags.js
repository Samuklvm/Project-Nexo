/*
 * Feature flags e kill switches remotos (0.11.17, item 51).
 *  - Público: GET /v1/flags?v=<versão>&p=<win32|linux>&i=<código aleatório da instalação> -> { flags: { chave: bool } }.
 *    O sorteio do rollout é estável por PC e chave (SHA-256 de "chave|i" mod 100) e o código da instalação NUNCA é
 *    gravado (nem em log): ele só entra na conta do sorteio. Sem `i`, conta como fora de qualquer rollout parcial.
 *  - Painel (dono e colaborador, permissão 'flags'): listar, criar/editar e remover. Cada mudança vai para a auditoria
 *    e, se for kill switch (desligar), também para os webhooks.
 * Um módulo que o app não conhece simplesmente é ignorado por ele; uma chave ausente aqui = o padrão do app.
 */
import { HttpError, json, readJson } from '../http.js';
import { sha256Hex } from '../crypto.js';
import { RE, clampInt, compareVersions, text } from '../validate.js';

export const FLAG_KEY = /^[a-z][a-z0-9_-]{0,23}(?:\.[a-z0-9_-]{1,23}){0,3}$/;
const PLATAFORMAS = new Set(['win32', 'linux']);
const INSTALL = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_FLAGS = 200;

/** Balde 0..99 estável para (chave, instalação). */
export async function bucketOf(key, install) {
  const hex = await sha256Hex(`${key}|${install}`);
  return Number.parseInt(hex.slice(0, 8), 16) % 100;
}

/** A flag vale para esta versão e plataforma? (sem recorte = vale para todos) */
export function alcanca(flag, version, platform) {
  if (flag.min_version && (!version || compareVersions(version, flag.min_version) < 0)) return false;
  if (flag.max_version && (!version || compareVersions(version, flag.max_version) > 0)) return false;
  if (flag.platforms) {
    const lista = String(flag.platforms).split(',');
    if (!platform || !lista.includes(platform)) return false;
  }
  return true;
}

/** Decide as flags de um PC. Fora do recorte: a flag não vem (o app usa o padrão dele). */
export async function decidir(flags, { version, platform, install }) {
  const out = {};
  for (const flag of flags) {
    if (!alcanca(flag, version, platform)) continue;
    if (!flag.enabled) { out[flag.key] = false; continue; }
    if (flag.rollout >= 100) { out[flag.key] = true; continue; }
    out[flag.key] = install && flag.rollout > 0 ? (await bucketOf(flag.key, install)) < flag.rollout : false;
  }
  return out;
}

/** Valida o corpo do painel e devolve a linha pronta (ou lança 400). */
export function flagDoCorpo(body) {
  const key = String(body?.key || '').trim().toLowerCase();
  if (!FLAG_KEY.test(key)) throw new HttpError(400, 'Chave inválida (ex.: cortex.autonomo).');
  const versao = (valor, nome) => {
    if (valor === undefined || valor === null || valor === '') return null;
    if (!RE.version.test(String(valor))) throw new HttpError(400, `${nome} inválida (ex.: 0.11.17).`);
    return String(valor);
  };
  const minVersion = versao(body.minVersion, 'Versão mínima');
  const maxVersion = versao(body.maxVersion, 'Versão máxima');
  if (minVersion && maxVersion && compareVersions(minVersion, maxVersion) > 0) throw new HttpError(400, 'A versão mínima passa da máxima.');
  const lista = Array.isArray(body.platforms) ? body.platforms : String(body.platforms || '').split(',');
  const plataformas = [...new Set(lista.map((p) => String(p).trim()).filter(Boolean))];
  if (plataformas.some((p) => !PLATAFORMAS.has(p))) throw new HttpError(400, 'Plataforma inválida (win32 ou linux).');
  return {
    key, enabled: body.enabled === false ? 0 : 1, rollout: clampInt(body.rollout, 0, 100, 100),
    min_version: minVersion, max_version: maxVersion, platforms: plataformas.length ? plataformas.sort((a, b) => a.localeCompare(b)).join(',') : null,
    note: text(body.note, 300) || null
  };
}

export function createFlags({ now, limit, ipKey, audit }) {
  const listarTodas = async (env) => (await env.DB.prepare('SELECT key, enabled, rollout, min_version, max_version, platforms, note, updated_by, updated_at FROM feature_flags ORDER BY key').all()).results || [];

  /** GET /v1/flags (público, sem conta). */
  async function publicas(request, env, url) {
    await limit(env, `flags:${await ipKey(request, env)}`, 500);
    const version = RE.version.test(url.searchParams.get('v') || '') ? url.searchParams.get('v') : null;
    const platform = PLATAFORMAS.has(url.searchParams.get('p')) ? url.searchParams.get('p') : null;
    const install = INSTALL.test(url.searchParams.get('i') || '') ? url.searchParams.get('i') : null;
    const flags = await decidir(await listarTodas(env), { version, platform, install });
    return json({ flags, ttl: 900 });
  }

  /** Painel: GET flags. */
  const painelListar = async ({ env }) => json({ flags: await listarTodas(env) });

  /** Painel: POST flags (cria ou edita). Desligar é kill switch: alerta nos webhooks. */
  async function painelSalvar({ request, env, admin, need }) {
    need('flags');
    const flag = flagDoCorpo(await readJson(request));
    const antes = await env.DB.prepare('SELECT enabled FROM feature_flags WHERE key = ?').bind(flag.key).first();
    if (!antes) {
      const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM feature_flags').first();
      if ((total?.n || 0) >= MAX_FLAGS) throw new HttpError(409, `Já existem ${MAX_FLAGS} flags. Remova uma antes.`);
    }
    await env.DB.prepare(`INSERT INTO feature_flags (key, enabled, rollout, min_version, max_version, platforms, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, rollout = excluded.rollout, min_version = excluded.min_version, max_version = excluded.max_version,
        platforms = excluded.platforms, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(flag.key, flag.enabled, flag.rollout, flag.min_version, flag.max_version, flag.platforms, flag.note, admin.email, now()).run();
    if (!flag.enabled && (!antes || antes.enabled === 1)) await audit.alertar(env, `Kill switch: "${flag.key}" desligado no painel (${admin.role}).`);
    return json({ ok: true, flag });
  }

  /** Painel: POST flags/remover { key }. */
  async function painelRemover({ request, env, need }) {
    need('flags');
    const body = await readJson(request);
    const key = String(body.key || '').trim().toLowerCase();
    if (!FLAG_KEY.test(key)) throw new HttpError(400, 'Chave inválida.');
    await env.DB.prepare('DELETE FROM feature_flags WHERE key = ?').bind(key).run();
    return json({ ok: true });
  }

  return {
    ROUTES: new Map([['GET /v1/flags', publicas]]),
    ADMIN_ROUTES: new Map([['GET flags', painelListar], ['POST flags', painelSalvar], ['POST flags/remover', painelRemover]]),
    listarTodas
  };
}
