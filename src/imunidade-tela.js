/*
 * Imunidade, na sala Saúde · o cartão da tela presa em 60 Hz (0.11.21, A8): usar a maior taxa que ela aceita, com 15 s para
 * confirmar e volta aqui e no Diário. Quem devolve a taxa sozinho é o coletor (sensor-host/Telas.cs), não esta janela: se a
 * tela ficar preta, basta não fazer nada. Quando a tela conta como presa é de src/cortex/imunidade-tela.js.
 *
 * window.NexoTelaDoPc = { ler(), botoes(tela), clicou(id, tela, aoMudar) }
 */
(function () {
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  const { t } = window.NexoI18n;
  const O = 'imunidade.telas';
  const SEGUNDOS = 15; // os mesmos do coletor
  let ocupado = false;

  async function ler() {
    if (!bridge?.telaVer) return null;
    try { return await bridge.telaVer(); } catch { return null; }
  }

  const botoes = (tela) => (tela.troca ? tela.presas : []).map(({ id, nome, hzMax }) => {
    const texto = t(`${O}.${tela.presas.length > 1 ? 'usarNa' : 'usar'}`, { hz: hzMax, tela: nome });
    return `<button type="button" class="btn sm" data-tela="${escapeHtml(id)}"${ocupado ? ' disabled' : ''}>${escapeHtml(texto)}</button>`;
  }).join('');

  /** true só quando a pessoa disse que está vendo. O foco começa em "Voltar": um Enter no escuro não grava a taxa. */
  async function estaVendo({ nome, hzMax }) {
    let faltam = SEGUNDOS;
    const corpo = () => `<p>${escapeHtml(plural(`${O}.confirmar`, faltam, { tela: nome, hz: hzMax }))}</p>`;
    const janela = Nexo.dialog({ title: t(`${O}.pergunta`), html: corpo(), actions: [{ id: 'manter', label: t(`${O}.manter`) }, { id: 'voltar', label: t(`${O}.voltar`) }] });
    const relogio = setInterval(() => {
      faltam -= 1;
      if (faltam > 0) janela.setBody(corpo()); else janela.close('voltar');
    }, 1000);
    const resposta = await janela.done;
    clearInterval(relogio);
    return resposta === 'manter';
  }

  async function usar(presa) {
    const { id, nome, hz, hzMax } = presa;
    if (!await bridge.telaTrocar(id, hzMax)) return t(`${O}.naoAceitou`, { hz: hzMax });
    if (!await bridge.telaResponder(await estaVendo(presa))) return t(`${O}.voltou`, { hz });
    Nexo.journal.record({ actionId: 'tela-hz', title: t(`${O}.diario`), risk: 'baixo', reversible: true, before: { id, hz }, after: { id, hz: hzMax }, detail: t(`${O}.mudou`, { tela: nome, antes: hz, depois: hzMax }) });
    Nexo.emit('journal');
    return t(`${O}.pronto`, { tela: nome, hz: hzMax });
  }

  /** aoMudar: lê as telas de novo e redesenha o cartão. */
  async function clicou(id, tela, aoMudar) {
    if (ocupado) return;
    ocupado = true;
    try { showToast(await usar(tela.presas.find((presa) => presa.id === id))); } catch (error) { showToast(error.message); } finally {
      ocupado = false;
      await aoMudar();
    }
  }

  // Voltar para a taxa em que a tela já estava não precisa de confirmação.
  Nexo.telaDoPc = { desfazer: async ({ before }) => await bridge.telaTrocar(before.id, before.hz) && bridge.telaResponder(true) };
  window.NexoTelaDoPc = { botoes, clicou, ler };
})();
