/*
 * Início: o Jornal do Guardião (v0.11.19, fatia 19.1). Quem volta depois de horas vê, em até cinco linhas, o que o Cortex
 * descobriu nesse tempo. Fica até a pessoa dizer que leu, ou por 24 horas; os pontos vêm prontos de
 * src/cortex/ciclos/jornal.cjs e passam por escapeHtml.
 */
(function () {
  const bridge = window.nexoDesktop;
  const host = document.getElementById('jornal');
  const t = (key, vars) => window.NexoI18n?.t(`cortex.jornal.${key}`, vars) ?? key;
  const ICONE = { incidente: 'alert', receita: 'flask', causa: 'search', retificacao: 'refresh', consolidado: 'clock', colateral: 'alert', lentidao: 'bolt', replay: 'refresh', reflexao: 'eye', testes: 'flask', calma: 'check' };
  const visivel = (j) => Boolean(j && Array.isArray(j.pontos) && j.pontos.length);
  window.NexoJornal = { visivel };
  if (!host || typeof bridge?.cortexJornal !== 'function') return;

  let jornal = null;
  const quando = (at) => window.NexoI18n.fmtDate(at, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const icone = (tipo) => `<svg class="ico" aria-hidden="true"><use href="#i-${ICONE[tipo] || 'star'}"/></svg>`;

  function desenhar() {
    host.hidden = !visivel(jornal) || jornal.lido === true;
    if (host.hidden) { host.innerHTML = ''; return; }
    const pontos = jornal.pontos.map((p) => `<li data-tipo="${escapeHtml(p.tipo)}">${icone(p.tipo)}<span>${escapeHtml(p.texto)}</span></li>`).join('');
    host.innerHTML = `<header><h2 id="jornal-t">${t('titulo')}</h2><p>${escapeHtml(t('periodo', { de: quando(jornal.desde), ate: quando(jornal.ate) }))}</p></header>
      <ul>${pontos}</ul>${jornal.passo ? `<p class="jornal-passo">${escapeHtml(t('proximo', { passo: jornal.passo }))}</p>` : ''}
      <div class="jornal-acoes"><button class="btn sm" type="button" data-jornal="conversar">${t('conversar')}</button><button class="link" type="button" data-jornal="lido">${t('entendi')}</button></div>`;
  }
  async function carregar() {
    try { jornal = await bridge.cortexJornal(); } catch (_) { jornal = null; } // sem o Cortex, o Início segue sem o jornal
    desenhar();
  }
  host.addEventListener('click', (ev) => {
    const acao = ev.target.closest('[data-jornal]')?.dataset.jornal;
    if (!acao) return;
    if (jornal) jornal.lido = true;
    desenhar();
    bridge.cortexJornalLido?.().catch(() => {}); // não gravou: o jornal volta na próxima abertura, sem prejuízo
    if (acao !== 'conversar') { document.getElementById('hero-analyze')?.focus({ preventScroll: true }); return; } // o botão focado sumiu
    Nexo.go('cortex');
    Nexo.showCortexPart?.('conversa');
  });
  bridge.onCortexUpdate?.((p) => { if (p?.jornal) void carregar(); });
  document.addEventListener('nexo:language-changed', desenhar);
  void carregar();
})();
