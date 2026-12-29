/*
 * O teste da internet cheia, embaixo do diagnóstico de rede: enche o download e o envio e mostra quanto o ping sobe. Gasta
 * dados de verdade, então sempre pede confirmação e tem o botão de parar.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const bridge = desktopBridge;
  const run = document.getElementById('net-carga-run');
  const stop = document.getElementById('net-carga-stop');
  const box = document.getElementById('net-carga-result');
  if (!run || !stop || !box) return;
  const { fmtBytes, fmtDate, fmtNumber } = window.NexoI18n;
  const LADOS = ['parada', 'download', 'envio'];
  const NOME = { parada: () => t('cortex.net.cargaParada'), download: () => t('cortex.net.cargaBaixando'), envio: () => t('cortex.net.cargaEnviando') };
  const TOM = { ok: 'good', aviso: 'warn', problema: 'bad' };
  const ms = (n) => (Number.isFinite(n) ? t('cortex.net.cargaMs', { ms: fmtNumber(Math.round(n)) }) : '--');
  const mbps = (n) => (Number.isFinite(n) ? t('cortex.net.cargaMbps', { mbps: fmtNumber(n, { maximumFractionDigits: n < 10 ? 1 : 0 }) }) : '');

  /** Quão bom é o RPM, pelas faixas do rascunho do IETF. */
  function faixa(rpm) {
    if (rpm >= 6000) return t('cortex.net.cargaRpmOtimo');
    if (rpm >= 1000) return t('cortex.net.cargaRpmBom');
    return t(rpm >= 300 ? 'cortex.net.cargaRpmMeio' : 'cortex.net.cargaRpmRuim');
  }

  function comparar({ anterior, sobe }) {
    if (!Number.isFinite(anterior?.sobe) || !Number.isFinite(sobe)) return '';
    return `<p class="muted">${escapeHtml(t('cortex.net.cargaAntes', { data: fmtDate(anterior.at, { day: '2-digit', month: '2-digit' }), antes: ms(anterior.sobe), agora: ms(sobe) }))}</p>`;
  }

  /** O que fazer no roteador, na ordem. */
  function roteiro(limites) {
    if (!limites?.download || !limites.envio) return '';
    const passos = [t('cortex.net.roteiroAbrir'), t('cortex.net.roteiroProcurar'), t('cortex.net.roteiroLimites', { download: fmtNumber(limites.download), envio: fmtNumber(limites.envio) }),
      t('cortex.net.roteiroFila'), t('cortex.net.roteiroAceleracao'), t('cortex.net.roteiroTestar')];
    return `<details class="net-roteiro"><summary>${escapeHtml(t('cortex.net.roteiroTitulo'))}</summary><ol>${passos.map((passo) => `<li>${escapeHtml(passo)}</li>`).join('')}</ol></details>`;
  }

  function render(r) {
    const teto = Math.max(1, ...LADOS.map((lado) => r.medida[lado]?.ping || 0));
    const linha = (lado) => {
      const m = r.medida[lado] || {};
      return `<li><span>${escapeHtml(NOME[lado]())}</span><i class="net-carga-barra"><b data-parte="${(m.ping || 0) / teto * 100}"></b></i><strong>${escapeHtml(ms(m.ping))}</strong><small>${escapeHtml(mbps(m.mbps))}</small></li>`;
    };
    const rpm = Math.min(...['download', 'envio'].map((lado) => r.medida[lado]?.rpm ?? Infinity));
    const notas = [r.conselho, Number.isFinite(rpm) && t('cortex.net.cargaRpm', { rpm: fmtNumber(rpm), faixa: faixa(rpm) })].filter(Boolean);
    box.innerHTML = `<p class="net-summary ${TOM[r.nivel] || 'warn'}">${escapeHtml(r.titulo)}</p>
      <ul class="net-carga-linhas" aria-label="${escapeHtml(t('cortex.net.cargaTabela'))}">${LADOS.map(linha).join('')}</ul>
      ${notas.map((nota) => `<p>${escapeHtml(nota)}</p>`).join('')}${roteiro(r.limites)}${comparar(r)}
      <p class="muted">${escapeHtml(t('cortex.net.cargaGastou', { tamanho: fmtBytes(r.medida.bytes) }))}</p>`;
    for (const barra of box.querySelectorAll('[data-parte]')) barra.style.setProperty('width', `${Number(barra.dataset.parte)}%`);
  }

  function passo(p) {
    const linha = box.querySelector('.net-wait p');
    if (!linha || p.sentido === 'parada') return;
    linha.textContent = `${NOME[p.sentido]()}: ${mbps(p.mbps)}`;
  }

  async function testar() {
    if (!bridge?.loadTestNetwork) { showToast(t('cortex.net.disponivelAplicativoDesktop')); return; }
    if (!await Nexo.confirm({ title: t('cortex.net.cargaTitulo'), body: t('cortex.net.cargaConfirmar'), confirmLabel: t('cortex.net.cargaTestar') })) return;
    setButtonBusy(run, true, t('cortex.net.cargaTestando'));
    stop.hidden = false;
    box.innerHTML = `<div class="net-wait"><span class="spinner" aria-hidden="true"></span><p role="status">${escapeHtml(t('cortex.net.cargaMedindoParada'))}</p></div>`;
    try {
      const r = await bridge.loadTestNetwork();
      if (r.parado) { box.innerHTML = `<p class="muted">${escapeHtml(t('cortex.net.cargaParado'))}</p>`; return; }
      render(r);
      void Nexo.redeLinux?.ler();
      recordActivity('diagnostico-de-rede', r.titulo);
    } catch (error) { box.innerHTML = `<p class="notes-line">${escapeHtml(error.message || t('cortex.net.naoDeuMedirRede'))}</p>`; }
    finally { stop.hidden = true; setButtonBusy(run, false); }
  }

  bridge?.onNetworkLoadStep?.(passo);
  run.addEventListener('click', () => { void testar(); });
  stop.addEventListener('click', () => { stop.hidden = true; void bridge.stopNetworkLoadTest(); });
})();
