/*
 * Cortex · Coordenador Científico (0.11.17, item 28) — a parte pura.
 *
 * Com o PC parado, a IA grátis lê os dados brutos das investigações abertas desta máquina (sintoma, crenças, o que cada
 * teste mediu, as provas e as medições candidatas com o ganho em bits que o planejador calcula), e devolve:
 *  - hipóteses específicas da máquina (texto curto, viram pensamento na linha do tempo da investigação);
 *  - a medição de maior valor (só entre as candidatas: a IA nunca inventa teste; o planejador ainda filtra permissão,
 *    ritmo e relação causal, e a escolha da IA só ganha um empurrão de PREFER_BONUS no placar dele);
 *  - as investigações improdutivas a encerrar (só entre as que já pararam de andar, ver `improdutivas`).
 * Sem IA, o encerramento determinístico (limites HARD_*) continua: o Cortex nunca fica com caso parado para sempre.
 *
 * Puro: sem disco, sem relógio (o agora vem de fora).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCoordenador = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;
  const MAX_POR_DIA = 4;
  const INTERVALO = 3 * HOUR;
  const FOCO_VALE = 12 * HOUR; // a escolha da IA vale por meio dia; depois o planejador volta a decidir sozinho
  const PREFER_BONUS = 1.25;
  // A IA pode encerrar a investigação aberta há 3 dias sem andar há 2; sem IA, encerra sozinho só depois de 14 / 7.
  const SOFT_IDADE = 3 * DAY;
  const SOFT_PARADA = 2 * DAY;
  const HARD_IDADE = 14 * DAY;
  const HARD_PARADA = 7 * DAY;
  const MAX_INVS = 6;
  const MAX_CANDIDATAS = 5;
  const MAX_HIPOTESES = 6;
  const TEXTO_MIN = 10;
  const TEXTO_MAX = 240;

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  /** Texto de fora (da IA): uma linha, sem controle, cortado. */
  function limpa(texto, max = TEXTO_MAX) {
    if (typeof texto !== 'string') return '';
    // eslint-disable-next-line no-control-regex
    return texto.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  /** O instante do último sinal de trabalho: experimento, prova ou crença nova (pensamento de pausa não conta). */
  function ultimaAtividade(d) {
    const ats = [d.at, ...(d.experimentos || []).map((e) => e.at), ...(d.provas || []).map((p) => p.at), ...(d.crencas || []).map((c) => c.at)];
    return Math.max(...ats.map(num).filter((v) => v != null), 0);
  }

  /**
   * Quais investigações pararam de andar. Só a 'aberta' conta: 'esperando' (o sintoma ainda pode repetir) e
   * 'aguardando' (a pessoa ainda vai responder) são esperas de propósito, não improdutividade.
   * -> { soft: Set<inv> (a IA pode encerrar), hard: Set<inv> (encerra mesmo sem IA) }
   */
  function improdutivas(detalhes, agora) {
    const soft = new Set();
    const hard = new Set();
    for (const d of detalhes || []) {
      if (!d || d.status !== 'aberta' || num(d.inv) == null || num(d.at) == null) continue;
      const idade = agora - d.at;
      const parada = agora - ultimaAtividade(d);
      if (idade >= SOFT_IDADE && parada >= SOFT_PARADA) soft.add(d.inv);
      if (idade >= HARD_IDADE && parada >= HARD_PARADA) hard.add(d.inv);
    }
    return { soft, hard };
  }

  /** O portão barato do ciclo: IA, PC parado (profundo), nada testando, sem jogo, na cota do dia. */
  function podeRodar(b) {
    if (!b || !b.iaConectada) return { pode: false, motivo: 'sem-ia' };
    if (!b.profundo) return { pode: false, motivo: 'ritmo' };
    if (b.testando) return { pode: false, motivo: 'testando' };
    if (b.jogo) return { pode: false, motivo: 'jogo' };
    if ((Number(b.feitosHoje) || 0) >= MAX_POR_DIA) return { pode: false, motivo: 'cota' };
    const ultimo = Number(b.ultimoEm) || 0;
    if (ultimo <= b.agora && b.agora - ultimo < INTERVALO) return { pode: false, motivo: 'intervalo' };
    return { pode: true };
  }

  /** O resumo bruto de uma investigação para a IA (pequeno: o pedido inteiro fica abaixo de ~6 mil caracteres). */
  function resumo(d, { rotulo = (k) => k, candidatas = [], agora } = {}) {
    const beliefs = d.crenca && typeof d.crenca === 'object' ? d.crenca : {};
    const crencas = Object.entries(beliefs).filter(([, p]) => num(p) != null).sort((a, b) => b[1] - a[1]).slice(0, 4)
      .map(([key, p]) => ({ hipotese: rotulo(key), chave: key, p: Math.round(p * 100) / 100 }));
    const feitos = (d.experimentos || []).filter((e) => e.status === 'feito').slice(-5).map((e) => ({
      acao: e.action ? `${e.action.type}:${e.action.target}` : null,
      viu: (e.outcome && e.outcome.observed) || null,
      peso: e.outcome && num(e.outcome.weight) != null ? Math.round(e.outcome.weight * 100) / 100 : null
    }));
    const provas = (d.provas || []).slice(-3).map((p) => ({ tipo: p.kind || null, viu: (p.outcome && p.outcome.observed) || null, alvo: (p.outcome && p.outcome.target) || null }));
    const an = d.anomaly && typeof d.anomaly === 'object' ? { tipo: d.anomaly.kind || null, culpado: (d.anomaly.data && d.anomaly.data.culprit) || null } : null;
    return {
      inv: d.inv, sintoma: rotulo(d.symptom), anomalia: an, idadeDias: Math.round(((agora - d.at) / DAY) * 10) / 10, status: d.status,
      crencas, feitos, provas, medicoes: candidatas.slice(0, MAX_CANDIDATAS)
    };
  }

  /** O pedido para a IA (texto interno; deps.pensar acrescenta o idioma da pessoa). */
  function pedido(resumos, podeEncerrar) {
    const dados = JSON.stringify({ investigacoes: resumos.slice(0, MAX_INVS), podeEncerrar: [...podeEncerrar] }).slice(0, 6000);
    return [
      { role: 'system', content: 'Você é o coordenador científico do Cortex, que investiga lentidões de UM computador específico. '
        + 'Leia os dados brutos e responda SÓ um JSON: {"hipoteses":[{"inv":N,"texto":"..."}],"medir":{"inv":N,"acao":"medir:bench:x","porque":"..."},"encerrar":[{"inv":N,"porque":"..."}]}. '
        + 'Hipóteses: no máximo 2 por investigação, específicas desta máquina (cite o que os números mostram), até 200 caracteres. '
        + '"medir": uma única medição, escolhida SÓ entre as "medicoes" da investigação (ganho = bits esperados); use null se nenhuma valer. '
        + '"encerrar": só investigações listadas em "podeEncerrar" que não vão mais render; lista vazia se todas ainda valem. Nada de texto fora do JSON.' },
      { role: 'user', content: dados }
    ];
  }

  function primeiroJson(texto) {
    if (typeof texto !== 'string') return null;
    const ini = texto.indexOf('{');
    const fim = texto.lastIndexOf('}');
    if (ini < 0 || fim <= ini) return null;
    try { const v = JSON.parse(texto.slice(ini, fim + 1)); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (_) { return null; }
  }

  /**
   * Lê e valida a resposta: tudo que não bate com os dados (investigação que não está aberta, medição fora das
   * candidatas, encerramento fora do permitido) cai fora. -> { hipoteses, medir, encerrar } | null
   */
  function ler(texto, { resumos = [], podeEncerrar = new Set() } = {}) {
    const v = primeiroJson(texto);
    if (!v) return null;
    const porInv = new Map(resumos.map((r) => [r.inv, r]));
    const hipoteses = [];
    const porCaso = new Map();
    for (const h of Array.isArray(v.hipoteses) ? v.hipoteses : []) {
      const inv = Number(h && h.inv);
      const texto = limpa(h && h.texto);
      if (!porInv.has(inv) || texto.length < TEXTO_MIN || (porCaso.get(inv) || 0) >= 2 || hipoteses.length >= MAX_HIPOTESES) continue;
      porCaso.set(inv, (porCaso.get(inv) || 0) + 1);
      hipoteses.push({ inv, texto });
    }
    let medir = null;
    if (v.medir && typeof v.medir === 'object') {
      const inv = Number(v.medir.inv);
      const acao = typeof v.medir.acao === 'string' ? v.medir.acao : '';
      const r = porInv.get(inv);
      if (r && (r.medicoes || []).some((m) => m.acao === acao)) medir = { inv, acao, porque: limpa(v.medir.porque, 200) };
    }
    const encerrar = [];
    for (const e of Array.isArray(v.encerrar) ? v.encerrar : []) {
      const inv = Number(e && e.inv);
      if (podeEncerrar.has(inv) && !encerrar.some((x) => x.inv === inv)) encerrar.push({ inv, porque: limpa(e && e.porque, 200) });
    }
    return { hipoteses, medir, encerrar };
  }

  return { DAY, FOCO_VALE, HARD_IDADE, HARD_PARADA, INTERVALO, MAX_POR_DIA, PREFER_BONUS, SOFT_IDADE, SOFT_PARADA, improdutivas, ler, limpa, pedido, podeRodar, resumo, ultimaAtividade };
});
