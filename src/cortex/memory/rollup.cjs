/*
 * Memória do Cortex · resumo por hora dos minutos (v0.11.18, item 18).
 *
 * Os minutos são eternos e nunca saem; anos deles deixariam o gráfico de longo prazo lento. A tabela minutos_hora
 * guarda, por hora completa, quantos valores e a soma de cada medida (os mesmos campos que minuteBuckets devolve).
 * Juntar horas resumidas com os minutos crus das pontas dá exatamente o mesmo resultado de antes, só que lendo
 * 60 vezes menos linhas: uma busca de 3 anos fica abaixo de 15 ms.
 *
 * O resumo não é memória eterna: pode ser refeito a qualquer hora a partir dos minutos. Um minuto que chega atrasado
 * (importação do histórico antigo, relógio que voltou) marca a hora dele como "suja" por um gatilho, e a próxima
 * manutenção refaz só essa hora.
 *
 *   rollup({ ate, maxHoras }) → { horas, falta }  resume as horas completas até `ate` (no máximo maxHoras por vez)
 *   bucketsResumidos(from, to, ms) → os baldes de minuteBuckets usando o resumo, ou null se não der para usar
 */
'use strict';

const H = 3600000;
const FOLGA_MS = 10 * 60000; // a hora só é resumida 10 min depois de acabar (a fila de minutos já foi gravada)
const REFAZ_HORAS = 2; // as últimas horas resumidas são refeitas a cada rodada (minuto que entrou no limite)

const SCHEMA = `
CREATE TABLE IF NOT EXISTS minutos_hora (h INTEGER PRIMARY KEY, ncpu INTEGER, scpu REAL, nmem INTEGER, smem REAL, ntemp INTEGER, stemp REAL, nct INTEGER, sct REAL);
CREATE TABLE IF NOT EXISTS minutos_hora_sujas (h INTEGER PRIMARY KEY);
CREATE TRIGGER IF NOT EXISTS rollup_minuto_atrasado AFTER INSERT ON minutos
WHEN NEW.t < COALESCE((SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'rollup_ate'), 0) * ${H}
BEGIN INSERT OR IGNORE INTO minutos_hora_sujas (h) VALUES (NEW.t / ${H}); END;
`;

const CAMPOS = 'COUNT(cpu), SUM(cpu), COUNT(mem), SUM(mem), COUNT(temp), SUM(temp), COUNT(cpuTemp), SUM(cpuTemp)';

module.exports = function instalar(ctx) {
  ctx.db.exec(SCHEMA);
  const q = {
    resumir: ctx.db.prepare(`INSERT OR REPLACE INTO minutos_hora SELECT t / ${H} AS h, ${CAMPOS} FROM minutos WHERE t >= ? AND t < ? GROUP BY h`),
    apagarFaixa: ctx.db.prepare('DELETE FROM minutos_hora WHERE h >= ? AND h < ?'),
    primeiro: ctx.db.prepare('SELECT MIN(t) AS t FROM minutos'),
    sujas: ctx.db.prepare('SELECT h FROM minutos_hora_sujas ORDER BY h LIMIT ?'),
    limparSuja: ctx.db.prepare('DELETE FROM minutos_hora_sujas WHERE h = ?'),
    temSuja: ctx.db.prepare('SELECT 1 AS x FROM minutos_hora_sujas WHERE h >= ? AND h < ? LIMIT 1'),
    getAte: ctx.db.prepare("SELECT value FROM meta WHERE key = 'rollup_ate'"),
    setAte: ctx.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('rollup_ate', ?)"),
    horas: ctx.db.prepare('SELECT CAST(h * ? / ? AS INTEGER) AS b, SUM(ncpu) AS ncpu, SUM(scpu) AS scpu, SUM(nmem) AS nmem, SUM(smem) AS smem, SUM(ntemp) AS ntemp, SUM(stemp) AS stemp, SUM(nct) AS nct, SUM(sct) AS sct FROM minutos_hora WHERE h >= ? AND h < ? GROUP BY b ORDER BY b')
  };

  function ate() {
    const v = Number((q.getAte.get() || {}).value);
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  /** Refaz as horas sujas e resume as completas que faltam (no máximo maxHoras por chamada, para não travar). */
  function rollup({ ate: limite = ctx.now(), maxHoras = 24 * 90 } = {}) {
    ctx.flush();
    let feitas = 0;
    const fim = Math.floor((limite - FOLGA_MS) / H); // primeira hora que ainda não acabou (exclusivo)
    ctx.transacao(() => {
      for (const { h } of q.sujas.all(Math.max(1, maxHoras))) {
        q.apagarFaixa.run(h, h + 1);
        q.resumir.run(h * H, (h + 1) * H);
        q.limparSuja.run(h);
        feitas += 1;
      }
    });
    const atual = ate();
    const primeiro = q.primeiro.get().t;
    if (primeiro === null || primeiro === undefined) return { horas: feitas, falta: 0 };
    const inicio = atual === null ? Math.floor(primeiro / H) : Math.max(Math.floor(primeiro / H), atual - REFAZ_HORAS);
    const corte = Math.min(fim, inicio + Math.max(1, maxHoras - feitas));
    if (corte > inicio) {
      ctx.transacao(() => {
        q.apagarFaixa.run(inicio, corte);
        q.resumir.run(inicio * H, corte * H);
        q.setAte.run(String(Math.max(corte, atual || 0)));
      });
      feitas += corte - inicio;
    }
    return { horas: feitas, falta: Math.max(0, fim - Math.max(corte, atual || 0)) };
  }

  /** Esquece o resumo inteiro (a próxima manutenção refaz tudo a partir dos minutos). */
  function rollupInvalidar() {
    ctx.db.exec("DELETE FROM minutos_hora; DELETE FROM minutos_hora_sujas; DELETE FROM meta WHERE key = 'rollup_ate';");
  }

  const soma = (a, b) => (a === null || a === undefined ? b : a + (b ?? 0));

  /**
   * minuteBuckets com o resumo: só quando o balde é múltiplo de 1 hora e as horas do meio já estão resumidas e
   * limpas. As pontas (antes da primeira hora cheia e depois da última resumida) vêm dos minutos crus.
   */
  function bucketsResumidos(from, to, ms, cru) {
    const fimResumo = ate();
    if (fimResumo === null || ms % H !== 0) return null;
    const hIni = Math.ceil(from / H);
    const hFim = Math.min(Math.floor((to + 1) / H), fimResumo);
    if (hFim - hIni < 24) return null; // pouco a ganhar: lê os minutos direto
    if (q.temSuja.get(hIni, hFim)) return null;
    const baldes = new Map();
    const juntar = (r) => {
      const b = Number(r.b);
      const atual = baldes.get(b) || { b, ncpu: 0, scpu: null, nmem: 0, smem: null, ntemp: 0, stemp: null, nct: 0, sct: null };
      for (const k of ['ncpu', 'nmem', 'ntemp', 'nct']) atual[k] += Number(r[k]) || 0;
      for (const k of ['scpu', 'smem', 'stemp', 'sct']) atual[k] = r[k] === null || r[k] === undefined ? atual[k] : soma(atual[k], r[k]);
      baldes.set(b, atual);
    };
    if (from < hIni * H) cru(from, hIni * H - 1).forEach(juntar);
    q.horas.all(H, ms, hIni, hFim).forEach(juntar);
    if (hFim * H <= to) cru(hFim * H, to).forEach(juntar);
    return [...baldes.values()].sort((a, b) => a.b - b.b);
  }

  Object.assign(ctx, { rollup, rollupInvalidar, rollupAte: ate, bucketsResumidos });
};
