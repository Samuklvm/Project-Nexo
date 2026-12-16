/*
 * Cache em 3 níveis com stale-while-revalidate (v0.11.18, item 13 do Motor RAGE).
 *
 *   nível 1  RAM: um Map com teto de itens (LRU) e validade (fresco por `frescoMs`, servível velho até `velhoMs`);
 *   nível 2  persistente (o SQLite com FTS5): { get(chave) → { valor, em } | null, set(chave, valor, em) };
 *   nível 3  histórico compactado: { get(chave) → { valor, em } | null } (só leitura; o rollup é de quem grava).
 *   origem   carregar(chave) → valor: o trabalho caro de verdade.
 *
 * get(chave):
 *   - fresco na RAM → devolve na hora;
 *   - velho na RAM (ou achado no 2/3) → devolve o que tem JÁ e revalida em segundo plano (a tela nunca espera);
 *   - nada em lugar nenhum → espera a origem (uma só, mesmo com várias chamadas juntas).
 * Um erro da origem na revalidação não apaga o que já estava servindo. Os níveis 2 e 3 são opcionais: sem eles,
 * vira um cache de RAM com SWR. As camadas de disco (SQLite canônico) entram na fatia 18.2.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCache3N = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function createCache3N({ carregar, nivel2 = null, nivel3 = null, maxItens = 200, frescoMs = 30000, velhoMs = 10 * 60000, now = Date.now, aoErro = null } = {}) {
    if (typeof carregar !== 'function') throw new TypeError('createCache3N precisa de carregar(chave)');
    const ram = new Map();
    const voando = new Map();
    const conta = { ram: 0, nivel2: 0, nivel3: 0, origem: 0, velhos: 0 };

    function porNaRam(chave, valor, em) {
      ram.delete(chave);
      ram.set(chave, { valor, em });
      while (ram.size > maxItens) ram.delete(ram.keys().next().value);
    }

    function buscarOrigem(chave) {
      if (voando.has(chave)) return voando.get(chave);
      const p = (async () => {
        const valor = await carregar(chave);
        const em = now();
        porNaRam(chave, valor, em);
        if (nivel2 && typeof nivel2.set === 'function') {
          try { await nivel2.set(chave, valor, em); } catch (e) { if (aoErro) aoErro(e); }
        }
        conta.origem += 1;
        return valor;
      })();
      voando.set(chave, p);
      p.then(() => voando.delete(chave), () => voando.delete(chave));
      return p;
    }

    /** Revalida sem ninguém esperar; erro só vai para aoErro. */
    function revalidar(chave) {
      buscarOrigem(chave).catch((e) => { if (aoErro) aoErro(e); });
    }

    async function doDisco(nivel, chave) {
      if (!nivel || typeof nivel.get !== 'function') return null;
      try {
        const r = await nivel.get(chave);
        return r && 'valor' in r && Number.isFinite(r.em) ? r : null;
      } catch (e) {
        if (aoErro) aoErro(e);
        return null;
      }
    }

    async function get(chave) {
      const t = now();
      const item = ram.get(chave);
      if (item && t - item.em <= velhoMs) {
        porNaRam(chave, item.valor, item.em); // vira o mais usado
        conta.ram += 1;
        if (t - item.em > frescoMs) { conta.velhos += 1; revalidar(chave); }
        return item.valor;
      }
      for (const [nome, nivel] of [['nivel2', nivel2], ['nivel3', nivel3]]) {
        const r = await doDisco(nivel, chave);
        if (!r) continue;
        conta[nome] += 1;
        porNaRam(chave, r.valor, r.em);
        if (now() - r.em > frescoMs) revalidar(chave);
        return r.valor;
      }
      return buscarOrigem(chave);
    }

    return {
      get,
      invalidar(chave) { if (chave === undefined) ram.clear(); else ram.delete(chave); },
      stats: () => ({ ...conta, itens: ram.size, revalidando: voando.size })
    };
  }

  return { createCache3N };
});
