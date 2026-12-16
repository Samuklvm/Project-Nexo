/*
 * Barra de estado da Conversa (0.11.17, item 20): parte de src/view-conversa.js. A Conversa virou a tela principal do
 * Cortex, então o que ele está fazendo agora fica numa linha compacta em cima dela (ritmo, teste em andamento,
 * permissão, investigações abertas e esperando você), e cada sala fica a um clique. Relê ao abrir a sala, quando o
 * Cortex avisa que mudou algo (no máximo a cada 3 s) e a cada 15 s com a sala aberta.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/status'] = function instalar(ctx) {
  const { bridge, has } = ctx;
  const bar = document.getElementById('cv-status');
  if (!bar) return;
  const tr = (key, vars, fallback) => window.NexoI18n?.t(`cortex.status.${key}`, vars, fallback) || fallback;
  const te = (key, vars, fallback) => escapeHtml(tr(key, vars, fallback));
  const SALAS = [
    ['investigacoes', 'Investigações'], ['analise', 'Análise'], ['sessoes', 'Sessões'], ['laboratorio', 'Laboratório'], ['saude', 'Saúde']
  ];
  const PERMS = { observar: ['permObservar', 'Só observar'], pedir: ['permPedir', 'Pede antes de testar'], sozinho: ['permSozinho', 'Testa sozinho'] };
  let stats = null;
  let rhythm = null;
  let at = 0;

  function render() {
    const inv = stats?.investigacoes || {};
    const testando = rhythm?.testando || stats?.testando;
    const live = testando
      ? `<span class="cv-st-live is-on"><i aria-hidden="true"></i>${te('testando', { tipo: testando }, 'Testando agora ({tipo})')}</span>`
      : `<span class="cv-st-live"><i aria-hidden="true"></i>${rhythm?.state === 'profundo' ? te('profundo', null, 'PC parado: ritmo profundo') : te('leve', null, 'Observando, sem atrapalhar')}</span>`;
    const perm = PERMS[stats?.config?.permission];
    const permChip = perm ? `<button class="cv-st-chip" type="button" data-cv-st="ia-perm" title="${te('permTitulo', null, 'Mudar a permissão do Cortex')}">${te(perm[0], null, perm[1])}</button>` : '';
    const counts = { investigacoes: (inv.abertas || 0) + (inv.aguardando || 0) };
    const salas = SALAS.map(([id, label]) => {
      const n = counts[id] ? `<b>${counts[id]}</b>` : '';
      const wait = id === 'investigacoes' && inv.aguardando ? ' is-wait' : '';
      return `<button class="cv-st-sala${wait}" type="button" data-cv-st="${id}">${te(`sala.${id}`, null, label)}${n}</button>`;
    }).join('');
    bar.innerHTML = `${live}${permChip}<span class="cv-st-sep" aria-hidden="true"></span>${salas}`;
  }

  async function refresh(force = false) {
    if (!force && Date.now() - at < 3000) return;
    at = Date.now();
    try {
      [stats, rhythm] = await Promise.all([has('cortexStats') ? bridge.cortexStats() : null, has('cortexRhythm') ? bridge.cortexRhythm() : null]);
    } catch { /* o Cortex ainda está abrindo: a barra fica com o que tinha */ }
    render();
  }

  bar.addEventListener('click', (event) => {
    const id = event.target.closest('[data-cv-st]')?.dataset.cvSt;
    if (!id) return;
    if (id === 'ia-perm') { Nexo.showCortexPart?.('investigacoes', { scroll: true, anchor: 'cx-pacts' }); return; }
    Nexo.showCortexPart?.(id, { scroll: true });
  });
  Nexo.on?.('cortex-part', (p) => { if (p === 'conversa') void refresh(true); });
  if (has('onCortexUpdate')) bridge.onCortexUpdate(() => { if (Nexo.inSala?.('conversa')) void refresh(); });
  setInterval(() => { if (Nexo.inSala?.('conversa') && !document.hidden) void refresh(); }, 15000);
  render();
  if (Nexo.cortexPart?.() === 'conversa') void refresh(true);
};
