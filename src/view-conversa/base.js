/*
 * Base da tela, histórico e a resposta chegando: parte de src/view-conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/base'] = function instalar(ctx) {
  const { C, bridge } = ctx;
  const $ = (id) => document.getElementById(id);
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const log = $('cv-log');
  const scroller = $('cv-scroll');
  const input = $('cv-input');
  const form = $('cv-form');
  const send = $('cv-send');
  const ideas = $('cv-ideas');
  const off = $('cv-off');
  const room = $('cv-room');
  const pack = $('cv-pack');
  const packBtn = $('cv-pack-btn');
  const list = $('cv-list');
  const search = $('cv-search');
  const has = (name) => typeof bridge?.[name] === 'function';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  ctx.data = { atual: null, convs: [], conv: { id: null, titulo: '', msgs: [] }, busy: null };
  ctx.loaded = false;
  ctx.connected = null; // null = ainda não sei
  ctx.busy = false;
  ctx.step = null; // { step, model, via }
  ctx.pendingQuestion = '';
  ctx.live = ''; // a resposta chegando ao vivo
  ctx.liveFrame = 0;
  ctx.thought = ''; // o raciocínio chegando ao vivo
  ctx.thinkAt = 0; // quando o raciocínio começou (o "Pensando… N s")
  ctx.thinkEnd = 0; // quando o texto começou (o raciocínio parou)
  ctx.thinkTick = 0;
  ctx.redo = false; // editando a última pergunta: o envio troca ela e a resposta
  ctx.mind = null; // fase 3: o que o Cortex pensou sozinho com o PC parado ({ itens, humor, hoje, max })
  ctx.invites = null; // ideia 7 e 6: convites de teste e perguntas de efeito colateral ({ itens, testando })
  ctx.testingInv = null; // convite aceito: o teste está rodando (o "Parar" aparece)
  const openThinks = new Set(); // os "Pensou por" que a pessoa abriu (o redesenho não fecha)
  ctx.armedLink = null; // { url, until }: o primeiro clique num link mostra o site, o segundo abre
  ctx.iaState = null;
  ctx.editing = null; // id da conversa sendo renomeada
  ctx.armedDelete = null; // { id, until }
  const msgs = () => ctx.data.conv?.msgs || [];

  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || t('cortex.conversa.falha');
  const secs = (ms) => t('common.tempo.s', { s: numeroFixo(ms / 1000) });
  const whole = (ms) => t('common.tempo.s', { s: Math.max(1, Math.round(ms / 1000)) });
  const lidas = (n) => (n > 0 ? window.NexoI18n.tp('cortex.conversa.fala.resumidas', n) : '');
  const usd = (v) => `US$ ${numeroFixo(v, v < 0.01 ? 4 : 2)}`;
  const nf = (n) => window.NexoI18n.fmtNumber(Math.round(n));
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const toHtml = (text) => C.toHtml(text, escapeHtml);

  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    copy: svg('<rect x="8.5" y="8.5" width="11" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.5 8.5V6.7a2.2 2.2 0 0 0-2.2-2.2H6.7a2.2 2.2 0 0 0-2.2 2.2v6.6a2.2 2.2 0 0 0 2.2 2.2h1.8" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
    up: svg('<path d="M7.5 10.5v9H4.8v-9zM7.5 10.5l3.6-6.3c1.4 0 2.3 1.1 2 2.5l-.6 2.8h5.3c1.2 0 2.1 1.1 1.8 2.3l-1.5 6.3c-.2.9-1 1.4-1.9 1.4H7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
    down: svg('<path d="M16.5 13.5v-9h2.7v9zM16.5 13.5l-3.6 6.3c-1.4 0-2.3-1.1-2-2.5l.6-2.8H6.2c-1.2 0-2.1-1.1-1.8-2.3l1.5-6.3c.2-.9 1-1.4 1.9-1.4h8.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
    back: svg('<path d="M9 6.5 4.5 11 9 15.5M4.5 11H14a5.5 5.5 0 0 1 0 11h-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -2.5)"/>'),
    again: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
    enter: svg('<path d="M19.5 5v6.5a3.5 3.5 0 0 1-3.5 3.5H5M9.5 10.5 5 15l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    stop: svg('<rect x="7" y="7" width="10" height="10" rx="1.8" fill="currentColor"/>'),
    pen: svg('<path d="M4.5 19.5l1-4.2L15.8 5a2 2 0 0 1 2.9 0l.3.3a2 2 0 0 1 0 2.9L8.7 18.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
    pin: svg('<path d="M9 4.5h6M10 4.5v5.2L7 13.5h10l-3-3.8V4.5M12 13.5v6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
    save: svg('<path d="M12 4.5v10M7.5 10.5 12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'),
    trash: svg('<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2h9.2L17.5 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
    alert: '<svg aria-hidden="true"><use href="#i-alert"/></svg>'
  };
  const SIGIL = '<span class="cv-sigil" aria-hidden="true"><svg><use href="#i-spool"/></svg></span>';

  // Os provedores da fila depois do OpenRouter (o "via" de cada resposta) e o nome que a tela mostra.
  const PROV_NAMES = { groq: 'Groq', nvidia: 'NVIDIA NIM', cloudflare: 'Cloudflare', zai: 'Z.ai', gemini: 'Google AI Studio', mistral: 'Mistral', llamacpp: 'llama.cpp local' };

  const tr = (key, vars, fallback) => window.NexoI18n?.t(`cortex.conversa.${key}`, vars, fallback) || fallback;
  function stepText(s) {
    const name = s?.model ? C.modelName(s.model) : '';
    if (!s || s.step === 'juntando') return tr('passo.juntando', null, 'Juntando o que eu sei deste PC…');
    if (s.step === 'ferramentas') return tr('passo.ferramentas', null, 'Rodando o que você pediu no Nexo…');
    if (s.step === 'concluindo') return tr('passo.concluindo', null, 'Conferindo o resultado medido…');
    if (s.step === 'conferindo') return t('cortex.conversa.passo.conferindo');
    if (s.step === 'olhando') return t('cortex.conversa.imagem.olhando', { name });
    const prov = PROV_NAMES[s.via];
    if (prov && (s.step === 'trocando' || s.step === 'perguntando')) return s.step === 'trocando' ? tr('passo.trocandoProv', { name, prov }, t('cortex.conversa.modelosGratisEstavamOcupados', { name, prov })) : tr('passo.perguntandoProv', { name, prov }, `Perguntando ao ${name} pelo ${prov}…`);
    if (s.step === 'trocando') return tr('passo.trocando', { name }, t('cortex.conversa.modeloAnteriorEstavaOcupado', { name }));
    if (s.step === 'pensando') return tr('passo.pensando', { name }, t('cortex.conversa.raciocinandoAntesResponder', { name }));
    if (s.step === 'retomando') return tr('passo.retomando', { name }, t('cortex.conversa.modeloAnteriorCaiuMeio', { name }));
    if (s.step === 'pago') return tr('passo.pago', { name }, t('cortex.conversa.modelosGratisNaoDeram', { name }));
    return tr('passo.perguntando', { name }, `Perguntando ao ${name}…`);
  }
  const tool = (attrs, icon, label, on = false) => `<button class="cv-tool${on ? ' is-on' : ''}" type="button" ${attrs} aria-label="${label}" title="${label}"${on ? ' aria-pressed="true"' : ''}>${icon}</button>`;

  /** O raciocínio recolhido: "Pensou por N s" (ou "Pensando… N s" ao vivo), que abre o resumo. */
  function thinkBlock(key, text, ms, liveNow = false) {
    if (!text) return '';
    const open = openThinks.has(key) ? ' open' : '';
    const label = liveNow ? `${t('cortex.conversa.estado.pensando')} <span class="cv-think-time">${whole(ms)}</span>` : t('cortex.conversa.pensouPor', { tempo: whole(ms) });
    return `<details class="cv-think${liveNow ? ' is-live' : ''}" data-cv-think="${key}"${open}><summary>${label}</summary><div class="cv-think-body">${toHtml(text)}</div></details>`;
  }
  const lastUserIndex = (all) => all.map((m) => m.role).lastIndexOf('user');

  /** Por onde a resposta veio: ação local, modelo pago ou um provedor da fila. */
  function viaText(via) {
    if (via === 'local') return t('cortex.conversa.fala.local');
    if (via === 'pago') return t('cortex.conversa.fala.pago');
    if (via === 'offline') return t('cortex.offline.via');
    return PROV_NAMES[via] ? t('cortex.conversa.fala.pelo', { nome: PROV_NAMES[via] }) : '';
  }
  /** Ninguém respondeu: a nota discreta com o motivo e a saída (tentar de novo ou ligar uma IA). O erro inteiro fica na dica. */
  const MOTIVOS = new Set(['desconectado', 'cota', 'ocupado', 'chave', 'outro']);
  function notaOffline(m, prevUser) {
    const motivo = t(`cortex.offline.motivo.${MOTIVOS.has(m.motivo) ? m.motivo : 'outro'}`);
    const ligar = ctx.connected === false || m.motivo === 'chave' ? `<button class="cv-link" type="button" data-cv="conectar">${t('cortex.offline.ligar')}</button>` : '';
    const tentar = !ligar && prevUser >= 0 ? `<button class="cv-link" type="button" data-cv-retry="${prevUser}">${t('cortex.offline.tentar')}</button>` : '';
    return `<p class="cv-cut" title="${escapeHtml(m.detalhe || '')}">${t('cortex.offline.nota')} ${motivo} ${ligar}${tentar}</p>`;
  }
  /** O que a conferência tirou da resposta (0.11.20), recolhido. Conferida sem corte vira só uma palavra na linha de baixo. */
  function cortesHtml(m) {
    const cortes = m.conferencia?.cortes || [];
    if (!cortes.length) return '';
    const item = (c) => `<li><s>${escapeHtml(c.texto)}</s> ${escapeHtml(c.tool ? t('cortex.conversa.conferencia.contra', { fonte: t(`cortex.conversa.tool.${c.tool}`) }) : t('cortex.conversa.conferencia.semFonte'))}</li>`;
    const key = `c${m.at}`;
    return `<details class="cv-think" data-cv-think="${key}"${openThinks.has(key) ? ' open' : ''}><summary>${window.NexoI18n.tp('cortex.conversa.conferencia.tirei', cortes.length)}</summary><div class="cv-think-body"><ul>${cortes.map(item).join('')}</ul></div></details>`;
  }
  function row(m, i, all) {
    if (m.role === 'user') {
      const ultima = i === lastUserIndex(all);
      const voltar = has('conversaPonto') && !ultima ? tool(`data-cv-voltar="${i}"`, I.back, t('cortex.conversa.fala.voltar')) : '';
      const edit = !ctx.busy && i >= 0 ? `<div class="cv-you-tools">${ultima ? tool(`data-cv-edit-last="${i}"`, I.pen, t('cortex.conversa.fala.editar')) : voltar}</div>` : '';
      return `<li class="cv-msg cv-you"><div class="cv-bubble">${escapeHtml(m.text)}</div>${ctx.imagemHtml(m)}${edit}</li>`;
    }
    if (m.role === 'erro') {
      const retry = m.kind !== 'desconectado' && all[i - 1]?.role === 'user' ? `<button class="cv-link" type="button" data-cv-retry="${i - 1}">${t('cortex.conversa.fala.denovo')}</button>` : '';
      return `<li class="cv-msg cv-erro">${I.alert}<p>${escapeHtml(m.text)}</p>${retry}</li>`;
    }
    const who = Array.isArray(m.writers) && m.writers.length > 1 ? m.writers.map((w) => C.modelName(w)).join(' + ') : m.model ? C.modelName(m.model) : '';
    const cost = m.custoUsd > 0 ? usd(m.custoUsd) : '';
    const size = m.tokens ? `${nf(m.tokens.in + m.tokens.out)} tokens` : '';
    const meta = [who, viaText(m.via), cost, size, lidas(m.resumidas), m.conferencia?.n ? t('cortex.conversa.conferencia.feita') : '', Number.isFinite(m.ms) ? secs(m.ms) : '', m.at ? hm(m.at) : ''].filter(Boolean).join(', ');
    const places = C.placesIn ? C.placesIn(m.text) : [];
    const go = places.length ? `<div class="cv-places">${places.map((p) => `<button class="btn sm" type="button" data-cv-place="${p.kind}:${p.id}">${t('cortex.conversa.fala.abrir', { lugar: escapeHtml(p.label) })}</button>`).join('')}</div>` : '';
    let prevUser = -1;
    for (let k = i - 1; k >= 0; k -= 1) if (all[k].role === 'user') { prevUser = k; break; }
    let note = '';
    if (m.via === 'offline') note = notaOffline(m, prevUser);
    else if (m.parada) note = `<p class="cv-cut">${t('cortex.conversa.fala.parada')}</p>`;
    else if (m.incompleta) note = `<p class="cv-cut">${t('cortex.conversa.fala.incompleta')} ${prevUser < 0 ? '' : `<button class="cv-link" type="button" data-cv-retry="${prevUser}">${t('cortex.conversa.fala.gerar')}</button>`}</p>`;
    else if (m.resumed) note = `<p class="cv-cut cv-cut-soft" title="${t('cortex.conversa.fala.continuadaDica')}">${m.resumed > 1 ? t('cortex.conversa.fala.continuadas', { n: m.resumed }) : t('cortex.conversa.fala.continuada')}</p>`;
    return `<li class="cv-msg cv-cortex">${thinkBlock(`m${m.at || i}`, m.pensamento, m.pensouMs || 0)}<div class="cv-text">${toHtml(m.text)}</div>${cortesHtml(m)}${note}${ctx.acoesHtml ? ctx.acoesHtml(m, i) : ''}${go}
      <div class="cv-tools">${tool(`data-cv-copy="${i}"`, I.copy, t('copy.button'))}${tool(`data-cv-rate="${i}" data-voto="bom"`, I.up, t('cortex.conversa.fala.boa'), m.voto === 'bom')}${tool(`data-cv-rate="${i}" data-voto="ruim"`, I.down, t('cortex.conversa.fala.ruim'), m.voto === 'ruim')}${prevUser < 0 ? '' : tool(`data-cv-retry="${prevUser}"`, I.again, t('cortex.conversa.fala.gerar'))}<small>${escapeHtml(meta)}</small></div></li>`;
  }
  function greet(h = new Date().getHours()) {
    if (h < 5) return t('cortex.conversa.saudacao.madrugada');
    if (h < 12) return t('cortex.conversa.saudacao.manha');
    return h < 18 ? t('cortex.conversa.saudacao.tarde') : t('cortex.conversa.saudacao.noite');
  }
  Object.assign(ctx, {
    $, I, SIGIL, form, greet, has, hm, ideas, input, lastUserIndex, list,
    log, msgs, off, openThinks, pack, packBtn, pad, reduce, room, row, scroller, search, send, stepText,
    thinkBlock, toHtml, tool, whole, why
  });
};
