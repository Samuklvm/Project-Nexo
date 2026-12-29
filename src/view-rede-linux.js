/*
 * Os ajustes da rede no Linux, embaixo do teste da internet cheia (v0.11.21, itens 24 e 71). Cada um diz se dá para
 * usar neste PC, e por quê; o botão pede a senha, mede, e só deixa ligado se melhorou.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const box = document.getElementById('rede-linux');
  const bridge = desktopBridge;
  if (!box || !bridge?.linuxNetwork) return;
  const { fmtNumber } = window.NexoI18n;
  const PECAS = {
    fila: { titulo: () => t('cortex.net.filaTitulo'), explica: () => t('cortex.net.filaExplica'), botao: () => t('cortex.net.filaOrganizar'), confirmar: () => t('cortex.net.filaConfirmar') },
    envio: { titulo: () => t('cortex.net.envioTitulo'), explica: () => t('cortex.net.envioExplica'), botao: () => t('cortex.net.envioTestar'), confirmar: () => t('cortex.net.envioConfirmar') },
    avisos: { titulo: () => t('cortex.net.avisosTitulo'), explica: () => t('cortex.net.avisosExplica'), botao: () => t('cortex.net.avisosTestar'), confirmar: () => t('cortex.net.avisosConfirmar') }
  };
  const PORQUE = {
    fila: {
      'sem-tc': () => t('cortex.net.filaSemTc'), virtual: () => t('cortex.net.placaVirtual'), alguem: () => t('cortex.net.filaDeAlguem'),
      notebook: () => t('cortex.net.filaNotebook'), 'sem-teste': () => t('cortex.net.filaSemTeste'), boa: () => t('cortex.net.filaBoa')
    },
    envio: { 'sem-bbr': () => t('cortex.net.envioSemBbr'), ja: () => t('cortex.net.envioJa'), 'sem-teste': () => t('cortex.net.filaSemTeste'), boa: () => t('cortex.net.filaBoa') },
    avisos: {
      'sem-fio': () => t('cortex.net.avisosSemFio'), virtual: () => t('cortex.net.placaVirtual'), 'sem-ethtool': () => t('cortex.net.avisosSemEthtool'),
      'nao-tem': () => t('cortex.net.avisosNaoTem'), ja: () => t('cortex.net.avisosJa')
    }
  };
  /** O jeito de enviar é a saída de quem não pode ter a fila: com ela à mão, nem aparece. */
  const pecas = () => ['fila', 'envio', 'avisos'].filter((peca) => agora?.[peca].porque !== 'fila');
  let agora = null;
  let ocupada = '';
  const ditos = {}; // o que a última medição de cada peça disse

  function situacao(peca) {
    const { estado, porque, item } = agora[peca];
    if (estado === 'nao') return PORQUE[peca][porque]();
    if (estado !== 'ligada') return '';
    if (peca === 'avisos') return t('cortex.net.avisosLigado');
    if (peca === 'envio') return t('cortex.net.envioLigado');
    return item.mbps ? t('cortex.net.filaLigada', { mbps: fmtNumber(item.mbps, { maximumFractionDigits: 1 }) }) : t('cortex.net.filaLigadaSemConta');
  }

  function linha(peca) {
    const { estado } = agora[peca];
    const { titulo, explica, botao } = PECAS[peca];
    const notas = [situacao(peca), ditos[peca]].filter(Boolean).map((nota) => `<p>${escapeHtml(nota)}</p>`).join('');
    const rotulo = estado === 'ligada' ? t('cortex.net.redeDesfazer') : botao();
    const acao = estado === 'nao' ? '' : `<button class="btn sm" type="button" data-rede="${peca}">${escapeHtml(rotulo)}</button>`;
    return `<div class="net-fix"><div><b>${escapeHtml(titulo())}</b><p class="muted">${escapeHtml(explica())}</p>${notas}</div>${acao}</div>`;
  }

  /** O PC reiniciou desde então: a mudança já saiu sozinha, e o Diário deixa de dizer que ela vale. */
  function fecharVelhas() {
    const vale = pecas().filter((peca) => agora?.[peca].estado === 'ligada').map((peca) => `${peca} ${agora[peca].item.boot}`);
    const velhas = Nexo.journal.list().filter((e) => e.actionId === 'rede-linux' && e.status === 'applied' && !vale.includes(`${e.before.item.peca} ${e.before.item.boot}`));
    for (const { id } of velhas) Nexo.journal.markReverted(id, t('cortex.net.redeSaiuSozinha'));
    if (velhas.length) Nexo.emit('journal');
  }

  function render() {
    box.hidden = !agora;
    if (!agora) return;
    box.innerHTML = pecas().map(linha).join('');
    if (!ocupada) return;
    for (const botao of box.querySelectorAll('[data-rede]')) {
      botao.disabled = true;
      if (botao.dataset.rede === ocupada) setButtonBusy(botao, true, t('cortex.net.redeMedindo'));
    }
  }
  async function ler() {
    const lido = await bridge.linuxNetwork().catch(() => undefined);
    if (lido === undefined) return; // não deu para ler: fica o que estava
    agora = lido;
    if (agora) fecharVelhas();
    render();
  }

  async function testar(peca) {
    const { titulo, confirmar, botao } = PECAS[peca];
    const authorization = t('cortex.net.redeAutorizacao');
    if (!await Nexo.confirm({ title: titulo(), body: confirmar(), confirmLabel: botao() })) return;
    const r = await bridge.testLinuxNetwork(peca);
    if (r.parado) { ditos[peca] = t('cortex.net.redeParado'); return; }
    ditos[peca] = `${r.resumo} ${t(r.ficou ? 'cortex.net.redeFicou' : 'cortex.net.redeNaoFicou')}`;
    if (!r.ficou) return;
    Nexo.journal.record({ actionId: 'rede-linux', title: titulo(), risk: 'moderado', reversible: true, authorization, before: { item: r.item }, ganhos: [{ tipo: peca === 'avisos' ? 'roteador' : 'envio', antes: r.antes, depois: r.depois }], detail: `${r.resumo} ${t('cortex.net.redeAteReiniciar')}` });
    Nexo.emit('journal');
  }
  /** Pelo botão daqui ou pelo Diário: quem chama marca a linha. */
  async function desfazer(item) {
    const { ok } = await bridge.undoLinuxNetwork(item);
    delete ditos[item.peca];
    void ler();
    return ok;
  }
  async function desligar(peca) {
    const { item } = agora[peca];
    if (!await desfazer(item)) return;
    const minhas = Nexo.journal.list().filter((e) => e.actionId === 'rede-linux' && e.status === 'applied' && e.before.item.peca === peca);
    for (const { id } of minhas) Nexo.journal.markReverted(id, t('activity.valorAnteriorVolta'));
    Nexo.emit('journal');
  }

  box.addEventListener('click', (event) => {
    const peca = event.target.closest('[data-rede]')?.dataset.rede;
    if (!peca || ocupada) return;
    const ligada = agora[peca].estado === 'ligada';
    ocupada = peca;
    render();
    void (ligada ? desligar(peca) : testar(peca))
      .catch((error) => { ditos[peca] = error.message || t('cortex.net.naoDeuMedirRede'); })
      .finally(() => { ocupada = ''; render(); return ler(); });
  });
  Nexo.on('sala', (parte) => { if (parte === 'saude' && !ocupada) void ler(); });
  Nexo.redeLinux = { desfazer: (entry) => desfazer(entry.before.item), ler };
})();
