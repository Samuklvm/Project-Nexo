/*
 * O mapa das portas USB no relatório da Análise profunda (v0.11.20, item 36): cada grupo de portas do PC, o que está
 * ligado em qual porta e onde o mouse rápido fica melhor. Os grupos vêm prontos de src/deep-analysis/portas-usb.js.
 *
 * Nem o Windows nem o Linux dizem onde cada porta fica no gabinete: por isso o botão, que lê de novo depois que a pessoa
 * troca o cabo de lugar.
 */
(window.NexoPartes = window.NexoPartes || {})['view-deep/portas-usb'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { bridge, cardTitle, reportBox } = ctx;
  const TOM = { mouse: '', livre: 'risk-baixo', pesado: 'risk-moderado' };

  function itemHtml(item) {
    const tipos = item.tipos.map((tipo) => t(`cortex.da.usb.tipo.${tipo}`)).join(', ');
    const ritmo = item.rapido ? t('cortex.da.usb.porSegundo', { hz: window.NexoI18n.fmtNumber(item.hz) }) : '';
    const detalhe = [item.hub ? t('cortex.da.usb.tipo.hub') : tipos, ritmo].filter(Boolean).join(' · ');
    const filhos = item.filhos.length ? `<ul>${item.filhos.map(itemHtml).join('')}</ul>` : '';
    return `<li${item.rapido ? ' data-rapido' : ''}><span class="usb-porta" title="${escapeHtml(t('cortex.da.usb.portaN', { n: item.porta ?? '?' }))}">${item.porta ?? '·'}</span>
      <span class="usb-nome">${escapeHtml(item.nome || t('cortex.da.usb.semNome'))}${detalhe ? `<small>${escapeHtml(detalhe)}</small>` : ''}</span>${filhos}</li>`;
  }

  function grupoHtml(grupo) {
    const selo = grupo.estado ? `<span class="chip ${TOM[grupo.estado]}">${escapeHtml(t(`cortex.da.usb.grupo.${grupo.estado}`))}</span>` : '';
    const corpo = grupo.itens.length ? `<ul>${grupo.itens.map(itemHtml).join('')}</ul>` : `<p class="muted">${escapeHtml(t('cortex.da.usb.grupoVazio'))}</p>`;
    return `<div class="usb-grupo" data-estado="${grupo.estado || ''}"><header><strong>${escapeHtml(t('cortex.da.usb.grupoN', { n: grupo.n }))}</strong>${selo}</header>${corpo}</div>`;
  }

  /** O cartão, ou '' quando este PC não deixou ler as portas. */
  function usbHtml(usb) {
    const grupos = NexoDeep.gruposUsb(usb);
    if (!grupos.some((g) => g.itens.length)) return '';
    const botao = bridge?.readUsbPorts ? `<button class="btn sm" type="button" data-usb-ler>${escapeHtml(t('cortex.da.usb.lerDeNovo'))}</button>` : '';
    return `<section class="deep-card deep-usb">${cardTitle('i-usb', t('cortex.da.usb.mapaTitulo'))}<p class="muted">${escapeHtml(t('cortex.da.usb.mapaExplica'))}</p>
      <div class="usb-grupos">${grupos.map(grupoHtml).join('')}</div>${botao}</section>`;
  }

  reportBox.addEventListener('click', async (event) => {
    const botao = event.target.closest('[data-usb-ler]');
    if (!botao) return;
    botao.disabled = true;
    const usb = await bridge.readUsbPorts().catch(() => null);
    const html = usbHtml(usb);
    botao.disabled = false;
    if (html) { botao.closest('.deep-usb').outerHTML = html; showToast(t('cortex.da.usb.lidoDeNovo')); } else showToast(t('cortex.da.usb.naoDeuParaLer'));
  });
  Object.assign(ctx, { usbHtml });
};
