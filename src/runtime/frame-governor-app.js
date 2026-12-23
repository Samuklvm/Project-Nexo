/*
 * Liga o governador de quadros (src/runtime/frame-governor.js) e o congelamento fora da tela (src/ui/viewport-freeze.js)
 * ao app — v0.11.18, itens 9, 11 e 12.
 *
 *  - Nexo.rage: o governador. O relógio único dos efeitos (fx.js) informa o custo de cada quadro e não roda nada
 *    enquanto ele estiver parado.
 *  - Parado (0 quadros por segundo): janela minimizada ou escondida, ou um jogo em primeiro plano na sonda de sessão.
 *  - Reduzido: 3 quadros seguidos acima de 16,67 ms. O body ganha .rage-reduzido (sem desfoque, rage.css) e o céu
 *    redesenha com densidade de pixels 1,0. Volta sozinho depois de 120 quadros com folga.
 *  - Nexo.fatiar / Nexo.coalescer: o time-slicing de 4 ms e a coalescência por quadro para quem processa muito.
 */
(function () {
  const G = window.NexoFrameGovernor;
  if (!G || !window.Nexo) return;
  const { body } = document;

  const rage = G.criarGovernador({
    aoMudar(nivel) {
      body.classList.toggle('rage-reduzido', nivel === 'reduzido');
      body.classList.toggle('rage-parado', nivel === 'parado');
      Nexo.emit('rage', nivel);
    }
  });
  Nexo.rage = rage;
  Nexo.fatiar = (trabalho, opcoes) => G.fatiar(trabalho, opcoes);
  Nexo.coalescer = (fn) => G.coalescer(fn);

  const oculto = () => { if (document.hidden) rage.pausar('oculto'); else rage.retomar('oculto'); };
  document.addEventListener('visibilitychange', oculto);
  oculto();

  // Jogo em primeiro plano (a sonda manda a cada 4 s enquanto uma sessão grava): nada de céu animado por cima dele. Quando a
  // sessão acaba, a sonda para de mandar, então o silêncio também solta a pausa.
  let silencio = null;
  try {
    desktopBridge?.onProbe?.((amostra) => {
      clearTimeout(silencio);
      if (amostra?.fg?.isGame !== true) { rage.retomar('jogo'); return; }
      rage.pausar('jogo');
      silencio = setTimeout(() => rage.retomar('jogo'), 30000);
    });
  } catch { /* fora do app desktop */ }

  if (window.NexoViewport) Nexo.congelados = window.NexoViewport.congelar(document, { seletor: '[data-rage-congelar], .sheet, .cx-sec' });
})();
