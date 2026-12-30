/*
 * Os seis estados finais da página: parte de src/drivers.js (v0.11.21, itens 73 e 74). O cartão guarda o estado com todos os
 * detalhes (`item.state`); aqui ele vira a resposta que a pessoa procura, e é ela que separa a lista, dá a cor e conta nos filtros.
 *   update_ready    tem versão nova (ou driver que falta) e o Nexo sabe de onde baixar
 *   up_to_date      em dia, e o cartão diz quem confirmou
 *   inbox_managed   o próprio Windows cuida (o driver veio com ele)
 *   watching        o Nexo acompanha: a fonte ainda não respondeu, ou falta reiniciar para a troca valer
 *   held_regression a versão nova deu problema (neste PC ou em outros) e não é sugerida
 *   rescue_needed   peça com erro ou sem driver, e nenhuma fonte tem o pacote dela
 * Nenhum deles manda a pessoa conferir num site.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/estados'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const FINAIS = ['update_ready', 'rescue_needed', 'held_regression', 'watching', 'up_to_date', 'inbox_managed'];
  const FINAL_DE = {
    update: 'update_ready', old: 'update_ready', ok: 'up_to_date', ended: 'up_to_date', windows: 'inbox_managed', held: 'held_regression', alerta: 'held_regression',
    oem: 'watching', check: 'watching', checking: 'watching', generic: 'watching'
  };
  const itensDe = (model) => (model?.groups || []).flatMap((g) => g.items);

  /** O estado final de um cartão, ou null para o que não é peça (programa opcional). `pacote` é o cartão que cobre este, se houver. */
  function estadoFinal(item, { pacote = null, reiniciar = false } = {}) {
    if (!item || item.state === 'optional') return null;
    if (reiniciar || item.reiniciar) return 'watching';
    if (pacote) return estadoFinal(pacote);
    const temComo = Boolean(item.download || item.comando); // sem de onde baixar, o Nexo só acompanha: não há botão que resolva
    if (item.state === 'missing' || item.state === 'problem') return temComo ? 'update_ready' : 'rescue_needed';
    if (FINAL_DE[item.state] === 'update_ready' && !temComo) return 'watching';
    if (item.state === 'generic' && item.download?.primary) return 'update_ready'; // funciona, mas há um melhor pronto para instalar
    return FINAL_DE[item.state] || 'watching';
  }

  /** Os filtros do topo: o que cada um mostra, na ordem da tela. O que está vazio não aparece. */
  const SEGMENTOS = { tudo: FINAIS, atualizar: ['update_ready'], atencao: ['rescue_needed', 'held_regression'], acompanhando: ['watching'], 'em-dia': ['up_to_date'], windows: ['inbox_managed'] };
  const texto = (item) => `${item.name || ''} ${item.maker || ''} ${item.purpose || ''} ${item.installed?.version || ''} ${item.grupo?.title || ''}`.toLowerCase();

  /**
   * A lista da tela: { secoes: [{ id, items }], contas: { segmento: quantos } }. Cada cartão leva `final` e `grupo`. A peça que um pacote
   * do fabricante atualiza não entra na lista: ela aparece dentro do pacote. `reiniciar` são os ids instalados que esperam o reinício.
   */
  function lista(model, { segmento = 'tudo', query = '', reiniciar = new Set() } = {}) {
    const porId = new Map(itensDe(model).map((item) => [item.id, item]));
    const cartoes = (model?.groups || []).flatMap((grupo) => grupo.items.filter((item) => !item.coveredBy || !porId.has(item.coveredBy))
      .map((item) => Object.assign(item, { grupo: { id: grupo.id, title: grupo.title }, final: estadoFinal(item, { reiniciar: reiniciar.has(item.id) }) })));
    const contas = Object.fromEntries(Object.entries(SEGMENTOS).map(([id, finais]) => [id, cartoes.filter((item) => finais.includes(item.final)).length]));
    const palavras = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    const passa = (item) => palavras.every((p) => texto(item).includes(p));
    const secao = (id, items) => ({ id, items: items.filter(passa) });
    const finais = SEGMENTOS[segmento] || FINAIS;
    const secoes = finais.map((final) => secao(final, cartoes.filter((item) => item.final === final)));
    if (finais === FINAIS) secoes.push(secao('optional', cartoes.filter((item) => item.final === null)));
    return { secoes: secoes.filter((s) => s.items.length), contas };
  }
  Object.assign(ctx, { estadoFinal, lista });
});
