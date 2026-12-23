/*
 * As duas peças do Linux que só a pessoa liga (0.11.20, itens 13 e 14), em Componentes e diagnóstico: o olhar profundo
 * (qual driver atrasou o jogo) e o agendador de jogo. O sistema pede a senha no clique; as duas saem com o Nexo.
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/pecas-linux'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { bridge } = ctx;
  const MOTIVOS = ['recusado', 'sem-permissao', 'caiu', 'jogo-fechou', 'sem-jogo', 'demorou'];
  const comMotivo = (texto, motivo) => (MOTIVOS.includes(motivo) ? `${t(`cortex.pecas.motivo.${motivo}`)} ${texto}` : texto);

  function textoDoProfundo(p) {
    if (p.estado !== 'desligado') return t(`cortex.pecas.profundo.${p.estado}`);
    return p.instalado ? comMotivo(t('cortex.pecas.profundo.desligado'), p.motivo) : t('cortex.pecas.profundo.instalar');
  }
  function textoDoAgendador(a) {
    if (a.estado === 'ligado') return t(a.temJogo ? 'cortex.pecas.agendador.ligadoComJogo' : 'cortex.pecas.agendador.ligado', { programa: a.programa });
    if (a.estado === 'abrindo') return t('cortex.pecas.agendador.abrindo');
    return a.disponivel === 'sim' ? comMotivo(t('cortex.pecas.agendador.desligado'), a.motivo) : t(`cortex.pecas.agendador.${a.disponivel}`);
  }
  function desenhar(peca, texto, { pode, ligada }) {
    setText(`peca-${peca}-estado`, texto);
    const botao = document.getElementById(`peca-${peca}`);
    botao.hidden = !pode && !ligada;
    botao.dataset.ligada = String(ligada);
    botao.textContent = t(ligada ? 'cortex.pecas.desligar' : 'cortex.pecas.ligar');
  }
  function mostrar(estado) {
    if (!estado) return;
    const { profundo, agendador } = estado;
    desenhar('profundo', textoDoProfundo(profundo), { pode: profundo.instalado, ligada: profundo.estado !== 'desligado' });
    desenhar('agendador', textoDoAgendador(agendador), { pode: agendador.disponivel === 'sim', ligada: agendador.estado !== 'desligado' });
  }
  async function atualizar() {
    if (typeof bridge?.linuxParts !== 'function') return;
    try { mostrar(await bridge.linuxParts()); } catch { /* a tela fica como estava; a próxima visita pergunta de novo */ }
  }
  for (const peca of ['profundo', 'agendador']) {
    document.getElementById(`peca-${peca}`).addEventListener('click', async ({ currentTarget: botao }) => {
      try { mostrar(await bridge.setLinuxPart(peca, botao.dataset.ligada !== 'true')); } catch (error) { showToast(error.message || t('cortex.pecas.motivo.caiu')); }
    });
  }
  bridge?.onLinuxParts?.(() => { void atualizar(); });
  Object.assign(ctx, { atualizarPecas: atualizar });
};
