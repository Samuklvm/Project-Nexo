/*
 * Saúde · Início com o sistema (0.11.19, item 62; a conta mora em electron/perf/boot-optimizer.cjs e inicio-ab.cjs).
 * No Windows a lista diz o que está parado há 14 dias ou mais e quanto cada programa segurou o início, segundo o próprio
 * Windows. Tirar do início é um clique, entra no Diário e volta por lá; uns inícios depois, a tela diz se o PC passou a
 * ligar mais rápido (0.11.21, item 14). No Linux, a lista e o que segurou o último início, só para ler.
 */
(function () {
  const i18n = window.NexoI18n;
  const t = i18n.t;
  const bridge = desktopBridge;
  const lista = document.getElementById('startup-list');
  const resumo = document.getElementById('startup-resumo');
  const caixa = document.getElementById('startup-teste');
  let dados = null;
  let ocupado = false;

  const segundos = (ms) => i18n.fmtNumber(ms / 1000, { style: 'unit', unit: 'second', maximumFractionDigits: ms < 10000 ? 1 : 0 });
  const vazia = (chave) => { lista.innerHTML = `<li class="empty">${escapeHtml(t(chave))}</li>`; };
  const botao = (acao, texto, tom = '') => `<button class="btn sm ${tom}" type="button" data-inicio="${acao}"${ocupado ? ' disabled' : ''}>${escapeHtml(texto)}</button>`;

  function linhaDoResumo({ conta, dias, diasPrecisa, ultimoMs, costumeMs, itens, valeu }) {
    const frases = [];
    if (ultimoMs) frases.push(costumeMs ? t('cortex.inicio.ultimoECostume', { ultimo: segundos(ultimoMs), costume: segundos(costumeMs) }) : t('cortex.inicio.ultimo', { ultimo: segundos(ultimoMs) }));
    if (valeu) frases.push(fraseDoResultado(valeu));
    if (!conta) frases.push(t('cortex.inicio.semConta'));
    else if (dias < diasPrecisa) frases.push(t('cortex.inicio.observando', { dia: dias, total: diasPrecisa }));
    else if (itens.length && !itens.some((item) => item.dias !== null)) frases.push(t('cortex.inicio.nadaParado'));
    return frases.join(' ');
  }
  /** Tirar programas do início ajudou? O ganho medido vai também para a linha do Diário. */
  function fraseDoResultado({ id, at, nomes, antes, depois, ajudou }) {
    const quem = { nomes: i18n.fmtList(nomes.slice(0, 4)), data: i18n.fmtDate(at, { day: 'numeric', month: 'long' }) };
    if (!ajudou) return t('cortex.inicio.naoMudou', quem);
    const linha = Nexo.journal.list().find((e) => e.actionId === 'opt-run' && e.status === 'applied' && e.before?.runId === id);
    if (linha && !linha.ganhos?.length) { Nexo.journal.update(linha.id, { ganhos: [{ tipo: 'inicio', antes, depois }] }); Nexo.emit('journal'); }
    return t('cortex.inicio.ajudou', { ...quem, antes: segundos(antes), depois: segundos(depois) });
  }
  const ETAPA = { firmware: () => t('cortex.inicio.etapaPlacaMae'), loader: () => t('cortex.inicio.etapaMenu'), kernel: () => t('cortex.inicio.etapaNucleo'), initrd: () => t('cortex.inicio.etapaPreparo'), userspace: () => t('cortex.inicio.etapaServicos') };
  function resumoDoLinux({ totalMs, partes, seguraram }) {
    const etapas = partes.filter((p) => p.ms >= 100).map((p) => t('cortex.inicio.outro', { nome: ETAPA[p.id](), tempo: segundos(p.ms) }));
    const frases = [t('cortex.inicio.linuxLevou', { tempo: segundos(totalMs), etapas: i18n.fmtList(etapas) })];
    if (seguraram.length) frases.push(t('cortex.inicio.linuxSegurou', { lista: i18n.fmtList(seguraram.map((s) => t('cortex.inicio.outro', { nome: s.nome, tempo: segundos(s.ms) }))) }));
    return frases.join(' ');
  }
  const detalhe = ({ tipo, dias, atrasoMs }) => [tipo, dias === null ? '' : plural('cortex.inicio.paradoHa', dias), atrasoMs >= 100 ? t('cortex.inicio.segurou', { tempo: segundos(atrasoMs) }) : ''].filter(Boolean).join(' · ');
  function textoDoTeste({ ligado, fase, veredito, logins, maxPares, ganhoMs }) {
    if (fase === 'testando') return t('cortex.inicio.teste.andando', { feitos: logins, total: maxPares * 2 });
    if (ligado) return t('cortex.inicio.teste.ligado');
    if (fase !== 'fim' || veredito === 'parado') return t('cortex.inicio.teste.convite');
    return veredito === 'melhor' ? t('cortex.inicio.teste.melhor', { tempo: segundos(Math.max(0, ganhoMs)) }) : t(`cortex.inicio.teste.${veredito}`);
  }
  function pintarTeste(teste) {
    const testando = teste.fase === 'testando';
    caixa.hidden = Boolean(teste.naoCabe) && !testando; // onde não ajuda, nem aparece
    if (caixa.hidden) return;
    const ajudou = teste.fase === 'fim' && teste.veredito === 'melhor' && !teste.ligado;
    const acoes = [];
    if (testando) acoes.push(botao('parar', t('cortex.inicio.teste.parar'), 'ghost'));
    else if (!teste.ligado) {
      if (ajudou) acoes.push(botao('usar', t('cortex.inicio.teste.usar'), 'primary'));
      acoes.push(botao('comecar', t(teste.fase === 'fim' ? 'cortex.inicio.teste.deNovo' : 'cortex.inicio.teste.comecar'), ajudou ? 'ghost' : ''));
    }
    caixa.innerHTML = `<strong>${escapeHtml(t('cortex.inicio.teste.titulo'))}</strong><p class="muted">${escapeHtml(textoDoTeste(teste))}</p>${acoes.length ? `<div class="startup-acoes">${acoes.join('')}</div>` : ''}`;
  }
  function pintar() {
    const parados = dados.itens.filter((item) => item.dias !== null);
    resumo.textContent = linhaDoResumo(dados);
    resumo.hidden = !resumo.textContent;
    const outros = dados.outros.filter((o) => o.ms >= 1000).map((o) => t('cortex.inicio.outro', { nome: o.nome, tempo: segundos(o.ms) }));
    if (!dados.itens.length) vazia('cortex.opt.nenhumProgramaInicio');
    else {
      lista.innerHTML = dados.itens.map((item) => `<li${item.dias === null ? '' : ' class="parado"'}><span><strong title="${escapeHtml(item.nome)}">${escapeHtml(item.nome)}</strong><small>${escapeHtml(detalhe(item))}</small></span>${item.dias === null ? '' : `<button class="btn sm" type="button" data-tirar="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('cortex.plano.tirarInicio', { name: item.nome }))}"${ocupado ? ' disabled' : ''}>${escapeHtml(t('cortex.conserto.tirarInicio'))}</button>`}</li>`).join('')
        + (outros.length ? `<li class="outros"><small>${escapeHtml(t('cortex.inicio.outros', { lista: i18n.fmtList(outros) }))}</small></li>` : '');
    }
    const todos = document.getElementById('startup-tirar-todos');
    todos.hidden = parados.length < 2;
    todos.disabled = ocupado;
    todos.textContent = plural('cortex.inicio.tirarParados', parados.length);
    pintarTeste(dados.teste);
  }

  async function carregar() {
    if (!bridge?.listStartupItems) { vazia('cortex.opt.disponivelAplicativoDesktop'); return; }
    try {
      const lidos = await bridge.startupInsight();
      if (lidos.suportado) { dados = lidos; pintar(); return; }
      if (lidos.linux) { resumo.textContent = resumoDoLinux(lidos.linux); resumo.hidden = false; }
      const itens = await bridge.listStartupItems();
      if (!itens.length) { vazia('cortex.opt.nenhumProgramaInicio'); return; }
      lista.innerHTML = itens.map((item) => `<li><span><strong>${escapeHtml(item.name)}</strong><small title="${escapeHtml(item.command)}">${escapeHtml(item.command)}</small></span></li>`).join('');
    } catch { if (!dados) vazia('cortex.opt.naoFoiPossivelLer'); }
  }
  /** Trava os botões, faz e relê. O erro vira aviso: a lista de antes continua na tela. */
  async function fazer(acao) {
    if (ocupado || !dados) return;
    ocupado = true;
    pintar();
    try { await acao(); } catch (erro) { showToast(erro?.message || t('cortex.opt.naoFoiPossivelLer')); } finally { ocupado = false; }
    await carregar();
    if (dados) pintar();
  }

  async function tirar(ids) {
    const alvos = dados.itens.filter((item) => ids.includes(item.id));
    const admin = alvos.some((item) => item.admin);
    if (alvos.length > 1 && !await Nexo.confirm({
      title: plural('cortex.inicio.tirarParados', alvos.length), items: alvos.map((item) => item.nome), confirmLabel: t('cortex.conserto.tirarInicio'),
      body: `${t('cortex.inicio.continuamInstalados')} ${admin ? t('cortex.conserto.windowsPedePermissaoVez') : ''} ${t('cortex.conserto.ficaDiarioReverter')}`.replace(/ {2,}/g, ' ')
    })) return;
    const { id, titulos, falhou, recusou } = await bridge.removeStartupItems({ ids });
    if (titulos.length) {
      Nexo.journal.record({ actionId: 'opt-run', title: titulos.length === 1 ? titulos[0] : plural('cortex.inicio.tirouParados', titulos.length), risk: 'baixo', reversible: true, authorization: t('cortex.scan.confirmacaoInterface'), before: { runId: id }, after: { count: titulos.length, titles: titulos } });
      Nexo.emit('journal');
    }
    if (falhou) showToast(t(recusou ? 'cortex.inicio.semPermissao' : 'cortex.inicio.nemTodos'));
    else showToast(plural('cortex.inicio.tirou', titulos.length));
  }
  /** O teste ajudou: o valor entra como qualquer ajuste do Raio-X, com volta pelo Diário. */
  async function usarSempre() {
    const ler = (varredura) => varredura?.items?.find((item) => item.id === dados.teste.ajuste);
    const antes = ler(await bridge.scanSystem());
    const { failed, after } = await bridge.applyTweaks([{ id: dados.teste.ajuste, values: [0] }]);
    const depois = ler(after);
    if (!antes || !depois || failed.length) throw new Error(t('cortex.scan.naoFoiPossivelAplicar'));
    Nexo.journal.record({ actionId: 'registry-tweak', title: antes.label, risk: antes.risk, reversible: true, riskSession: true, authorization: t('cortex.scan.confirmacaoInterface'),
      before: { id: antes.id, values: antes.values, label: antes.current }, after: { id: antes.id, values: depois.values, label: depois.current, reboot: antes.reboot }, detail: `${antes.current} → ${depois.current}.` });
    Nexo.emit('journal');
    Nexo.emit('scan-changed');
    showToast(t('cortex.scan.aplicadoReverterPeloDiario'));
  }

  const ACOES = new Map([['usar', usarSempre], ['comecar', () => bridge.startupTest({ acao: 'comecar' })], ['parar', () => bridge.startupTest({ acao: 'parar' })]]);
  lista.addEventListener('click', (event) => {
    const alvo = event.target.closest('[data-tirar]');
    if (alvo) void fazer(() => tirar([alvo.dataset.tirar]));
  });
  document.getElementById('startup-tirar-todos').addEventListener('click', () => { void fazer(() => tirar(dados.itens.filter((item) => item.dias !== null).map((item) => item.id))); });
  caixa.addEventListener('click', (event) => {
    const acao = ACOES.get(event.target.closest('[data-inicio]')?.dataset.inicio);
    if (acao) void fazer(acao);
  });
  document.getElementById('open-startup-settings').addEventListener('click', () => bridge?.openWindowsSettings?.('startup'));
  bridge?.onStartupInsight?.(() => { if (dados) void carregar(); });
  document.addEventListener('nexo:locale-changed', () => { if (dados) void carregar(); });
  Nexo.on('sala', (parte) => { if (parte === 'saude') void carregar(); });
})();
