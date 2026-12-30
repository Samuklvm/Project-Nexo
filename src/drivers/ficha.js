/*
 * A ficha de uma peça, para o painel de detalhes: parte de src/drivers.js (v0.11.21, itens 73 e 74).
 *   item.fonte   quem respondeu por ela ("NVIDIA", "Windows Update"...)
 *   item.pecas   [{ nome, inf, provedor, hwids, compat, nota, partes }] dos aparelhos que o cartão representa
 *   lerNota(n)   a nota que o Windows deu ao driver, em partes: { hex, confiavel, exato, posicao }
 *   impacto(...) o FPS do mesmo jogo antes e depois da troca do driver, só com sessões suficientes dos dois lados
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/ficha'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { OEM_NAME, pecasDe } = ctx;

  function fonteDe(item, oem) {
    if (item.fonte) return item.fonte;
    if (item.kind === 'oem') return OEM_NAME[oem] || null;
    if (item.id.startsWith('video-') && item.latest?.version) return item.maker;
    if (item.latest?.version || item.state === 'old') return item.maker || null;
    return null;
  }
  const daPeca = (d) => ({ nome: d.name, inf: d.inf || null, provedor: d.provider || null, versao: d.version || null, hwids: d.hwids || [], compat: d.compat || [], nota: Number.isInteger(d.nota) ? d.nota : null, partes: d.partes || [] });
  /** Vários aparelhos iguais (quatro portas USB do mesmo controlador) são uma linha só. */
  function fichas(items, { devices, oem }) {
    const porNome = new Map(devices.map((d) => [d.name, d]));
    for (const lista of Object.values(items)) for (const item of lista) {
      item.fonte = fonteDe(item, oem);
      item.pecas = [...new Set(pecasDe(item))].map((nome) => porNome.get(nome)).filter(Boolean).map(daPeca);
    }
  }

  /** 0xSSGGTHHH (a conta inteira está em electron/drivers/pnp-rank.cjs). */
  function lerNota(nota) {
    if (!Number.isInteger(nota) || nota < 0 || nota > 0xffffffff) return null;
    const codigo = nota % 0x10000;
    return { hex: `0x${nota.toString(16).toUpperCase().padStart(8, '0')}`, confiavel: nota < 0x80000000, exato: codigo < 0x2000, posicao: (codigo % 0x1000) + 1 };
  }

  const JANELA = 60 * 24 * 3600 * 1000;
  const MINIMO = 3; // sessões de cada lado: menos que isso é sorte
  const mediana = (valores) => { const v = [...valores].sort((a, b) => a - b); const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  /** `historico` é o da peça ([{ v, at }], o mais novo no fim); `sessoes`, os cartões da sala Sessões. */
  function impacto(historico, sessoes) {
    const troca = Array.isArray(historico) && historico.length > 1 ? historico.at(-1).at : null;
    if (!troca) return null;
    const antesDe = historico.length > 2 ? historico.at(-2).at : troca - JANELA; // só as sessões com a versão anterior
    const jogos = new Map();
    for (const s of Array.isArray(sessoes) ? sessoes : []) {
      const fps = Number(s?.fpsAvg);
      if (!s?.game || !(fps > 0) || s.at < Math.max(antesDe, troca - JANELA) || s.at > troca + JANELA) continue;
      const jogo = jogos.get(s.game) || { antes: [], depois: [] };
      (s.at < troca ? jogo.antes : jogo.depois).push(fps);
      jogos.set(s.game, jogo);
    }
    const [melhor] = [...jogos].filter(([, j]) => j.antes.length >= MINIMO && j.depois.length >= MINIMO).sort(([, a], [, b]) => b.antes.length + b.depois.length - a.antes.length - a.depois.length);
    if (!melhor) return null;
    const [jogo, { antes, depois }] = melhor;
    return { jogo, antes: Math.round(mediana(antes)), depois: Math.round(mediana(depois)), sessoes: antes.length + depois.length };
  }
  Object.assign(ctx, { fichas, impacto, lerNota });
});
