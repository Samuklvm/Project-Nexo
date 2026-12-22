/*
 * A Mente Viva na Conversa (0.11.19, fatia 19.1): uma linha discreta no topo com o humor e o que o Cortex faz agora. Ela
 * abre o "Agora no Cortex", que ganha o pensamento atual, o próximo passo e o último pensamento. Parte de
 * src/view-conversa.js; só pergunta ao processo principal com a Conversa à vista.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/mente'] = function instalar(ctx) {
  const { $, bridge, has } = ctx;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const ICONE = { animado: '✦', curioso: '◇', tranquilo: '○', gentil: '◌', alerta: '△', preocupado: '◬', sério: '□', humilde: '▽' };
  const RELE_A_CADA = 4000;
  const TEXTO_MAX = 180;
  const cx = () => window.__nexoCortexView;
  const pausado = () => cx()?.settings?.pausa?.on === true;
  const aVista = () => document.visibilityState === 'visible' && Nexo.state.view === 'cortex' && Boolean(Nexo.inSala?.('conversa'));
  const curto = (s) => (s.length > TEXTO_MAX ? `${s.slice(0, TEXTO_MAX - 1).trimEnd()}…` : s);

  const nomeDoHumor = (humor) => t(`cortex.conversa.humor.${humor === 'sério' ? 'serio' : humor}`);
  ctx.agora = null; // { estado, desde, evento }: o que o Cortex faz neste momento

  /** "Testando", "Pensando"…: a mesma palavra da Caixa de Vidro. */
  function estadoAgora() {
    if (pausado()) return t('cortex.mente.pausado');
    const nome = window.NexoGlassbox?.ESTADOS[ctx.agora?.estado];
    return nome ? t(`cortex.mente.estado.${nome}`) : '';
  }
  function renderMood() {
    const el = $('cv-mood');
    if (!el) return;
    const humor = ctx.mind?.humor?.humor;
    const estado = estadoAgora();
    el.hidden = !ICONE[humor] && !estado;
    if (el.hidden) return;
    const texto = `${ICONE[humor] || '○'} ${estado || nomeDoHumor(humor)}`;
    if (el.textContent !== texto) el.textContent = texto;
    el.title = ICONE[humor] ? `${nomeDoHumor(humor)} · ${t('cortex.conversa.ui.humorDica')}` : '';
  }

  /** As linhas do "Agora no Cortex" (src/views/cortex/conversa.js as põe no alto do menu). */
  function linhas() {
    const out = [];
    const estado = estadoAgora();
    const feito = !pausado() && ctx.agora?.evento ? cx()?.tituloDaMente?.(ctx.agora.evento) : '';
    if (estado) out.push({ id: 'mente-agora', icon: 'spark', estado: 'ativo', label: t('cortex.conversa.mente.agora'), text: feito || estado, sala: 'investigacoes' });
    if (ctx.mind?.proximo) out.push({ id: 'mente-proximo', icon: 'flask', estado: 'olho', label: t('cortex.conversa.mente.proximo'), text: ctx.mind.proximo, sala: 'investigacoes' });
    const ultimo = ctx.mind?.itens?.[0];
    if (ultimo) out.push({ id: 'mente-ultimo', icon: 'book', estado: 'olho', label: t('cortex.conversa.mente.ultimo', { quando: ctx.when(ultimo.at) }), text: curto(ultimo.texto), sala: 'investigacoes' });
    return out;
  }
  function mostrar() { renderMood(); cx()?.renderVigilia?.(); }

  let relogio = 0;
  let lendo = false;
  async function acompanhar() {
    clearTimeout(relogio);
    if (lendo || !has('menteAgora') || !aVista()) return;
    lendo = true;
    let novo = null;
    try { novo = await bridge.menteAgora(); } catch (_) { novo = null; } // o motor reiniciando: a linha some e volta na próxima leitura
    lendo = false;
    const mudou = novo?.estado !== ctx.agora?.estado || novo?.evento?.n !== ctx.agora?.evento?.n;
    ctx.agora = novo;
    if (mudou) mostrar();
    clearTimeout(relogio);
    if (aVista()) relogio = setTimeout(acompanhar, RELE_A_CADA);
  }
  document.addEventListener('visibilitychange', acompanhar);
  Nexo.on?.('view', acompanhar);
  $('cv-mood')?.addEventListener('click', () => {
    const menu = $('cx-vigilia');
    if (!menu) return;
    menu.open = true;
    menu.querySelector('summary')?.focus();
  });

  /* ---------- Na conversa vazia ---------- */
  /** O Jornal do Guardião: o que aconteceu desde a última vez que a pessoa usou o PC. */
  function newsHtml() {
    const j = window.NexoJornal?.visivel(ctx.jornal) ? ctx.jornal : null;
    if (!j) return '';
    const passo = j.passo ? `<li><p>${escapeHtml(t('cortex.jornal.proximo', { passo: j.passo }))}</p></li>` : '';
    return `<li class="cv-mind"><h4>${t('cortex.jornal.titulo')}</h4><ul>${j.pontos.map((p) => `<li><p>${escapeHtml(p.texto)}</p></li>`).join('')}${passo}</ul></li>`;
  }
  const NOMES = new Set(['reflexao', 'preparada', 'achado', 'hipotese', 'receita', 'consolidado']);
  /** O que ele andou pensando sozinho; o que já saiu no jornal não se repete. */
  function mindHtml() {
    const noJornal = new Set((ctx.jornal?.pontos || []).map((p) => p.texto));
    const itens = (Array.isArray(ctx.mind?.itens) ? ctx.mind.itens : []).filter((x) => !noJornal.has(x.texto)).slice(0, 4);
    if (!itens.length) return '';
    const item = (x) => {
      const nome = `<small>${escapeHtml(t(`cortex.conversa.mente.${NOMES.has(x.tipo) ? x.tipo : 'reflexao'}`, { quando: ctx.when(x.at) }))}</small>`;
      if (x.tipo !== 'preparada') return `<li>${nome}<p>${escapeHtml(x.texto)}</p></li>`;
      return `<li>${nome}<p><b>${escapeHtml(x.pergunta || t('cortex.conversa.mente.provavel'))}</b> ${escapeHtml(x.texto)}</p>${x.pergunta ? `<button type="button" class="btn sm" data-cv-idea="${escapeHtml(x.pergunta)}">${t('cortex.conversa.mente.perguntar')}</button>` : ''}</li>`;
    };
    return `<li class="cv-mind"><h4>${t('cortex.conversa.mente.titulo')}</h4><ul>${itens.map(item).join('')}</ul></li>`;
  }

  window.NexoMenteViva = { linhas };
  Object.assign(ctx, { acompanhar, mindHtml, mostrarMente: mostrar, newsHtml });
};
