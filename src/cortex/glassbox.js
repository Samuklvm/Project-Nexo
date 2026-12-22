/*
 * Cortex · a Caixa de Vidro na tela, sem DOM (v0.11.18, fatia 18.5d): junta o que chega pela porta (os lotes de
 * src/cortex/live-stream.js) em blocos prontos para desenhar. Um bloco = o que o Cortex fez de seguida sobre um mesmo
 * assunto (trace), para a linha do tempo ler como uma história, não como um registro.
 *
 * criarModelo() → { aplicar(msg), blocos(), estado(), fora(), esquecerFora(), mais(), antes() }
 *   aplicar(msg) → { blocos: Set das chaves que mudaram, tudo: redesenhar a lista inteira?, estado, fora }
 *   bloco = { chave, trace, inv, eventos: [mais antigo … mais novo], raciocinio, aberto }
 *
 * A tela guarda no máximo MAX.eventos (a linha do tempo de 24 h inteira mora no processo principal; o resto vem em
 * páginas): com a do processo principal, a Caixa de Vidro toda fica abaixo de 3 MB.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoGlassbox = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX = Object.freeze({ eventos: 600, raciocinio: 2048 });
  /** Estado → a palavra curta das chaves de tradução (cortex.mente.estado.*) e do CSS (data-estado). */
  const ESTADOS = Object.freeze({
    VIGILANCIA_LOCAL: 'vigiando', SURPRESA_DETECTADA: 'surpresa', RECUPERANDO_MEMORIA: 'lembrando', RACIOCINANDO_LIVRE: 'pensando',
    VERIFICANDO_CRITICOS: 'conferindo', EXECUTANDO_FERRAMENTA: 'usando', TESTANDO_HIPOTESE: 'testando', CONSOLIDANDO_MEMORIA: 'guardando'
  });
  const curto = (nome) => ESTADOS[nome] || 'vigiando';
  /** O código do evento vira chave de tradução: 'trabalho.medir' → 'trabalhoMedir'. */
  const chaveDe = (codigo) => String(codigo || '').replace(/[.-]([a-z0-9])/g, (_, c) => c.toUpperCase());

  function criarModelo() {
    let lista = []; // blocos, do mais antigo ao mais novo
    const pensamentos = new Map(); // trace → { texto, aberto }
    let estado = { nome: 'VIGILANCIA_LOCAL', desde: null };
    let total = 0;
    let temMais = false;
    let ausencia = null;

    const blocoNovo = (e) => ({ chave: `b${e.n}`, trace: e.trace, inv: e.inv, eventos: [e] });
    function blocosDe(eventos) {
      const out = [];
      for (const e of eventos) {
        const fim = out.at(-1);
        if (fim && fim.trace === e.trace) { fim.eventos.push(e); fim.inv = fim.inv || e.inv; } else out.push(blocoNovo(e));
      }
      return out;
    }
    function pensar(trace, pedaco, aberto) {
      const p = pensamentos.get(trace) || { texto: '', aberto: true };
      p.texto = (p.texto + pedaco).slice(-MAX.raciocinio);
      p.aberto = aberto;
      pensamentos.set(trace, p);
    }
    /** Passou do teto: saem os blocos mais antigos inteiros (voltam pela página, se a pessoa pedir). */
    function podar() {
      let cortou = false;
      while (total > MAX.eventos && lista.length > 1) { total -= lista.shift().eventos.length; temMais = true; cortou = true; }
      if (!cortou) return false;
      const vivos = new Set(lista.map((b) => b.trace));
      for (const trace of pensamentos.keys()) if (!vivos.has(trace)) pensamentos.delete(trace);
      return true;
    }
    const chavesDe = (traces) => lista.filter((b) => traces.has(b.trace)).map((b) => b.chave);

    function inicio(msg) {
      estado = msg.estado || estado;
      pensamentos.clear();
      for (const r of msg.raciocinios || []) pensar(r.trace, r.raciocinio, r.aberto);
      lista = blocosDe(msg.eventos || []);
      total = (msg.eventos || []).length;
      temMais = Boolean(msg.mais);
      return { blocos: new Set(), tudo: true };
    }
    /** Uma página mais antiga entra por baixo; o assunto que ela dividia ao meio volta a ser um bloco só. */
    function pagina(msg) {
      for (const r of msg.raciocinios || []) if (!pensamentos.has(r.trace)) pensar(r.trace, r.raciocinio, r.aberto);
      const velhos = blocosDe(msg.eventos || []);
      const emenda = velhos.at(-1);
      if (emenda && lista[0] && emenda.trace === lista[0].trace) { lista[0].eventos.unshift(...emenda.eventos); velhos.pop(); }
      lista = [...velhos, ...lista];
      total += (msg.eventos || []).length;
      temMais = Boolean(msg.mais);
      return { blocos: new Set(), tudo: true };
    }
    function lote(msg) {
      if (msg.estado) estado = msg.estado;
      const mudou = new Set();
      for (const e of msg.eventos || []) {
        const fim = lista.at(-1);
        if (fim && fim.trace === e.trace) { fim.eventos.push(e); fim.inv = fim.inv || e.inv; } else lista.push(blocoNovo(e));
        mudou.add(lista.at(-1).chave);
        total += 1;
      }
      const tocados = new Set();
      for (const [trace, pedaco] of Object.entries(msg.pensando || {})) { pensar(trace, pedaco, true); tocados.add(trace); }
      for (const trace of msg.pensou || []) { const p = pensamentos.get(trace); if (p) { p.aberto = false; tocados.add(trace); } }
      for (const chave of chavesDe(tocados)) mudou.add(chave);
      return { blocos: mudou, tudo: podar() };
    }

    function aplicar(msg) {
      const m = msg && typeof msg === 'object' ? msg : {};
      const antes = estado.nome;
      let r = { blocos: new Set(), tudo: false };
      if (m.tipo === 'inicio') r = inicio(m);
      else if (m.tipo === 'pagina') r = pagina(m);
      else if (m.tipo === 'lote') r = lote(m);
      else if (m.tipo === 'fora') ausencia = m.resumo || null;
      return { ...r, estado: r.tudo || estado.nome !== antes, fora: m.tipo === 'fora' };
    }

    return {
      aplicar,
      /** Os blocos, do mais novo ao mais antigo, cada um com o raciocínio do assunto dele. */
      blocos: () => lista.map((b) => ({ ...b, raciocinio: pensamentos.get(b.trace)?.texto || '', aberto: Boolean(pensamentos.get(b.trace)?.aberto) })).reverse(),
      estado: () => ({ ...estado, curto: curto(estado.nome) }),
      fora: () => ausencia,
      esquecerFora: () => { ausencia = null; },
      mais: () => temMais,
      antes: () => lista[0]?.eventos[0]?.n || 0,
      total: () => total
    };
  }

  /** "Enquanto você estava fora" em números, do mais frequente ao menos: [{ estado, n }], sem a vigília de sempre. */
  function contagem(resumo) {
    return Object.entries(resumo?.porEstado || {}).map(([nome, n]) => ({ estado: curto(nome), n }))
      .filter((x) => x.estado !== 'vigiando' && x.n > 0).sort((a, b) => b.n - a.n);
  }

  return { ESTADOS, MAX, chaveDe, contagem, criarModelo, curto };
});
