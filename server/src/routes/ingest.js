/*
 * POST /v1/ingest: a porta única do que os PCs mandam (erros, telemetria do dia, sinal de vida e "desligou a contagem").
 *
 *  - Corpo em CBOR, com Gzip quando passa de 1 KB, e o cabeçalho X-Payload-BLAKE3 com o hash do CBOR. Hash que falta ou
 *    não bate: 400, nada é lido.
 *  - O pedido confere e limpa tudo, faz UMA gravação em ingest_raw e responde 202. O cron da fila grava no lugar certo.
 *  - Um envelope tem uma identidade só: o código da instalação (erros e telemetria) OU o do sinal de vida. Os dois juntos
 *    são recusados, porque ligariam a contagem à telemetria.
 *  - Repetir o mesmo envelope (mesmo id) não conta duas vezes.
 *
 * As rotas antigas (/v1/errors, /v1/telemetry, /v1/pulse, /v1/optout) continuam para as versões até a 0.11.17.
 */
import { DAY, HttpError, json, readBytes } from '../http.js';
import { blake3Hex } from '../blake3.js';
import { decodeCbor } from '../cbor.js';
import { LIMITS, PLATFORMS, RE, dayOf } from '../validate.js';

/** Horário do cron da fila (o outro, da limpeza diária, está em wrangler.toml junto deste). */
export const FILA_CRON = '*/2 * * * *';
const HASH = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// 64 KB: o BLAKE3 e a limpeza dos textos cabem nos 10 ms de CPU do plano grátis; o app divide o que passar disso.
const MAX_BODY = 64 * 1024;
const MAX_ITEMS = 12;
/** Envelopes por dia de cada origem, e pedidos por dia de cada IP. */
const PER_INSTALL = 120;
const PER_PC = 10;
const PER_IP = 600;
/** Linhas por rodada do cron, novas tentativas e quanto tempo uma linha pega fica reservada. */
const LOTE = 10;
const TENTATIVAS = 5;
const RESERVA_MS = 10 * 60 * 1000;
const GUARDA_DIAS = 2;

const refuse = (code, message, status = 400) => Object.assign(new HttpError(status, message), { code });

export function createIngest({ ipKey, limit, now, relatos, contagem }) {
  /** Lê, confere o hash e abre o CBOR. */
  async function openEnvelope(request) {
    const hash = String(request.headers.get('x-payload-blake3') || '');
    if (!HASH.test(hash)) throw refuse('hash', 'Falta o X-Payload-BLAKE3.');
    const bytes = await readBytes(request, { max: MAX_BODY });
    if (blake3Hex(bytes) !== hash) throw refuse('hash', 'O corpo não confere com o X-Payload-BLAKE3.');
    let envelope;
    try { envelope = decodeCbor(bytes); } catch (error) { throw refuse('cbor', error?.code === 'cbor' ? error.message : 'CBOR inválido.'); }
    if (envelope?.v !== 1 || !UUID.test(String(envelope.id || ''))) throw refuse('envelope', 'Envelope inválido.');
    if (!Array.isArray(envelope.items) || !envelope.items.length || envelope.items.length > MAX_ITEMS) throw refuse('envelope', 'Envelope sem itens ou com itens demais.');
    return envelope;
  }

  /** Sinal de vida ou "desligou a contagem": vão sozinhos no envelope, sem o código da instalação. */
  async function readCount(request, env, envelope) {
    if (envelope.items.length !== 1 || envelope.installId !== undefined) throw refuse('identidade', 'A contagem vai num envelope só dela.');
    const [item] = envelope.items;
    const dia = dayOf(now());
    const recebido = Date.parse(`${dia}T00:00:00Z`);
    if (item.kind === 'optout') return { origem: 'desligou', max: Number.MAX_SAFE_INTEGER, recebido, corpo: { optout: { day: dia, origem: await contagem.checkedOptout(request, env, item) } } };
    const key = await contagem.pcCode(env, item);
    return { origem: `pc:${key}`, max: PER_PC, recebido, corpo: { pulse: { key, day: dia } } };
  }

  /** Erros e telemetria de uma instalação. Item fora do combinado é recusado sozinho, com o motivo; os outros seguem. */
  async function readInstall(request, env, envelope) {
    const installId = String(envelope.installId || '');
    if (!RE.installId.test(installId)) throw refuse('instalacao', 'Instalação inválida.');
    const at = now();
    const out = { origem: installId, max: PER_INSTALL, recebido: at, corpo: { reports: [], days: [] }, refused: [], email: null, verified: 1 };
    for (const [index, item] of envelope.items.entries()) {
      if (item?.kind === 'errors') {
        out.corpo.reports = [...out.corpo.reports, ...relatos.cleanReports(item.reports, at)].slice(0, LIMITS.reportsPerPost);
        // eslint-disable-next-line no-await-in-loop -- no máximo uma consulta de sessão por item de erros
        if (item.includeEmail === true) Object.assign(out, await relatos.reportEmail(request, env, item));
      } else if (item?.kind === 'telemetry') {
        try { out.corpo.days.push(relatos.cleanDay(item)); } catch (error) { if (!error?.code) throw error; out.refused.push({ index, code: error.code }); }
      } else out.refused.push({ index, code: 'tipo' });
    }
    return out;
  }

  /** Guarda o envelope com uma gravação só. O limite do dia e a repetição são decididos dentro do próprio INSERT. */
  async function store(env, envelope, entry) {
    const dia = dayOf(entry.recebido);
    const corpo = JSON.stringify({ version: RE.version.test(String(envelope.version || '')) ? envelope.version : '0.0.0', platform: PLATFORMS.has(envelope.platform) ? envelope.platform : 'win32', ...entry.corpo });
    const result = await env.DB.prepare(`INSERT INTO ingest_raw (origem, id, dia, recebido, corpo, email, email_ok)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM ingest_raw WHERE origem = ? AND dia = ?) < ?
      ON CONFLICT(origem, id) DO NOTHING`).bind(entry.origem, envelope.id, dia, entry.recebido, corpo, entry.email ?? null, entry.verified ?? 1, entry.origem, dia, entry.max).run();
    if (result?.meta?.changes) return false;
    const known = await env.DB.prepare('SELECT 1 AS n FROM ingest_raw WHERE origem = ? AND id = ?').bind(entry.origem, envelope.id).first();
    if (!known) throw refuse('limite', 'Muitos pedidos hoje. Tente amanhã.', 429);
    return true;
  }

  async function ingest(request, env) {
    // A16-p1: limite por IP antes de ler o corpo e de qualquer escrita (um código inventado por pedido não passa daqui).
    await limit(env, `ingip:${(await ipKey(request, env)).slice(3)}`, PER_IP);
    const envelope = await openEnvelope(request);
    const isCount = envelope.items.some((item) => item?.kind === 'pulse' || item?.kind === 'optout');
    const entry = await (isCount ? readCount : readInstall)(request, env, envelope);
    const refused = entry.refused || [];
    const accepted = envelope.items.length - refused.length;
    const repeated = accepted > 0 ? await store(env, envelope, entry) : false;
    return json({ ok: true, accepted, refused, ...(repeated ? { repeated } : {}) }, 202);
  }

  /** Os comandos que levam uma linha da fila para o lugar certo. */
  async function rowWrites(env, row) {
    const { version, platform, reports = [], days = [], pulse, optout } = JSON.parse(row.corpo);
    if (pulse) return contagem.pulseWrites(env, { ...pulse, version, platform });
    if (optout) return contagem.optoutWrites(env, optout);
    const who = { installId: row.origem, version, platform, at: row.recebido, email: row.email, verified: row.email_ok };
    return [...(reports.length ? await relatos.errorWrites(env, reports, who) : []), ...days.flatMap((day) => relatos.telemetryWrites(env, day, who))];
  }

  /**
   * Uma rodada da fila. Cada linha é gravada e marcada na MESMA transação, então nunca conta duas vezes nem some pela
   * metade. Uma linha que já falhou duas vezes vai sozinha na rodada, para não gastar a vez das outras.
   */
  async function drain(env) {
    const at = now();
    const ready = `gravado = 0 AND tentativas < ${TENTATIVAS} AND pego_em < ?`;
    const { results = [] } = await env.DB.prepare(`UPDATE ingest_raw SET pego_em = ?, tentativas = tentativas + 1
      WHERE (origem, id) IN (SELECT origem, id FROM ingest_raw WHERE ${ready} ORDER BY recebido
        LIMIT (SELECT CASE WHEN MAX(tentativas) >= 2 THEN 1 ELSE ${LOTE} END FROM ingest_raw WHERE ${ready}))
      RETURNING origem, id, recebido, corpo, email, email_ok`).bind(at, at - RESERVA_MS, at - RESERVA_MS).all();
    for (const row of results.sort((a, b) => a.recebido - b.recebido)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- em ordem de chegada, uma transação por linha
        const writes = await rowWrites(env, row);
        // eslint-disable-next-line no-await-in-loop -- idem
        await env.DB.batch([...writes, env.DB.prepare("UPDATE ingest_raw SET gravado = 1, corpo = '', email = NULL WHERE origem = ? AND id = ?").bind(row.origem, row.id)]);
      } catch (error) { console.error('nexo-fila', error?.name || 'Error'); }
    }
    return results.length;
  }

  const limpeza = (env, at) => [env.DB.prepare('DELETE FROM ingest_raw WHERE dia < ?').bind(dayOf(at - GUARDA_DIAS * DAY))];

  return { ingest, drain, limpeza };
}
