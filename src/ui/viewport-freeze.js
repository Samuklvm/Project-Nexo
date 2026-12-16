/*
 * Congelar o que está fora da tela e virtualizar listas longas (v0.11.18, item 9 do Motor RAGE).
 *
 *   janela({ scrollTop, alturaVista, alturaItem, total, sobra }) → { inicio, fim, antes, depois }
 *       quais itens de uma lista de altura fixa aparecem (mais `sobra` de cada lado) e quanto espaço vazio fica antes
 *       e depois deles. É a conta da virtualização: 10 mil linhas viram umas 30 no DOM.
 *   virtualizar(container, { alturaItem, total, render, sobra }) → { atualizar(total), destruir() }
 *       aplica a conta num elemento com rolagem (render(i) → elemento da linha i). Só na tela.
 *   congelar(raiz, { seletor })
 *       observa os elementos do seletor (padrão [data-rage-congelar]; o app inclui .sheet e .cx-sec) e põe a
 *       classe .rage-fora nos que saem da tela: as animações deles param (rage.css) e quem desenha em canvas
 *       pode consultar el.classList antes de gastar um quadro.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoViewport = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function janela({ scrollTop = 0, alturaVista = 0, alturaItem = 32, total = 0, sobra = 6 } = {}) {
    const h = Math.max(1, Number(alturaItem) || 32);
    const n = Math.max(0, Math.floor(Number(total) || 0));
    const topo = Math.max(0, Number(scrollTop) || 0);
    const inicio = Math.max(0, Math.min(n, Math.floor(topo / h) - sobra));
    const fim = Math.max(inicio, Math.min(n, Math.ceil((topo + Math.max(0, alturaVista)) / h) + sobra));
    return { inicio, fim, antes: inicio * h, depois: (n - fim) * h };
  }

  function virtualizar(container, { alturaItem = 32, total = 0, render, sobra = 6 } = {}) {
    if (!container || typeof render !== 'function') throw new TypeError('virtualizar precisa de um container e de render(i)');
    let n = total;
    let ultimo = '';
    const topo = document.createElement('div');
    const meio = document.createElement('div');
    const base = document.createElement('div');
    container.replaceChildren(topo, meio, base);
    function desenhar() {
      const j = janela({ scrollTop: container.scrollTop, alturaVista: container.clientHeight, alturaItem, total: n, sobra });
      const chave = `${j.inicio}:${j.fim}:${n}`;
      if (chave === ultimo) return;
      ultimo = chave;
      topo.style.height = `${j.antes}px`;
      base.style.height = `${j.depois}px`;
      const frag = document.createDocumentFragment();
      for (let i = j.inicio; i < j.fim; i += 1) frag.appendChild(render(i));
      meio.replaceChildren(frag);
    }
    let pendente = false;
    const rolar = () => {
      if (pendente) return;
      pendente = true;
      requestAnimationFrame(() => { pendente = false; desenhar(); });
    };
    container.addEventListener('scroll', rolar, { passive: true });
    desenhar();
    return {
      atualizar(novoTotal = n) { n = novoTotal; ultimo = ''; desenhar(); },
      destruir() { container.removeEventListener('scroll', rolar); }
    };
  }

  function congelar(raiz = typeof document !== 'undefined' ? document : null, { seletor = '[data-rage-congelar]' } = {}) {
    if (!raiz || typeof IntersectionObserver !== 'function') return { observar() {}, destruir() {} };
    const io = new IntersectionObserver((entradas) => {
      for (const e of entradas) e.target.classList.toggle('rage-fora', !e.isIntersecting);
    }, { rootMargin: '200px' });
    const vistos = new WeakSet();
    function observar(escopo = raiz) {
      for (const el of escopo.querySelectorAll(seletor)) {
        if (vistos.has(el)) continue;
        vistos.add(el);
        io.observe(el);
      }
    }
    observar();
    // telas montadas depois (as views entram sob demanda) também passam a ser observadas
    // (uma procura por quadro, por mais que o DOM mude: a tela troca muita coisa de uma vez)
    let agendado = false;
    const depois = () => {
      if (agendado) return;
      agendado = true;
      requestAnimationFrame(() => { agendado = false; observar(); });
    };
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(depois) : null;
    if (mo && raiz.body) mo.observe(raiz.body, { childList: true, subtree: true });
    return { observar, destruir() { io.disconnect(); if (mo) mo.disconnect(); } };
  }

  return { janela, virtualizar, congelar };
});
