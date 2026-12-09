/*
 * Imunidade (fase 3), na sala Saúde do Cortex: o que costuma quebrar sem avisar, lido em modo só de leitura.
 * A coleta é do processo principal (electron/imunidade.cjs); a análise é a pura (src/cortex/imunidade.js), rodada aqui
 * com o hábito do cérebro (horas em que a placa de vídeo trabalha = horas de jogo) e os minutos do "o que limitou".
 * Ações só a pedido: adiar o Windows Update por 2 h (com volta) e limpar os arquivos de dentro de um cache de shader
 * quando o oráculo libera. Os avisos importantes vão para o portão do Cortex (NexoImunidadeView.avisos).
 */
(function () {
  const host = () => document.getElementById('cx-imunidade');
  const I = window.NexoImunidade;
  const R = window.NexoRaciocinio;
  const bridge = typeof desktopBridge !== 'undefined' ? desktopBridge : window.nexoDesktop;
  let data = null; let analysis = null; let loading = false; let loadedAt = 0;
  const DAY = 86400000;
  const ESTADO = { ok: 'Tudo certo', info: 'Para saber', atencao: 'Atenção', critico: 'Urgente' };
  const corners = () => '<i class="cx-c tl" aria-hidden="true"></i><i class="cx-c tr" aria-hidden="true"></i><i class="cx-c bl" aria-hidden="true"></i><i class="cx-c br" aria-hidden="true"></i>';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v) : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  const gb = (bytes) => (Number.isFinite(bytes) ? `${(bytes / 1073741824).toFixed(bytes >= 10737418240 ? 0 : 1).replace('.', ',')} GB` : '--');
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
      return r ? { ...r, id: disk.id, nome: disk.nome } : { id: disk.id, nome: disk.nome, estado: 'info', itens: [{ nivel: 'info', texto: disk.err === 'admin' ? 'Para ler a saúde direto do SSD, o Nexo precisa estar como administrador.' : 'O SSD não respondeu à leitura de saúde (nem pelo controlador, nem pelo Windows).' }] };
    });
    const autopsia = d.platform === 'win32' ? I.autopsia(d.dumps || [], d.eventos || {}) : null;
    const drivers = I.drivers(d.drivers || {});
    const shader = I.shader(d.shaders || [], { driverMudouEm: d.driverMudouEm, aberturasDesde: d.aberturasDesde, discoLivreGB: d.discoLivreGB });
    const freio = I.freio(loadedMinutes(), { firmware37: d.eventos?.firmware37 || 0 });
    let deriva = null;
    try { deriva = I.deriva(window.Nexo?.store?.calorDias?.() || []); } catch { deriva = null; }
    const emboscadas = d.windowsUpdate ? I.emboscadas(d.windowsUpdate, habit(), Date.now()) : null;
    const out = { nvme, autopsia, drivers, shader, freio, deriva, emboscadas };
    // Surpresa: um erro de hardware novo neste PC surpreende mais que um que já é rotina (Gamma-Poisson por dia).
    if (R && d.eventos?.whea?.length) {
      const today = Math.floor(Date.now() / DAY);
      const per = Array(30).fill(0);
      for (const e of d.eventos.whea) { const k = today - Math.floor(e.at / DAY); if (k >= 0 && k < 30) per[29 - k] += 1; }
      out.surpresaWhea = R.surpresaContagem(per.slice(0, 29), per[29]);
    }
    return out;
  }

  const chip = (estado) => `<span class="cx-chip" data-s="${esc(estado === 'critico' ? 'aguardando' : estado === 'atencao' ? 'esperando' : estado === 'ok' ? 'apoiada' : 'aberta')}">${esc(ESTADO[estado] || 'Para saber')}</span>`;
  const lines = (itens) => (itens || []).filter((i) => i && i.texto).map((i) => `<li data-n="${esc(i.nivel)}">${esc(i.texto)}</li>`).join('');
  function card(id, titulo, sec, extra = '', actions = '') {
    if (!sec) return '';
    return `<article class="cx-prop cx-imu" data-imu="${esc(id)}" data-s="${esc(sec.estado || 'ok')}">${corners()}<small>${chip(sec.estado || 'ok')}</small>
      <strong>${esc(titulo)}</strong>${extra}<ul class="cx-imu-list">${lines(sec.itens) || '<li data-n="ok">Nada fora do normal.</li>'}</ul>${actions ? `<div class="cx-actions">${actions}</div>` : ''}</article>`;
  }

  function render() {
    const el = host();
    if (!el) return;
    if (!I || !bridge?.imunidadeScan) { el.hidden = true; return; }
    el.hidden = false;
    const a = analysis;
    const head = `<header class="cx-head"><h3 id="cx-imunidade-t">Imunidade</h3></header>
      <p class="cx-flavor">O que costuma quebrar sem avisar: o SSD por dentro, as telas azuis, os drivers carregados, o cache de shader, o freio do processador e da placa de vídeo, e o Windows Update que acorda no meio da partida. Tudo só de leitura: o Nexo nunca desliga proteção do Windows nem apaga cache sozinho.${data?.at ? ` Lido às ${esc(new Date(data.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}.` : ''}</p>`;
    if (!a) {
      el.innerHTML = `${head}<p class="cx-empty">${loading ? 'Lendo o SSD, as telas azuis e os drivers… (pode levar até um minuto)' : 'Ainda não li.'}</p><div class="cx-actions"><button type="button" class="cx-btn ghost" data-imu-scan${loading ? ' disabled' : ''}>Ler agora</button></div>`;
      return;
    }
    const cards = [];
    for (const d of a.nvme) {
      const extra = Number.isFinite(d.vida) ? `<p class="cx-imu-big"><b>${d.vida}%</b> de vida útil garantida${Number.isFinite(d.tbEscritos) ? ` · ${String(d.tbEscritos).replace('.', ',')} TB escritos` : ''}${Number.isFinite(d.tempC) ? ` · ${d.tempC} °C` : ''}${d.fonte === 'wmi' ? ' · lido pelo Windows (o controlador não deixou)' : ''}</p>` : '';
      cards.push(card(`nvme-${d.id}`, `SSD ${d.nome || ''}`.trim(), d, extra));
    }
    if (a.autopsia) {
      const casos = a.autopsia.casos.slice(0, 4).map((c) => `<li data-n="info"><b>${esc(new Date(c.at).toLocaleDateString('pt-BR'))} · ${esc(c.nome)}</b> ${esc(c.leitura)}</li>`).join('');
      cards.push(card('autopsia', a.autopsia.casos.length ? `Telas azuis (${a.autopsia.casos.length})` : 'Telas azuis', { ...a.autopsia, itens: a.autopsia.itens.length || a.autopsia.casos.length ? a.autopsia.itens : [{ nivel: 'ok', texto: 'Nenhuma tela azul guardada nos últimos 6 meses.' }] },
        casos ? `<ul class="cx-imu-list cx-imu-cases">${casos}</ul>` : ''));
    }
    cards.push(card('drivers', 'Drivers carregados', a.drivers));
    const shaderActions = a.shader.podeLimpar ? a.shader.caches.filter((c) => c.arquivos > 0).slice(0, 4).map((c) => `<button type="button" class="cx-btn ghost" data-imu-shader="${esc(c.id)}" title="Apaga só os arquivos de dentro (a pasta fica). Os jogos recompilam na próxima abertura.">Limpar ${esc(c.nome)}</button>`).join('') : '';
    const shaderList = a.shader.caches.length ? `<p class="cx-imu-big">${a.shader.caches.map((c) => `${esc(c.nome)}: ${gb(c.bytes)}`).join(' · ')}</p>` : '';
    cards.push(card('shader', 'Cache de shader', a.shader, shaderList, shaderActions));
    if (a.freio.itens.length) cards.push(card('freio', 'Por que o clock caiu', { estado: 'info', itens: a.freio.itens }));
    if (a.deriva && a.deriva.itens.length) cards.push(card('deriva', 'Calor ao longo das semanas', a.deriva));
    if (a.emboscadas) {
      const e = a.emboscadas;
      const acts = [];
      if (e.aviso) acts.push('<button type="button" class="cx-btn" data-imu-wu="concluir">Concluir antes de jogar</button>');
      if (e.aviso && !e.pausado) acts.push('<button type="button" class="cx-btn ghost" data-imu-wu="adiar">Adiar 2 horas</button>');
      if (data?.windowsUpdate?.nexoPausou) acts.push('<button type="button" class="cx-btn ghost" data-imu-wu="desfazer">Desfazer o adiamento</button>');
      cards.push(card('emboscadas', 'Windows Update', e.itens.length ? e : { estado: 'ok', itens: [{ nivel: 'ok', texto: 'Nenhuma manutenção do Windows marcada para as próximas 2 horas.' }] }, '', acts.join('')));
    }
    el.innerHTML = `${head}<div class="cx-props cx-imu-grid">${cards.join('')}</div><div class="cx-actions"><button type="button" class="cx-btn ghost" data-imu-scan${loading ? ' disabled' : ''}>${loading ? 'Lendo…' : 'Ler de novo'}</button></div>`;
  }

  async function load(force = false) {
    if (!bridge?.imunidadeScan || loading) return;
    if (!force && data && Date.now() - loadedAt < 10 * 60000) { analysis = analyze(data); render(); return; }
    loading = true; render();
    try { data = await bridge.imunidadeScan({ force }); loadedAt = Date.now(); analysis = analyze(data); } catch (error) { toast(error?.message || 'Não consegui ler agora.'); }
    loading = false; render();
    window.Nexo?.emit?.('imunidade');
  }

  document.addEventListener('click', async (event) => {
    const b = event.target.closest('#cx-imunidade button');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-imu-scan')) { load(true); return; }
    if (b.dataset.imuWu === 'concluir') { bridge.openWindowsSettings?.('windowsupdate'); return; }
    if (b.dataset.imuWu === 'adiar' || b.dataset.imuWu === 'desfazer') {
      b.disabled = true;
      const r = b.dataset.imuWu === 'adiar' ? await bridge.imunidadeAdiar(2) : await bridge.imunidadeDesfazer();
      toast(r?.ok ? (b.dataset.imuWu === 'adiar' ? `Atualizações adiadas até ${new Date(r.ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Elas voltam sozinhas.` : 'Pronto: o adiamento foi desfeito.') : (r?.reason || 'Não deu agora.'));
      load(true);
      return;
    }
    if (b.dataset.imuShader) {
      b.disabled = true;
      const r = await bridge.imunidadeLimparShader(b.dataset.imuShader);
      toast(r?.ok ? `Pronto: ${r.apagados} arquivos apagados (${gb(r.bytes)})${r.presos ? `; ${r.presos} estavam em uso e ficaram` : ''}.` : (r?.reason || 'Não deu agora.'));
      load(true);
    }
  });

  window.Nexo?.on?.('sala', (part) => { if (part === 'saude') load(false); });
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
