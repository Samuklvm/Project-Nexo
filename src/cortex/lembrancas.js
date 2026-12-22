/*
 * Cortex 2.0 (fase 3, 0.11.16): memória ponderada, reflexões e o pensamento em repouso. Puro (sem disco nem relógio).
 *
 *  - importancia(kind, data): de 1 a 10, como nos Generative Agents (Park et al., 2023): o que mais pesa é o que foi
 *    provado ou derrubado por teste; pensamento de pausa quase não pesa.
 *  - pontuar(candidatos, { agora }): recência × importância × relevância, cada uma normalizada de 0 a 1 entre os
 *    candidatos (min-max) e somadas com pesos iguais. Recência: 0,995 por hora desde a lembrança.
 *  - escolher(...): os k melhores, sem repetir texto, para o pacote da Conversa.
 *  - reflexaoDevida(lembrancas, ultima): a importância somada desde a última reflexão passou de LIMIAR (150)?
 *  - refletirLocal(lembrancas): a reflexão sem IA (o que se repete, o que foi provado), para o Cortex nunca ficar mudo.
 *  - pedidoReflexao / lerReflexao: a conversa com a IA no repouso (só modelos grátis; quem chama garante).
 *  - pedidoPreparada / lerPreparada: a "resposta preparada" para a pergunta que a pessoa provavelmente fará.
 *  - repousoPode(estado): só com o PC parado (10 min sem mexer), sem jogo, na tomada, sem teste do Cortex rodando,
 *    com a IA conectada e dentro da cota do dia (MAX_POR_DIA pensamentos).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoLembrancas = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const { t: txt, tp: txp } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const HORA = 3600000;
  const LIMIAR = 150; // Generative Agents: refletir quando a importância somada dos eventos novos passa de 150
  const DECAIMENTO = 0.995; // por hora
  const MAX_POR_DIA = 6; // pensamentos em repouso por dia (cota grátis das IAs)
  const OCIOSO_S = 600; // 10 min sem teclado/mouse
  const INTERVALO = 45 * 60000; // entre dois pensamentos em repouso
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const limpa = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

  /** A importância (1 a 10) de um registro da memória eterna. */
  function importancia(kind, data = {}) {
    const d = data && typeof data === 'object' ? data : {};
    if (finite(d.importancia)) return clamp(Math.round(d.importancia), 1, 10);
    if (kind === 'conclusao') {
      // apoiada: um teste provou a causa; correlacionada: só andou junto; nao-resolvido que derrubou suspeitas também ensina.
      const v = d.verdict || {};
      if (v.status === 'apoiada') return 9;
      if (Array.isArray(v.refuted) && v.refuted.length) return 7;
      return v.status === 'correlacionada' ? 6 : 4;
    }
    if (kind === 'retificacao') return 9;
    if (kind === 'replay') return 8;
    if (kind === 'reflexao') return 6;
    if (kind === 'colateral') return 6;
    if (kind === 'descoberta') return 4;
    if (kind === 'pensamento') {
      const t = d.step && d.step.type;
      if (t === 'pausa' || t === 'espera-fim') return 1;
      if (t === 'resultado') return d.step.outcome && d.step.outcome.significant ? 6 : 3;
      if (t === 'conclusao' || t === 'conclusão') return 7;
      return 3;
    }
    return 3;
  }

  /** O texto de um registro para a Conversa (o mesmo que o índice de busca usa). */
  function textoDe(kind, data = {}) {
    const d = data && typeof data === 'object' ? data : {};
    if (typeof d.texto === 'string') return limpa(d.texto);
    if (typeof d.text === 'string') return limpa(d.text);
    if (kind === 'descoberta' && Array.isArray(d.ideias)) return limpa(d.ideias.map((i) => i && i.titulo).filter(Boolean).join('; '));
    return '';
  }

  /**
   * candidatos: [{ id, at, kind, data, rank? }] (rank: relevância bruta da busca; maior = mais perto da pergunta).
   * -> os mesmos com { score, recencia, importancia, relevancia } (0 a 1 cada), do melhor para o pior.
   */
  function pontuar(candidatos, { agora = Date.now(), pesos = { recencia: 1, importancia: 1, relevancia: 1 } } = {}) {
    const lista = (Array.isArray(candidatos) ? candidatos : []).filter((c) => c && finite(c.at));
    if (!lista.length) return [];
    const bruto = lista.map((c) => ({
      c,
      rec: Math.pow(DECAIMENTO, Math.max(0, agora - c.at) / HORA),
      imp: importancia(c.kind, c.data),
      rel: finite(c.rank) ? c.rank : 0
    }));
    const norm = (key) => {
      const vs = bruto.map((b) => b[key]);
      const lo = Math.min(...vs); const hi = Math.max(...vs);
      return (v) => (hi > lo ? (v - lo) / (hi - lo) : (hi > 0 ? 1 : 0));
    };
    const nRec = norm('rec'); const nImp = norm('imp'); const nRel = norm('rel');
    return bruto.map((b) => {
      const recencia = nRec(b.rec); const imp = nImp(b.imp); const relevancia = nRel(b.rel);
      return { ...b.c, recencia, importancia: imp, relevancia, score: pesos.recencia * recencia + pesos.importancia * imp + pesos.relevancia * relevancia };
    }).sort((a, b) => b.score - a.score || b.at - a.at);
  }

  /** Os k melhores para o pacote: texto não vazio, sem repetir o mesmo texto. -> [{ id, at, kind, texto, importancia }] */
  function escolher(candidatos, { agora = Date.now(), k = 6 } = {}) {
    const vistos = new Set();
    const out = [];
    for (const c of pontuar(candidatos, { agora })) {
      const texto = textoDe(c.kind, c.data);
      const chave = texto.toLowerCase();
      if (!texto || vistos.has(chave)) continue;
      vistos.add(chave);
      out.push({ id: c.id, at: c.at, kind: c.kind, texto, importancia: importancia(c.kind, c.data) });
      if (out.length >= k) break;
    }
    return out;
  }

  /** lembrancas: registros (com at) depois da última reflexão. -> { devida, soma } */
  function reflexaoDevida(lembrancas, ultimaReflexaoEm = 0) {
    const soma = (Array.isArray(lembrancas) ? lembrancas : []).filter((r) => r && finite(r.at) && r.at > (ultimaReflexaoEm || 0) && r.kind !== 'reflexao')
      .reduce((n, r) => n + importancia(r.kind, r.data), 0);
    return { devida: soma >= LIMIAR, soma };
  }

  /**
   * A reflexão sem IA: junta o que se repete (mesmo sintoma ou mesma causa) e o que foi provado. -> [{ texto,
   * importancia, refs }] (no máximo 3). Vazio quando não há o que dizer de novo.
   */
  function refletirLocal(lembrancas) {
    const lista = (Array.isArray(lembrancas) ? lembrancas : []).filter((r) => r && r.data);
    const out = [];
    const porSintoma = {};
    for (const r of lista) {
      const s = r.data.symptomLabel || r.data.sintoma;
      if (typeof s === 'string' && s) (porSintoma[s] = porSintoma[s] || []).push(r.id);
    }
    for (const [s, ids] of Object.entries(porSintoma).sort((a, b) => b[1].length - a[1].length)) {
      if (ids.length < 3) break;
      out.push({ texto: txp('cortex.reflexao.voltou', ids.length, { sintoma: limpa(s, 80) }), importancia: 6, refs: ids.slice(-8) });
      if (out.length >= 2) break;
    }
    const testadas = lista.filter((r) => r.kind === 'conclusao' && r.data.verdict && (r.data.verdict.status === 'apoiada' || (Array.isArray(r.data.verdict.refuted) && r.data.verdict.refuted.length)));
    if (testadas.length) {
      const a = testadas.filter((r) => r.data.verdict.status === 'apoiada').length;
      const b = testadas.reduce((n, r) => n + (Array.isArray(r.data.verdict.refuted) ? r.data.verdict.refuted.length : 0), 0);
      out.push({ texto: [a ? txp('cortex.reflexao.confirmaram', a) : '', b ? txp('cortex.reflexao.derrubaram', b) : '', txt('cortex.reflexao.soTestado')].filter(Boolean).join(' '), importancia: 7, refs: testadas.map((r) => r.id).slice(-8) });
    }
    return out.slice(0, 3);
  }

  const SISTEMA = 'Você é o Cortex, a parte do Nexo Device Care que cuida deste PC. Agora o PC está parado e você está pensando sozinho, sem ninguém perguntando. Responda curto, sem inventar dado que não está nas lembranças, e diga "suspeita" quando algo não foi testado.';

  /** As mensagens para a IA refletir sobre as lembranças (o "o que eu aprendi com isso?"). */
  function pedidoReflexao(lembrancas, { pacote = '' } = {}) {
    const linhas = (Array.isArray(lembrancas) ? lembrancas : []).slice(-30).map((r, i) => `${i + 1}. ${textoDe(r.kind, r.data)}`).filter((l) => l.length > 4);
    return [
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `O que eu sei deste PC agora:\n${limpa(pacote, 3000)}\n\nLembranças recentes:\n${linhas.join('\n')}\n\nQuais são as até 3 conclusões de alto nível que dá para tirar dessas lembranças? Uma por linha, começando com "- ", cada uma com no máximo 200 caracteres, citando os números das lembranças entre parênteses no fim (ex.: "(3, 7)").` }
    ];
  }
  const FONTES = /[(（]([\d,，、\s]+)[)）]\s*[.。]?$/; // "(3, 7)" no fim; em chinês e japonês a pontuação é outra
  /** -> [{ texto, refs: [índices 1..n das lembranças] }] (no máximo 3). */
  function lerReflexao(texto, lembrancas = []) {
    const n = Array.isArray(lembrancas) ? Math.min(30, lembrancas.length) : 0;
    const base = Array.isArray(lembrancas) ? lembrancas.slice(-30) : [];
    return String(texto || '').split('\n').map((l) => l.trim()).filter((l) => /^[-*•]\s+/.test(l)).slice(0, 3).map((l) => {
      const corpo = l.replace(/^[-*•]\s+/, '');
      const m = FONTES.exec(corpo);
      const refs = m ? m[1].split(/[,，、]/).map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x >= 1 && x <= n).map((x) => base[x - 1] && base[x - 1].id).filter(Boolean) : [];
      return { texto: limpa(corpo.replace(FONTES, '').replace(/\*\*/g, ''), 240), refs };
    }).filter((r) => r.texto.length >= 12);
  }

  /** A pergunta que a pessoa provavelmente fará agora, pelo que está aberto (investigação, aviso, proposta). */
  function perguntaProvavel(ctx = {}) {
    const inv = (Array.isArray(ctx.investigacoes) ? ctx.investigacoes : []).find((i) => i && i.status !== 'concluida');
    if (inv && inv.sintoma) return txt('cortex.pergunta.voceJaDescobriuSobre', { sintoma: limpa(inv.sintoma, 80) });
    const aviso = ctx.imunidade && Array.isArray(ctx.imunidade.avisos) && ctx.imunidade.avisos[0];
    if (aviso) return txt('cortex.pergunta.devoMePreocuparIsto', { aviso: limpa(aviso, 160) });
    const prop = (Array.isArray(ctx.propostas) ? ctx.propostas : []).find((p) => p && p.status === 'testada');
    if (prop) return txt('cortex.pergunta.valeAplicar', { title: limpa(prop.title, 80) });
    return txt('cortex.pergunta.comoEstaMeuPcHoje');
  }
  function pedidoPreparada(pergunta, pacote = '') {
    return [
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `O que eu sei deste PC agora:\n${limpa(pacote, 4000)}\n\nPrepare, para quando a pessoa voltar, uma resposta curta (até 4 frases) para a pergunta: "${limpa(pergunta, 200)}"` }
    ];
  }
  const lerPreparada = (texto) => limpa(String(texto || '').replace(/\*\*/g, ''), 700);

  /**
   * estado: { idleSec, jogo, bateria, testando, iaConectada, feitosHoje, ultimoEm, agora, semInterrupcoes }
   * -> { pode, motivo }
   */
  function repousoPode(e = {}) {
    if (!e.iaConectada) return { pode: false, motivo: 'sem-ia' };
    if (!finite(e.idleSec) || e.idleSec < OCIOSO_S) return { pode: false, motivo: 'em-uso' };
    if (e.jogo) return { pode: false, motivo: 'jogo' };
    if (e.bateria) return { pode: false, motivo: 'bateria' };
    if (e.testando) return { pode: false, motivo: 'testando' };
    if (finite(e.feitosHoje) && e.feitosHoje >= MAX_POR_DIA) return { pode: false, motivo: 'cota' };
    if (finite(e.ultimoEm) && finite(e.agora) && e.agora - e.ultimoEm < INTERVALO) return { pode: false, motivo: 'intervalo' };
    return { pode: true, motivo: null };
  }

  return { LIMIAR, DECAIMENTO, MAX_POR_DIA, OCIOSO_S, INTERVALO, importancia, textoDe, pontuar, escolher, reflexaoDevida, refletirLocal, pedidoReflexao, lerReflexao, perguntaProvavel, pedidoPreparada, lerPreparada, repousoPode };
});
