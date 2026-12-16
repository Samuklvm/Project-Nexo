/*
 * Rollout canário (0.11.17, item 52): uma versão nova vai para 5% dos PCs, depois 25%, depois 100%, com trava
 * automática se a taxa de PCs com erro na versão nova disparar.
 *  - Público: GET /v1/canary?v=<versão nova>&i=<código da instalação> -> { liberado, estagio }. O app pergunta antes de
 *    baixar a atualização. Versão sem canário = liberada (o caminho normal das releases continua igual).
 *  - Cron (diário, junto da limpeza): para cada canário 'rodando', compara a taxa de erro da versão nova com a base
 *    (a das outras versões nos mesmos 7 dias). Trava se nova >= max(2 × base, base + 5 p.p.) com pelo menos
 *    AMOSTRA_MIN PCs; senão, avança 5 -> 25 depois de 24 h e 25 -> 100 depois de 48 h.
 *  - Painel (permissão 'canario'): iniciar, avançar, travar, retomar e concluir; tudo na auditoria e nos webhooks.
 */
import { HttpError, json, readJson } from '../http.js';
import { RE, text } from '../validate.js';
import { bucketOf } from '../routes/flags.js';

const H = 3600 * 1000;
export const ESTAGIOS = [5, 25, 100];
const ESPERA = { 5: 24 * H, 25: 48 * H };
export const AMOSTRA_MIN = 20;
const INSTALL = /^[A-Za-z0-9_-]{8,64}$/;

/** Decide a trava/avanço (puro). taxa = PCs com erro / PCs ativos na versão. */
export function decidirCanario({ canario, nova, base, agora }) {
  if (canario.status !== 'rodando') return { acao: 'nada' };
  const taxa = nova.ativos ? nova.comErro / nova.ativos : 0;
  const limite = Math.max(2 * base, base + 0.05);
  if (nova.ativos >= AMOSTRA_MIN && taxa >= limite) return { acao: 'travar', motivo: `pico de erro: ${(taxa * 100).toFixed(1)}% dos PCs na ${canario.version} contra ${(base * 100).toFixed(1)}% de base`, taxa };
  const espera = ESPERA[canario.stage];
  if (espera && agora - canario.stage_at >= espera && nova.ativos >= Math.min(AMOSTRA_MIN, 5)) {
    return { acao: 'avancar', para: ESTAGIOS[ESTAGIOS.indexOf(canario.stage) + 1], taxa };
  }
  return { acao: 'nada', taxa };
}

export function createCanary({ now, limit, ipKey, audit }) {
  const pegar = (env, version) => env.DB.prepare('SELECT version, stage, status, baseline, started_at, stage_at, locked_reason, updated_by, updated_at FROM canary_releases WHERE version = ?').bind(version).first();

  /** Taxa de PCs com erro: na versão, e nas outras versões (base), nos últimos 7 dias. */
  async function taxas(env, version) {
    const desde = now() - 7 * 24 * H;
    const dia = new Date(desde).toISOString().slice(0, 10);
    const [ativosNova, erroNova, ativosBase, erroBase] = await Promise.all([
      env.DB.prepare('SELECT COUNT(DISTINCT install_id) AS n FROM telemetry WHERE version = ? AND day >= ?').bind(version, dia).first(),
      env.DB.prepare("SELECT COUNT(DISTINCT r.install_id) AS n FROM error_reports r JOIN error_groups g ON g.signature = r.signature WHERE r.version = ? AND r.last_at >= ? AND g.level = 'erro'").bind(version, desde).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT install_id) AS n FROM telemetry WHERE version != ? AND day >= ?').bind(version, dia).first(),
      env.DB.prepare("SELECT COUNT(DISTINCT r.install_id) AS n FROM error_reports r JOIN error_groups g ON g.signature = r.signature WHERE r.version != ? AND r.last_at >= ? AND g.level = 'erro'").bind(version, desde).first()
    ]);
    const nova = { ativos: Math.max(ativosNova?.n || 0, erroNova?.n || 0), comErro: erroNova?.n || 0 };
    const baseAtivos = Math.max(ativosBase?.n || 0, erroBase?.n || 0);
    return { nova, base: baseAtivos ? (erroBase?.n || 0) / baseAtivos : 0 };
  }

  /** GET /v1/canary (público). */
  async function publico(request, env, url) {
    await limit(env, `canario:${await ipKey(request, env)}`, 300);
    const version = url.searchParams.get('v') || '';
    if (!RE.version.test(version)) throw new HttpError(400, 'Versão inválida.');
    const canario = await pegar(env, version);
    if (!canario || canario.status === 'concluido' || canario.stage >= 100) return json({ liberado: canario?.status !== 'travado', estagio: canario ? canario.stage : 100 });
    const install = INSTALL.test(url.searchParams.get('i') || '') ? url.searchParams.get('i') : null;
    const dentro = install ? (await bucketOf(`canario:${version}`, install)) < canario.stage : false;
    // Travado: só quem já estava no grupo continua (eles já têm a versão); ninguém novo entra.
    return json({ liberado: canario.status === 'rodando' && dentro, estagio: canario.stage, travado: canario.status === 'travado' });
  }

  async function mudar(env, version, campos, quem, acao, motivo = null) {
    await env.DB.batch([
      env.DB.prepare('UPDATE canary_releases SET stage = ?, status = ?, stage_at = ?, locked_reason = ?, updated_by = ?, updated_at = ? WHERE version = ?')
        .bind(campos.stage, campos.status, campos.stage_at, campos.locked_reason ?? null, quem.email, now(), version),
      audit.statement(env, { actor: quem.email, role: quem.role, action: `canario/${acao}`, target: version, detail: { stage: campos.stage, status: campos.status, ...(motivo ? { motivo } : {}) } })
    ]);
    const estagio = campos.status === 'rodando' ? ` (${campos.stage}%)` : '';
    const porque = motivo ? `: ${motivo}` : '';
    await audit.alertar(env, `Canário ${version}: ${acao}${estagio}${porque}.`);
  }

  /** Cron: trava ou avança cada canário rodando. */
  async function verificar(env) {
    const { results = [] } = await env.DB.prepare("SELECT version, stage, status, baseline, started_at, stage_at FROM canary_releases WHERE status = 'rodando'").all();
    const feitos = [];
    for (const canario of results) {
      const { nova, base } = await taxas(env, canario.version);
      const d = decidirCanario({ canario, nova, base: Number.isFinite(canario.baseline) ? Math.max(base, canario.baseline) : base, agora: now() });
      const sistema = { email: 'sistema', role: 'cron' };
      if (d.acao === 'travar') await mudar(env, canario.version, { stage: canario.stage, status: 'travado', stage_at: canario.stage_at, locked_reason: d.motivo }, sistema, 'travou', d.motivo);
      if (d.acao === 'avancar') await mudar(env, canario.version, { stage: d.para, status: d.para >= 100 ? 'concluido' : 'rodando', stage_at: now() }, sistema, `avancou-${d.para}`);
      feitos.push({ version: canario.version, ...d });
    }
    return feitos;
  }

  const listar = async (env) => (await env.DB.prepare('SELECT version, stage, status, baseline, started_at, stage_at, locked_reason, updated_by, updated_at FROM canary_releases ORDER BY started_at DESC LIMIT 20').all()).results || [];

  /** Painel: GET canario (com as taxas ao vivo de quem está rodando ou travado). */
  async function painelListar({ env }) {
    const lista = await listar(env);
    for (const c of lista) if (c.status !== 'concluido') Object.assign(c, { agora: await taxas(env, c.version) });
    return json({ canarios: lista, estagios: ESTAGIOS, amostraMin: AMOSTRA_MIN });
  }

  /** Painel: POST canario { version } inicia em 5%; POST canario/acao { version, acao: avancar|travar|retomar|concluir }. */
  async function painelIniciar({ request, env, admin, need }) {
    need('canario');
    const body = await readJson(request);
    const version = String(body.version || '');
    if (!RE.version.test(version)) throw new HttpError(400, 'Versão inválida (ex.: 0.11.17).');
    if (await pegar(env, version)) throw new HttpError(409, 'Essa versão já tem canário.');
    const { base } = await taxas(env, version);
    const at = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO canary_releases (version, stage, status, baseline, started_at, stage_at, updated_by, updated_at) VALUES (?, 5, 'rodando', ?, ?, ?, ?, ?)").bind(version, base, at, at, admin.email, at),
      audit.statement(env, { actor: admin.email, role: admin.role, action: 'canario/iniciou', target: version, detail: { stage: 5, baseline: Math.round(base * 1000) / 1000 } })
    ]);
    await audit.alertar(env, `Canário ${version}: iniciado em 5% no painel (${admin.role}).`);
    return json({ ok: true, version, stage: 5, baseline: base });
  }

  async function painelAcao({ request, env, admin, need }) {
    need('canario');
    const body = await readJson(request);
    const canario = await pegar(env, String(body.version || ''));
    if (!canario) throw new HttpError(404, 'Canário não encontrado.');
    const motivo = text(body.reason, 200) || null;
    const proximo = ESTAGIOS[ESTAGIOS.indexOf(canario.stage) + 1];
    const PLANOS = {
      avancar: () => (canario.status === 'rodando' && proximo ? { stage: proximo, status: proximo >= 100 ? 'concluido' : 'rodando', stage_at: now() } : null),
      travar: () => (canario.status === 'rodando' ? { stage: canario.stage, status: 'travado', stage_at: canario.stage_at, locked_reason: motivo || 'travado no painel' } : null),
      retomar: () => (canario.status === 'travado' ? { stage: canario.stage, status: 'rodando', stage_at: now() } : null),
      concluir: () => (canario.status === 'concluido' ? null : { stage: 100, status: 'concluido', stage_at: now() })
    };
    const plano = PLANOS[body.acao]?.();
    if (!plano) throw new HttpError(409, 'Essa ação não vale para o estado atual do canário.');
    await mudar(env, canario.version, plano, admin, body.acao, motivo);
    return json({ ok: true, ...plano });
  }

  return {
    ROUTES: new Map([['GET /v1/canary', publico]]),
    ADMIN_ROUTES: new Map([['GET canario', painelListar], ['POST canario', painelIniciar], ['POST canario/acao', painelAcao]]),
    verificar, decidirCanario, listar, taxas
  };
}
