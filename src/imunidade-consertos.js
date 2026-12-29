/*
 * Imunidade, na sala Saúde · o conserto com um clique para a atualização do Windows que falha em círculo (0.11.21, item 48).
 * Um passo de cada vez: consertar os arquivos do Windows (ou abrir espaço), tentar a atualização de novo e, se ela voltar a
 * falhar, a recuperação do próprio Windows. Quem conserta é electron/heal/os-integrity.cjs; o próximo passo vem da regra pura
 * (saida, em src/cortex/imunidade-windows.js).
 *
 * window.NexoConsertos = { ler(), linhas(casos), botoes(casos), clicou(botao) }
 */
(function () {
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  const W = window.NexoImunidadeWindows;
  const { t, tp } = window.NexoI18n;
  const O = 'imunidade.conserto';
  const PERGUNTAR_MS = 3000;
  const SEM_FONTE = '0x800f081f';
  const PAGINA = { tentar: 'windowsupdate', recuperar: 'recovery' };
  let estado = { rodando: null, ultimo: null };

  function texto(feito) {
    if (feito.resultado === 'sobrou') return tp(`${O}.resultado.sobrou`, feito.sobraram);
    if (feito.resultado === 'falhou') return feito.codigo ? t(`${O}.resultado.${feito.codigo === SEM_FONTE ? 'falhouSemFonte' : 'falhouCodigo'}`, { codigo: feito.codigo }) : t(`${O}.resultado.falhou`);
    return `${t(`${O}.resultado.${feito.resultado}`)}${feito.reiniciar ? ` ${t(`${O}.reinicie`)}` : ''}`;
  }

  async function ler() {
    if (!bridge?.consertosVer) return;
    try { estado = (await bridge.consertosVer()).windows; } catch { /* fica com o que já sabia */ }
  }

  /** As frases do cartão: em que passo está, ou o que o próximo botão faz e como terminou o último conserto. */
  function linhas(casos) {
    if (estado.rodando) return [{ nivel: 'info', texto: t(`${O}.passo.${estado.rodando.passo || 'esperando'}`) }];
    const passo = W.saida(casos, estado.ultimo);
    if (!passo) return [];
    const deAgora = ['tentar', 'recuperar'].includes(passo) ? [{ nivel: 'info', texto: texto(estado.ultimo) }] : [];
    return [...deAgora, { nivel: 'info', texto: t(`${O}.explica.${passo}`) }];
  }

  function botoes(casos) {
    if (!bridge?.consertarWindows || estado.rodando) return '';
    const passo = W.saida(casos, estado.ultimo);
    return passo ? `<button type="button" class="btn sm primary" data-conserto="${passo}">${t(`${O}.botao.${passo}`)}</button>` : '';
  }

  /** aoMudar: redesenha o cartão a cada passo. Devolve a frase do fim. */
  async function consertar(modo, aoMudar) {
    estado = { ...estado, rodando: { modo, passo: null } };
    aoMudar();
    const timer = setInterval(() => { ler().then(aoMudar); }, PERGUNTAR_MS);
    try {
      const feito = await bridge.consertarWindows(modo);
      if (!['recusou', 'reiniciar-antes', 'ja-esta'].includes(feito.resultado)) recordActivity('conserto-do-windows', texto(feito));
      return texto(feito);
    } catch (error) { return error.message; } finally {
      clearInterval(timer);
      await ler();
      aoMudar();
    }
  }

  async function clicou(passo, aoMudar) {
    if (PAGINA[passo]) { await bridge.openWindowsSettings(PAGINA[passo]); return; }
    showToast(await consertar(passo, aoMudar));
  }

  window.NexoConsertos = { botoes, clicou, ler, linhas };
})();
