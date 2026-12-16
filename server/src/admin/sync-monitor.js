/*
 * Painel Admin 2.0 · Monitor do Sync 2.0 e da Biblioteca Global (0.11.17, item 50). O servidor só vê envelopes
 * cifrados, então "latência E2EE" aqui é a de PROPAGAÇÃO: quanto tempo um PC aprovado está atrás do último registro
 * da conta (cursor parado). Checksums: registros com BLAKE3 fora do formato (64 hex) ou tamanho diferente do envelope gravado. Ranking:
 * os métodos de teste mais decisivos da Biblioteca Global. Tudo agregado: nenhum uid, etiqueta ou PC sai daqui.
 */
import { DAY } from '../http.js';
import { clampInt } from '../validate.js';

const H = 3600 * 1000;
/** Faixas de atraso de propagação (PC aprovado com cursor atrás do último registro). */
export const FAIXAS = [['ate1h', H], ['ate24h', 24 * H], ['ate7d', 7 * DAY], ['mais', Infinity]];

/** Atrasos (ms) -> { ate1h, ate24h, ate7d, mais, p50, p90 } */
export function faixas(atrasos) {
  const out = Object.fromEntries(FAIXAS.map(([nome]) => [nome, 0]));
  for (const ms of atrasos) out[FAIXAS.find(([, limite]) => ms <= limite)[0]] += 1;
  const ordem = [...atrasos].sort((a, b) => a - b);
  const pct = (p) => (ordem.length ? ordem[Math.min(ordem.length - 1, Math.floor(p * ordem.length))] : null);
  return { ...out, p50: pct(0.5), p90: pct(0.9) };
}

export function createSyncMonitor({ now }) {
  async function syncData(env, { top = 10 } = {}) {
    const agora = now();
    const [deltas24, bytes24, contas7, dispositivos, pendentes, ruins, atrasos, cofre24, metodos, votos, ranking] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS n FROM sync_deltas WHERE at >= ?').bind(agora - DAY).first(),
      env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM sync_deltas WHERE at >= ?').bind(agora - DAY).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT uid) AS n FROM sync_deltas WHERE at >= ?').bind(agora - 7 * DAY).first(),
      env.DB.prepare('SELECT status, COUNT(*) AS n FROM sync_devices GROUP BY status').all(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM sync_devices WHERE status = 'pendente' AND created_at < ?").bind(agora - DAY).first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM sync_deltas WHERE length(b3) != 64 OR b3 GLOB '*[^0-9a-f]*' OR size != length(blob)").first(),
      // Atraso de cada PC aprovado: o registro mais novo da conta que ele ainda não baixou.
      env.DB.prepare(`SELECT MIN(d.at) AS desde FROM sync_devices v JOIN sync_cursors c ON c.uid = v.uid AND c.device_id = v.device_id
          JOIN sync_deltas d ON d.uid = v.uid AND d.seq > c.cursor AND d.device_id != v.device_id
        WHERE v.status = 'aprovado' GROUP BY v.uid, v.device_id LIMIT 5000`).all(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM vault_blobs WHERE at >= ?').bind(agora - DAY).first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM test_methods WHERE revoked = 0').first(),
      env.DB.prepare('SELECT COUNT(*) AS n FROM test_method_votes WHERE at >= ?').bind(agora - 7 * DAY).first(),
      env.DB.prepare(`SELECT m.hash, m.name, m.symptom, COUNT(DISTINCT v.voter) AS pcs, COALESCE(SUM(v.decisive), 0) AS decisivos, COALESCE(SUM(v.runs), 0) AS rodadas
        FROM test_methods m JOIN test_method_votes v ON v.hash = m.hash WHERE m.revoked = 0
        GROUP BY m.hash ORDER BY decisivos DESC, pcs DESC LIMIT ?`).bind(clampInt(top, 1, 50, 10)).all()
    ]);
    const atrasosMs = (atrasos.results || []).map((r) => Math.max(0, agora - (Number(r.desde) || agora)));
    return {
      deltas24h: deltas24?.n || 0, bytes24h: bytes24?.n || 0, cofre24h: cofre24?.n || 0, contasAtivas7: contas7?.n || 0,
      dispositivos: Object.fromEntries((dispositivos.results || []).map((r) => [r.status, r.n])), pendentesHaMaisDe1Dia: pendentes?.n || 0,
      checksumsRuins: ruins?.n || 0, propagacao: { atrasados: atrasosMs.length, ...faixas(atrasosMs) },
      biblioteca: {
        metodos: metodos?.n || 0, votos7: votos?.n || 0,
        ranking: (ranking.results || []).map((r) => ({ hash: String(r.hash).slice(0, 16), nome: r.name, sintoma: r.symptom, pcs: r.pcs, decisivos: r.decisivos, taxaDecisiva: r.rodadas ? Math.round((r.decisivos / r.rodadas) * 1000) / 1000 : null }))
      }
    };
  }
  return { syncData };
}
