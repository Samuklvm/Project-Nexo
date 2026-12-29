/* Atlas · o guia da tela de taxa variável (v0.11.21, item 20; as contas moram em src/vrr-wizard.js). Só orienta. */
(function () {
  const i18n = window.NexoI18n;
  const t = i18n.t;
  const V = NexoVrr;
  const PADRAO = { hz: 144, vrr: 'sim', placa: 'nvidia', atraso: 'nenhum', jogo: 'outro', oled: 'nao' };
  let respostas = { ...PADRAO };
  let lido = false;

  const opcoes = {
    placa: () => [['nvidia', 'NVIDIA'], ['amd', 'AMD'], ['intel', 'Intel']],
    vrr: () => [['sim', t('atlas.vrr.vrrSim')], ['nao', t('atlas.vrr.vrrNao')]],
    jogo: () => [['outro', t('atlas.vrr.jogoOutro')], ['esports', t('atlas.vrr.jogoEsports')]],
    atraso: () => [['nenhum', t('atlas.vrr.atrasoNenhum')], ['reflex', t('atlas.vrr.atrasoReflex')], ['antilag2', t('atlas.vrr.atrasoAntilag')]],
    oled: () => [['nao', t('atlas.vrr.oledNao')], ['sim', t('atlas.vrr.oledSim')]]
  };
  const escolha = (id) => `<label class="field"><span>${escapeHtml(t(`atlas.vrr.${id}`))}</span><span class="select"><select data-vrr="${id}">${opcoes[id]().map(([valor, nome]) => `<option value="${valor}"${respostas[id] === valor ? ' selected' : ''}>${escapeHtml(nome)}</option>`).join('')}</select></span></label>`;

  function receita() {
    if (!V.valido(respostas.hz)) return `<p class="muted">${escapeHtml(t('atlas.vrr.hzInvalido', { menor: V.MENOR, maior: V.MAIOR }))}</p>`;
    const { teto, passos } = V.montar({ ...respostas, vrr: respostas.vrr === 'sim', oled: respostas.oled === 'sim', linux: Nexo.platform === 'linux' });
    const topo = teto === null ? '' : `<p class="vrr-teto">${escapeHtml(t('atlas.vrr.resumo', { hz: respostas.hz, teto }))}</p>`;
    return `${topo}<ol class="vrr-passos">${passos.map((id) => `<li>${escapeHtml(t(`atlas.vrr.passo.${id}`, { hz: respostas.hz, teto }))}</li>`).join('')}</ol>`;
  }

  /** A taxa e a placa deste PC, quando o sistema conta; o resto só a pessoa sabe. */
  async function ler() {
    if (lido) return;
    const fatos = await desktopBridge?.getSystemFacts?.().catch(() => null);
    const tela = (fatos?.displays || []).filter((d) => V.valido(d.current)).sort((a, b) => (b.max || b.current) - (a.max || a.current))[0];
    if (!tela) return;
    lido = true;
    respostas.hz = Math.round(Math.max(tela.current, tela.max || 0));
    respostas.placa = ['nvidia', 'amd', 'intel'].find((marca) => String(tela.name).toLowerCase().includes(marca)) || (/radeon/i.test(tela.name) ? 'amd' : respostas.placa);
  }

  Nexo.guiaVrr = async function guiaVrr() {
    await ler();
    Nexo.dialog({
      title: t('atlas.vrr.titulo'), wide: true,
      html: `<p class="muted">${escapeHtml(t('atlas.vrr.intro'))}</p>
        <div class="vrr-perguntas"><label class="field"><span>${escapeHtml(t('atlas.vrr.hz'))}</span><input type="number" data-vrr="hz" inputmode="numeric" min="${V.MENOR}" max="${V.MAIOR}" value="${respostas.hz}" /></label>
        ${['placa', 'vrr', 'jogo', 'atraso', 'oled'].map(escolha).join('')}</div><div data-vrr-receita aria-live="polite">${receita()}</div>`,
      actions: [{ label: t('atlas.vrr.fechar') }]
    });
    document.querySelector('.vrr-perguntas').addEventListener('input', ({ target }) => {
      const { vrr } = target.dataset;
      if (!vrr) return;
      respostas = { ...respostas, [vrr]: vrr === 'hz' ? Number(target.value) : target.value };
      document.querySelector('[data-vrr-receita]').innerHTML = receita();
    });
  };
})();
