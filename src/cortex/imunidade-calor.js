/*
 * Imunidade · o calor ao longo dos meses (dividido de imunidade.js na 0.11.21). Puro: sem DOM, sem disco, sem relógio.
 *
 * calorDia(linhas): quanto o PC esquentou num dia para uma carga de referência, e quanto a temperatura subiu do uso leve
 * ao pesado. deriva(dias): a tendência. O PC não tem termômetro no quarto, mas não precisa: um quarto mais quente
 * empurra a temperatura inteira para cima e a subida continua igual; poeira e pasta seca fazem a subida crescer. Com um
 * ano de história, o Nexo compara também com a mesma época do ano passado.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./imunidade-pecas.js'));
  else root.NexoImunidadeCalor = factory(root.NexoImunidadePecas);
}(typeof self !== 'undefined' ? self : this, (Pecas) => {
  const { t, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const O = 'imunidade.orgao';
  const { pior } = Pecas;

  const DIA = 86400000;
  const ANO = 365;
  const r1 = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);
  const decimal = (v) => (finite(v) ? fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '--');
  const mediana = (xs) => { const s = xs.toSorted((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  /** Inclinação (°C por ponto de carga/energia) e intercepto de um dia, por mínimos quadrados; null com poucos pontos. */
  function inclinacao(pts) {
    const xs = pts.filter((p) => finite(p[0]) && finite(p[1]));
    if (xs.length < 20) return null;
    const n = xs.length;
    const mx = xs.reduce((s, p) => s + p[0], 0) / n; const my = xs.reduce((s, p) => s + p[1], 0) / n;
    let sxy = 0; let sxx = 0;
    for (const [x, y] of xs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
    if (sxx < 1e-6 * n) return null;
    const b = sxy / sxx;
    return { b, a: my - b * mx, n, x: mx, y: my };
  }
  /**
   * linhas: os minutos com carga de um dia (formato do "o que limitou" em src/store.js: { cpu, cpuTemp, gpuPowerPct,
   * gpuTemp }). Devolve a temperatura prevista numa carga de referência (cpu 80%, gpu 80% da energia): comparar dias
   * pelo MESMO ponto de carga é o que normaliza a deriva por potência. cpuSobe e gpuSobe: quantos graus a temperatura
   * ganha de 30% a 80%, que não dependem da temperatura do quarto.
   */
  function calorDia(linhas) {
    const xs = Array.isArray(linhas) ? linhas.filter(Boolean) : [];
    const cpu = inclinacao(xs.filter((l) => finite(l.cpu) && l.cpu >= 30).map((l) => [l.cpu, l.cpuTemp]));
    const gpu = inclinacao(xs.filter((l) => finite(l.gpuPowerPct) && l.gpuPowerPct >= 30).map((l) => [l.gpuPowerPct, l.gpuTemp]));
    const em = (f, x) => (f && f.b > 0 ? r1(f.a + f.b * x) : null);
    const sobe = (f) => (f && f.b > 0 ? r1(f.b * 50) : null);
    return { cpu80: em(cpu, 80), gpu80: em(gpu, 80), cpuSobe: sobe(cpu), gpuSobe: sobe(gpu), n: xs.length };
  }
  const LIMIAR = 4; // °C
  const TENDENCIA_DIAS = 120;
  const numero = (d) => Date.parse(`${d.dia}T12:00:00Z`) / DIA;
  /** A mesma época do ano passado (3 semanas para cada lado, 5 dias ou mais): quantos graus acima, ou null. */
  function anoPassado(lista, key) {
    const com = lista.filter((d) => finite(d[key]));
    if (!com.length) return null;
    const hoje = numero(com[com.length - 1]);
    const agora = com.filter((d) => hoje - numero(d) <= 21);
    const antes = com.filter((d) => Math.abs(numero(d) - (hoje - ANO)) <= 21);
    return agora.length < 5 || antes.length < 5 ? null : r1(mediana(agora.map((d) => d[key])) - mediana(antes.map((d) => d[key])));
  }
  /**
   * De quem é o calor a mais? Com a resistência térmica maior, a subida cresce na mesma proporção da carga (50 dos 80
   * pontos); um terço disso já é da peça. Sem a subida guardada (dias de antes da 0.11.21), a época do ano decide.
   */
  function doQuarto(total, sobe, ano) {
    if (ano !== null) return ano < LIMIAR / 2;
    return Boolean(sobe) && sobe.total < total * (50 / 80) / 3;
  }
  /** Theil–Sen (mediana das inclinações): robusto a um dia estranho. dias: [{ dia: 'AAAA-MM-DD', cpu80, gpu80, cpuSobe?, gpuSobe? }]. */
  function deriva(dias) {
    const lista = (Array.isArray(dias) ? dias : []).filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.dia)).sort((a, b) => a.dia.localeCompare(b.dia));
    const ultimo = lista.length ? numero(lista[lista.length - 1]) : 0;
    const recentes = lista.filter((d) => ultimo - numero(d) <= TENDENCIA_DIAS);
    const tendencia = (key) => {
      const pts = recentes.filter((d) => finite(d[key])).map((d) => [numero(d), d[key]]);
      if (pts.length < 10 || pts[pts.length - 1][0] - pts[0][0] < 21) return null;
      const s = [];
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (pts[j][0] > pts[i][0]) s.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
      s.sort((a, b) => a - b);
      const porDia = s[Math.floor(s.length / 2)];
      const span = pts[pts.length - 1][0] - pts[0][0];
      return { porSemana: r1(porDia * 7), total: r1(porDia * span), dias: Math.round(span) };
    };
    const cpu = tendencia('cpu80'); const gpu = tendencia('gpu80');
    const itens = [];
    for (const [peca, sobeu] of [['cpu', cpu], ['gpu', gpu]]) {
      const ano = anoPassado(lista, `${peca}80`);
      if (ano >= LIMIAR) itens.push({ nivel: 'atencao', peca, texto: t(`${O}.deriva.${peca}AnoPassado`, { total: decimal(ano) }) });
      else if (sobeu && sobeu.total >= LIMIAR) {
        const vars = { total: decimal(sobeu.total), dias: sobeu.dias, semana: decimal(sobeu.porSemana) };
        if (doQuarto(sobeu.total, tendencia(`${peca}Sobe`), ano)) itens.push({ nivel: 'info', peca, texto: t(`${O}.deriva.${peca}Quarto`, vars) });
        else itens.push({ nivel: 'atencao', peca, texto: t(`${O}.deriva.${peca}`, vars) });
      }
    }
    return { cpu, gpu, itens, estado: pior(itens), dias: recentes.length };
  }

  return { inclinacao, calorDia, deriva };
}));
