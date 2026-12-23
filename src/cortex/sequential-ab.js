/*
 * A/B que pode parar na hora certa (0.11.18, A13): CUPED + mSPRT, com evidência que vale a qualquer momento.
 *
 * O teste comum só pode ser olhado uma vez, no fim. Olhar a cada medição e parar quando "deu certo" multiplica os falsos
 * positivos. Aqui a evidência é um e-valor: se o ajuste não faz nada, a chance de ele ALGUM DIA passar de 20 é de no
 * máximo 5% (1/20), não importa quantas vezes se olhe. Então dá para conferir a cada amostra e parar assim que passar.
 *
 *  - Cada amostra é um par: { d: medida com o ajuste − medida sem, x: a mesma diferença na covariável }.
 *  - CUPED: x é algo medido ANTES de cada lado e que o ajuste não influencia (ex.: a carga de outros programas). O que x
 *    explica sai da conta, e sobra menos ruído. Uma covariável que o ajuste altera esconde o efeito dele: não use.
 *  - mSPRT com variância desconhecida: o texto do plano usa σ conhecido, que com poucas amostras passa dos 5%. Aqui σ e o
 *    peso de x são integrados com a priori invariante, e o efeito com N(0, g·σ²). Fica uma forma fechada, só com somas.
 *  - Os 5% supõem pares independentes. Meça A e B lado a lado e alterne a ordem: o aquecimento do PC pesa igual nos dois.
 *  - Pausar e retomar: outra janela ociosa é outra sessão (outro ruído). Os e-valores das sessões se multiplicam; dentro
 *    da sessão, só valem as somas dela. O estado é um JSON pequeno.
 *
 *   criar({ alfa, g, maxAmostras, minEfeito }) → estado · somar(estado, { d, x }) · novaSessao(estado) · ler(estado)
 *   cabe(estado) → a sessão atual já vale como prova? · sanear(cru) → o estado lido do disco, conferido, ou null
 *   ler → { veredito: 'melhor'|'pior'|'igual'|'inconclusivo'|'medindo', e, n, efeito, ic: [de, ate] }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoSequentialAb = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const PADRAO = { alfa: 0.05, g: 0.25, maxAmostras: 200, minEfeito: 0 };
  const LOG_MAX = 700; // Math.exp acima disso vira Infinity

  const sessaoNova = () => ({ n: 0, d: 0, dd: 0, x: 0, xx: 0, xd: 0 });

  function criar(opcoes = {}) {
    const o = { ...PADRAO, ...opcoes };
    if (!(o.alfa > 0 && o.alfa < 1) || !(o.g > 0) || !(o.maxAmostras >= 2) || !(o.minEfeito >= 0)) throw new RangeError('Opções do A/B inválidas.');
    return { v: 1, alfa: o.alfa, g: o.g, maxAmostras: o.maxAmostras, minEfeito: o.minEfeito, fechadas: [], s: sessaoNova() };
  }

  /** Um par medido. Leitura que falhou não conta (nem vira zero). */
  function somar(estado, { d, x = 0 } = {}) {
    if (!finite(d) || !finite(x)) return false;
    const s = estado.s;
    s.n += 1; s.d += d; s.dd += d * d; s.x += x; s.xx += x * x; s.xd += x * d;
    return true;
  }

  /**
   * As contas de uma sessão. Regressão de d em (1, x) sem intercepto de sobra: z é a coluna de uns depois de tirar x.
   * zz = quanto dela sobrou; efeito = a média já corrigida por x; resto = a soma dos quadrados que ninguém explica.
   */
  function contas(s) {
    const comX = s.xx > 1e-12 * Math.max(1, s.n);
    const livres = s.n - (comX ? 1 : 0); // graus de liberdade antes do efeito
    if (livres < 2) return null;
    const theta = comX ? s.xd / s.xx : 0;
    const zz = s.n - (comX ? (s.x * s.x) / s.xx : 0);
    const zd = s.d - theta * s.x;
    const semEfeito = Math.max(0, s.dd - theta * s.xd); // resto quando o efeito é zero
    if (zz <= 1e-9 * s.n) return null; // x igual em todos os pares: não dá para separar do efeito
    const efeito = zd / zz;
    const resto = Math.max(0, semEfeito - efeito * zd);
    return { livres, theta, zz, efeito, resto, semEfeito };
  }

  /** ln do e-valor de uma sessão contra "o efeito é zero". */
  function logE(c, g) {
    if (!c || !(c.semEfeito > 0)) return 0; // tudo zero: nenhuma evidência
    const encolhe = (g * c.zz) / (1 + g * c.zz);
    const parte = 1 - encolhe * (1 - c.resto / c.semEfeito);
    return -0.5 * Math.log1p(g * c.zz) - 0.5 * c.livres * Math.log(parte);
  }

  /** Meia largura da faixa em que o efeito está, válida a qualquer momento. Infinity = ainda não dá para dizer. */
  function meiaFaixa(c, g, alfa) {
    if (!c) return Infinity;
    const encolhe = (g * c.zz) / (1 + g * c.zz);
    const r = (1 - ((alfa * alfa) / (1 + g * c.zz)) ** (1 / c.livres)) / encolhe;
    return r >= 1 ? Infinity : Math.sqrt((c.resto * r) / (1 - r) / c.zz);
  }

  /** Fecha a sessão atual (o PC saiu do repouso): a evidência fica, o ruído da próxima é outro. */
  function novaSessao(estado) {
    const c = contas(estado.s);
    // Sessão curta demais para a conta não entra, nem a favor nem contra.
    if (c) estado.fechadas.push({ n: estado.s.n, log: logE(c, estado.g), efeito: c.efeito, zz: c.zz, meia: meiaFaixa(c, estado.g, estado.alfa) });
    estado.s = sessaoNova();
    return estado;
  }

  function ler(estado) {
    const agora = contas(estado.s);
    const partes = estado.fechadas.slice();
    if (agora) partes.push({ n: estado.s.n, log: logE(agora, estado.g), efeito: agora.efeito, zz: agora.zz, meia: meiaFaixa(agora, estado.g, estado.alfa) });
    const n = estado.fechadas.reduce((t, p) => t + p.n, 0) + estado.s.n;
    if (!partes.length) return { veredito: n >= estado.maxAmostras ? 'inconclusivo' : 'medindo', e: 1, n, efeito: null, ic: null };
    const log = partes.reduce((t, p) => t + p.log, 0);
    const peso = partes.reduce((t, p) => t + p.zz, 0);
    const efeito = partes.reduce((t, p) => t + p.efeito * p.zz, 0) / peso;
    // A faixa do efeito é de uma sessão só (cada uma tem o seu ruído): com várias, "igual" não é dito.
    const [unica, outra] = partes;
    const ic = !outra && Number.isFinite(unica.meia) ? [unica.efeito - unica.meia, unica.efeito + unica.meia] : null;
    let veredito = 'medindo';
    if (log >= Math.log(1 / estado.alfa)) {
      // Sessões com evidência própria e sinais opostos: algo mudou no PC entre elas, não é efeito do ajuste.
      const sinais = new Set(partes.filter((p) => p.log > 0).map((p) => Math.sign(p.efeito)));
      veredito = sinais.size > 1 ? 'inconclusivo' : efeito > 0 ? 'melhor' : 'pior';
    } else if (estado.minEfeito > 0 && ic && ic[0] > -estado.minEfeito && ic[1] < estado.minEfeito) veredito = 'igual';
    else if (n >= estado.maxAmostras) veredito = 'inconclusivo';
    return { veredito, e: Math.exp(Math.min(LOG_MAX, log)), n, efeito, ic };
  }

  /** A sessão atual já tem pares bastantes para virar prova sozinha? */
  const cabe = (estado) => contas(estado.s) !== null;

  const CAMPOS = ['n', 'd', 'dd', 'x', 'xx', 'xd'];
  const inteiro = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  /** Um estado que veio do disco: devolve uma cópia só com o que a conta usa, ou null se algo não fecha. */
  function sanear(cru) {
    if (cru?.v !== 1 || !Array.isArray(cru.fechadas) || cru.fechadas.length > 200 || !inteiro(cru.s?.n, 1e6) || !CAMPOS.every((k) => finite(cru.s[k]))) return null;
    if (!cru.fechadas.every((f) => inteiro(f?.n, 1e6) && finite(f.log) && finite(f.efeito) && f.zz > 0 && finite(f.zz))) return null;
    try {
      const limpo = criar({ alfa: cru.alfa, g: cru.g, maxAmostras: cru.maxAmostras, minEfeito: cru.minEfeito });
      // JSON não guarda Infinity: "ainda não dá para dizer" volta como null.
      limpo.fechadas = cru.fechadas.map((f) => ({ n: f.n, log: f.log, efeito: f.efeito, zz: f.zz, meia: finite(f.meia) ? f.meia : Infinity }));
      for (const k of CAMPOS) limpo.s[k] = cru.s[k];
      return limpo;
    } catch { return null; }
  }

  return { PADRAO, cabe, criar, ler, novaSessao, sanear, somar };
});
