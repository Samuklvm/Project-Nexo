/*
 * As travadas guardadas pela Caixa-Preta (sala Sessões): a lista, o "Travou agora!", a linha do tempo de cada uma (0.11.20,
 * item 30: medidas e acontecimentos na mesma régua) e o arquivo para mandar a quem ajuda (.nexotrace, item 42).
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/caixa-preta'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { bridge, dec, when } = ctx;
  const NIVEL = { aviso: 'warn', info: 'muted' };
  const MOSTRAR = 8;
  const chip = (texto) => `<span class="chip">${escapeHtml(texto)}</span>`;
  const JANELA_S = 120;

  function cartao(x) {
    const titulo = [when(x.at), x.jogo ? x.nome || t('cortex.sess.jogo') : null].filter(Boolean).join(' · ');
    const sinais = x.sinais.length ? `<ul>${x.sinais.map((g) => `<li class="${NIVEL[g.nivel] || ''}">${escapeHtml(g.texto)}</li>`).join('')}</ul>` : `<p class="muted">${escapeHtml(t('cortex.sess.nenhumSinalForteNos'))}</p>`;
    return `<li class="bb-item"><div class="bb-head"><strong>${escapeHtml(titulo)}</strong>${chip(x.porque || 'travada')}</div>${sinais}
      <div class="bb-acoes"><button class="btn sm ghost" type="button" data-linha="${x.id}" aria-expanded="false" aria-controls="bb-linha-${x.id}">${escapeHtml(t('cortex.linha.ver'))}</button>
        <button class="btn sm ghost" type="button" data-salvar="${x.id}" title="${escapeHtml(t('cortex.linha.oQueVai'))}">${escapeHtml(t('cortex.linha.salvar'))}</button></div>
      <div class="bb-linha" id="bb-linha-${x.id}" hidden></div></li>`;
  }

  async function renderBlackBox() {
    const host = document.getElementById('bb-panel');
    const list = document.getElementById('bb-list');
    if (!host || !list || typeof bridge?.cortexIncidentes !== 'function') return;
    let items = [];
    try { items = await bridge.cortexIncidentes(); } catch { items = []; }
    host.hidden = !Array.isArray(items) || !items.length;
    list.innerHTML = host.hidden ? '' : items.slice(0, MOSTRAR).map(cartao).join('');
  }

  /** "−14 s": quanto falta para a travada; "+0,3 s": logo depois dela. */
  function hora(s) {
    const n = Math.abs(s);
    if (n < 0.05) return t('cortex.linha.agora');
    const quanto = n >= 90 ? t('cortex.linha.min', { n: dec(n / 60, 0) }) : t('cortex.linha.s', { n: dec(n, n < 10 && !Number.isInteger(n) ? 1 : 0) });
    return `${s < 0 ? '−' : '+'}${quanto}`;
  }
  const NOME = { jogo: 'fps', pc: 'pc' };
  const LEGENDA = { jogo: [['gpu', 'cortex.sessoes.fps']], pc: [['cpu', 'home.cpu'], ['gpu', 'home.gpu']] };
  const legenda = (qual) => `<div class="chart-legend">${LEGENDA[qual].map(([cor, chave]) => `<span><i data-css="background: var(--c-${cor})"></i>${escapeHtml(t(chave))}</span>`).join('')}</div>`;
  const tela = (qual, id) => `<div>${legenda(qual)}<div class="chart-body rep-chart bb-graf"><canvas id="bb-${qual}-${id}" role="img" aria-label="${escapeHtml(t(`cortex.linha.grafico.${NOME[qual]}`))}"></canvas></div></div>`;
  const tem = (linhas, campo) => linhas.filter((l) => Number.isFinite(l[campo])).length > 2;

  function linhaHtml(l) {
    const graficos = [tem(l.linhas, 'fps') ? tela('jogo', l.id) : '', tem(l.linhas, 'cpu') ? tela('pc', l.id) : ''].join('');
    const momentos = l.momentos.map((m) => `<li class="${m.tipo === 'travada' ? 'zero' : NIVEL[m.nivel] || ''}"><time>${escapeHtml(hora(m.s))}</time><span>${escapeHtml(m.texto)}</span></li>`).join('');
    return `${graficos || `<p class="muted">${escapeHtml(t('cortex.linha.semMedidas'))}</p>`}
      <ol class="bb-momentos">${momentos}</ol>
      <p class="muted">${escapeHtml(t('cortex.linha.ordem'))}</p>
      ${l.investigacao ? `<button class="btn sm" type="button" data-investigacao>${escapeHtml(t('cortex.linha.investigacao'))}</button>` : ''}`;
  }
  function desenhar(l) {
    const cores = Nexo.charts.palette();
    const serie = (label, color, campo) => (tem(l.linhas, campo) ? [{ label, color, data: l.linhas.map((x) => [l.at + x.s * 1000, x[campo]]) }] : []);
    const regua = { from: l.at - JANELA_S * 1000, to: l.at, rotulos: [hora(-JANELA_S), hora(0)], marcos: l.momentos.filter((m) => m.nivel === 'aviso' && m.s < 0 && m.s > -JANELA_S).map((m) => l.at + m.s * 1000) };
    const jogo = document.getElementById(`bb-jogo-${l.id}`);
    const pc = document.getElementById(`bb-pc-${l.id}`);
    if (jogo) Nexo.charts.render(jogo, { ...regua, unit: ' fps', key: `bb-jogo:${l.id}`, series: serie('FPS', cores.gpu, 'fps') }, null);
    if (pc) Nexo.charts.render(pc, { ...regua, yMin: 0, yMax: 100, unit: '%', fill: false, key: `bb-pc:${l.id}`, series: [...serie('CPU', cores.cpu, 'cpu'), ...serie('GPU', cores.gpu, 'gpu')] }, null);
  }

  async function abrir(botao) {
    const lugar = document.getElementById(`bb-linha-${botao.dataset.linha}`);
    const vaiAbrir = lugar.hidden;
    lugar.hidden = !vaiAbrir;
    botao.setAttribute('aria-expanded', String(vaiAbrir));
    botao.textContent = t(vaiAbrir ? 'cortex.linha.fechar' : 'cortex.linha.ver');
    if (!vaiAbrir || lugar.childElementCount) return;
    let l = null;
    try { l = await bridge.cortexIncidente(Number(botao.dataset.linha)); } catch { /* cai no aviso de baixo */ }
    if (!lugar.isConnected) return;
    if (!l) { lugar.innerHTML = `<p class="muted">${escapeHtml(t('cortex.linha.falhou'))}</p>`; return; }
    lugar.innerHTML = linhaHtml(l);
    desenhar(l);
  }
  async function salvar(botao) {
    setButtonBusy(botao, true, t('cortex.linha.salvando'));
    try {
      const r = await bridge.cortexIncidenteExportar(Number(botao.dataset.salvar));
      if (r?.ok) showToast(t('cortex.linha.salvo'));
    } catch (error) { showToast(error.message || t('cortex.linha.falhou')); } finally { setButtonBusy(botao, false); }
  }

  document.getElementById('bb-list')?.addEventListener('click', (event) => {
    const botao = event.target.closest('button');
    if (botao?.dataset.linha) void abrir(botao);
    else if (botao?.dataset.salvar) void salvar(botao);
    else if (botao?.hasAttribute('data-investigacao')) Nexo.showCortexPart?.('investigacoes', { scroll: true });
  });
  document.getElementById('live-froze')?.addEventListener('click', async () => {
    if (typeof bridge?.cortexTravouAgora !== 'function') return;
    try {
      const r = await bridge.cortexTravouAgora();
      showToast(r?.ok ? t('cortex.sess.guardeiUltimos2Minutos') : (r?.reason || t('cortex.sess.naoConseguiGuardarAgora')));
    } catch (error) { showToast(error.message || t('cortex.sess.naoConseguiGuardarAgora')); }
    void renderBlackBox();
  });
  bridge?.onCortexUpdate?.((p) => { if (p && (p.incidente != null || p.travouAgora)) void renderBlackBox(); });
  void renderBlackBox();
};
