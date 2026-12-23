/*
 * Voltar atrás e resumir (0.11.19, item 50): parte de src/view-conversa.js. Quem guarda é electron/conversa-pontos.cjs.
 *
 *  - Em cada pergunta antiga, "Voltar a conversa até aqui": o que veio depois sai e o texto dela volta para a caixa.
 *  - No lugar do corte fica uma linha dizendo quanto saiu e até quando fica guardado, com "Trazer de volta". Os ajustes
 *    que a IA fez no PC naquele trecho continuam valendo; a mesma linha oferece desfazer.
 *  - "Resumir": daqui para cima a IA lê só um resumo e gasta menos cota. A pessoa continua vendo tudo.
 * Na caixa, /rewind (ou /voltar) volta à última pergunta e /compact (ou /resumir) resume.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/pontos'] = function instalar(ctx) {
  const { $, bridge, box, has, input, msgs, take, why } = ctx;
  const { t, tp } = window.NexoI18n;
  const MIN_FALAS = 6; // menos que isso já vai inteiro para a IA
  const COMANDOS = { '/rewind': 'voltar', '/voltar': 'voltar', '/compact': 'resumir', '/resumir': 'resumir' };
  const pode = () => has('conversaPonto') && Boolean(ctx.data.conv?.id) && !ctx.busy;
  const link = (attrs, texto) => `<button class="cv-link" type="button" ${attrs}>${texto}</button>`;

  function linhaDoPonto(p) {
    const dia = window.NexoI18n.fmtDate(p.ate, { day: '2-digit', month: '2-digit' });
    const ajustes = p.ajustes ? link(`data-cv-ponto="desfazer:${escapeHtml(p.id)}"`, tp('cortex.conversa.ponto.desfazer', p.ajustes)) : '';
    return `<li class="cv-corte">${tp('cortex.conversa.ponto.saiu', p.n, { dia })} ${link(`data-cv-ponto="trazer:${escapeHtml(p.id)}"`, t('cortex.conversa.ponto.trazer'))}${ajustes}</li>`;
  }
  /** As linhas que entram antes da fala `i` (i = o total: no fim da conversa). */
  function linhasAntes(i) {
    if (ctx.busy) return '';
    const pontos = (ctx.data.conv?.pontos || []).filter((p) => p.de === i).map(linhaDoPonto).join('');
    const resumo = i > 0 && ctx.data.conv?.resumoAte === i ? `<li class="cv-corte">${t('cortex.conversa.resumo.linha')} ${link('data-cv-ponto="inteira"', t('cortex.conversa.resumo.inteira'))}</li>` : '';
    return pontos + resumo;
  }
  function renderResumir() {
    $('cv-resumir')?.toggleAttribute('hidden', !pode() || msgs().length < MIN_FALAS || Boolean(ctx.data.conv?.resumoAte));
  }

  async function ponto(op, alvo) {
    if (!pode()) return;
    try {
      const out = await bridge.conversaPonto(ctx.data.conv.id, op, alvo);
      take(out);
      ctx.redo = false;
      if (typeof out.texto === 'string') { input.value = out.texto; input.dispatchEvent(new Event('input')); }
      if (out.desfeitos) showToast?.([out.desfeitos.feitos ? tp('cortex.conversa.ponto.desfeitos', out.desfeitos.feitos) : '', out.desfeitos.falhas ? tp('cortex.conversa.ponto.falhas', out.desfeitos.falhas) : ''].filter(Boolean).join(' '));
    } catch (error) { showToast?.(why(error)); }
    ctx.render({ scroll: op !== 'desfazer' });
    if (op === 'voltar') input.focus();
  }
  /** Um comando da caixa. -> true se era um. */
  function comando(texto) {
    const nome = String(texto).toLowerCase();
    if (!Object.hasOwn(COMANDOS, nome)) return false;
    input.value = '';
    const ultima = ctx.lastUserIndex(msgs());
    if (COMANDOS[nome] === 'resumir') void ponto('resumir', true); else if (ultima >= 0) void ponto('voltar', ultima);
    return true;
  }

  box.addEventListener('click', (event) => {
    const volta = event.target.closest('[data-cv-voltar]');
    if (volta) { void ponto('voltar', Number(volta.dataset.cvVoltar)); return; }
    if (event.target.closest('#cv-resumir')) { void ponto('resumir', true); return; }
    const botao = event.target.closest('[data-cv-ponto]');
    if (!botao) return;
    const [op, id] = botao.dataset.cvPonto.split(':');
    if (op === 'inteira') void ponto('resumir', false); else void ponto(op, id);
  });
  Object.assign(ctx, { comando, linhasAntes, renderResumir });
};
