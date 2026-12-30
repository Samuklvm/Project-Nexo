/*
 * A barra de instalação: parte de src/view-drivers.js (v0.11.21, itens 73 e 74). Fica embaixo da janela em qualquer tela enquanto um
 * driver baixa ou instala, e some quando não há nada em curso. No fim, um aviso só de reinício para tudo que foi instalado.
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/doca'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const { D, LIVE, TRABALHANDO, cancelar, downloads, ico, nameOf, porcento } = ctx;
  const doca = () => document.getElementById('drivers-doca');
  let depois = 0; // quantos reinícios a pessoa já deixou para depois: o aviso só volta se entrar mais um

  const INSTALANDO = { installing: 'drivers.instalandoNome' };
  /** O que aparece quando há vários: o que instala, depois o que baixa, depois a fila. */
  const PESO = ['installing', 'verifying', 'downloading', 'waiting', 'site', 'install-queued', 'queued'];
  const emCurso = () => [...downloads.values()].filter((dl) => TRABALHANDO.has(dl.phase)).sort((a, b) => PESO.indexOf(a.phase) - PESO.indexOf(b.phase));

  function conteudo(titulo, texto, pct, botoes, icone = 'i-down') {
    return `<span class="doca-ico">${ico(icone)}</span><div class="doca-texto"><strong>${escapeHtml(titulo)}</strong><span>${escapeHtml(texto)}</span></div><div class="doca-botoes">${botoes}</div>${pct === null ? '' : `<i class="doca-barra" data-css="--pct: ${pct.toFixed(1)}%"></i>`}`;
  }
  function doLote() {
    const { bulk } = ctx;
    const total = bulk.ids.length;
    const dl = downloads.get(bulk.current);
    let parte = bulk.phase === 'install' ? 0.5 : 0; // baixar é metade do passo
    let medida = '';
    if (dl?.phase === 'downloading') { parte = porcento(dl) / 200; medida = D.progressText(dl); }
    if (dl?.espera && dl.phase !== 'downloading') medida = D.phaseText(dl);
    const acao = bulk.current ? t(bulk.phase === 'install' ? 'drivers.instalandoNome' : 'drivers.baixandoNome', { nome: nameOf(bulk.current) }) : t('drivers.terminando');
    const texto = [bulk.stop ? t('drivers.docaParando') : acao, medida, bulk.failed.length ? tp('drivers.naoForam', bulk.failed.length) : ''].filter(Boolean).join(' · ');
    const parar = `<button class="btn sm ghost" type="button" data-driver-bulk-stop${bulk.stop ? ' disabled' : ''}>${escapeHtml(t(bulk.stop ? 'drivers.parando' : 'drivers.pararDepoisDeste'))}</button>`;
    return conteudo(t('drivers.atualizandoTudoPasso', { step: Math.min(bulk.index + 1, total), total }), texto, ((bulk.index + parte) / Math.max(1, total)) * 100, parar);
  }
  function doDownload(lista) {
    const [dl] = lista;
    const segurando = dl.phase === 'install-queued'; // pronto, mas com outro na frente ou um jogo aberto
    const titulo = t(segurando ? 'drivers.docaPronto' : INSTALANDO[dl.phase] || 'drivers.baixandoNome', { nome: nameOf(dl.id) });
    const texto = [D.phaseText(dl), lista.length > 1 ? tp('drivers.docaMais', lista.length - 1) : ''].filter(Boolean).join(' · ');
    return conteudo(titulo.charAt(0).toUpperCase() + titulo.slice(1), texto, dl.phase === 'downloading' || dl.phase === 'waiting' ? porcento(dl) : 100, LIVE.has(dl.phase) || segurando ? cancelar(dl.id, dl.phase) : '');
  }
  function doReinicio(quantos) {
    const botoes = `<button class="btn sm ghost" type="button" data-driver-depois>${escapeHtml(t('drivers.docaDepois'))}</button><button class="btn sm primary" type="button" data-driver-reiniciar>${escapeHtml(t('drivers.docaReiniciar'))}</button>`;
    return conteudo(t('drivers.docaReinicie'), tp('drivers.docaEsperam', quantos), null, botoes, 'i-refresh');
  }
  function desenho(esperam) {
    if (ctx.bulk) return doLote();
    const lista = emCurso();
    if (lista.length) return doDownload(lista);
    return esperam > depois ? doReinicio(esperam) : '';
  }
  let quadro = 0;
  function renderDoca() {
    if (quadro) return; // vários avisos de progresso no mesmo quadro viram um desenho só
    quadro = requestAnimationFrame(() => {
      quadro = 0;
      const box = doca();
      if (!box) return;
      const esperam = ctx.esperando().size;
      if (!esperam) depois = 0;
      const html = desenho(esperam);
      // Com o foco num botão da barra, só o texto e o andamento mudam: trocar o botão tiraria o foco do teclado.
      const foco = box.contains(document.activeElement) ? document.activeElement.getAttributeNames().find((a) => a.startsWith('data-driver')) : null;
      box.hidden = !html;
      document.body.classList.toggle('com-doca', Boolean(html));
      if (box.dataset.html === html) return;
      box.dataset.html = html;
      box.innerHTML = html;
      if (foco) box.querySelector(`[${foco}]`)?.focus();
    });
  }
  Object.assign(ctx, { deixarParaDepois: () => { depois = ctx.esperando().size; renderDoca(); }, renderDoca });
};
