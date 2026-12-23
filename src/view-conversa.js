/*
 * Cortex → sala Conversa (IA na nuvem, fatia 2). A pessoa pergunta; o Cortex responde com a
 * memória dele (o pacote vai junto a cada pergunta, src/ia/conversa.js) e o modelo grátis que o Nexo escolheu.
 *
 * Um app de chat como o do Claude, embutido na sala (abaixo do cabeçalho da câmara), num painel escuro translúcido
 * por cima do papel de parede padrão (Biome Flowers), que aparece vivo em volta e de leve através:
 *  - à esquerda, a barra das conversas: "Nova conversa", "Procurar" e a lista (abrir, renomear, apagar);
 *  - em cima, "Cortex / nome da conversa" e o modelo;
 *  - no meio, a conversa rolando: a fala da pessoa em balão à direita, a do Cortex em texto corrido com
 *    Copiar · 👍 · 👎 · Gerar de novo embaixo;
 *  - embaixo, a caixa "Responder" (o botão de enviar vira "parar" enquanto o Cortex pensa) e a barra: o que vai junto
 *    à esquerda, o aviso no meio e o modelo à direita. Conversa vazia: saudação no meio e sugestões.
 * Enquanto espera: o sigilo do Cortex pulsando e o passo de verdade (juntando a memória, qual modelo, troca de modelo
 * ocupado, modelo pago dentro do teto), pelo evento 'conversa:step' do processo principal.
 * Ao vivo (fatia 3): a resposta aparece palavra por palavra ('conversa:delta'), com um cursor no fim. Se o modelo cai
 * no meio, uma linha discreta diz que outro modelo continua de onde parou, e o texto segue sem perder nada. Parar no
 * meio guarda o que já tinha chegado.
 * A resposta passa por NexoIaConversa.toHtml (escapa tudo antes; só as marcas que ele cria).
 * 0.11.16: o raciocínio aparece como "Pensando… N s" ao vivo ('conversa:thought') e depois recolhido em "Pensou por
 * N s" (abre o resumo; nunca volta para a IA). Títulos, tabelas, código com Copiar e links que mostram o site antes de
 * abrir. Editar a última pergunta (lápis ou ↑ com a caixa vazia), Esc para a resposta, custo e tokens das chaves
 * pagas, o provedor da conversa, exportar em Markdown, fixar conversas, "ir para o fim" e atalhos para as salas
 * citadas na resposta.
 * 0.11.17: a IA opera o app e o PC por ferramentas com schema; cada ação vira um cartão (src/view-conversa/cartoes.js)
 * com Confirmar/Recusar, o resultado medido e Desfazer. O antigo atalho local (frase → comando por regex) saiu; as
 * chaves do Cortex (semInterrupcoes, testar com uso) agora passam pela ferramenta cortex_modos.
 * 0.11.19: a pessoa pode mandar uma imagem (src/view-conversa/imagem.js): uma IA grátis que enxerga lê, e o texto lido
 * vai com a pergunta e fica embaixo da fala.
 * Também dá para voltar a conversa até uma pergunta antiga e trazer o trecho de volta (src/view-conversa/pontos.js).
 * NexoConversaView.status() conta à câmara (view-cortex) se está conectado e pensando.
 */
(() => {
  const ctx = {}; // as partes (src/view-conversa/) leem e escrevem aqui
  const bridge = window.nexoDesktop;
  const C = window.NexoIaConversa;
  const box = document.getElementById('cx-conversa');
  if (!box || !C) return;

  Object.assign(ctx, { C, box, bridge });
  ['base', 'mente', 'pensamento', 'acoes', 'cartoes', 'imagem', 'pontos'].map((nome) => window.NexoPartes[`view-conversa/${nome}`]).forEach((instalar) => instalar(ctx)); 
  const {
    $, act, has, load, loadMind, log, nearEnd, openThinks, paintLive, render, renderPick, scroller, stopTick, tell
  } = ctx;
  if (has('onConversaDelta')) bridge.onConversaDelta((d) => {
    if (!ctx.busy || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !ctx.live;
    if (first && ctx.thought) { ctx.thinkEnd = Date.now(); stopTick(); }
    ctx.live += d.add;
    if (first) { render({ scroll: true }); tell(); return; }
    if (!ctx.liveFrame) ctx.liveFrame = requestAnimationFrame(paintLive);
  });
  Nexo.on?.('ia', (s) => { ctx.iaState = s; const was = ctx.connected; ctx.connected = Boolean(s?.ready ?? s?.connected); if (was !== ctx.connected) { render(); tell(); } else renderPick(); });
  // O "Pensou por" aberto continua aberto quando a conversa redesenha.
  log.addEventListener('toggle', (event) => {
    const d = event.target.closest?.('[data-cv-think]');
    if (!d) return;
    if (d.open) openThinks.add(d.dataset.cvThink); else openThinks.delete(d.dataset.cvThink);
  }, true);
  scroller.addEventListener('scroll', () => { const btn = $('cv-end'); if (btn) btn.hidden = nearEnd(); }, { passive: true });
  $('cv-pick')?.addEventListener('change', (event) => { if (has('conversaModel')) void act(bridge.conversaModel(ctx.data.conv?.id || null, event.target.value)); });
  Nexo.on?.('cortex-part', (p) => { if (p !== 'conversa') return; void loadMind(); if (ctx.loaded) render({ scroll: true }); else void load(); });
  // O Cortex pensou sozinho, abriu um pedido ou mudou de humor: a Conversa relê (no máximo a cada 3 s).
  if (has('onCortexUpdate')) bridge.onCortexUpdate((p) => {
    if (!p || !(p.repouso || p.convites || p.inv != null || p.propostas) || !Nexo.inSala?.('conversa')) return;
    if (Date.now() - ctx.mindAt > 3000) void loadMind();
  });
  if (Nexo.cortexPart?.() === 'conversa') { void load(); void loadMind(); }
  render();
})();
