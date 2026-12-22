/*
 * Cortex → Investigações: a Caixa de Vidro, "Mente ao vivo" (v0.11.18, fatia 18.5d). Fechada, é uma linha: o que o Cortex
 * faz agora. Aberta: o fio dos 8 estados, a barra (pausar, cancelar, desfazer no Diário) e a linha do tempo de 24 h, com
 * "Questionar no Chat" em cada assunto. Quem volta depois de um tempo vê "Enquanto você estava fora".
 *
 * Os dados chegam por uma MessagePort (electron/runtime/mente-viva.cjs), aberta só com esta sala à vista: fechou, trocou
 * de sala ou minimizou, a porta fecha e nada mais roda. As contas ficam em src/cortex/glassbox.js.
 * Tudo o que o Cortex escreveu passa por escapeHtml.
 */
(function () {
  const G = window.NexoGlassbox;
  const cx = window.__nexoCortexView;
  const host = document.getElementById('cx-mente');
  const bridge = window.nexoDesktop;
  if (!G || !cx || !host || typeof bridge?.menteAbrir !== 'function') return;
  const t = (key, vars) => window.NexoI18n?.t(`cortex.mente.${key}`, vars) ?? key;
  const tn = (key, n) => plural(`cortex.mente.${key}`, n);
  const I18n = () => window.NexoI18n;
  const hora = (at) => I18n()?.fmtDate?.(at, { hour: '2-digit', minute: '2-digit' }) || '';
  const modelo = G.criarModelo();
  let porta = null;
  let pedindo = false; // um menteAbrir no ar
  let quadro = 0;
  let sujo = { blocos: new Set(), tudo: true, estado: true, fora: true };
  const pensamentosAbertos = new Set(); // chaves dos blocos com o raciocínio aberto

  host.innerHTML = `<details class="cx-mente-caixa">
    <summary><span class="cx-mente-nome"><strong id="cx-mente-t"></strong><span class="cx-mente-agora" data-m="agora"></span></span><span class="cx-mente-novo" data-m="novo" hidden></span></summary>
    <div class="cx-mente-corpo">
      <p class="cx-mente-intro" data-m="intro"></p>
      <ol class="cx-fio" data-m="fio"></ol>
      <div class="cx-mente-fora" data-m="fora" hidden></div>
      <div class="cx-mente-barra"><button class="btn sm" type="button" data-mente="pausar"></button><button class="btn sm" type="button" data-mente="cancelar"></button><button class="btn sm ghost" type="button" data-mente="diario"></button></div>
      <ol class="cx-mente-linha" data-m="linha" tabindex="0"></ol>
      <button class="btn sm" type="button" data-mente="mais" hidden></button>
    </div></details>`;
  const caixa = host.querySelector('details');
  const el = Object.fromEntries([...host.querySelectorAll('[data-m]')].map((x) => [x.dataset.m, x]));
  const botao = Object.fromEntries([...host.querySelectorAll('[data-mente]')].map((x) => [x.dataset.mente, x]));
  const pausado = () => cx.settings?.pausa?.on === true;

  /* ---------- Desenho ---------- */
  /** O título do evento: a frase da chave, com o alvo do trabalho quando há. */
  function titulo(e) {
    const chave = `ev.${G.chaveDe(e.codigo)}`;
    const acao = e.dados?.acao;
    const alvo = e.dados?.alvo || (acao ? window.NexoI18n?.t(`cortex.conversa.tool.${acao}`, '') : ''); // sem nome traduzido, fica só a frase
    const frase = typeof e.dados?.n === 'number' ? tn(chave, e.dados.n) : t(chave);
    return alvo && !frase.includes(alvo) ? `${frase}: ${alvo}` : frase;
  }
  cx.tituloDaMente = titulo; // a Conversa conta o mesmo passo com a mesma frase
  const linhaHtml = (e) => `<li data-estado="${G.curto(e.estado)}"><span class="cx-mente-passo">${escapeHtml(titulo(e))}</span>${e.texto ? `<p>${escapeHtml(e.texto)}</p>` : ''}${(e.cortes || []).map((c) => `<p class="cx-mente-corte"><span>${escapeHtml(t('cortou'))}</span> <del>${escapeHtml(c)}</del></p>`).join('')}</li>`;
  function blocoHtml(b) {
    const ultimo = b.eventos.at(-1);
    const nome = b.inv ? t('investigacao', { n: b.inv }) : b.trace.startsWith('conversa-') ? t('conversa') : t(`estado.${G.curto(ultimo.estado)}`);
    const pensou = b.raciocinio ? `<details class="cx-mente-raciocinio" data-raciocinio="${b.chave}"${pensamentosAbertos.has(b.chave) ? ' open' : ''}><summary>${escapeHtml(t(b.aberto ? 'raciocinando' : 'raciocinio'))}</summary><p>${escapeHtml(b.raciocinio)}</p></details>` : '';
    return `<header><time datetime="${new Date(ultimo.at).toISOString()}">${escapeHtml(hora(ultimo.at))}</time><strong>${escapeHtml(nome)}</strong><button class="btn sm ghost" type="button" data-questionar="${escapeHtml(b.trace)}">${escapeHtml(t('questionar'))}</button></header>
      <ol>${b.eventos.map(linhaHtml).join('')}</ol>${pensou}`;
  }
  function cartao(b) {
    const li = document.createElement('li');
    li.className = 'cx-mente-bloco';
    li.dataset.bloco = b.chave;
    li.dataset.estado = G.curto(b.eventos.at(-1).estado);
    li.innerHTML = blocoHtml(b);
    return li;
  }
  function desenharEstado() {
    const { curto, desde } = modelo.estado();
    host.dataset.estado = pausado() ? 'pausado' : curto;
    const quando = desde && Date.now() - desde > 60000 ? I18n()?.fmtRelative?.(desde - Date.now()) : '';
    el.agora.textContent = pausado() ? t('pausado') : quando ? t('agoraDesde', { estado: t(`estado.${curto}`), quando }) : t(`estado.${curto}`);
    el.fio.innerHTML = Object.values(G.ESTADOS).map((nome) => `<li data-estado="${nome}"${nome === curto && !pausado() ? ' aria-current="step"' : ''}><i aria-hidden="true"></i><span>${escapeHtml(t(`estado.${nome}`))}</span></li>`).join('');
    botao.pausar.textContent = t(pausado() ? 'retomar' : 'pausar');
    botao.cancelar.disabled = pausado() || ['vigiando', 'surpresa'].includes(curto);
  }
  function desenharFora() {
    const r = modelo.fora();
    el.fora.hidden = !r;
    el.novo.hidden = !r;
    el.novo.textContent = r ? t('fora.aviso') : '';
    if (!r) { el.fora.innerHTML = ''; return; }
    const partes = G.contagem(r).map((x) => tn(`fora.${x.estado}`, x.n)).join(' · ');
    el.fora.innerHTML = `<strong>${escapeHtml(t('fora.titulo', { de: hora(r.desde), ate: hora(r.ate) }))}</strong><p>${escapeHtml(partes || t('fora.nada'))}</p>${r.falas.length ? `<ul>${r.falas.map((f) => `<li>${escapeHtml(f.texto)}</li>`).join('')}</ul>` : ''}<button class="btn sm" type="button" data-mente="visto">${escapeHtml(t('fora.visto'))}</button>`;
  }
  function desenharLinha() {
    const blocos = modelo.blocos();
    botao.mais.hidden = !modelo.mais();
    if (sujo.tudo || !blocos.length) {
      el.linha.replaceChildren(...blocos.map((b) => cartao(b)));
      if (!blocos.length) el.linha.innerHTML = `<li class="cx-mente-vazia">${escapeHtml(t('vazia'))}</li>`;
      return;
    }
    el.linha.querySelector('.cx-mente-vazia')?.remove();
    for (const b of blocos.filter((x) => sujo.blocos.has(x.chave)).reverse()) {
      const novo = cartao(b);
      const velho = el.linha.querySelector(`[data-bloco="${b.chave}"]`);
      if (velho?.contains(document.activeElement)) { // o botão em foco continua em foco: só o miolo troca
        for (const parte of ['ol', '.cx-mente-raciocinio p']) { const de = novo.querySelector(parte); const para = velho.querySelector(parte); if (de && para) para.innerHTML = de.innerHTML; }
      }
      else if (velho) velho.replaceWith(novo);
      else el.linha.prepend(novo);
    }
  }
  function desenhar() {
    quadro = 0;
    if (sujo.estado) desenharEstado();
    if (sujo.fora) desenharFora();
    if (caixa.open) { if (sujo.tudo || sujo.blocos.size) desenharLinha(); sujo.blocos = new Set(); sujo.tudo = false; } // fechada: a lista fica para quando abrir
    sujo.estado = false; sujo.fora = false;
  }
  function pedirQuadro() { if (!quadro) quadro = requestAnimationFrame(desenhar); }
  function textos() {
    host.querySelector('#cx-mente-t').textContent = t('titulo');
    el.intro.textContent = t('intro');
    el.linha.setAttribute('aria-label', t('linha'));
    botao.cancelar.textContent = t('cancelar');
    botao.diario.textContent = t('diario');
    botao.mais.textContent = t('mais');
    sujo = { blocos: new Set(), tudo: true, estado: true, fora: true };
    pedirQuadro();
  }

  /* ---------- A porta ---------- */
  function receber(msg) {
    const m = modelo.aplicar(msg);
    for (const chave of m.blocos) sujo.blocos.add(chave);
    sujo = { ...sujo, tudo: sujo.tudo || m.tudo, estado: sujo.estado || m.estado, fora: sujo.fora || m.fora };
    pedirQuadro();
  }
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.nexo !== 'mente-porta' || !event.ports?.[0]) return;
    porta?.close();
    porta = event.ports[0];
    porta.onmessage = (e) => receber(e.data);
    if (!aVista()) fecharPorta();
  });
  const aVista = () => Nexo.inSala?.('investigacoes') && document.visibilityState === 'visible';
  function fecharPorta() {
    if (!porta) return;
    porta.close();
    porta = null;
    bridge.menteFechar?.().catch(() => {});
  }
  async function acertarPorta() {
    if (!aVista()) { fecharPorta(); return; }
    if (porta || pedindo) return;
    pedindo = true;
    try { await bridge.menteAbrir(); } catch { /* sem a linha do tempo, a sala segue inteira */ } finally { pedindo = false; }
  }

  /* ---------- Cliques ---------- */
  const acoes = {
    async pausar() {
      const on = !pausado();
      const r = await bridge.cortexSetSettings({ pausa: on });
      if (r?.settings) cx.settings = r.settings;
      showToast(r?.ok === false ? r.reason || t('erro') : t(on ? 'pausei' : 'voltei'));
      sujo.estado = true;
      pedirQuadro();
    },
    async cancelar() { const r = await bridge.menteCancelar(); showToast(t(r?.ok ? 'cancelei' : 'nadaCancelar')); },
    async diario() { Nexo.go('activity'); },
    async mais() { porta?.postMessage({ tipo: 'mais', antes: modelo.antes() }); },
    async visto() { modelo.esquecerFora(); sujo.fora = true; pedirQuadro(); }
  };
  host.addEventListener('click', async (event) => {
    const q = event.target.closest('[data-questionar]');
    if (q) {
      const nome = q.closest('.cx-mente-bloco')?.querySelector('.cx-mente-passo')?.textContent || '';
      Nexo.questionarCortex?.({ trace: q.dataset.questionar, titulo: nome });
      return;
    }
    const b = event.target.closest('[data-mente]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try { await acoes[b.dataset.mente]?.(); } catch (error) { showToast(error.message || t('erro')); } finally { b.disabled = false; sujo.estado = true; pedirQuadro(); }
  });
  host.addEventListener('toggle', (event) => {
    const d = event.target;
    if (d === caixa) { sujo.tudo = true; pedirQuadro(); return; }
    if (!d.dataset?.raciocinio) return;
    if (d.open) pensamentosAbertos.add(d.dataset.raciocinio); else pensamentosAbertos.delete(d.dataset.raciocinio);
  }, true);

  Nexo.on?.('sala', () => void acertarPorta());
  Nexo.on?.('view', () => void acertarPorta());
  Nexo.on?.('cortex-settings', () => { sujo.estado = true; pedirQuadro(); });
  document.addEventListener('visibilitychange', () => void acertarPorta());
  document.addEventListener('nexo:locale-changed', textos);
  setInterval(() => { if (porta) { sujo.estado = true; pedirQuadro(); } }, 60000); // o "há 3 min" anda
  textos();
})();
