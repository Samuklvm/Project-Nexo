/* Atividade: o placar em cima do Diário de alterações (v0.11.21, item 34; a conta mora em src/placar.js). */
(function () {
  const i18n = window.NexoI18n;
  const t = i18n.t;
  const box = document.getElementById('placar');
  if (!box) return;
  const METRICA = {
    envio: () => t('activity.placar.envio'), inicio: () => t('activity.placar.inicio'), conjunto: () => t('activity.placar.conjunto'), roteador: () => t('activity.placar.roteador')
  };
  const nome = (tipo) => METRICA[tipo]?.() || NexoOptimizer.METRIC.get(tipo)?.label || '';
  const ms = (n) => i18n.fmtNumber(n, { style: 'unit', unit: 'millisecond', maximumFractionDigits: n < 10 ? 2 : 0 });
  const segundos = (n) => i18n.fmtNumber(n / 1000, { style: 'unit', unit: 'second', maximumFractionDigits: 1 });
  function valor({ tipo, antes, depois, pct }) {
    if (pct !== undefined) return pctComSinal(pct);
    const numero = tipo === 'inicio' ? segundos : ms;
    return `${numero(antes)} → ${numero(depois)}`;
  }

  function desenhar() {
    const entradas = Nexo.journal.list();
    const total = NexoPlacar.somar(Nexo.journal.arquivo(), NexoPlacar.contar(entradas));
    box.hidden = !total.feitas && !total.liberado;
    if (box.hidden) return;
    const numeros = [
      [i18n.fmtNumber(total.feitas), t('activity.placar.feitas')], [i18n.fmtNumber(total.medidas), t('activity.placar.medidas')],
      [i18n.fmtNumber(total.voltaram), t('activity.placar.voltaram')], [formatBytes(total.liberado), t('activity.placar.liberado')]
    ];
    const ganhos = NexoPlacar.valendo(entradas).filter(({ ganho }) => nome(ganho.tipo));
    const linha = ({ titulo, ganho }) => `<li><span><strong>${escapeHtml(nome(ganho.tipo))}</strong><small>${escapeHtml(titulo)}</small></span><b>${escapeHtml(valor(ganho))}</b></li>`;
    box.innerHTML = `<div class="sheet-head"><div><h3>${escapeHtml(t('activity.placar.titulo'))}</h3><p class="muted">${escapeHtml(t('activity.placar.desde', { data: i18n.fmtDate(total.desde, { dateStyle: 'long' }) }))}</p></div></div>
      <dl class="placar-numeros">${numeros.map(([n, rotulo]) => `<div><dt>${escapeHtml(rotulo)}</dt><dd>${escapeHtml(n)}</dd></div>`).join('')}</dl>
      ${ganhos.length ? `<h4>${escapeHtml(t('activity.placar.ganhos'))}</h4><ul class="placar-ganhos">${ganhos.map(linha).join('')}</ul>` : ''}
      <p class="muted placar-nota">${escapeHtml(t(ganhos.length ? 'activity.placar.naoSoma' : 'activity.placar.semGanho'))}</p>`;
  }
  Nexo.on('journal', desenhar);
  Nexo.on('view', (view) => { if (view === 'activity') desenhar(); });
  document.addEventListener('nexo:locale-changed', desenhar);
  desenhar();
})();
