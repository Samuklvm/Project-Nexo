/*
 * Plano 2, CDN estático (0.11.18, item 57): o que todo PC lê igual sai daqui UMA vez e vira arquivo numa CDN.
 *
 *  GET /v1/cdn/flags.json        as regras das flags do painel (sem nota nem quem mudou); cada PC decide as dele
 *  GET /v1/cdn/biblioteca.json   os métodos de teste com o placar por classe de hardware, e os revogados
 *
 * Quem lê é o fluxo .github/workflows/cdn.yml, a cada 30 min. O app baixa os arquivos da CDN com ETag, então ler as
 * listas não gasta pedido do Worker nem leitura do D1. O texto é estável (ordem fixa, sem horário): sem mudança, o
 * arquivo sai idêntico, a ETag não muda e a resposta é 304.
 */
import { DAY, json } from '../http.js';

const MAX_METODOS = 500;
const REVOGADOS_DIAS = 90;

export function createCdn({ ipKey, limit, now }) {
  /** O limite por IP segura quem chamar isto em vez da CDN. */
  const segurar = async (request, env) => limit(env, `cdn:${(await ipKey(request, env)).slice(3)}`, 200);

  async function flags(request, env) {
    await segurar(request, env);
    const { results = [] } = await env.DB.prepare('SELECT key, enabled, rollout, min_version, max_version, platforms FROM feature_flags ORDER BY key').all();
    return json({ v: 1, flags: results.map((row) => ({ key: row.key, enabled: row.enabled === 1, rollout: row.rollout, min: row.min_version, max: row.max_version, platforms: row.platforms })) });
  }

  async function biblioteca(request, env) {
    await segurar(request, env);
    const { results: metodos = [] } = await env.DB.prepare('SELECT hash, protocol FROM test_methods WHERE revoked = 0 ORDER BY created_at DESC, hash LIMIT ?').bind(MAX_METODOS).all();
    const { results: votos = [] } = await env.DB.prepare(`SELECT hash, hw, SUM(runs) AS runs, SUM(decisive) AS decisive, COUNT(*) AS pcs FROM test_method_votes
      WHERE hash IN (SELECT hash FROM test_methods WHERE revoked = 0 ORDER BY created_at DESC, hash LIMIT ?) GROUP BY hash, hw ORDER BY hash, hw`).bind(MAX_METODOS).all();
    const placar = new Map();
    for (const { hash, hw, runs, decisive, pcs } of votos) placar.set(hash, { ...placar.get(hash), [hw]: [Number(runs), Number(decisive), Number(pcs)] });
    const { results: revogados = [] } = await env.DB.prepare('SELECT hash FROM test_methods WHERE revoked = 1 AND revoked_at >= ? ORDER BY hash LIMIT 200').bind(now() - REVOGADOS_DIAS * DAY).all();
    return json({
      v: 1,
      itens: metodos.filter((m) => Object.values(placar.get(m.hash) || {}).some(([, decisive]) => decisive > 0)).map((m) => ({ hash: m.hash, protocolo: JSON.parse(m.protocol), hw: placar.get(m.hash) })).sort((a, b) => (a.hash < b.hash ? -1 : 1)),
      revogados: revogados.map((row) => row.hash)
    });
  }

  return { ROUTES: new Map([['GET /v1/cdn/flags.json', flags], ['GET /v1/cdn/biblioteca.json', biblioteca]]) };
}
