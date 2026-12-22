/*
 * Rotas que recebem dados dos PCs: relatórios de erro agrupados, telemetria diária anônima
 * e a leitura dos erros por chave de acesso das ferramentas (sem e-mails).
 *
 * Cada rota tem duas metades: conferir e limpar o que chegou, e os comandos que gravam. O POST /v1/ingest usa as mesmas
 * metades em horas diferentes: confere na chegada e grava pela fila (src/routes/ingest.js).
 */
import { DAY, EMAIL, HttpError, json, readJson } from '../http.js';
import { sha256Hex } from '../crypto.js';
import { LEVELS, LIMITS, PLATFORMS, RE, SOURCES, STATUSES, clampInt, cleanTelemetry, compareVersions, dayOf, isCalendarDay, redact, text } from '../validate.js';

/** Relatos de erro e telemetria. */
export function createRelatos(deps) {
  const { ipKey, limit, now, session } = deps;

  /* ---------- Erros ---------- */
  /**
   * Tira o e-mail dos relatórios que ESTE PC mandou (quem desmarcou "incluir meu e-mail"). Vale também para o e-mail
   * não confirmado, de quem nunca ligou a sincronização: o código da instalação só existe nos dados do app daquele PC.
   */
  async function forgetErrorEmail(request, env) {
    const body = await readJson(request);
    const installId = String(body.installId || '');
    if (!RE.installId.test(installId)) throw new HttpError(400, 'Instalação inválida.');
    await limit(env, `errmail:${installId}`, 20);
    const [result] = await env.DB.batch([
      env.DB.prepare('UPDATE error_reports SET email = NULL, email_verified = 1 WHERE install_id = ? AND email IS NOT NULL').bind(installId),
      // O que ainda espera na fila do /v1/ingest também perde o e-mail.
      env.DB.prepare('UPDATE ingest_raw SET email = NULL WHERE origem = ? AND email IS NOT NULL').bind(installId)
    ]);
    return json({ ok: true, cleared: result?.meta?.changes ?? 0 });
  }

  /**
   * E-mail dos relatórios: o da sessão (confirmado pelo Google no login) vale mais. Sem sessão, aceita o que o app
   * informou da conta Google entrada nele, guardado como "não confirmado" (email_verified = 0). Só com includeEmail.
   */
  async function reportEmail(request, env, body) {
    if (body.includeEmail !== true) return { email: null, verified: 1 };
    const fromSession = (await session(request, env, { required: false }).catch(() => null))?.email || null;
    if (fromSession) return { email: fromSession, verified: 1 };
    const contact = typeof body.contactEmail === 'string' ? body.contactEmail.trim().toLowerCase().slice(0, 254) : '';
    return EMAIL.test(contact) ? { email: contact, verified: 0 } : { email: null, verified: 1 };
  }

  /** Só os relatórios que valem, com o texto limpo de novo e as datas conferidas. */
  function cleanReports(list, at) {
    return (Array.isArray(list) ? list.slice(0, LIMITS.reportsPerPost) : []).filter((report) => report && RE.signature.test(String(report.signature || ''))).map((report) => {
      const lastAt = Math.min(at, clampInt(report.lastAt, at - 400 * DAY, at, at));
      return {
        signature: String(report.signature),
        source: SOURCES.has(report.source) ? report.source : 'principal',
        level: LEVELS.has(report.level) ? report.level : 'erro',
        message: redact(text(report.message, LIMITS.message)) || 'Erro sem mensagem',
        stack: redact(text(report.stack, LIMITS.stack)),
        context: redact(text(report.context, LIMITS.context)),
        count: clampInt(report.count, 1, 100000, 1),
        firstAt: Math.min(lastAt, clampInt(report.firstAt, at - 400 * DAY, at, lastAt)),
        lastAt
      };
    });
  }

  /** Os comandos de um relatório já limpo: o grupo do erro, a contagem deste PC e o histórico por versão. */
  function reportStatements(env, report, { installId, email, verified, version, platform }) {
    const { source, level, message, stack, context, count, firstAt, lastAt } = report;
    return [
      env.DB.prepare(`INSERT INTO error_groups (signature, source, level, message, stack, context, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(signature) DO UPDATE SET message = excluded.message, context = excluded.context, stack = CASE WHEN excluded.stack != '' THEN excluded.stack ELSE error_groups.stack END,
        first_at = MIN(error_groups.first_at, excluded.first_at), last_at = MAX(error_groups.last_at, excluded.last_at),
        level = CASE WHEN excluded.level = 'erro' THEN 'erro' ELSE error_groups.level END`).bind(report.signature, source, level, message, stack, context, firstAt, lastAt),
      env.DB.prepare(`INSERT INTO error_reports (signature, install_id, email, email_verified, version, platform, count, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(signature, install_id) DO UPDATE SET
          email = CASE WHEN excluded.email IS NULL THEN error_reports.email WHEN error_reports.email IS NOT NULL AND error_reports.email_verified = 1 AND excluded.email_verified = 0 THEN error_reports.email ELSE excluded.email END,
          email_verified = CASE WHEN excluded.email IS NULL THEN error_reports.email_verified WHEN error_reports.email IS NOT NULL AND error_reports.email_verified = 1 AND excluded.email_verified = 0 THEN 1 ELSE excluded.email_verified END,
          version = excluded.version, platform = excluded.platform,
          count = error_reports.count + excluded.count, first_at = MIN(error_reports.first_at, excluded.first_at), last_at = MAX(error_reports.last_at, excluded.last_at)`).bind(report.signature, installId, email, verified, version, platform, count, firstAt, lastAt),
      // Histórico por versão (o error_reports só guarda a última): é o que a saúde por versão e a regressão usam.
      env.DB.prepare(`INSERT INTO error_seen (signature, install_id, version, count, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(signature, install_id, version) DO UPDATE SET count = error_seen.count + excluded.count,
          first_at = MIN(error_seen.first_at, excluded.first_at), last_at = MAX(error_seen.last_at, excluded.last_at)`).bind(report.signature, installId, version, count, firstAt, lastAt)
    ];
  }

  /** Corrigido, mas voltou numa versão igual ou mais nova que a da correção: reabre (comparar versões no SQL é ruim). */
  async function reopenStatement(env, signatures, version) {
    const fixed = (await env.DB.prepare(`SELECT signature, fixed_in FROM error_groups WHERE status = 'corrigido' AND signature IN (${signatures.map(() => '?').join(',')})`).bind(...signatures).all()).results || [];
    const reopen = fixed.filter((row) => row.fixed_in && compareVersions(version, row.fixed_in) >= 0).map((row) => row.signature);
    return reopen.length ? env.DB.prepare(`UPDATE error_groups SET status = 'reaberto' WHERE signature IN (${reopen.map(() => '?').join(',')})`).bind(...reopen) : null;
  }

  /** Recebe os relatórios de erro de um PC (em grupos), com limite por PC e por IP. */
  async function postErrors(request, env) {
    const body = await readJson(request);
    const installId = String(body.installId || '');
    if (!RE.installId.test(installId)) throw new HttpError(400, 'Instalação inválida.');
    await limit(env, `err:${installId}`, 60); // o app tenta a cada 30 min (48 por dia): com os avisos, quase todo envio leva algo
    await limit(env, `errip:${(await ipKey(request, env)).slice(3)}`, 300);
    const version = RE.version.test(String(body.version || '')) ? body.version : '0.0.0';
    const platform = PLATFORMS.has(body.platform) ? body.platform : 'win32';
    const { email, verified } = await reportEmail(request, env, body);
    const at = now();
    const reports = cleanReports(body.reports, at);
    if (!reports.length) return json({ ok: true, accepted: 0 });
    await env.DB.batch(await errorWrites(env, reports, { installId, email, verified, version, platform, at }));
    return json({ ok: true, accepted: reports.length });
  }

  /** Tudo que uma leva de relatórios limpos grava: cada erro, a reabertura dos corrigidos que voltaram e a instalação. */
  async function errorWrites(env, reports, who) {
    const reopen = await reopenStatement(env, [...new Set(reports.map((report) => report.signature))], who.version);
    return [...reports.flatMap((report) => reportStatements(env, report, who)), ...(reopen ? [reopen] : []), seenInstall(env, who, 'erros')];
  }

  /** Primeira e última vez que uma instalação apareceu (base de "usuários novos" no painel). */
  function seenInstall(env, { installId, version, platform, at }, via) {
    return env.DB.prepare(`INSERT INTO installs (install_id, first_seen, last_seen, first_version, last_version, platform, via) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(install_id) DO UPDATE SET last_seen = MAX(installs.last_seen, excluded.last_seen), last_version = excluded.last_version, platform = excluded.platform`).bind(installId, at, at, version, version, platform, via);
  }

  /* ---------- Telemetria ---------- */
  async function postTelemetry(request, env) {
    const body = await readJson(request);
    const installId = String(body.installId || '');
    if (!RE.installId.test(installId)) throw new HttpError(400, 'Instalação inválida.');
    // Um resumo por dia fechado (o app guarda os dias de quando estava sem internet) e o de hoje, parcial, a cada 3 h.
    await limit(env, `tel:${installId}`, 30);
    // A16-p1: limite por IP antes de qualquer escrita no D1 (um installId inventado por pedido não passa daqui).
    await limit(env, `telip:${(await ipKey(request, env)).slice(3)}`, 300);
    const entry = cleanDay(body);
    const version = RE.version.test(String(body.version || '')) ? body.version : '0.0.0';
    const platform = PLATFORMS.has(body.platform) ? body.platform : 'win32';
    await env.DB.batch(telemetryWrites(env, entry, { installId, version, platform, at: now() }));
    return json({ ok: true, partial: entry.partial === 1 });
  }

  /** Um resumo do dia conferido: { data, day, partial }. Fora do combinado, erro 400 com o código do motivo. */
  function cleanDay(body) {
    const refuse = (code, message) => Object.assign(new HttpError(400, message), { code });
    const data = cleanTelemetry(body.data);
    if (!data) throw refuse('telemetria-invalida', 'Telemetria inválida.');
    const today = dayOf(now());
    if (body.day !== undefined && !isCalendarDay(body.day)) throw refuse('dia-invalido', 'Dia inválido.');
    const day = body.day || today;
    // Dia no futuro (relógio do PC adiantado): recusa em vez de gravar como hoje — senão sobrescreveria o resumo de hoje.
    if (day > today) throw refuse('dia-futuro', 'Dia no futuro: confira o relógio do PC.');
    if (day < dayOf(now() - 7 * DAY)) throw refuse('dia-antigo', 'Dia antigo demais.');
    const partial = body.partial === true ? 1 : 0;
    if (partial && day !== today) throw refuse('parcial-fora-de-hoje', 'Resumo parcial só vale para hoje.');
    return { data, day, partial };
  }

  /** O completo sempre substitui o parcial; um parcial nunca substitui um completo já recebido. */
  function telemetryWrites(env, { data, day, partial }, who) {
    return [
      env.DB.prepare(`INSERT INTO telemetry (install_id, day, version, platform, data, received_at, partial) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(install_id, day) DO UPDATE SET version = excluded.version, platform = excluded.platform, data = excluded.data, received_at = excluded.received_at, partial = excluded.partial
        WHERE excluded.received_at >= telemetry.received_at AND (excluded.partial = 0 OR telemetry.partial = 1)`).bind(who.installId, day, who.version, who.platform, JSON.stringify(data), who.at, partial),
      seenInstall(env, who, 'telemetria')
    ];
  }

  /* ---------- Ferramentas (chave de acesso, só leitura dos erros, sem e-mails) ---------- */
  async function toolErrors(request, env, url) {
    const header = request.headers.get('authorization') || '';
    const secret = header.startsWith('Bearer nexo_') ? header.slice(7).trim() : '';
    if (!/^nexo_[A-Za-z0-9_-]{30,60}$/.test(secret)) throw new HttpError(401, 'Chave de acesso inválida.');
    const row = await env.DB.prepare('SELECT id, scope, revoked FROM tool_keys WHERE key_hash = ?').bind(await sha256Hex(secret)).first();
    if (!row || row.revoked || row.scope !== 'erros:ler') throw new HttpError(401, 'Chave de acesso inválida ou revogada.');
    await limit(env, `tool:${row.id}`, 200);
    await env.DB.prepare('UPDATE tool_keys SET last_used = ? WHERE id = ?').bind(now(), row.id).run();
    const status = STATUSES.has(url.searchParams.get('status')) ? url.searchParams.get('status') : null;
    const { results = [] } = await env.DB.prepare(`SELECT g.signature, g.source, g.level, g.message, g.stack, g.context, g.first_at, g.last_at, g.status, g.fixed_in, g.note,
        COUNT(r.install_id) AS installs, COALESCE(SUM(r.count), 0) AS occurrences, GROUP_CONCAT(DISTINCT r.version) AS versions, GROUP_CONCAT(DISTINCT r.platform) AS platforms
      FROM error_groups g LEFT JOIN error_reports r ON r.signature = g.signature
      WHERE (? IS NULL AND g.status IN ('aberto', 'reaberto')) OR g.status = ?
      GROUP BY g.signature ORDER BY g.last_at DESC LIMIT 200`).bind(status, status).all();
    return json({ groups: results, generatedAt: now() });
  }
  return { forgetErrorEmail, postErrors, postTelemetry, toolErrors, reportEmail, cleanReports, errorWrites, cleanDay, telemetryWrites };
}
