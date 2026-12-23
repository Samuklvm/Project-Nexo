/*
 * Fundo padrão do app: o campo de flores (Biome Flowers) vivo. A imagem parada (assets/wallpaper.webp) fica embaixo, e
 * este canvas entra por cima, dentro de .sky-art, começando igual a ela: o movimento cresce aos poucos e nada "pula".
 * Rajadas de vento deitando o campo, folhas de capim que dobram uma a uma, pétalas voando, flores que acendem perto do mouse, estrelas cintilando e profundidade
 * quando o mouse anda. O desenho em si está em src/sky-cena/desenho.js.
 *
 * Atrás da Conversa com a IA este fundo é fixo: aparece mesmo que a pessoa use outra imagem no resto do app
 * (body[data-fundo="flores"], que o style.css também usa). Enquanto a IA pensa, o campo venta um pouco mais.
 *
 * Anda no relógio único (Nexo.clock, no máximo 30 quadros por segundo). Fica só a imagem parada no modo Leve, com
 * "reduzir movimento" do sistema, com papel de parede escolhido pela pessoa, sem WebGL na placa de vídeo ou se a placa
 * não der conta nem na menor resolução. Com a janela escondida ela sai da memória; pausa fora de foco, com o app ocioso e enquanto o céu
 * da Análise (que cobre o fundo) está tocando.
 */
(function () {
  const art = document.querySelector('.sky-art');
  if (!art) return;
  const CAMADAS = `${window.__assetBase || ''}assets/scene/flores-camadas.js`;
  const ARTE = { w: 1376, h: 768 };
  const LARGURAS = [2064, 1600, 1200, 900]; // resoluções do desenho, da melhor para a mais leve
  const SOLTA_MS = 10000; // escondida por este tempo, a cena sai da placa de vídeo
  const SOBRA = 1.06 * 1.06; // .sky-art passa 3% de cada lado e ainda é ampliada
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const q = { t: 0, forca: 0, perto: 0, estrelas: 1, moscas: 1, olharX: 0, olharY: 0, mouseX: 0.5, mouseY: 0.5 };
  const alvo = { x: 0, y: 0, u: 0.5, v: 0.5, dentro: 0 };

  let canvas = null;
  let cena = null;
  let imagens = null;
  let preparando = false;
  let desistiu = false;
  let andando = false;
  let degrau = 0;
  let lentos = 0;
  let soltando = null;
  let ritmo = 1; // a pressa do vento

  const outroFundo = () => Boolean(document.documentElement.style.getPropertyValue('--wallpaper-image'));
  /** Na Conversa o fundo é sempre este. */
  const fixo = () => Boolean(Nexo.inSala?.('conversa'));
  const pode = () => !desistiu && !Nexo.effectsLite && !reduce.matches && (fixo() || !outroFundo());
  const coberto = () => document.getElementById('space-page')?.dataset.play === '1';
  const deveAndar = () => Boolean(cena) && pode() && !document.hidden && document.hasFocus() && !Nexo.isIdle?.() && !coberto();

  function script(src) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.onload = resolve;
      tag.onerror = () => reject(new Error('camadas do fundo não carregaram'));
      document.head.appendChild(tag);
    });
  }

  /** Os cinco planos, decodificados fora do caminho da interface. Vêm em data: porque o WebGL recusa imagem de file://. */
  async function carregar() {
    if (imagens) return imagens;
    if (!window.NexoFloresCamadas) await script(CAMADAS);
    const prontas = await Promise.all(NexoFloresDesenho.PLANOS.map(async (nome) => {
      const imagem = new Image();
      imagem.src = window.NexoFloresCamadas[nome];
      await imagem.decode();
      return [nome, imagem];
    }));
    imagens = Object.fromEntries(prontas);
    return imagens;
  }

  /** Resolução do desenho: a que a janela mostra, sem passar da arte nem do degrau em que a placa aguenta. */
  function medir() {
    if (!canvas) return;
    const densidade = Nexo.rage ? Nexo.rage.dpr() : Math.min(devicePixelRatio || 1, 1.25);
    const naTela = Math.max(innerWidth, innerHeight * (ARTE.w / ARTE.h)) * SOBRA * densidade;
    const w = Math.round(Math.min(LARGURAS[degrau], Math.max(640, naTela)));
    const h = Math.round(w * (ARTE.h / ARTE.w));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  async function preparar() {
    if (cena || preparando) return;
    preparando = true;
    try {
      const planos = await carregar();
      if (!pode()) return;
      canvas = document.createElement('canvas');
      canvas.className = 'sky-cena';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.addEventListener('webglcontextlost', () => { if (cena) { desistiu = true; desmontar(); } });
      medir();
      cena = NexoFloresDesenho.criar(canvas, planos, window.NexoFloresCamadas);
      if (!cena) { desistiu = true; canvas = null; return; }
      imagens = null; // já estão na placa
      q.forca = 0;
      cena.quadro(q);
      art.appendChild(canvas);
    } catch (error) {
      desistiu = true;
      desmontar();
      console.warn(error.message);
    } finally { preparando = false; }
  }

  function desmontar() {
    const velha = cena;
    cena = null;
    velha?.solta();
    canvas?.remove();
    canvas = null;
  }

  /** Placa que não acompanha: desce a resolução; se nem a menor der, fica a imagem parada. Devolve false para parar. */
  function acompanha(passou) {
    lentos = passou > 60 ? lentos + 1 : Math.max(0, lentos - 1);
    if (lentos < 24) return true;
    lentos = 0;
    if (degrau < LARGURAS.length - 1) { degrau += 1; medir(); return true; }
    desistiu = true;
    desmontar();
    return false;
  }

  function quadro(_agora, passou) {
    if (!deveAndar()) { andando = false; return false; }
    if (!acompanha(passou)) { andando = false; return false; }
    const s = Math.min(passou, 100) / 1000;
    const ceu = Nexo.sky?.prefs?.();
    const segue = 1 - Math.exp(-s * 4);
    ritmo += ((fixo() && window.NexoConversaView?.status?.().busy ? 1.45 : 1) - ritmo) * (1 - Math.exp(-s * 1.2));
    q.t += s * ritmo;
    q.forca = Math.min(1, q.forca + s / 2.5);
    q.estrelas = ceu?.twinkle === false ? 0 : 1;
    q.moscas = ceu?.fireflies === false ? 0 : 1;
    q.olharX += (alvo.x - q.olharX) * segue;
    q.olharY += (alvo.y - q.olharY) * segue;
    q.mouseX += (alvo.u - q.mouseX) * segue;
    q.mouseY += (alvo.v - q.mouseY) * segue;
    q.perto += ((ceu?.cursor === false ? 0 : alvo.dentro) - q.perto) * segue;
    cena.quadro(q);
    return true;
  }

  /** Diz ao resto da tela (véu do style.css e estrelas de sky.js) que o fundo desta sala é o padrão, custe o que custar. */
  function marcar() {
    const corpo = document.body;
    if (!corpo || (corpo.dataset.fundo === 'flores') === fixo()) return;
    if (fixo()) corpo.dataset.fundo = 'flores'; else delete corpo.dataset.fundo;
    Nexo.emit?.('fundo', fixo());
  }

  async function update() {
    marcar();
    clearTimeout(soltando);
    if (!pode()) { desmontar(); return; }
    // Escondida: devolve as texturas e o desenho. Na volta a cena é montada de novo e o vento cresce, como na abertura.
    if (document.hidden) { soltando = setTimeout(() => { if (document.hidden) desmontar(); }, SOLTA_MS); return; }
    if (!cena) await preparar();
    if (deveAndar() && !andando) { andando = true; lentos = 0; Nexo.clock.add(quadro); }
  }

  addEventListener('pointermove', (event) => {
    alvo.x = event.clientX / innerWidth - 0.5;
    alvo.y = event.clientY / innerHeight - 0.5;
    const escala = Math.max(innerWidth / ARTE.w, innerHeight / ARTE.h) * SOBRA;
    alvo.u = 0.5 + (event.clientX - innerWidth / 2) / (ARTE.w * escala);
    alvo.v = 0.5 + (event.clientY - innerHeight / 2) / (ARTE.h * escala);
    alvo.dentro = 1;
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { alvo.dentro = 0; });

  Nexo.skyCena = { refresh: update, playing: () => andando, stats: () => ({ largura: canvas?.width || 0, degrau, desistiu }) };
  for (const event of ['effects', 'view', 'cortex-part', 'wallpaper', 'idle']) Nexo.on?.(event, () => update());
  Nexo.on?.('rage', medir);
  addEventListener('resize', medir);
  document.addEventListener('visibilitychange', update);
  addEventListener('focus', update);
  reduce.addEventListener?.('change', update);
  // O céu da Análise liga e desliga o próprio vídeo: acompanha pelo atributo dele.
  const page = document.getElementById('space-page');
  if (page && typeof MutationObserver === 'function') new MutationObserver(update).observe(page, { attributes: true, attributeFilter: ['data-play'] });
  void update();
})();
