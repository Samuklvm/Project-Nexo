/*
 * Governador de quadros (v0.11.18, itens 11 e 12 do Motor RAGE).
 *
 * Item 11 · time-slicing e coalescência:
 *   fatiar(trabalho, { orcamentoMs, ceder })  roda um trabalho longo em fatias de 3 a 4 ms e devolve a vez à tela entre
 *                                             elas (scheduler.yield quando existe; senão um MessageChannel, que não tem
 *                                             o atraso mínimo de 4 ms do setTimeout). trabalho: iterável (cada passo é
 *                                             um item) ou função que devolve true enquanto houver o que fazer.
 *   coalescer(fn, agendar)                    várias chamadas no mesmo quadro viram uma (com os últimos argumentos).
 *
 * Item 12 · degradação adaptativa com o orçamento de 16,67 ms (60 Hz):
 *   criarGovernador({ orcamentoMs, lentos, rapidos })
 *     quadro(ms)       informa quanto custou um quadro. 3 quadros seguidos acima do orçamento → nível 'reduzido'
 *                      (densidade de pixels 1,0 e sem desfoque); 120 quadros seguidos com folga → volta ao 'normal'.
 *     pausar(motivo)   'minimizado', 'oculto' ou 'jogo': nível 'parado' (0 quadros por segundo) enquanto houver motivo.
 *     retomar(motivo)  tira o motivo; sem nenhum, volta ao nível de antes.
 *     nivel(), dpr(), parado(), stats() → { p50, p95, p99, quadros, lentos } dos últimos 600 quadros.
 *
 * Puro (Node e tela). A ligação com o app (Nexo.rage, classes do body, relógio dos efeitos) fica em
 * src/runtime/frame-governor-app.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoFrameGovernor = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const ORCAMENTO_MS = 1000 / 60; // 16,67 ms
  const FATIA_MS = 4;
  const JANELA = 600;
  const agoraPadrao = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  /** O jeito mais rápido de devolver a vez à tela que este ambiente tem. */
  function cederPadrao() {
    if (typeof scheduler !== 'undefined' && scheduler && typeof scheduler.yield === 'function') return scheduler.yield();
    if (typeof MessageChannel === 'function') {
      return new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
        ch.port2.postMessage(0);
      });
    }
    return new Promise((resolve) => { setTimeout(resolve, 0); });
  }

  async function fatiar(trabalho, { orcamentoMs = FATIA_MS, ceder = cederPadrao, agora = agoraPadrao, signal = null } = {}) {
    const limite = Math.max(1, Math.min(8, Number(orcamentoMs) || FATIA_MS));
    const passo = typeof trabalho === 'function'
      ? () => trabalho() === true
      : (() => { const it = trabalho[Symbol.iterator](); return () => !it.next().done; })();
    let fatias = 0;
    let maior = 0;
    let continua = true;
    while (continua) {
      if (signal && signal.aborted) break;
      const ini = agora();
      do { continua = passo(); } while (continua && agora() - ini < limite);
      fatias += 1;
      maior = Math.max(maior, agora() - ini);
      if (continua) await ceder();
    }
    return { fatias, maiorFatiaMs: Math.round(maior * 100) / 100 };
  }

  function coalescer(fn, agendar = (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(cb, 16))) {
    let pendente = false;
    let args = [];
    const chamar = (...a) => {
      args = a;
      if (pendente) return;
      pendente = true;
      agendar(() => { pendente = false; fn(...args); });
    };
    chamar.pendente = () => pendente;
    return chamar;
  }

  function quantil(ordenado, q) {
    if (!ordenado.length) return null;
    return ordenado[Math.min(ordenado.length - 1, Math.ceil(q * ordenado.length) - 1)];
  }

  function criarGovernador({ orcamentoMs = ORCAMENTO_MS, lentos = 3, rapidos = 120, dprNormal = 1.25, aoMudar = null } = {}) {
    const custos = new Float64Array(JANELA);
    let n = 0;
    let seguidosLentos = 0;
    let seguidosRapidos = 0;
    let degradado = false;
    let totalLentos = 0;
    const motivos = new Set();

    const nivel = () => {
      if (motivos.size) return 'parado';
      return degradado ? 'reduzido' : 'normal';
    };
    function avisar(antes) {
      const depois = nivel();
      if (antes !== depois && typeof aoMudar === 'function') { try { aoMudar(depois, antes); } catch { /* quem ouve não derruba */ } }
    }

    function quadro(ms) {
      if (!Number.isFinite(ms) || ms < 0) return nivel();
      const antes = nivel();
      custos[n % JANELA] = ms;
      n += 1;
      if (ms > orcamentoMs) {
        totalLentos += 1;
        seguidosLentos += 1;
        seguidosRapidos = 0;
        if (seguidosLentos >= lentos) degradado = true;
      } else {
        seguidosLentos = 0;
        // folga de verdade: abaixo de 60% do orçamento conta para voltar ao normal
        seguidosRapidos = ms <= orcamentoMs * 0.6 ? seguidosRapidos + 1 : 0;
        if (degradado && seguidosRapidos >= rapidos) { degradado = false; seguidosRapidos = 0; }
      }
      avisar(antes);
      return nivel();
    }

    function pausar(motivo) { const antes = nivel(); motivos.add(String(motivo)); avisar(antes); }
    function retomar(motivo) { const antes = nivel(); motivos.delete(String(motivo)); avisar(antes); }

    function stats() {
      const size = Math.min(n, JANELA);
      const vals = Array.from({ length: size }, (_, k) => custos[(n - size + k) % JANELA]).sort((a, b) => a - b);
      const r = (v) => (v == null ? null : Math.round(v * 100) / 100);
      return { quadros: n, lentos: totalLentos, p50: r(quantil(vals, 0.5)), p95: r(quantil(vals, 0.95)), p99: r(quantil(vals, 0.99)), nivel: nivel(), motivos: [...motivos] };
    }

    return {
      quadro, pausar, retomar, nivel, stats,
      parado: () => motivos.size > 0,
      dpr: () => (degradado ? 1 : dprNormal),
      orcamentoMs
    };
  }

  return { ORCAMENTO_MS, FATIA_MS, fatiar, coalescer, criarGovernador, cederPadrao };
});
