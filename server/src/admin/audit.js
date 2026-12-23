/*
 * Painel Admin 2.0 · RBAC, auditoria e alertas (0.11.17, item 54).
 *  - Papéis: owner/maintainer/viewer do plano = dono/colaborador/leitura do painel (src/http.js, CAN). Flags e canário
 *    ficam com dono e colaborador; ler a auditoria, só o dono.
 *  - Toda mudança feita pelo painel (POST) entra no audit_log com quem, papel, ação, alvo e só os campos da lista
 *    DETALHE (nunca segredo: chave criada, cookie, token). O cron da trava canária registra como 'sistema'.
 *  - Alertas: Discord (DISCORD_WEBHOOK_URL) e Slack (SLACK_WEBHOOK_URL), segredos do Worker. Só https nos hosts
 *    oficiais de webhook; sem segredo configurado, nada sai. Falha do webhook nunca derruba o pedido.
 *    Com QSTASH_TOKEN, a entrega passa pelo QStash, que tenta de novo se o webhook estiver fora do ar (src/qstash.js).
 */
import { createQstash } from '../qstash.js';
import { clampInt, text } from '../validate.js';

const DETALHE = ['status', 'fixedIn', 'role', 'email', 'id', 'label', 'key', 'enabled', 'rollout', 'minVersion', 'maxVersion', 'platforms', 'version', 'acao', 'note', 'reason'];
const WEBHOOK = {
  discord: /^https:\/\/(?:discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d{5,25}\/[\w-]{20,100}$/,
  slack: /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]{5,20}\/[A-Z0-9]{5,20}\/[A-Za-z0-9]{10,40}$/
};
const AUDIT_DAYS = 365;

/** Só os campos conhecidos do corpo, cortados (texto 200, número inteiro, booleano). */
export function detalheDe(body) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  for (const campo of DETALHE) {
    const valor = body[campo];
    if (typeof valor === 'string') out[campo] = text(valor, 200);
    else if (typeof valor === 'number' && Number.isFinite(valor)) out[campo] = Math.round(valor);
    else if (typeof valor === 'boolean') out[campo] = valor;
  }
  return Object.keys(out).length ? out : null;
}

export function createAudit({ now, fetchImpl = (...args) => fetch(...args) }) {
  const qstash = createQstash({ fetchImpl });
  /** Registra uma ação (comando pronto para entrar num batch, ou executado na hora com `run`). */
  function statement(env, { actor, role, action, target = null, detail = null }) {
    return env.DB.prepare('INSERT INTO audit_log (at, actor, role, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(now(), text(String(actor || 'desconhecido'), 254), text(String(role || '-'), 20), text(String(action), 80), target ? text(String(target), 120) : null, detail ? JSON.stringify(detail).slice(0, 2000) : null);
  }
  const registrar = (env, entrada) => statement(env, entrada).run();

  /** Últimas ações (mais novas primeiro). */
  async function listar(env, limite = 100) {
    const { results = [] } = await env.DB.prepare('SELECT id, at, actor, role, action, target, detail FROM audit_log ORDER BY id DESC LIMIT ?').bind(clampInt(limite, 1, 500, 100)).all();
    return results.map((row) => { let detail = null; try { detail = JSON.parse(row.detail); } catch { detail = null; } return { ...row, detail }; });
  }

  /** Manda um alerta curto para os webhooks configurados. Devolve quantos aceitaram (ou ficaram com o QStash). */
  async function alertar(env, mensagem) {
    const texto = text(String(mensagem || ''), 1800);
    if (!texto) return 0;
    const alvos = [];
    if (WEBHOOK.discord.test(String(env.DISCORD_WEBHOOK_URL || ''))) alvos.push([env.DISCORD_WEBHOOK_URL, { content: texto, allowed_mentions: { parse: [] } }]);
    if (WEBHOOK.slack.test(String(env.SLACK_WEBHOOK_URL || ''))) alvos.push([env.SLACK_WEBHOOK_URL, { text: texto }]);
    let ok = 0;
    for (const [url, corpo] of alvos) {
      if (await qstash.entregar(env, url, corpo)) { ok += 1; continue; }
      try {
        const resposta = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(5000) });
        if (resposta.ok) ok += 1;
      } catch { /* o alerta é melhor-esforço: o registro de auditoria já guardou o fato */ }
    }
    return ok;
  }

  const limpeza = (env) => [env.DB.prepare('DELETE FROM audit_log WHERE at < ?').bind(now() - AUDIT_DAYS * 24 * 3600 * 1000)];

  return { statement, registrar, listar, alertar, limpeza };
}
