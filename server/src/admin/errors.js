/*
 * Painel Admin 2.0 · Triagem de Erros (0.11.17, item 49): cada erro agrupado por assinatura × versão × status, com PCs
 * e ocorrências por versão, e a REGRESSÃO marcada: erro corrigido na versão X que voltou a aparecer numa versão
 * igual ou mais nova que X (o recebimento já o põe como "reaberto" e guarda a versão da correção). Sem e-mail (quem precisa dele usa o detalhe do erro, que confere a permissão).
 */
import { RE, STATUSES, clampInt, compareVersions } from '../validate.js';

/** Linhas cruas (assinatura, versão) -> grupos com as versões em ordem (mais nova primeiro) e a regressão. */
export function triar(linhas) {
  const grupos = new Map();
  for (const l of linhas || []) {
    let g = grupos.get(l.signature);
    if (!g) {
      g = { assinatura: l.signature, mensagem: l.message, nivel: l.level, origem: l.source, status: l.status, corrigidoEm: l.fixed_in || null, ultimaVez: 0, pcs: 0, ocorrencias: 0, versoes: [], regressao: null };
      grupos.set(l.signature, g);
    }
    if (l.version) g.versoes.push({ versao: l.version, pcs: Number(l.installs) || 0, ocorrencias: Number(l.occurrences) || 0, ultimaVez: Number(l.last_at) || 0 });
    g.pcs += Number(l.installs) || 0;
    g.ocorrencias += Number(l.occurrences) || 0;
    g.ultimaVez = Math.max(g.ultimaVez, Number(l.last_at) || 0);
  }
  const out = [];
  for (const g of grupos.values()) {
    g.versoes.sort((a, b) => compareVersions(b.versao, a.versao));
    if ((g.status === 'corrigido' || g.status === 'reaberto') && g.corrigidoEm && RE.version.test(g.corrigidoEm)) {
      const voltou = g.versoes.find((v) => compareVersions(v.versao, g.corrigidoEm) >= 0);
      if (voltou) g.regressao = { versao: voltou.versao, pcs: voltou.pcs };
    }
    out.push(g);
  }
  // Regressão primeiro, depois reaberto/aberto, depois os mais vistos.
  const peso = (g) => {
    if (g.regressao) return 0;
    if (g.status === 'reaberto') return 1;
    if (g.status === 'aberto') return 2;
    return 3;
  };
  return out.sort((a, b) => peso(a) - peso(b) || b.pcs - a.pcs || b.ultimaVez - a.ultimaVez);
}

export function createErrorTriage() {
  async function triagemData(env, { status = null, avisos = false, limite = 200 } = {}) {
    const st = STATUSES.has(status) ? status : null;
    const { results = [] } = await env.DB.prepare(`SELECT g.signature, g.message, g.level, g.source, g.status, g.fixed_in, r.version,
        COUNT(r.install_id) AS installs, COALESCE(SUM(r.count), 0) AS occurrences, MAX(r.last_at) AS last_at
      FROM error_groups g LEFT JOIN error_reports r ON r.signature = g.signature
      WHERE (? IS NULL OR g.status = ?) AND (? = 1 OR g.level = 'erro')
      GROUP BY g.signature, r.version ORDER BY g.last_at DESC LIMIT 3000`).bind(st, st, avisos ? 1 : 0).all();
    const grupos = triar(results).slice(0, clampInt(limite, 1, 300, 200));
    return { grupos, regressoes: grupos.filter((g) => g.regressao).length };
  }
  return { triagemData };
}
