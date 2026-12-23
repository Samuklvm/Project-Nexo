/*
 * Jogos → o plano de energia deste jogo (0.11.19, item 66): a escolha fica na aba Desempenho da página do jogo. O Nexo
 * liga o plano quando o jogo abre e devolve o de antes quando ele fecha (electron/ipc/perfis-jogo.cjs).
 *
 * render(estado, sessoes, t, fmt) é puro (testável); abrir() liga na página do jogo que está aberta.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NexoPerfilJogo = api; api.mount(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_SESSOES = 2;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** O FPS médio das sessões gravadas em cada plano; só os planos com duas ou mais, e só com dois planos para comparar. */
  function porPlano(sessoes) {
    const grupos = new Map();
    for (const s of sessoes) {
      const fps = s.report?.fps?.avgFps;
      if (!s.plano?.guid || !Number.isFinite(fps)) continue;
      const g = grupos.get(s.plano.guid) || { nome: s.plano.name, soma: 0, n: 0 };
      g.soma += fps; g.n += 1;
      grupos.set(s.plano.guid, g);
    }
    const prontos = [...grupos.values()].filter((g) => g.n >= MIN_SESSOES).map((g) => ({ nome: g.nome, fps: g.soma / g.n, n: g.n }));
    return prontos.length > 1 ? prontos.sort((a, b) => b.fps - a.fps) : [];
  }

  function render({ planos, perfil, valendo, sumiu }, sessoes, { t, plural, fmt }) {
    const topo = `<div class="sheet-head"><div><h3>${esc(t('library.perfil.titulo'))}</h3><p class="muted">${esc(t('library.perfil.texto'))}</p></div></div>`;
    if (planos.length < 2 && !perfil) return `${topo}<p class="muted">${esc(t(planos.length ? 'library.perfil.soUm' : 'library.perfil.semPlanos'))}</p>`;
    const escolha = sumiu ? '' : perfil?.plano || '';
    const opcao = (valor, nome) => `<option value="${esc(valor)}"${valor === escolha ? ' selected' : ''}>${esc(nome)}</option>`;
    const seletor = `<label class="gp-perfil-campo" for="gp-perfil-plano"><span>${esc(t('library.perfil.rotulo'))}</span></label>
      <span class="select"><select id="gp-perfil-plano">${opcao('', t('library.perfil.naoTrocar'))}${planos.map((p) => opcao(p.guid, p.name)).join('')}</select></span>`;
    let nota = '';
    if (sumiu) nota = `<p class="warn">${esc(t('library.perfil.sumiu', { plano: perfil.planoNome }))}</p>`;
    else if (valendo) nota = `<p class="muted">${esc(t('library.perfil.valendo'))}</p>`;
    else if (perfil) nota = `<p class="muted">${esc(t('library.perfil.nexoAberto'))}</p>`;
    const linhas = porPlano(sessoes).map((g) => `<li><span>${esc(g.nome)}</span><span>${esc(plural('library.perfil.media', g.n, { fps: fmt(g.fps) }))}</span></li>`).join('');
    let comparar = '';
    if (linhas) comparar = `<h4>${esc(t('library.perfil.suasSessoes'))}</h4><ul class="game-sessions">${linhas}</ul><p class="muted">${esc(t('library.perfil.cautela'))}</p>`;
    else if (perfil && !sumiu) comparar = `<p class="muted">${esc(t('library.perfil.comoComparar'))}</p>`;
    return `${topo}<div class="gp-perfil-linha">${seletor}</div>${nota}${comparar}`;
  }

  const ponte = () => window.nexoDesktop;
  const textos = () => ({ t: window.NexoI18n.t, plural: window.plural, fmt: (n) => window.NexoI18n.fmtNumber(n, { maximumFractionDigits: 0 }) });

  /** Preenche o quadro da página aberta. A leitura dos planos demora um pouco: se a pessoa já saiu, não desenha. */
  async function abrir(jogo, sessoes) {
    const quadro = document.getElementById('gp-perfil');
    if (!quadro || !ponte()?.gameProfile) return;
    const desenhar = async () => {
      const estado = await ponte().gameProfile(jogo.id).catch(() => null);
      if (!estado || !quadro.isConnected) return;
      quadro.innerHTML = render(estado, sessoes, textos());
      quadro.hidden = false;
    };
    quadro.onchange = async (event) => {
      const campo = event.target.closest('#gp-perfil-plano');
      if (!campo) return;
      const { t } = textos();
      const nome = campo.selectedOptions[0].textContent;
      campo.disabled = true;
      try {
        await ponte().saveGameProfile({ id: jogo.id, plano: campo.value || null });
        window.showToast(campo.value ? t('library.perfil.guardado', { plano: nome, jogo: jogo.name }) : t('library.perfil.tirado', { jogo: jogo.name }));
      } catch (error) { window.showToast(error.message || t('library.perfil.naoGuardou')); }
      await desenhar();
      document.getElementById('gp-perfil-plano')?.focus();
    };
    await desenhar();
  }

  const AVISOS = { entrou: 'library.perfil.avisoEntrou', voltou: 'library.perfil.avisoVoltou', 'nao-voltou': 'library.perfil.avisoNaoVoltou' };
  function mount() {
    ponte()?.onGameProfile?.((mudanca) => {
      if (!Object.hasOwn(AVISOS, mudanca.tipo)) return; // a pessoa trocou de plano no meio do jogo: nada a dizer
      const plano = mudanca.tipo === 'entrou' ? mudanca.depois : mudanca.antes;
      window.showToast(window.NexoI18n.t(AVISOS[mudanca.tipo], { plano, jogo: mudanca.nome }));
      if (mudanca.tipo === 'entrou') window.recordActivity('perfil-do-jogo', `${mudanca.nome} · ${plano}`);
    });
  }

  return { abrir, mount, porPlano, render };
}));
