/*
 * Imunidade, na sala Saúde · o cartão do som e do microfone (0.11.21, A8): reiniciar o som que parou e trocar o microfone do
 * fone Bluetooth por um dedicado, com volta aqui e no Diário. O que cada estado quer dizer é de src/cortex/imunidade-som.js.
 *
 * window.NexoSomDoPc = { ler(), botoes(som), clicou(botao, aoMudar) }
 */
(function () {
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  const { t } = window.NexoI18n;
  const O = 'imunidade.som';
  let ocupado = false;

  async function ler() {
    if (!bridge?.somVer) return null;
    try { return await bridge.somVer(); } catch { return null; }
  }

  /** A troca feita por aqui que ainda está valendo: { id, before, after } do Diário. */
  const trocado = (som) => Nexo.journal.list().find((e) => e.actionId === 'microfone' && e.status === 'applied' && e.after.id === som.microfone?.atual?.id);

  function botoes(som) {
    if (!bridge?.somReiniciar) return '';
    const botao = (acao, texto) => `<button type="button" class="btn sm" data-som="${acao}"${ocupado ? ' disabled' : ''}>${escapeHtml(texto)}</button>`;
    const troca = trocado(som);
    return [
      som.microfone?.para ? botao('microfone', t(`${O}.botao.microfone`, { microfone: som.microfone.para.nome })) : '',
      troca ? botao('voltar', t(`${O}.botao.voltar`, { microfone: troca.before.nome })) : '',
      ['ok', 'parado'].includes(som.servico) ? botao('reiniciar', t(`${O}.botao.reiniciar`)) : ''
    ].join('');
  }

  async function usar({ atual, para }) {
    if (!await bridge.somMicrofone(para.id)) return t(`${O}.resultado.microfoneFalhou`);
    const [before, after] = [atual, para].map(({ id, nome }) => ({ id, nome }));
    Nexo.journal.record({ actionId: 'microfone', title: t(`${O}.diario`), risk: 'baixo', reversible: true, before, after, detail: `${before.nome} → ${after.nome}` });
    Nexo.emit('journal');
    return t(`${O}.resultado.microfone`, { microfone: after.nome });
  }

  async function reiniciar() {
    const feito = await bridge.somReiniciar();
    if (feito.motivo !== 'recusou') recordActivity('som-reiniciado', t(`${O}.resultado.${feito.motivo || 'reiniciou'}`));
    return t(`${O}.resultado.${feito.motivo || 'reiniciou'}`);
  }

  /** aoMudar: lê o som de novo e redesenha o cartão. */
  async function clicou(acao, som, aoMudar) {
    if (ocupado) return;
    ocupado = true;
    try {
      if (acao === 'voltar') { await Nexo.revertJournal(trocado(som).id); return; } // o Diário já mostra a frase dele
      showToast(await (acao === 'microfone' ? usar(som.microfone) : reiniciar()));
    } catch (error) { showToast(error.message); } finally {
      ocupado = false;
      await aoMudar();
    }
  }

  Nexo.somDoPc = { desfazer: (entry) => bridge.somMicrofone(entry.before.id) };
  window.NexoSomDoPc = { botoes, clicou, ler };
})();
