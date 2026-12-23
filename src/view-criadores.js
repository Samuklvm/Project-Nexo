/*
 * "Espaço de quem cria e programa", na sala Saúde: os caches de edição parados (com a lista antes de apagar), os caches de
 * programação que podem ir para outro disco e, no Linux, o que deixa compilar mais rápido.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const run = document.getElementById('criadores-ver');
  const box = document.getElementById('criadores-lista');
  if (!run || !box) return;
  const { fmtBytes, fmtPercent } = window.NexoI18n;
  const CHEIO = 0.8;
  const VALE_BYTES = 10e9;
  let visto = null;

  const linha = (titulo, texto, botao = '') => `<li class="net-fix"><div><b>${escapeHtml(titulo)}</b>${[].concat(texto).filter(Boolean).map((p) => `<p class="muted">${escapeHtml(p)}</p>`).join('')}</div>${botao}</li>`;
  const grupo = (titulo, linhas) => (linhas.length ? `<div class="net-fixes"><h4>${escapeHtml(titulo)}</h4><ul class="criadores-itens">${linhas.join('')}</ul></div>` : '');

  function deEdicao(c) {
    const cheio = c.lugares.find((l) => l.uso > CHEIO);
    const textos = [
      c.parados.arquivos ? plural('cortex.criadores.parados', c.parados.arquivos, { tamanho: fmtBytes(c.parados.bytes) }) : t('cortex.criadores.semParados'),
      cheio && t('cortex.criadores.discoCheio', { disco: cheio.disco, uso: fmtPercent(cheio.uso) }),
      c.parados.arquivos && c.aberto && t('cortex.criadores.fecheAntes')
    ];
    const botao = c.parados.arquivos ? `<button class="btn sm" type="button" data-criadores-limpar="${escapeHtml(c.id)}"${c.aberto === false ? '' : ' disabled'}>${escapeHtml(t('cortex.criadores.verELimpar'))}</button>` : '';
    return linha(`${c.nome} · ${fmtBytes(c.bytes)}`, textos, botao);
  }

  function pesado(c) {
    const tamanho = c.parcial ? t('cortex.criadores.peloMenos', { tamanho: fmtBytes(c.bytes) }) : fmtBytes(c.bytes);
    const textos = [c.pasta, c.mudada && t('cortex.criadores.jaMudada', { variavel: c.variavel }), c.comando && t(c.inteira ? 'cortex.criadores.mudarInteira' : 'cortex.criadores.mudar'), c.comando];
    const botao = c.comando ? `<button class="btn sm" type="button" data-criadores-copiar="${escapeHtml(c.id)}">${escapeHtml(t('cortex.criadores.copiar'))}</button>` : '';
    return linha(`${c.nome} · ${tamanho}`, textos, botao);
  }

  function compilar(c) {
    if (!c) return [];
    const itens = [c.cache ? linha(t('cortex.criadores.temCache', { nome: c.cache }), t('cortex.criadores.temCacheTexto')) : linha(t('cortex.criadores.semCache', { nome: c.sugerir }), t('cortex.criadores.semCacheTexto'))];
    if (c.tmpfs) itens.push(linha(t('cortex.criadores.memoria', { pasta: c.tmpfs.pasta }), t('cortex.criadores.memoriaTexto', { espera: fmtPercent(c.espera / 100), livre: fmtBytes(c.tmpfs.livre) })));
    else if (c.disco) itens.push(linha(t(c.disco === 'segura' ? 'cortex.criadores.discoSegura' : 'cortex.criadores.discoCalmo'), t(c.disco === 'segura' ? 'cortex.criadores.discoSeguraTexto' : 'cortex.criadores.discoCalmoTexto')));
    return itens;
  }

  /** O que falta para cada Dev Drive andar rápido ou, sem nenhum, se vale a pena criar um. */
  function devDrives(dev, pesados) {
    if (!dev) return [];
    const total = pesados.reduce((soma, c) => soma + c.bytes, 0);
    if (!dev.drives.length) return dev.cabe && total >= VALE_BYTES ? [linha(t('cortex.criadores.devCriar'), [t('cortex.criadores.devCriarTexto', { tamanho: fmtBytes(total) }), t('cortex.criadores.devCriarComo')])] : [];
    return dev.drives.map((d) => {
      const textos = [!d.confiavel && t('cortex.criadores.devSemConfianca', { disco: `${d.letra}:` }), dev.defender.antigo && t('cortex.criadores.devAntigo'), dev.defender.rapido === false && t('cortex.criadores.devLento'), dev.empresa && t('cortex.criadores.devEmpresa')].filter(Boolean);
      const bom = d.confiavel && dev.defender.rapido === true;
      return linha(`Dev Drive ${d.letra}: · ${fmtBytes(d.tamanho)}`, textos.length || !bom ? textos : t('cortex.criadores.devBom'));
    });
  }

  function render() {
    const partes = [
      grupo(t('cortex.criadores.grupoEdicao'), visto.edicao.map(deEdicao)),
      grupo(t('cortex.criadores.grupoProgramar'), visto.pesados.map(pesado)),
      grupo(t('cortex.criadores.grupoDev'), devDrives(visto.devDrive, visto.pesados)),
      grupo(t('cortex.criadores.grupoCompilar'), compilar(visto.compilacao))
    ].join('');
    box.innerHTML = partes || `<p class="muted">${escapeHtml(t('cortex.criadores.nada'))}</p>`;
  }

  async function ver() {
    if (!bridge?.creatorCaches) { showToast(t('cortex.net.disponivelAplicativoDesktop')); return; }
    setButtonBusy(run, true, t('cortex.criadores.medindo'));
    try { visto = await bridge.creatorCaches(); render(); }
    catch (error) { box.innerHTML = `<p class="notes-line">${escapeHtml(error.message)}</p>`; }
    finally { setButtonBusy(run, false); }
  }

  async function limpar(id, botao) {
    const c = visto?.edicao.find((item) => item.id === id);
    if (!c) return;
    const confirmado = await Nexo.confirm({
      title: t('cortex.criadores.confirmarTitulo', { nome: c.nome }), body: plural('cortex.criadores.confirmarTexto', c.parados.arquivos, { tamanho: fmtBytes(c.parados.bytes) }),
      items: c.exemplos.map((e) => plural('cortex.criadores.exemplo', e.dias, { nome: e.nome, tamanho: fmtBytes(e.bytes) })), confirmLabel: t('cortex.criadores.limpar')
    });
    if (!confirmado) return;
    setButtonBusy(botao, true, t('cortex.criadores.limpando'));
    try {
      const feito = await bridge.cleanCreatorCache(id);
      const saiu = feito.ok ? plural('cortex.criadores.limpou', feito.arquivos, { tamanho: fmtBytes(feito.bytes) }) : '';
      showToast(saiu || t(feito.motivo === 'aberto' ? 'cortex.criadores.fecheAntes' : 'cortex.criadores.naoDeu'));
      if (saiu) recordActivity('limpeza-segura', `${c.nome}: ${saiu}`);
      await ver();
    } catch (error) { showToast(error.message); setButtonBusy(botao, false); }
  }

  async function copiar(id) {
    await bridge.copyText(visto.pesados.find((c) => c.id === id).comando);
    showToast(t('cortex.criadores.copiado'));
  }

  run.addEventListener('click', () => { void ver(); });
  box.addEventListener('click', (event) => {
    const botao = event.target.closest('button');
    if (botao?.dataset.criadoresLimpar) void limpar(botao.dataset.criadoresLimpar, botao);
    if (botao?.dataset.criadoresCopiar) void copiar(botao.dataset.criadoresCopiar);
  });
})();
