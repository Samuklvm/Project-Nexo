/*
 * Imunidade (fase 3), na sala Saúde do Cortex: o que costuma quebrar sem avisar, lido em modo só de leitura.
 * A coleta é do processo principal (electron/imunidade.cjs); a análise é a pura (src/cortex/imunidade.js), rodada aqui
 * com o hábito do cérebro (horas em que a placa de vídeo trabalha = horas de jogo) e os minutos do "o que limitou".
 * Ações só a pedido: adiar o Windows Update por 2 h (com volta) e limpar os arquivos de dentro de um cache de shader
 * quando o oráculo libera; o conserto do Windows Update fica em imunidade-consertos.js. Os avisos importantes vão para o portão do Cortex (NexoImunidadeView.avisos).
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const host = () => document.getElementById('cx-imunidade');
  const I = window.NexoImunidade;
  const R = window.NexoRaciocinio;
  const C = window.NexoConsertos;
  const S = window.NexoSomDoPc;
  const T = window.NexoTelaDoPc;
  const U = window.NexoUsbDoPc;
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  let data = null; let analysis = null; let loading = false; let loadedAt = 0;
  const DAY = 86400000;
  const ESTADO = { get ok() { return t('imunidade.tela.tudoCerto'); }, get info() { return t('imunidade.tela.saber'); }, get atencao() { return t('imunidade.tela.atencao'); }, get critico() { return t('imunidade.tela.urgente'); } };
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v) : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  const gb = (bytes) => (Number.isFinite(bytes) ? window.NexoI18n.fmtBytes(bytes) : '--');
  const toast = (m) => (typeof showToast === 'function' ? showToast(m) : null);

  /** Horas de jogo prováveis: a média de uso da placa de vídeo por hora da semana (168 faixas). */
  function habit() {
    const g = window.Nexo?.store?.brain?.habitGrid?.('gpu');
    if (!g || !Array.isArray(g.grid) || g.grid.length !== 7) return null;
    return g.grid.flat();
  }
  /** Os minutos com carga dos últimos dias (o "o que limitou"), para o desembaralhador de throttling. */
  function loadedMinutes() {
    const st = window.Nexo?.store;
    if (!st?.bottleneckDays || !st.bottleneckRows) return [];
    return st.bottleneckDays().slice(-3).flatMap((day) => st.bottleneckRows(day));
  }

  function analyze(d) {
    if (!I || !d) return null;
    const nvme = (d.nvme || []).map((disk) => {
      const r = disk.log ? I.nvme(disk.log, disk.historico || []) : null;
      return r ? { ...r, id: disk.id, nome: disk.nome } : { id: disk.id, nome: disk.nome, estado: 'info', itens: [{ nivel: 'info', texto: disk.err === 'admin' ? t('imunidade.tela.lerSaudeDiretoSsd') : t('imunidade.tela.ssdNaoRespondeuLeitura') }] };
    });
    const autopsia = d.platform === 'win32' ? I.autopsia(d.dumps || [], d.eventos || {}) : null;
    const drivers = I.drivers(d.drivers || {});
    const shader = I.shader(d.shaders || [], { driverMudouEm: d.driverMudouEm, aberturasDesde: d.aberturasDesde, discoLivreGB: d.discoLivreGB, steam: d.steam, tdr: d.eventos?.tdr });
    const freio = I.freio(loadedMinutes(), { firmware37: d.eventos?.firmware37 || 0 });
    let deriva = null;
    try { deriva = I.deriva(window.Nexo?.store?.calorDias?.() || []); } catch { deriva = null; }
    const emboscadas = d.windowsUpdate ? I.emboscadas(d.windowsUpdate, habit(), Date.now()) : null;
    const circulo = I.emCirculo(d.windowsUpdate?.historico?.eventos, d.windowsUpdate?.historico?.cbs || [], Date.now());
    const conexao = d.conexao?.length ? I.conexao(d.conexao) : null;
    const out = { nvme, bateria: I.bateria(d.baterias), memoria: I.memoria(d.memoria), autopsia, drivers, shader, freio, deriva, conexao, emboscadas, circulo, som: I.som(d.som), tela: I.tela(d.tela), usb: I.usb(d.usb) };
    // Surpresa: um erro de hardware novo neste PC surpreende mais que um que já é rotina (Gamma-Poisson por dia).
    if (R && d.eventos?.whea?.length) {
      const today = Math.floor(Date.now() / DAY);
      const per = Array(30).fill(0);
      for (const e of d.eventos.whea) { const k = today - Math.floor(e.at / DAY); if (k >= 0 && k < 30) per[29 - k] += 1; }
      out.surpresaWhea = R.surpresaContagem(per.slice(0, 29), per[29]);
    }
    return out;
  }

  const hora = (at) => window.NexoI18n.fmtDate(at, { hour: '2-digit', minute: '2-digit' });
  const chip = (estado) => `<span class="cx-chip" data-s="${esc(estado === 'critico' ? 'aguardando' : estado === 'atencao' ? 'esperando' : estado === 'ok' ? 'apoiada' : 'aberta')}">${esc(ESTADO[estado] || t('imunidade.tela.saber'))}</span>`;
  const lines = (itens) => (itens || []).filter((i) => i && i.texto).map((i) => `<li data-n="${esc(i.nivel)}">${esc(i.texto)}</li>`).join('');
  function card(id, titulo, sec, extra = '', actions = '') {
    if (!sec) return '';
    return `<article class="cx-prop cx-imu" data-imu="${esc(id)}" data-s="${esc(sec.estado || 'ok')}"><header><strong>${esc(titulo)}</strong><small>${chip(sec.estado || 'ok')}</small></header>
      <div class="cx-imu-body">${extra}<ul class="cx-imu-list">${lines(sec.itens) || `<li data-n="ok">${t('imunidade.tela.nadaForaNormal')}</li>`}</ul>${actions ? `<div class="cx-actions">${actions}</div>` : ''}</div></article>`;
  }

  function render() {
    const el = host();
    if (!el) return;
    if (!I || !bridge?.imunidadeScan) { el.hidden = true; return; }
    el.hidden = false;
    const a = analysis;
    const head = `<header class="section-head"><div><h2 id="cx-imunidade-t">${t('imunidade.tela.titulo')}</h2><p>${t('imunidade.tela.costumaQuebrarSemAvisar')}${data?.at ? ` ${t('imunidade.tela.lidoAs', { hora: hora(data.at) })}` : ''}</p></div></header>`;
    if (!a) {
      el.innerHTML = `${head}<p class="cx-empty">${loading ? t('imunidade.tela.lendoSsdTelasAzuis') : t('imunidade.tela.aindaNaoLi')}</p><div class="cx-actions"><button type="button" class="btn sm" data-imu-scan${loading ? ' disabled' : ''}>${t('imunidade.tela.lerAgora')}</button></div>`;
      return;
    }
    const cards = [];
    for (const d of a.nvme) {
      const detalhes = [Number.isFinite(d.tbEscritos) ? t('imunidade.tela.tbEscritos', { n: window.NexoI18n.fmtNumber(d.tbEscritos) }) : '', Number.isFinite(d.tempC) ? `${d.tempC} °C` : '', d.fonte === 'wmi' ? t('imunidade.tela.peloWindows') : ''].filter(Boolean).join(' · ');
      const extra = Number.isFinite(d.vida) ? `<p class="cx-imu-big"><b>${d.vida}%</b> ${t('imunidade.tela.vidaUtilGarantida')}${detalhes ? ` · ${detalhes}` : ''}</p>` : '';
      cards.push(card(`nvme-${d.id}`, `SSD ${d.nome || ''}`.trim(), d, extra));
    }
    const ciclos = a.bateria?.ciclos?.length ? `<p class="cx-imu-big">${a.bateria.ciclos.map((n) => esc(window.NexoI18n.tp('imunidade.tela.ciclos', n))).join(' · ')}</p>` : '';
    cards.push(card('bateria', t('imunidade.tela.bateria'), a.bateria, ciclos), card('memoria', t('imunidade.tela.errosDeHardware'), a.memoria));
    if (a.autopsia) {
      const casos = a.autopsia.casos.slice(0, 4).map((c) => `<li data-n="info"><b>${esc(window.NexoI18n.fmtDate(c.at, { dateStyle: 'short', timeStyle: 'short' }))} · ${esc(c.nome)}</b> ${esc([c.leitura, ...c.antes].join(' '))}</li>`).join('');
      cards.push(card('autopsia', a.autopsia.casos.length ? `${t('imunidade.tela.telasAzuis')} (${a.autopsia.casos.length})` : t('imunidade.tela.telasAzuis'), { ...a.autopsia, itens: a.autopsia.itens.length || a.autopsia.casos.length ? a.autopsia.itens : [{ nivel: 'ok', texto: t('imunidade.tela.nenhumaTelaAzulGuardada') }] },
        casos ? `<ul class="cx-imu-list cx-imu-cases">${casos}</ul>` : ''));
    }
    cards.push(card('drivers', t('imunidade.tela.driversCarregados'), a.drivers));
    const shaderActions = a.shader.podeLimpar ? a.shader.caches.filter((c) => c.arquivos > 0 && c.id !== 'steam').slice(0, 4).map((c) => `<button type="button" class="btn sm" data-imu-shader="${esc(c.id)}" title="${esc(t('imunidade.tela.limparDica'))}">${t('imunidade.tela.limpar', { nome: esc(c.nome) })}</button>`).join('') : '';
    const shaderList = a.shader.caches.length ? `<p class="cx-imu-big">${a.shader.caches.map((c) => `${esc(c.nome)}: ${gb(c.bytes)}`).join(' · ')}</p>` : '';
    cards.push(card('shader', t('imunidade.tela.cacheShader'), a.shader, shaderList, shaderActions));
    cards.push(card('conexao', t('imunidade.tela.conexaoPlaca'), a.conexao));
    if (a.freio.itens.length) cards.push(card('freio', t('imunidade.tela.clockCaiu'), { estado: 'info', itens: a.freio.itens }));
    if (a.deriva && a.deriva.itens.length) cards.push(card('deriva', t('imunidade.tela.calorLongoSemanas'), a.deriva));
    if (a.som) cards.push(card('som', t('imunidade.tela.som'), a.som, '', S.botoes(a.som)));
    if (a.tela) cards.push(card('tela', t('imunidade.tela.taxa'), a.tela, '', T.botoes(a.tela)));
    if (a.usb) cards.push(card('usb', t('imunidade.tela.usb'), a.usb, '', U.botao(a.usb)));
    if (a.emboscadas) {
      const e = a.emboscadas;
      const acts = [];
      if (e.aviso) acts.push('<button type="button" class="btn sm primary" data-imu-wu="concluir">' + t('imunidade.tela.concluirAntesJogar') + '</button>');
      if (e.aviso && !e.pausado) acts.push('<button type="button" class="btn sm" data-imu-wu="adiar">' + t('imunidade.tela.adiar2Horas') + '</button>');
      if (data?.windowsUpdate?.nexoPausou) acts.push('<button type="button" class="btn sm" data-imu-wu="desfazer">' + t('imunidade.tela.desfazerAdiamento') + '</button>');
      const tudo = { estado: a.circulo.itens.length && e.estado !== 'critico' ? a.circulo.estado : e.estado, itens: [...a.circulo.itens, ...C.linhas(a.circulo.casos), ...e.itens] };
      acts.unshift(C.botoes(a.circulo.casos));
      if (a.circulo.itens.length && !e.aviso) acts.push('<button type="button" class="btn sm" data-imu-wu="concluir">' + t('imunidade.tela.abrirWindowsUpdate') + '</button>');
      cards.push(card('emboscadas', t('imunidade.tela.windowsUpdate'), tudo.itens.length ? tudo : { estado: 'ok', itens: [{ nivel: 'ok', texto: t('imunidade.tela.nenhumaManutencaoWindowsMarcada') }] }, '', acts.join('')));
    }
    el.innerHTML = `${head}<div class="cx-props cx-imu-grid">${cards.join('')}</div><div class="cx-actions"><button type="button" class="btn sm" data-imu-scan${loading ? ' disabled' : ''}>${loading ? t('imunidade.tela.lendo') : t('imunidade.tela.lerDeNovo')}</button></div>`;
  }

  async function load(force = false) {
    if (!bridge?.imunidadeScan || loading) return;
    if (!force && data && Date.now() - loadedAt < 10 * 60000) { analysis = analyze(data); render(); return; }
    loading = true; render();
    try { const [lido, som, tela, usb] = await Promise.all([bridge.imunidadeScan({ force }), S.ler(), T.ler(), U.ler(), C.ler()]); data = { ...lido, som, tela, usb }; loadedAt = Date.now(); analysis = analyze(data); if (analysis) window.Nexo?.emit?.('imunidade', I.niveis(I.avisos(analysis))); } catch (error) { toast(error?.message || t('imunidade.tela.naoConseguiLerAgora')); }
    loading = false; render();
    window.Nexo?.emit?.('imunidade');
  }

  document.addEventListener('click', async (event) => {
    const b = event.target.closest('#cx-imunidade button');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-imu-scan')) { void load(true); return; }
    if (b.dataset.conserto) { await C.clicou(b.dataset.conserto, render); return; }
    if (b.dataset.som) { await S.clicou(b.dataset.som, analysis.som, async () => { data.som = await S.ler(); analysis = analyze(data); render(); }); return; }
    if (b.dataset.tela) { await T.clicou(b.dataset.tela, analysis.tela, async () => { data.tela = await T.ler(); analysis = analyze(data); render(); }); return; }
    if (b.hasAttribute('data-usb')) { await U.clicou(async () => { data.usb = await U.ler(); analysis = analyze(data); render(); }); return; }
    if (b.dataset.imuWu === 'concluir') { bridge.openWindowsSettings?.('windowsupdate'); return; }
    if (b.dataset.imuWu === 'adiar' || b.dataset.imuWu === 'desfazer') {
      b.disabled = true;
      const r = b.dataset.imuWu === 'adiar' ? await bridge.imunidadeAdiar(2) : await bridge.imunidadeDesfazer();
      toast(r?.ok ? (b.dataset.imuWu === 'adiar' ? t('imunidade.tela.adiadas', { hora: hora(r.ate) }) : t('imunidade.tela.prontoAdiamentoFoiDesfeito')) : (r?.reason || t('imunidade.tela.naoDeuAgora')));
      void load(true);
      return;
    }
    if (b.dataset.imuShader) {
      b.disabled = true;
      const r = await bridge.imunidadeLimparShader(b.dataset.imuShader);
      toast(r?.ok ? `${t('imunidade.tela.apagados', { n: r.apagados, tamanho: gb(r.bytes) })}${r.presos ? ` ${t('imunidade.tela.presosDepois', { n: r.presos })}` : ''}` : (r?.reason || t('imunidade.tela.naoDeuAgora')));
      void load(true);
    }
  });

  window.Nexo?.on?.('sala', (part) => { if (part === 'saude') void load(false); });
  // Uma leitura em segundo plano 2 minutos depois de abrir (e a cada 6 h): o Cortex pode avisar sem a sala aberta.
  if (bridge?.imunidadeScan) { setTimeout(() => load(false), 120000); setInterval(() => load(false), 6 * 3600000); }

  window.NexoImunidadeView = {
    /** Os avisos para o portão do Cortex (tipo e surpresa), com a sala onde a pessoa resolve. */
    avisos: () => {
      if (!analysis || !I) return [];
      return I.avisos(analysis).map((a) => ({ ...a, desde: loadedAt || Date.now(), sala: 'saude', ...(a.id === 'imunidade:autopsia' && Number.isFinite(analysis.surpresaWhea) ? { surpresa: analysis.surpresaWhea } : {}) }));
    },
    reload: () => load(true),
    _analysis: () => analysis
  };
})();
