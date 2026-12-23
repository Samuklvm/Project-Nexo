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
  const { t: txt } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const Esquema = typeof module === 'object' && module.exports ? require('../ia/esquema-json.cjs') : null;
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
  // O formato da resposta. Os campos dos itens são opcionais de propósito: quem confere (e conta o que cortou) é o ler().
  const CASO = { inv: { type: 'integer' }, porque: { type: 'string' } };
  const RESPOSTA = { title: 'coordenador', type: 'object', properties: {
    hipoteses: { type: 'array', items: { type: 'object', properties: { inv: { type: 'integer' }, texto: { type: 'string' } } } },
    medir: { type: 'object', properties: { ...CASO, acao: { type: 'string' } } },
    encerrar: { type: 'array', items: { type: 'object', properties: CASO } }
  } };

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
      nome: e.action ? rotulo(String(e.action.target).replace(/^[a-z]+:(?=bench:)/, '')) : null,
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
        + 'Leia os dados brutos, pense em poucas frases e depois escreva o que decidiu, em texto comum, em três partes: hipóteses, medir e encerrar. '
        + 'Em cada item diga o número da investigação ("inv"). '
        + 'Hipóteses: no máximo 2 por investigação, específicas desta máquina, até 200 caracteres. A frase aparece para a pessoa '
        + 'na linha do tempo: escreva uma frase simples, como quem explica a um amigo, usando os nomes de "hipotese", "sintoma" e '
        + '"nome" (nunca "chave", "acao" nem códigos como bench:x ou lembrar:x), sem probabilidade (p=), sem palavras internas '
        + '(sobe, desce, presente, ausente) e sem nomes de variável. '
        + 'Medir: uma única medição, escolhida SÓ entre as "medicoes" da investigação (ganho = bits esperados), com a "acao" copiada igual e o porquê; ou nenhuma. '
        + 'Encerrar: só investigações listadas em "podeEncerrar" que não vão mais render, com o porquê; ou nenhuma.' },
      { role: 'user', content: dados }
    ];
  }

  // As palavras internas das previsões (cortex.previsao.*), quando a IA as cita entre aspas ("bench:memory 'desce'").
  const CODIGO = /\b(?:(?:medir|lembrar|esperar|ajuste):)?(bench:[a-z_]+|(?<=:)[a-z_]+)/g;
  const TECNICO = /\b[a-z]+_[a-z_]+\b|\b[a-z]+:[a-z_]+\b|[{}[\]=<>]/;
  /**
   * A hipótese da IA vai para a linha do tempo da pessoa (0.11.18): tira probabilidade ("(p=0.23)"), troca códigos
   * conhecidos pelo nome amigável e palavras internas entre aspas pelas do idioma. O que ainda tiver cara de código
   * (nome_de_variável, chave:valor) é descartado: melhor uma hipótese a menos que texto técnico cru na tela.
   */
  function humaniza(texto, rotulo) {
    if (!texto) return '';
    const nome = (id) => { try { const r = typeof rotulo === 'function' ? rotulo(id) : null; return typeof r === 'string' && r && r !== id ? r : null; } catch (_) { return null; } };
    let t = texto.replace(/\s*\(\s*p\s*[=≈]\s*[0-9.,]+\s*\)/gi, '').replace(/[,;]?\s*\bp\s*[=≈]\s*[0-9.,]+/gi, '');
    t = t.replace(CODIGO, (m, id, at, all) => {
      const n = nome(id) || nome(id.replace(/^bench:/, ''));
      if (!n) return m;
      return at > 0 && !/[.!?]\s*$/.test(all.slice(0, at)) ? n.charAt(0).toLowerCase() + n.slice(1) : n; // no meio da frase, minúscula
    });
    t = t.replace(/['"‘“]\s*(sobe|desce|igual|presente|ausente)\s*['"’”]/gi, (_m, w) => txt(`cortex.previsao.${w.toLowerCase()}`));
    t = t.replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    return TECNICO.test(t) ? '' : t;
  }

  /**
   * Lê e valida a resposta: tudo que não bate com os dados (investigação que não está aberta, medição fora das
   * candidatas, encerramento fora do permitido) cai fora e entra em `cortadas`. -> { hipoteses, medir, encerrar, cortadas: { total, textos } } | null
   */
  function ler(texto, { resumos = [], podeEncerrar = new Set(), rotulo = null } = {}) {
    const lido = Esquema.lerComEsquema(texto, RESPOSTA); // cortada no meio: as hipóteses inteiras ainda valem
    if (!lido.ok) return null;
    const v = lido.valor;
    const porInv = new Map(resumos.map((r) => [r.inv, r]));
    const hipoteses = [];
    const cortadas = { total: 0, textos: [] };
    const porCaso = new Map();
    for (const h of Array.isArray(v.hipoteses) ? v.hipoteses : []) {
      const inv = Number(h && h.inv);
      const texto = humaniza(limpa(h && h.texto), rotulo);
      if (!porInv.has(inv) || texto.length < TEXTO_MIN || (porCaso.get(inv) || 0) >= 2 || hipoteses.length >= MAX_HIPOTESES) {
        cortadas.total += 1;
        if (texto) cortadas.textos.push(texto); // sem texto: era código cru, só entra na conta
        continue;
      }
      porCaso.set(inv, (porCaso.get(inv) || 0) + 1);
      hipoteses.push({ inv, texto });
    }
    let medir = null;
    if (v.medir && typeof v.medir === 'object') {
      const inv = Number(v.medir.inv);
      const acao = typeof v.medir.acao === 'string' ? v.medir.acao : '';
      const r = porInv.get(inv);
      if (r && (r.medicoes || []).some((m) => m.acao === acao)) medir = { inv, acao, porque: limpa(v.medir.porque, 200) };
      else cortadas.total += 1;
    }
    const encerrar = [];
    for (const e of Array.isArray(v.encerrar) ? v.encerrar : []) {
      const inv = Number(e && e.inv);
      if (podeEncerrar.has(inv) && !encerrar.some((x) => x.inv === inv)) encerrar.push({ inv, porque: limpa(e && e.porque, 200) });
    }
    return { hipoteses, medir, encerrar, cortadas };
  }

  return { DAY, FOCO_VALE, HARD_IDADE, HARD_PARADA, INTERVALO, MAX_POR_DIA, PREFER_BONUS, RESPOSTA, SOFT_IDADE, SOFT_PARADA, humaniza, improdutivas, ler, limpa, pedido, podeRodar, resumo, ultimaAtividade };
});
