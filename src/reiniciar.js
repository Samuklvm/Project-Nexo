/*
 * Reiniciar o PC pela tela (0.11.19, itens 58 e 59): antes, mostra o que está esperando o reinício e o que se perderia
 * (chamada, arquivo sem salvar, teste no meio); depois, a contagem com "Não reiniciar". Quem decide é a pessoa.
 *
 * Nexo.reiniciarPC({ titulo, texto, seguir, contagem, direto }) → { ok } | { cancelado } | { declined }
 *   seguir    o pedido ao processo principal; o padrão é o reinício comum (recebe { mesmoAssim })
 *   contagem  false quando a própria tela já mostra o tempo que falta (teste com reinício)
 *   direto    a pessoa já confirmou em outra janela: só pergunta de novo se algo se perderia
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  if (!bridge?.restartComputer) return;
  const lista = (nomes) => window.NexoI18n.fmtList(nomes);

  const MOTIVOS = {
    componentes: () => t('cortex.reinicio.motivo.componentes'), atualizacao: () => t('cortex.da.falha.windowsUpdatePediuReinicio'),
    nome: () => t('cortex.reinicio.motivo.nome'), instalador: () => t('cortex.reinicio.motivo.instalador'),
    arquivos: () => t('cortex.reinicio.motivo.arquivos'), nucleo: () => t('cortex.reinicio.motivo.nucleo')
  };
  /** O que cada portão tem a dizer. Um portão livre fica calado. */
  const PORTOES = {
    energia: ({ nomes }) => (nomes.length ? t('cortex.reinicio.portao.energiaNomes', { nomes: lista(nomes) }) : t('cortex.reinicio.portao.energia')),
    audio: ({ nomes, detalhe }) => (detalhe === 'microfone' ? t('cortex.reinicio.portao.microfone', { nomes: lista(nomes) }) : t('cortex.reinicio.portao.som', { nomes: lista(nomes) })),
    arquivos: ({ nomes, detalhe }) => (detalhe === 'marca' ? t('cortex.reinicio.portao.arquivos', { nomes: lista(nomes) }) : t('cortex.reinicio.portao.protegida')),
    testes: () => t('cortex.reinicio.portao.testes')
  };
  const SEM_LER = {
    energia: () => t('cortex.reinicio.semLer.energia'), audio: () => t('cortex.reinicio.semLer.audio'), arquivos: () => t('cortex.reinicio.semLer.arquivos')
  };

  function linhas(info) {
    const ditos = { bloqueado: [], aviso: [], desconhecido: [] };
    for (const portao of info.portoes || []) {
      const texto = portao.estado === 'desconhecido' ? SEM_LER[portao.id] : PORTOES[portao.id];
      if (Object.hasOwn(ditos, portao.estado) && texto) ditos[portao.estado].push(texto(portao));
    }
    return ditos;
  }

  function corpo(info, texto) {
    const itens = (textos, classe) => (textos.length ? `<ul class="${classe}">${textos.map((linha) => `<li>${escapeHtml(linha)}</li>`).join('')}</ul>` : '');
    const paragrafo = (linha) => `<p>${escapeHtml(linha)}</p>`;
    const motivos = (info.motivos || []).map((id) => MOTIVOS[id]?.()).filter(Boolean);
    const ditos = linhas(info);
    const partes = [];
    if (texto) partes.push(paragrafo(texto));
    if (motivos.length) partes.push(paragrafo(t('cortex.reinicio.esperando')), itens(motivos, 'reinicio-motivos'));
    if (ditos.bloqueado.length) partes.push(paragrafo(t('cortex.reinicio.antes')), itens(ditos.bloqueado, 'notes'));
    const avisos = [...ditos.aviso, ...ditos.desconhecido];
    if (avisos.length) partes.push(paragrafo(t('cortex.reinicio.confira')), itens(avisos, 'reinicio-avisos'));
    if (!ditos.bloqueado.length && !avisos.length && info.portoes?.length) partes.push(paragrafo(t('cortex.reinicio.nadaSePerde')));
    if (info.voltam?.length) partes.push(paragrafo(t('cortex.reinicio.voltam', { nomes: lista(info.voltam) })));
    return partes.join('');
  }

  /** A pergunta. Responde true, com { mesmoAssim }, ou null se a pessoa deixou para depois. */
  async function perguntar({ titulo, texto, info }) {
    const depois = (tone) => ({ id: 'depois', label: t('cortex.conserto.fazerDepois'), tone });
    const janela = Nexo.dialog({ title: titulo, wide: true, html: `<p>${escapeHtml(t('cortex.reinicio.conferindo'))}</p>`, actions: [depois()] });
    let visto = info;
    let fechou = false;
    void janela.done.then(() => { fechou = true; });
    async function conferir() {
      janela.setBody(`<p>${escapeHtml(t('cortex.reinicio.conferindo'))}</p>`);
      janela.setActions([depois()]);
      visto = await bridge.rebootInfo().catch(() => null) || { livre: true, portoes: [] };
      if (!fechou) mostrar();
    }
    function mostrar() {
      janela.setBody(corpo(visto, texto));
      janela.setActions([
        depois(visto.livre ? undefined : 'primary'), // com algo a perder, o Enter deixa para depois
        ...(visto.livre ? [] : [{ id: 'conferir', label: t('drivers.conferirNovo'), keepOpen: true, onClick: () => { void conferir(); } }]),
        { id: 'sim', label: visto.livre ? t('cortex.reboot.reiniciar') : t('cortex.reinicio.mesmoAssim'), tone: visto.livre ? 'primary' : 'danger' }
      ]);
    }
    if (visto) mostrar(); else await conferir();
    return await janela.done === 'sim' ? { mesmoAssim: !visto.livre } : null;
  }

  /** A contagem, com a saída à mão. Quem reinicia é o processo principal; aqui só se mostra o tempo. */
  async function contar(at) {
    const falta = () => Math.max(0, Math.ceil((at - Date.now()) / 1000));
    const titulo = () => (falta() ? t('cortex.reinicio.faltam', { segundos: falta() }) : t('cortex.reinicio.agora'));
    const janela = Nexo.dialog({
      title: titulo(), html: `<p>${escapeHtml(t('cortex.reinicio.windowsPergunta'))}</p>`, dismissible: false,
      actions: [{ id: 'nao', label: t('cortex.reboot.naoReiniciarAgora'), tone: 'primary' }]
    });
    const relogio = setInterval(() => {
      janela.setTitle(titulo());
      if (!falta()) { clearInterval(relogio); janela.close('foi'); }
    }, 250);
    const resposta = await janela.done;
    clearInterval(relogio);
    if (resposta === 'foi') return { ok: true };
    await bridge.abortRestart();
    return { cancelado: true };
  }

  Nexo.reiniciarPC = async function reiniciarPC({ titulo, texto = '', seguir = (opcoes) => bridge.restartComputer(opcoes), contagem = true, direto = false }) {
    let resposta = direto ? await seguir({}) : null;
    while (!resposta || resposta.bloqueado) {
      const sim = await perguntar({ titulo, texto, info: resposta });
      if (!sim) return { cancelado: true };
      resposta = await seguir(sim);
    }
    if (resposta.peloSistema) showToast(t('cortex.reinicio.peloSistema'));
    if (contagem && resposta.at) return contar(resposta.at);
    return resposta;
  };

  bridge.onRestartFailed?.((aviso) => showToast(aviso?.message || t('cortex.otim.naoConseguiReiniciar')));
})();
