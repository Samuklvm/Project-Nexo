/*
 * Ajustes · Desempenho: as horas de silêncio (v0.11.21, item 7). A pessoa pinta a semana numa grade de 7 dias por 24 horas,
 * com o mouse, o dedo ou o teclado (setas andam, Espaço marca). A conta mora em src/silencio.js; quem troca o modo de
 * energia é o processo principal.
 */
(function () {
  const i18n = window.NexoI18n;
  const t = i18n.t;
  const bridge = desktopBridge;
  const byId = (id) => document.getElementById(id);
  const grade = byId('silencio-grade');
  if (!grade || !bridge?.quietHours) return;
  const S = NexoSilencio;
  const ligar = byId('set-silencio');
  const DIAS = [1, 2, 3, 4, 5, 6, 0]; // a semana na tela começa na segunda
  const ESPERA_MS = 500; // pintar várias horas vira um pedido só
  let visto = { ligado: false, grade: S.VAZIA };
  let foco = DIAS[0] * 24;
  let pintando = null; // '1' ou '0' enquanto o botão está apertado
  let pendente = 0;

  const dia = (d, weekday) => i18n.fmtDate(new Date(2023, 0, 1 + d), { weekday }); // 1º de janeiro de 2023 foi um domingo
  const hora = (h) => i18n.fmtDate(new Date(2023, 0, 1, h), { hour: '2-digit', minute: '2-digit' });
  const quando = (at) => i18n.fmtDate(at, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const celula = (i) => grade.querySelector(`[data-i="${i}"]`);

  function montar() {
    const horas = Array.from({ length: 24 }, (_, h) => `<span class="h-hour">${h % 3 === 0 ? h : ''}</span>`).join('');
    const linha = (d) => `<span class="h-label">${escapeHtml(dia(d, 'short'))}</span>${Array.from({ length: 24 }, (_, h) => `<button class="cell" type="button" data-i="${d * 24 + h}" tabindex="-1" aria-label="${escapeHtml(`${dia(d, 'long')}, ${hora(h)}`)}"></button>`).join('')}`;
    grade.innerHTML = `<span></span>${horas}${DIAS.map(linha).join('')}`;
    pintar();
  }
  function pintar() {
    for (const botao of grade.querySelectorAll('.cell')) {
      const i = Number(botao.dataset.i);
      botao.setAttribute('aria-pressed', String(visto.grade[i] === '1'));
      botao.tabIndex = i === foco ? 0 : -1;
    }
  }

  const PARADO = { jogo: 'jogo', bateria: 'bateria', economia: 'economia', ja: 'ja', plano: 'plano', pessoa: 'pessoa' };
  function frase() {
    if (!visto.ligado) return '';
    const muda = visto.muda ? quando(visto.muda) : '';
    if (!visto.agora) return t('settings.silencio.proxima', { quando: muda });
    if (visto.quieto) return muda ? t('settings.silencio.agora', { quando: muda }) : t('settings.silencio.sempre');
    return visto.porque ? t(`settings.silencio.${PARADO[visto.porque] || 'falhou'}`) : '';
  }
  function mostrar(novo) {
    visto = { ...visto, ...novo };
    ligar.checked = visto.ligado;
    byId('silencio-semana').hidden = !visto.ligado;
    const linha = byId('silencio-estado');
    linha.textContent = frase();
    linha.hidden = !linha.textContent;
    setText('silencio-horas', plural('settings.silencio.horas', S.horas(visto.grade)));
    pintar();
    Nexo.emit('silencio');
  }

  /** O Diário guarda quando as horas de silêncio foram ligadas; reverter por lá é desligar aqui. */
  function anotar(antes) {
    if (antes === visto.ligado) return;
    if (visto.ligado) {
      Nexo.journal.record({ actionId: 'silencio', title: t('settings.silencio.title'), risk: 'baixo', reversible: true, before: { ligado: false }, after: { ligado: true }, detail: plural('settings.silencio.horas', S.horas(visto.grade)) });
    } else {
      for (const entrada of Nexo.journal.list().filter((e) => e.actionId === 'silencio' && e.status === 'applied')) Nexo.journal.markReverted(entrada.id, t('activity.valorAnteriorVolta'));
    }
    Nexo.emit('journal');
  }
  let gravado = false;
  async function guardar(pedido) {
    clearTimeout(pendente);
    pendente = 0;
    mostrar(pedido);
    try {
      mostrar(await bridge.saveQuietHours(pedido));
      anotar(gravado);
      gravado = visto.ligado;
    } catch (erro) {
      showToast(erro.message || t('settings.saveFail'));
      mostrar(await bridge.quietHours());
    }
  }
  const depois = () => { clearTimeout(pendente); pendente = setTimeout(() => { void guardar({ ligado: true, grade: visto.grade }); }, ESPERA_MS); };
  const sugestao = () => S.sugerir(Nexo.store?.brain?.habitGrid?.('gpu').grid.flat());

  function marcar(i, valor) {
    if (visto.grade[i] === valor) return;
    visto.grade = `${visto.grade.slice(0, i)}${valor}${visto.grade.slice(i + 1)}`;
    pintar();
    setText('silencio-horas', plural('settings.silencio.horas', S.horas(visto.grade)));
    depois();
  }
  const daCelula = (alvo) => { const botao = alvo?.closest?.('#silencio-grade .cell'); return botao ? Number(botao.dataset.i) : null; };

  ligar.addEventListener('change', () => { void guardar({ ligado: ligar.checked, grade: ligar.checked && !S.horas(visto.grade) ? sugestao() : visto.grade }); });
  grade.addEventListener('pointerdown', (event) => {
    const i = daCelula(event.target);
    if (i === null || event.button !== 0) return;
    event.target.releasePointerCapture?.(event.pointerId); // no toque, o dedo precisa alcançar as outras horas
    pintando = visto.grade[i] === '1' ? '0' : '1';
    foco = i;
    marcar(i, pintando);
  });
  grade.addEventListener('pointermove', (event) => {
    if (pintando === null) return;
    const i = daCelula(document.elementFromPoint(event.clientX, event.clientY));
    if (i !== null) marcar(i, pintando);
  });
  for (const fim of ['pointerup', 'pointercancel']) window.addEventListener(fim, () => { pintando = null; });
  // Espaço, Enter e leitor de tela chegam como um clique sem ponteiro; o do mouse já foi contado no pointerdown.
  grade.addEventListener('click', (event) => {
    const i = daCelula(event.target);
    if (i === null || event.detail > 0) return;
    foco = i;
    marcar(i, visto.grade[i] === '1' ? '0' : '1');
  });
  const PASSO = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  grade.addEventListener('keydown', (event) => {
    const passo = PASSO[event.key];
    if (!passo) return;
    event.preventDefault();
    const linha = (DIAS.indexOf(Math.floor(foco / 24)) + passo[0] + 7) % 7;
    foco = DIAS[linha] * 24 + (((foco % 24) + passo[1] + 24) % 24);
    pintar();
    celula(foco).focus();
  });
  byId('silencio-noite').addEventListener('click', () => { void guardar({ ligado: true, grade: S.noite() }); });
  byId('silencio-sugerir').addEventListener('click', () => { void guardar({ ligado: true, grade: sugestao() }); });
  bridge.onQuietHours?.((novo) => { if (pintando === null && !pendente) mostrar(novo); });

  const ler = () => bridge.quietHours().then((novo) => { gravado = novo.ligado; mostrar(novo); }).catch(() => {});
  Nexo.on('view', (view) => { if (view === 'settings') void ler(); });
  document.addEventListener('nexo:language-changed', () => { montar(); mostrar({}); });
  Nexo.silencio = {
    get: () => (visto.ligado ? { ligado: true, grade: visto.grade } : { ligado: false, grade: S.VAZIA }),
    set: (pedido) => { void guardar(pedido); },
    desfazer: async () => { await guardar({ ligado: false, grade: visto.grade }); return !visto.ligado; }
  };
  montar();
  void ler();
})();
