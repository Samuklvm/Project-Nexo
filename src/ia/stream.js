/*
 * IA na nuvem (fatia 3): a resposta ao vivo e a retomada no meio da frase — a parte pura (sem rede e sem timers).
 * electron/ia.cjs liga estas peças na resposta em streaming do OpenRouter (SSE).
 *
 *  - createSSEParser: lê o fluxo "data: {...}" aos pedaços (um pedaço de rede pode cortar uma linha ao meio). Linhas
 *    que começam com ":" (": OPENROUTER PROCESSING", para manter a conexão viva) são ignoradas; "data: [DONE]" encerra.
 *  - createThinkFilter: modelos que pensam em voz alta dentro do texto (<think>…</think>) têm esse trecho desviado
 *    para um buffer invisível. A tag pode chegar cortada entre dois pedaços: o filtro segura o pedaço suspeito.
 *  - createWordGate: só deixa passar palavras inteiras. A tela nunca mostra meia palavra, e, se o modelo cair, o que
 *    ficou visível termina numa palavra completa: o próximo modelo continua dali sem emendar uma palavra quebrada.
 *  - resumeMessages: o pedido para o próximo modelo, com a resposta parcial e a instrução de continuar dali.
 *  - joinResume: emenda a continuação na parte já escrita, tirando o que o novo modelo repetiu (palavras inteiras,
 *    sem diferença de maiúsculas) e acertando o espaço entre as duas.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaStream = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const RESUME_HINT = 'A sua resposta acima foi cortada no meio por uma falha de conexão com o modelo anterior. Continue exatamente a partir da última palavra dela, no mesmo idioma e no mesmo tom, sem repetir nada do que já foi escrito, sem recomeçar e sem comentar a interrupção. Se a frase estava no meio, continue a frase (com letra minúscula, se for o caso).';
  const RESUME_HOLD = 80; // caracteres da continuação que ficam guardados antes de emendar (para achar a repetição)
  const MAX_OVERLAP = 400;

  /** onEvent({ done: true }) no [DONE]; onEvent({ json }) a cada evento; onEvent({ bad: linha }) se o JSON não abrir. */
  function createSSEParser(onEvent) {
    let buf = '';
    let done = false;
    let data = [];
    const dispatch = () => {
      if (!data.length) return;
      const payload = data.join('\n');
      data = [];
      if (payload.trim() === '[DONE]') { done = true; onEvent({ done: true }); return; }
      let json;
      try { json = JSON.parse(payload); } catch { onEvent({ bad: payload.slice(0, 200) }); return; }
      onEvent({ json });
    };
    const line = (raw) => {
      const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (l === '') { dispatch(); return; } // linha em branco fecha o evento
      if (l.startsWith(':')) return; // comentário (mantém a conexão viva)
      if (l.startsWith('data:')) data.push(l.slice(l.startsWith('data: ') ? 6 : 5));
      // outros campos (event:, id:, retry:) não são usados pelo OpenRouter no chat
    };
    return {
      feed(text) {
        if (done) return;
        buf += String(text || '');
        let i = buf.indexOf('\n');
        while (i >= 0) {
          line(buf.slice(0, i));
          buf = buf.slice(i + 1);
          i = done ? -1 : buf.indexOf('\n'); // o [DONE] fecha: o resto do pedaço não conta
        }
      },
      /** Fim do fluxo: um último evento sem a linha em branco ainda conta. */
      end() { if (!done) { if (buf) { line(buf); buf = ''; } dispatch(); } },
      get done() { return done; }
    };
  }

  const tail = (text, tag) => { // maior final de text que é começo de tag (tag cortada entre pedaços)
    for (let k = Math.min(tag.length - 1, text.length); k > 0; k -= 1) if (text.endsWith(tag.slice(0, k))) return k;
    return 0;
  };

  /** feed(texto) -> parte visível; o que estiver entre <think> e </think> vai para hidden (até 20 mil caracteres). */
  function createThinkFilter({ open = '<think>', close = '</think>', max = 20000 } = {}) {
    let buf = '';
    let inside = false;
    let hidden = '';
    let started = false; // já saiu algum texto visível (para tirar o espaço que sobra depois do </think>)
    const hide = (s) => { if (hidden.length < max) hidden += s.slice(0, max - hidden.length); };
    const show = (s) => {
      if (!started) { s = s.replace(/^\s+/, ''); if (s) started = true; }
      return s;
    };
    return {
      feed(text) {
        buf += String(text || '');
        let out = '';
        for (;;) {
          if (!inside) {
            const at = buf.indexOf(open);
            if (at >= 0) { out += show(buf.slice(0, at)); buf = buf.slice(at + open.length); inside = true; continue; }
            const keep = tail(buf, open);
            out += show(buf.slice(0, buf.length - keep));
            buf = buf.slice(buf.length - keep);
            return out;
          }
          const at = buf.indexOf(close);
          if (at >= 0) { hide(buf.slice(0, at)); buf = buf.slice(at + close.length); inside = false; continue; }
          const keep = tail(buf, close);
          hide(buf.slice(0, buf.length - keep));
          buf = buf.slice(buf.length - keep);
          return out;
        }
      },
      /** Fim: o que sobrou fora de <think> aparece; dentro, continua escondido. */
      flush() { const rest = buf; buf = ''; if (inside) { hide(rest); return ''; } return show(rest); },
      hide,
      get hidden() { return hidden; },
      get thinking() { return inside; }
    };
  }

  /** Só palavras inteiras: segura o pedaço depois do último espaço até chegar o próximo espaço (ou o fim). */
  function createWordGate() {
    let held = '';
    return {
      feed(text) {
        held += String(text || '');
        const m = /\s(?=\S*$)/.exec(held);
        if (!m) return '';
        const out = held.slice(0, m.index);
        held = held.slice(m.index);
        return out;
      },
      flush() { const out = held; held = ''; return out; },
      get held() { return held; }
    };
  }

  /** As mensagens do próximo modelo: a conversa, a resposta parcial (como fala do assistente) e o pedido de continuar. */
  function resumeMessages(messages, partial, aviso = '') {
    return [...(Array.isArray(messages) ? messages : []), { role: 'assistant', content: String(partial || '') }, { role: 'user', content: RESUME_HINT + aviso }];
  }

  const isSpace = (c) => c === undefined || /\s/.test(c);
  const isGlue = (c) => /^[\s,.;:!?…)\]}»”%]/.test(c || ''); // começa colado na palavra anterior

  const fatiador = typeof Intl === 'object' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  /**
   * O texto letra por letra, como a pessoa vê, pronto para comparar: { letra, ate }. "é" escrito com um ou com dois
   * códigos é a mesma letra, o espaço que não quebra é um espaço, um emoji composto nunca é partido ao meio, e `ate` diz
   * onde a letra acaba no texto de verdade (minúscula e maiúscula podem ter tamanhos diferentes).
   */
  function letras(texto) {
    const partes = fatiador ? Array.from(fatiador.segment(texto), (g) => g.segment) : Array.from(texto);
    let ate = 0;
    return partes.map((g) => { ate += g.length; return { letra: /^\s+$/.test(g) ? ' ' : g.normalize('NFC').toLowerCase(), ate }; });
  }
  const mesmaFila = (a, ia, b, ib, n) => { for (let i = 0; i < n; i += 1) if (a[ia + i].letra !== b[ib + i].letra) return false; return true; };

  /**
   * Emenda a continuação na parte já escrita (que termina numa palavra inteira). Devolve só o que entra a mais.
   * - repetição: se a continuação recomeça com o fim do que já estava escrito (palavras inteiras, maiúsculas à parte),
   *   esse começo sai;
   * - espaço: pontuação e quebra de linha colam; o resto ganha um espaço.
   */
  function joinResume(partial, continuation) {
    const p = String(partial || '');
    const c = String(continuation || '');
    if (!p) return c;
    const lead = /^[ \t]*/.exec(c)[0];
    let body = c.slice(lead.length);
    const lp = letras(p);
    const lb = letras(body.slice(0, p.length * 2 + MAX_OVERLAP));
    const depois = (k) => body[k ? lb[k - 1].ate : 0]; // o que vem logo depois das k primeiras letras
    const acaba = (k) => isSpace(depois(k)) || isGlue(depois(k));
    // Repetiu tudo desde o começo.
    if (lb.length >= lp.length && mesmaFila(lb, 0, lp, 0, lp.length) && acaba(lp.length)) body = body.slice(lb[lp.length - 1].ate);
    else {
      const max = Math.min(MAX_OVERLAP, lp.length, lb.length);
      for (let k = max; k >= 3; k -= 1) {
        if (!mesmaFila(lp, lp.length - k, lb, 0, k)) continue;
        const antes = lp[lp.length - k - 1];
        const startsWord = !antes || /[^\p{L}\p{N}]/u.test(antes.letra);
        const words = /\s/.test(body.slice(0, lb[k - 1].ate).trim()); // duas palavras ou mais
        // Uma palavra curta sozinha ("e", "que") pode ser de verdade; a partir de 4 letras é repetição.
        if (startsWord && acaba(k) && (words || k >= 4 || lp.length === k)) { body = body.slice(lb[k - 1].ate); break; }
      }
    }
    if (!body) return '';
    if (/^\s/.test(body) || isGlue(body)) return body;
    return ` ${body}`;
  }

  return { RESUME_HINT, RESUME_HOLD, createSSEParser, createThinkFilter, createWordGate, resumeMessages, joinResume };
}));
