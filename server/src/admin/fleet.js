/*
 * Painel Admin 2.0 · Saúde da Frota (0.11.17, item 48): DAU/WAU/MAU exatos por PC (sinais de vida da contagem),
 * crash-free rate (PCs sem erro nos últimos 7 dias, no total e por versão) e a distribuição de hardware (da telemetria
 * anônima de quem ligou). Tudo agregado: nenhum PC, conta ou e-mail sai daqui.
 */
import { DAY } from '../http.js';
import { compareVersions, dayOf } from '../validate.js';
import { aggregateTelemetry } from '../telemetria.js';

const HARDWARE = ['platforms', 'cpus', 'gpus', 'ram', 'cores', 'refresh'];

/** crash-free = 1 - PCs com erro / PCs ativos (o maior dos dois conta como ativo: quem manda erro estava vivo). */
export function crashFree(ativos, comErro) {
  const base = Math.max(Number(ativos) || 0, Number(comErro) || 0);
  if (!base) return null;
  return Math.round((1 - (Number(comErro) || 0) / base) * 10000) / 10000;
}

export function createFleet({ now }) {
  async function fleetData(env) {
    const hoje = dayOf(now());
    const desde = (dias) => dayOf(now() - (dias - 1) * DAY);
    const desde7ms = now() - 7 * DAY;
    const [dau, wau, mau, ativosVersao, erroVersao, linhas] = await Promise.all([
      env.DB.prepare('SELECT COUNT(DISTINCT pc) AS n FROM pulses WHERE day = ?').bind(hoje).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT pc) AS n FROM pulses WHERE day >= ?').bind(desde(7)).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT pc) AS n FROM pulses WHERE day >= ?').bind(desde(30)).first(),
      env.DB.prepare('SELECT version, COUNT(DISTINCT install_id) AS n FROM telemetry WHERE day >= ? GROUP BY version').bind(desde(7)).all(),
      env.DB.prepare("SELECT r.version, COUNT(DISTINCT r.install_id) AS n FROM error_reports r JOIN error_groups g ON g.signature = r.signature WHERE r.last_at >= ? AND g.level = 'erro' GROUP BY r.version").bind(desde7ms).all(),
      env.DB.prepare('SELECT install_id, day, version, platform, data FROM telemetry WHERE day >= ?').bind(desde(30)).all()
    ]);
    const versoes = new Map();
    for (const row of ativosVersao.results || []) versoes.set(row.version, { versao: row.version, ativos: row.n, comErro: 0 });
    for (const row of erroVersao.results || []) {
      const atual = versoes.get(row.version) || { versao: row.version, ativos: 0, comErro: 0 };
      atual.comErro = row.n;
      versoes.set(row.version, atual);
    }
    const porVersao = [...versoes.values()].map((v) => ({ ...v, crashFree: crashFree(v.ativos, v.comErro) })).sort((a, b) => compareVersions(b.versao, a.versao));
    const total = porVersao.reduce((soma, v) => ({ ativos: soma.ativos + Math.max(v.ativos, v.comErro), comErro: soma.comErro + v.comErro }), { ativos: 0, comErro: 0 });
    const agregado = aggregateTelemetry(linhas.results || []);
    const hardware = Object.fromEntries(HARDWARE.map((nome) => [nome, (agregado[nome] || []).slice(0, 12)]));
    const mauN = mau?.n || 0;
    return {
      dau: dau?.n || 0, wau: wau?.n || 0, mau: mauN, stickiness: mauN ? Math.round(((dau?.n || 0) / mauN) * 1000) / 1000 : null,
      crashFree7: crashFree(total.ativos, total.comErro), porVersao, hardware, telemetria30: agregado.installs ?? null
    };
  }
  return { fleetData };
}
