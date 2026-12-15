/*
 * Cortex → sala Conversa ("A Câmara dos Ecos"; IA na nuvem, fatia 2). A pessoa pergunta; o Cortex responde com a
 * memória dele (o pacote vai junto a cada pergunta, src/ia/conversa.js) e o modelo grátis que o Nexo escolheu.
 *
 * Um app de chat como o do Claude, embutido na sala (abaixo do cabeçalho da câmara), num painel escuro translúcido
 * por cima do cenário do Sonho (o cenário aparece de leve através):
 *  - à esquerda, a barra das conversas: "Nova conversa", "Procurar" e a lista (abrir, renomear, apagar);
 *  - em cima, "Cortex / nome da conversa" e o modelo;
 *  - no meio, a conversa rolando: a fala da pessoa em balão à direita, a do Cortex em texto corrido com
 *    Copiar · 👍 · 👎 · Gerar de novo embaixo;
 *  - embaixo, a caixa "Responder" (o botão de enviar vira "parar" enquanto o Cortex pensa) e a barra: o que vai junto
 *    à esquerda, o aviso no meio e o modelo à direita. Conversa vazia: saudação no meio e sugestões.
 * Enquanto espera: o sigilo do Cortex pulsando e o passo de verdade (juntando a memória, qual modelo, troca de modelo
 * ocupado, modelo pago dentro do teto), pelo evento 'conversa:step' do processo principal.
 * Ao vivo (fatia 3): a resposta aparece palavra por palavra ('conversa:delta'), com um cursor no fim. Se o modelo cai
 * no meio, uma linha discreta diz que outro modelo continua de onde parou, e o texto segue sem perder nada. Parar no
 * meio guarda o que já tinha chegado.
 * A resposta passa por NexoIaConversa.toHtml (escapa tudo antes; só as marcas que ele cria).
 * 0.11.16: o raciocínio aparece como "Pensando… N s" ao vivo ('conversa:thought') e depois recolhido em "Pensou por
 * N s" (abre o resumo; nunca volta para a IA). Títulos, tabelas, código com Copiar e links que mostram o site antes de
 * abrir. Editar a última pergunta (lápis ou ↑ com a caixa vazia), Esc para a resposta, custo e tokens das chaves
 * pagas, o provedor da conversa, exportar em Markdown, fixar conversas, "ir para o fim" e atalhos para as salas
 * citadas na resposta.
 * NexoConversaView.status() conta à câmara (view-cortex) se está conectado e pensando.
 */
(() => {
  const bridge = window.nexoDesktop;
  const C = window.NexoIaConversa;
  const box = document.getElementById('cx-conversa');
  if (!box || !C) return;
  const $ = (id) => document.getElementById(id);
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

  let data = { atual: null, convs: [], conv: { id: null, titulo: 'Nova conversa', msgs: [] }, busy: null };
  let loaded = false;
  let connected = null; // null = ainda não sei
  let busy = false;
  let localAction = null;
  let step = null; // { step, model, via }
  let pendingQuestion = '';
  let live = ''; // a resposta chegando ao vivo
  let liveFrame = 0;
  let thought = ''; // o raciocínio chegando ao vivo
  let thinkAt = 0; // quando o raciocínio começou (o "Pensando… N s")
  let thinkEnd = 0; // quando o texto começou (o raciocínio parou)
  let thinkTick = 0;
  let redo = false; // editando a última pergunta: o envio troca ela e a resposta
  let mind = null; // fase 3: o que o Cortex pensou sozinho com o PC parado ({ itens, humor, hoje, max })
  let invites = null; // ideia 7 e 6: convites de teste e perguntas de efeito colateral ({ itens, testando })
  let testingInv = null; // convite aceito: o teste está rodando (o "Parar" aparece)
  const openThinks = new Set(); // os "Pensou por" que a pessoa abriu (o redesenho não fecha)
  let armedLink = null; // { url, until }: o primeiro clique num link mostra o site, o segundo abre
  let iaState = null;
  let editing = null; // id da conversa sendo renomeada
  let armedDelete = null; // { id, until }
  const msgs = () => data.conv?.msgs || [];

  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || 'Não foi possível concluir.';
  const secs = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const whole = (ms) => `${Math.max(1, Math.round(ms / 1000))} s`;
  const usd = (v) => `US$ ${v < 0.01 ? v.toFixed(4) : v.toFixed(2)}`.replace('.', ',');
  const nf = (n) => Math.round(n).toLocaleString('pt-BR');
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const toHtml = (text) => C.toHtml(text, escapeHtml);
  async function localMeasurement(run) {
    try { return await run(); }
    catch (error) {
      if (/teste cancelado/i.test(why(error))) return { cancelled: true };
      throw error;
    }
  }
  const cancelledMeasurement = 'Medição cancelada a seu pedido. Nenhum ajuste foi alterado.';

  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    copy: svg('<rect x="8.5" y="8.5" width="11" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.5 8.5V6.7a2.2 2.2 0 0 0-2.2-2.2H6.7a2.2 2.2 0 0 0-2.2 2.2v6.6a2.2 2.2 0 0 0 2.2 2.2h1.8" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
    up: svg('<path d="M7.5 10.5v9H4.8v-9zM7.5 10.5l3.6-6.3c1.4 0 2.3 1.1 2 2.5l-.6 2.8h5.3c1.2 0 2.1 1.1 1.8 2.3l-1.5 6.3c-.2.9-1 1.4-1.9 1.4H7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
    down: svg('<path d="M16.5 13.5v-9h2.7v9zM16.5 13.5l-3.6 6.3c-1.4 0-2.3-1.1-2-2.5l.6-2.8H6.2c-1.2 0-2.1-1.1-1.8-2.3l1.5-6.3c.2-.9 1-1.4 1.9-1.4h8.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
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
  const PROV_NAMES = { groq: 'Groq', nvidia: 'NVIDIA NIM', cloudflare: 'Cloudflare', gemini: 'Google AI Studio', mistral: 'Mistral', llamacpp: 'llama.cpp local' };

  function stepText(s) {
    const name = s?.model ? C.modelName(s.model) : '';
    if (s?.step === 'cortex-test') return 'Executando um teste local do Cortex…';
    if (s?.step === 'cortex-idle') return 'Voltando à espera do PC ocioso…';
    if (s?.step === 'cortex-quiet') return 'Combinando com o Cortex…';
    if (s?.step === 'cortex-in-use') return 'Combinando com o Cortex para testar mesmo com você no PC…';
    if (s?.step === 'cpu-bench') return 'Medindo o processador localmente…';
    if (s?.step === 'local-bench') return 'Medindo a memória ou o disco localmente…';
    if (!s || s.step === 'juntando') return 'Juntando o que eu sei deste PC…';
    const prov = PROV_NAMES[s.via];
    if (prov && (s.step === 'trocando' || s.step === 'perguntando')) return s.step === 'trocando' ? `Os modelos grátis estavam ocupados. Tentando o ${name} pelo ${prov}…` : `Perguntando ao ${name} pelo ${prov}…`;
    if (s.step === 'trocando') return `O modelo anterior estava ocupado. Tentando o ${name}…`;
    if (s.step === 'pensando') return `O ${name} está raciocinando antes de responder…`;
    if (s.step === 'retomando') return `O modelo anterior caiu no meio da resposta. O ${name} continua de onde parou…`;
    if (s.step === 'pago') return `Os modelos grátis não deram conta. Usando o modelo pago ${name}, dentro do seu teto…`;
    return `Perguntando ao ${name}…`;
  }
  const tool = (attrs, icon, label, on = false) => `<button class="cv-tool${on ? ' is-on' : ''}" type="button" ${attrs} aria-label="${label}" title="${label}"${on ? ' aria-pressed="true"' : ''}>${icon}</button>`;

  /** O raciocínio recolhido: "Pensou por N s" (ou "Pensando… N s" ao vivo), que abre o resumo. */
  function thinkBlock(key, text, ms, liveNow = false) {
    if (!text) return '';
    const open = openThinks.has(key) ? ' open' : '';
    const label = liveNow ? `Pensando… <span class="cv-think-time">${whole(ms)}</span>` : `Pensou por ${whole(ms)}`;
    return `<details class="cv-think${liveNow ? ' is-live' : ''}" data-cv-think="${key}"${open}><summary>${label}</summary><div class="cv-think-body">${toHtml(text)}</div></details>`;
  }
  const lastUserIndex = (all) => all.map((m) => m.role).lastIndexOf('user');

  function row(m, i, all) {
    if (m.role === 'user') {
      const edit = !busy && i >= 0 && i === lastUserIndex(all) ? `<div class="cv-you-tools">${tool(`data-cv-edit-last="${i}"`, I.pen, 'Editar a pergunta (↑)')}</div>` : '';
      return `<li class="cv-msg cv-you"><div class="cv-bubble">${escapeHtml(m.text)}</div>${edit}</li>`;
    }
    if (m.role === 'erro') {
      const retry = m.kind !== 'desconectado' && all[i - 1]?.role === 'user' ? `<button class="cv-link" type="button" data-cv-retry="${i - 1}">Perguntar de novo</button>` : '';
      return `<li class="cv-msg cv-erro">${I.alert}<p>${escapeHtml(m.text)}</p>${retry}</li>`;
    }
    const who = Array.isArray(m.writers) && m.writers.length > 1 ? m.writers.map((w) => C.modelName(w)).join(' + ') : m.model ? C.modelName(m.model) : '';
    const cost = m.custoUsd > 0 ? usd(m.custoUsd) : '';
    const size = m.tokens ? `${nf(m.tokens.in + m.tokens.out)} tokens` : '';
    const meta = [who, m.via === 'local' ? 'ação local' : m.via === 'pago' ? 'modelo pago' : PROV_NAMES[m.via] ? `pelo ${PROV_NAMES[m.via]}` : '', cost, size, Number.isFinite(m.ms) ? secs(m.ms) : '', m.at ? hm(m.at) : ''].filter(Boolean).join(' · ');
    const places = C.placesIn ? C.placesIn(m.text) : [];
    const go = places.length ? `<div class="cv-places">${places.map((p) => `<button class="cv-place" type="button" data-cv-place="${p.kind}:${p.id}">Abrir ${escapeHtml(p.label)}</button>`).join('')}</div>` : '';
    let prevUser = -1;
    for (let k = i - 1; k >= 0; k -= 1) if (all[k].role === 'user') { prevUser = k; break; }
    let note = '';
    if (m.parada) note = '<p class="cv-cut">Você parou a resposta aqui.</p>';
    else if (m.incompleta) note = `<p class="cv-cut">A resposta parou no meio: os modelos grátis caíram. ${prevUser < 0 ? '' : `<button class="cv-link" type="button" data-cv-retry="${prevUser}">Gerar de novo</button>`}</p>`;
    else if (m.resumed) note = `<p class="cv-cut cv-cut-soft" title="Um modelo caiu no meio da resposta e outro continuou da mesma frase.">${m.resumed > 1 ? `Continuada ${m.resumed} vezes` : 'Continuada'} por outro modelo, sem perder o começo.</p>`;
    return `<li class="cv-msg cv-cortex">${thinkBlock(`m${m.at || i}`, m.pensamento, m.pensouMs || 0)}<div class="cv-text">${toHtml(m.text)}</div>${note}${go}
      <div class="cv-tools">${tool(`data-cv-copy="${i}"`, I.copy, 'Copiar')}${tool(`data-cv-rate="${i}" data-voto="bom"`, I.up, 'Boa resposta', m.voto === 'bom')}${tool(`data-cv-rate="${i}" data-voto="ruim"`, I.down, 'Resposta ruim', m.voto === 'ruim')}${prevUser < 0 ? '' : tool(`data-cv-retry="${prevUser}"`, I.again, 'Gerar de novo')}<small>${escapeHtml(meta)}</small></div></li>`;
  }
  function greet(h = new Date().getHours()) {
    if (h < 5) return 'Boa madrugada';
    if (h < 12) return 'Bom dia';
    return h < 18 ? 'Boa tarde' : 'Boa noite';
  }
  /* ---------- Fase 3: pensamento em repouso, humor e convites ---------- */
  const MOOD_ICON = { animado: '✦', curioso: '◇', tranquilo: '○', gentil: '◌', alerta: '△', preocupado: '◬', sério: '□', humilde: '▽' };
  function mindHtml() {
    const itens = Array.isArray(mind?.itens) ? mind.itens.slice(0, 4) : [];
    if (!itens.length) return '';
    const item = (x) => x.tipo === 'preparada'
      ? `<li><small>Resposta preparada · ${escapeHtml(when(x.at))}</small><p><b>${escapeHtml(x.pergunta || 'Pergunta provável')}</b> ${escapeHtml(x.texto)}</p>${x.pergunta ? `<button type="button" class="cv-mind-ask" data-cv-idea="${escapeHtml(x.pergunta)}">Perguntar isso</button>` : ''}</li>`
      : `<li><small>Reflexão · ${escapeHtml(when(x.at))}</small><p>${escapeHtml(x.texto)}</p></li>`;
    return `<li class="cv-mind"><h4>Enquanto o PC estava parado, pensei…</h4><ul>${itens.map(item).join('')}</ul></li>`;
  }
  function renderMood() {
    const el = $('cv-mood');
    if (!el) return;
    const h = mind?.humor;
    el.hidden = !h || !h.humor;
    if (el.hidden) return;
    el.textContent = `${MOOD_ICON[h.humor] || '○'} ${h.humor}`;
    el.title = `O humor do Cortex agora (muda o jeito de falar, nunca os fatos). Volta devagar ao temperamento calmo dele.`;
  }
  function renderInvites() {
    const host = $('cv-invite');
    if (!host) return;
    const itens = Array.isArray(invites?.itens) ? invites.itens : [];
    const testing = testingInv != null || invites?.testando;
    host.hidden = !itens.length && !testing;
    if (host.hidden) { host.innerHTML = ''; return; }
    if (testing) {
      host.innerHTML = `<div class="cv-inv is-running"><strong>O Cortex está testando agora</strong><p>Se você precisar do PC, pare: o teste volta tudo ao original e não conta como resultado.</p><div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv="parar-teste">Parar o teste</button></div></div>`;
      return;
    }
    const x = itens[0];
    const more = itens.length > 1 ? `<small class="cv-inv-more">+${itens.length - 1} ${itens.length === 2 ? 'outro pedido' : 'outros pedidos'}</small>` : '';
    if (x.tipo === 'colateral') {
      host.innerHTML = `<div class="cv-inv"><strong>Uma dúvida antes de recomendar</strong><p>${escapeHtml(x.texto)}</p><div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv-col="${escapeHtml(x.knob)}" data-resp="tudo-bem">Tudo bem</button><button type="button" class="cv-inv-btn ghost" data-cv-col="${escapeHtml(x.knob)}" data-resp="importa">Isso importa para mim</button>${more}</div></div>`;
      return;
    }
    host.innerHTML = `<div class="cv-inv"><strong>Posso rodar um teste?</strong>
      <dl><dt>Objetivo</dt><dd>${escapeHtml(x.objetivo)}</dd><dt>O que testo</dt><dd>${escapeHtml(x.alvo)}</dd><dt>Duração</dt><dd>${escapeHtml(x.duracao)}</dd><dt>O que muda</dt><dd>${escapeHtml(x.alteracoes)}</dd><dt>Volta</dt><dd>${escapeHtml(x.volta)}</dd></dl>
      <div class="cv-inv-acts"><button type="button" class="cv-inv-btn" data-cv-inv="${Number(x.inv)}" data-esc="agora">Testar agora</button><button type="button" class="cv-inv-btn ghost" data-cv-inv="${Number(x.inv)}" data-esc="depois">Depois</button><button type="button" class="cv-inv-btn ghost" data-cv-inv="${Number(x.inv)}" data-esc="nao">Não</button>${more}</div></div>`;
  }
  let mindAt = 0;
  async function loadMind() {
    mindAt = Date.now();
    const [m, c] = await Promise.all([has('cortexRepouso') ? bridge.cortexRepouso().catch(() => null) : null, has('cortexConvites') ? bridge.cortexConvites().catch(() => null) : null]);
    if (m) mind = m;
    if (c) invites = c;
    renderMood(); renderInvites();
    if (!msgs().length && !busy) render();
  }
  async function answerInvite(inv, escolha) {
    if (escolha === 'agora') {
      testingInv = inv; renderInvites();
      try {
        const r = await bridge.cortexConvite(inv, 'agora');
        showToast?.(r?.ok ? 'Teste concluído. O resultado está na investigação, em Investigações.' : `Não testei agora: ${r?.reason || 'as travas de segurança não deixaram.'}`);
      } catch (e) { showToast?.(why(e)); } finally { testingInv = null; void loadMind(); }
      return;
    }
    try { const r = await bridge.cortexConvite(inv, escolha); if (r && r.ok === false && r.reason) showToast?.(r.reason); } catch (e) { showToast?.(why(e)); }
    void loadMind();
  }

  const welcome = () => `<li class="cv-hello">${SIGIL}<h3>${greet()}. O que você quer saber deste PC?</h3><p>Respondo com o que a minha memória guarda e digo quando algo ainda é só suspeita. Se você pedir claramente “teste agora”, o Nexo pode executar um único pedido já aguardando no Cortex, e você pode me pedir para continuar testando mesmo com você usando o PC; os demais ajustes continuam nos controles do app.</p></li>`;

  /* ---------- A barra das conversas ---------- */
  function when(t) {
    if (!t) return '';
    const d = new Date(t); const today = new Date();
    const days = Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (days <= 0) return hm(t);
    if (days === 1) return 'ontem';
    if (days < 7) return `há ${days} dias`;
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  function renderList() {
    const q = search.value.trim().toLowerCase();
    const items = data.convs.filter((c) => !q || c.titulo.toLowerCase().includes(q));
    if (!items.length) { list.innerHTML = `<li class="cv-side-empty">${q ? 'Nenhuma conversa com esse nome.' : 'As suas conversas aparecem aqui.'}</li>`; return; }
    list.innerHTML = items.map((c) => {
      const on = c.id === data.conv?.id;
      const armed = armedDelete && armedDelete.id === c.id && armedDelete.until > Date.now();
      if (editing === c.id) return `<li class="cv-side-item is-on"><input class="cv-rename" data-cv-rename="${escapeHtml(c.id)}" value="${escapeHtml(c.titulo)}" maxlength="80" aria-label="Novo nome da conversa" /></li>`;
      return `<li class="cv-side-item${on ? ' is-on' : ''}${data.busy === c.id ? ' is-busy' : ''}${c.fixada ? ' is-pinned' : ''}"><button class="cv-side-open" type="button" data-cv-open="${escapeHtml(c.id)}"${on ? ' aria-current="true"' : ''}><span>${c.fixada ? `<i class="cv-pin-mark" title="Fixada">${I.pin}</i>` : ''}${escapeHtml(c.titulo)}</span><small>${escapeHtml(when(c.at))}</small></button>
        <span class="cv-side-acts">${tool(`data-cv-pin="${escapeHtml(c.id)}"`, I.pin, c.fixada ? 'Desafixar' : 'Fixar no topo', Boolean(c.fixada))}${tool(`data-cv-edit="${escapeHtml(c.id)}"`, I.pen, 'Renomear')}${tool(`data-cv-del="${escapeHtml(c.id)}"`, I.trash, armed ? 'Clique de novo para apagar' : 'Apagar conversa', armed)}</span></li>`;
    }).join('');
    const field = list.querySelector('.cv-rename');
    if (field) { field.focus(); field.select(); }
  }

  function scrollToEnd() {
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduce.matches || Nexo.effectsLite ? 'auto' : 'smooth' });
  }

  function render({ scroll = false } = {}) {
    const ready = has('conversaSend');
    off.hidden = connected !== false && ready;
    room.hidden = !off.hidden;
    if (!ready) { off.innerHTML = '<div class="cv-silence"><p>A conversa com o Cortex está disponível no aplicativo desktop.</p></div>'; return; }
    if (connected === false) {
      off.innerHTML = `<div class="cv-silence">${SIGIL}
        <h3>A câmara está em silêncio</h3>
        <p>Para conversar com o Cortex, conecte a IA na nuvem (OpenRouter). Ela é opcional e tem modelos grátis. Sem ela, o Nexo continua completo.</p>
        <p class="cv-note">A cada pergunta vai junto um resumo do que o Cortex sabe deste PC, sem o nome do PC, o seu usuário, IPs ou chaves. Dá para ver esse resumo antes.</p>
        <button class="cv-go" type="button" data-cv="conectar">Conectar a IA na nuvem</button></div>`;
      return;
    }
    const every = msgs();
    // Editando a última pergunta: enquanto a nova vai, a antiga e a resposta dela saem da tela (como no Claude).
    const all = busy && redo && lastUserIndex(every) >= 0 ? every.slice(0, lastUserIndex(every)) : every;
    const items = all.map((m, i) => row(m, i, all));
    if (busy) {
      if (pendingQuestion) items.push(row({ role: 'user', text: pendingQuestion, at: Date.now() }, -1, all));
      items.push(live ? liveRow() : thought ? thinkingRow() : `<li class="cv-msg cv-cortex cv-thinking">${SIGIL}<p class="cv-shimmer">${escapeHtml(stepText(step))}</p></li>`);
    }
    const empty = !all.length && !busy;
    room.classList.toggle('is-empty', empty);
    log.innerHTML = (empty ? welcome() + mindHtml() : '') + items.join('');
    ideas.hidden = !empty;
    ideas.innerHTML = C.SUGESTOES.map((q) => `<button type="button" class="cv-idea" data-cv-idea="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    $('cv-title').textContent = data.conv?.id ? data.conv.titulo : 'Nova conversa';
    // O botão de enviar vira "parar" enquanto o Cortex pensa (como no chat do Claude).
    send.innerHTML = busy ? I.stop : I.enter;
    send.classList.toggle('is-stop', busy);
    send.setAttribute('aria-label', busy ? (localAction === 'test-now' ? 'Parar o teste do Cortex' : localAction?.endsWith('-bench') ? 'Parar a medição local' : localAction ? 'Cancelar ação local' : 'Parar a resposta') : 'Perguntar');
    send.title = busy ? (localAction?.endsWith('-bench') ? 'Parar medição' : localAction ? 'Parar teste' : 'Parar') : 'Perguntar (Enter)';
    send.disabled = !busy && !input.value.trim();
    input.disabled = busy;
    input.placeholder = redo ? 'Edite a pergunta (Esc cancela)' : all.length ? 'Responder' : 'Pergunte ao Cortex sobre este PC';
    form.classList.toggle('is-editing', redo && !busy);
    $('cv-export')?.toggleAttribute('hidden', !all.length || busy);
    renderPick();
    const lastReply = [...all].reverse().find((m) => m.role === 'assistant');
    const model = lastReply?.model || iaState?.recommended?.id;
    const name = model ? C.modelName(model) : 'Cortex';
    $('cv-model').textContent = name;
    $('cv-tier').textContent = lastReply?.via === 'local' ? 'Local' : lastReply?.via === 'pago' ? 'Pago' : 'Grátis';
    $('cv-chip-text').textContent = busy ? (live ? 'Escrevendo…' : thought ? `Pensando… ${whole(Date.now() - thinkAt)}` : 'Pensando…') : name;
    $('cv-chip').classList.toggle('is-busy', busy);
    renderList();
    if (scroll) requestAnimationFrame(scrollToEnd);
  }

  /** A resposta sendo escrita: o raciocínio já recolhido, o texto até agora com um cursor no fim e, se o modelo trocou no meio, o aviso. */
  function liveRow() {
    const swap = step?.step === 'retomando' ? `<p class="cv-cut cv-shimmer">${escapeHtml(stepText(step))}</p>` : '';
    return `<li class="cv-msg cv-cortex cv-live" aria-live="off">${thinkBlock('live', thought, (thinkEnd || Date.now()) - thinkAt)}<div class="cv-text">${toHtml(live)}</div>${swap}</li>`;
  }
  /** Ainda raciocinando, sem texto: "Pensando… N s" (o tempo conta) com o raciocínio que já chegou, recolhido. */
  function thinkingRow() {
    return `<li class="cv-msg cv-cortex cv-thinking-live" aria-live="off">${thinkBlock('live', thought, Date.now() - thinkAt, true)}</li>`;
  }
  function tickThink() {
    const t = log.querySelector('.cv-think.is-live .cv-think-time');
    if (t) t.textContent = whole(Date.now() - thinkAt);
    if (busy && thought && !live) $('cv-chip-text').textContent = `Pensando… ${whole(Date.now() - thinkAt)}`;
  }
  function stopTick() { if (thinkTick) { clearInterval(thinkTick); thinkTick = 0; } }

  /* ---------- O provedor da conversa (automático ou um conectado) ---------- */
  function pickOptions() {
    const out = [];
    for (const p of iaState?.providers || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: p.name });
    if (iaState?.byok?.capUsd > 0) for (const p of iaState?.paidKeys || []) if (p.connected && !p.invalid) out.push({ id: p.id, label: `${p.name} (pago)` });
    return out;
  }
  function renderPick() {
    const pick = $('cv-pick');
    if (!pick) return;
    const opts = pickOptions();
    const cur = data.conv?.modelo || 'auto';
    pick.hidden = !opts.length || !has('conversaModel');
    pick.disabled = busy;
    const html = `<option value="auto">Automático</option>${opts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('')}${cur !== 'auto' && !opts.some((o) => o.id === cur) ? `<option value="${escapeHtml(cur)}">${escapeHtml(cur)} (desconectado)</option>` : ''}`;
    if (pick.dataset.html !== html) { pick.innerHTML = html; pick.dataset.html = html; }
    pick.value = cur;
  }
  const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  /** Atualiza só a linha ao vivo (uma vez por quadro), sem redesenhar a conversa inteira a cada palavra. */
  function paintLive() {
    liveFrame = 0;
    if (!busy || (!live && !thought)) return;
    const row = log.querySelector(live ? '.cv-live' : '.cv-thinking-live');
    if (!row) { render({ scroll: true }); return; }
    const follow = nearEnd();
    row.outerHTML = live ? liveRow() : thinkingRow();
    if (follow) scroller.scrollTop = scroller.scrollHeight;
    else showEnd();
  }
  /** "Ir para o fim": aparece quando a pessoa rola para cima (com a resposta chegando ou não). */
  function showEnd() {
    const btn = $('cv-end');
    if (btn) btn.hidden = nearEnd() || !msgs().length && !busy;
  }

  const status = () => ({ connected, busy, writing: Boolean(busy && live), model: busy && step?.model ? C.modelName(step.model) : null });
  window.NexoConversaView = { status };
  const tell = () => Nexo.emit?.('conversa', status());
  const take = (out) => { if (out && Array.isArray(out.convs)) data = out; };

  async function runCommand(command) {
    if (command.startsWith('cpu-bench-')) {
      if (!has('runCpuBench')) return 'Esta versão do Nexo não oferece a medição de CPU pelo chat.';
      const mode = command.slice('cpu-bench-'.length);
      const result = await localMeasurement(() => bridge.runCpuBench({ mode, ms: 800 }));
      if (result?.cancelled) return cancelledMeasurement;
      if (!Number.isFinite(result?.mopsPerSec) || result.mopsPerSec < 0) throw new Error('A medição de CPU terminou sem um resultado válido.');
      const modeName = { single: 'single-core', multi: 'multi-core', burst: 'burst' }[mode] || mode;
      return `Medi a CPU no modo ${modeName}: ${result.mopsPerSec.toFixed(2)} M operações por segundo, usando ${result.threads} ${result.threads === 1 ? 'thread' : 'threads'}. Foi uma medição curta; a carga do processador pode subir durante o teste.`;
    }
    if (command === 'memory-bench' || command === 'disk-bench') {
      if (!has('runLocalBench')) return 'Esta versão do Nexo não oferece essa medição local pelo chat.';
      const mode = command.slice(0, command.indexOf('-bench'));
      const result = await localMeasurement(() => bridge.runLocalBench({ mode, ms: 800 }));
      if (result?.cancelled) return cancelledMeasurement;
      if (!Number.isFinite(result?.mopsPerSec) || result.mopsPerSec <= 0) throw new Error('A medição terminou sem um resultado válido.');
      if (mode === 'memory') {
        const reads = Number(result.detail?.readsPerUs);
        if (!Number.isFinite(reads) || reads <= 0) throw new Error('A medição de memória terminou sem um resultado válido.');
        return `Medi a latência da memória: ${reads.toFixed(2)} leituras dependentes por microssegundo. É uma verificação curta, não um teste de estabilidade da RAM.`;
      }
      const { samples, p50 } = result.detail || {};
      if (!Number.isFinite(samples) || samples < 1 || !Number.isFinite(p50) || p50 < 0) throw new Error('A medição de disco terminou sem um resultado válido.');
      return `Medi a gravação aleatória no disco: mediana de ${p50.toFixed(0)} µs em ${samples} gravações. O Nexo usou e removeu um arquivo temporário de 4 MiB.`;
    }
    if (command === 'in-use') {
      // Primeira peça do Cortex como um "Jarvis" do PC: o pedido em frase livre vira uma mudança local, com a volta dita.
      if (!has('cortexSettings') || !has('cortexSetSettings')) return 'Não consegui acessar o controle local do Cortex agora. Nada mudou.';
      const before = await bridge.cortexSettings();
      const patch = before?.permission === 'observar' ? { permission: 'sozinho', emUso: true } : { emUso: true };
      const result = await bridge.cortexSetSettings(patch);
      if (!result?.ok) return `Não consegui ligar: ${result?.reason || 'o Cortex não aceitou a mudança agora.'}`;
      const switched = patch.permission ? 'Você estava em “Só observar”, então passei para “Testar sozinho” (só ajustes de risco baixo). ' : '';
      return `${switched}Combinado: vou continuar testando mesmo com você usando o PC. Cada ajuste volta ao original no fim, e eu ainda paro com jogo aberto, na bateria, com o PC quente ou com outro programa pesado rodando. A verificação completa e as manutenções continuam esperando o PC parado. As medições com você no PC podem variar mais, então só chamo de “provado” o que passar da margem de ruído. Para voltar ao normal, é só dizer “espere o PC ficar parado”.`;
    }
    if (command === 'quiet-on' || command === 'quiet-off') {
      // "Sem interrupções" (fatia 4): o pedido em frase livre vira a chave local do Cortex.
      if (!has('cortexSettings') || !has('cortexSetSettings')) return 'Não consegui acessar o controle local do Cortex agora. Nada mudou.';
      const on = command === 'quiet-on';
      const before = await bridge.cortexSettings();
      const was = before?.semInterrupcoes?.on === true;
      if (was === on) return on ? 'O “Sem interrupções” já está ligado: não chamo a sua atenção sozinho. Para voltar ao normal, é só dizer “pode voltar a me avisar”.' : 'O “Sem interrupções” já está desligado: eu aviso quando valer a pena, nunca no meio de um jogo.';
      const result = await bridge.cortexSetSettings({ semInterrupcoes: on });
      if (!result?.ok) return `Não consegui mudar: ${result?.reason || 'o Cortex não aceitou a mudança agora.'}`;
      if (on) return 'Combinado: “Sem interrupções” ligado. Não chamo a sua atenção sozinho: nada de bolinha no menu, pedidos ou notificação no começo do jogo. O que já estava autorizado continua, e o que eu achar fica guardado para um resumo. Um pedido guardado nunca vale como “sim”. Você ainda pode me perguntar o que quiser aqui. Para voltar, diga “pode voltar a me avisar” ou use a chave no topo do Cortex.';
      return 'Pronto, voltei a avisar, só quando valer mais do que atrapalhar (nunca no meio de um jogo). O resumo do que guardei enquanto você estava sem interrupções está no topo do Cortex.';
    }
    if (command === 'idle-only') {
      const stopped = has('cortexCancelActive') ? (await bridge.cortexCancelActive())?.ok === true : false;
      let wasInUse = false;
      if (has('cortexSettings') && has('cortexSetSettings')) {
        const cur = await bridge.cortexSettings();
        if (cur?.emUso) {
          const out = await bridge.cortexSetSettings({ emUso: false });
          // Só confirma com out.ok === true: sem isso o Cortex continua testando com a pessoa no PC.
          if (out?.ok !== true) return `${stopped ? 'Interrompi o trabalho ativo do Cortex. ' : ''}Não consegui voltar a esperar o PC parado: ${out?.reason || 'o Cortex não aceitou a mudança agora.'} Os testes com você no PC continuam ligados; tente de novo ou use a página do Cortex.`;
          wasInUse = true;
        }
      }
      return `${stopped ? 'Interrompi o trabalho ativo do Cortex. ' : ''}${wasInUse ? 'Parei de testar com você no PC. ' : ''}Combinado: os testes automáticos voltam a esperar o PC ficar parado e sem jogo. O pedido “teste agora” vale apenas para uma ação e não muda essa regra.`;
    }
    if (!has('cortexSettings') || !has('cortexList') || !has('cortexGet') || !has('cortexTestNow')) {
      return 'Não consegui acessar o controle local do Cortex agora. Nenhum teste foi iniciado.';
    }
    const [settings, investigations] = await Promise.all([bridge.cortexSettings(), bridge.cortexList({ limit: 50 })]);
    const waiting = (Array.isArray(investigations) ? investigations : []).filter((item) => item?.status === 'aguardando');
    if (!waiting.length) return 'Não há um pedido de teste aguardando no Cortex. Não iniciei uma ação nova.';
    if (waiting.length > 1) {
      const items = waiting.slice(0, 5).map((item) => `#${item.inv}: ${item.symptom || 'investigação'}`).join('; ');
      return `Há mais de um pedido aguardando (${items}). Não escolhi por você; abra Cortex → Investigações e decida qual testar.`;
    }
    if (settings?.permission === 'observar') {
      const detail = await bridge.cortexGet(waiting[0].inv);
      if (detail?.pedido?.type !== 'medir') return 'O Cortex está em “Só observar” e este pedido mudaria um ajuste. Escolha primeiro “Pedir antes de testar” ou “Testar sozinho” na página do Cortex.';
    }
    const result = await bridge.cortexTestNow(waiting[0].inv);
    if (!result?.ok) return `Não iniciei o teste: ${result?.reason || 'o Cortex recusou o pedido pelas travas de segurança.'}`;
    return `O Cortex executou o próximo passo que estava aguardando na investigação #${waiting[0].inv}. Confira o resultado em Cortex → Investigações. A permissão automática não foi alterada.`;
  }

  async function load() {
    if (!has('conversaGet')) { render(); return; }
    try {
      const [ia, conv] = await Promise.all([has('iaGet') ? bridge.iaGet().catch(() => null) : null, bridge.conversaGet()]);
      if (ia) { iaState = ia; connected = Boolean(ia.ready ?? ia.connected); }
      take(conv);
      busy = Boolean(conv.busy) || busy;
      loaded = true;
    } catch (error) { showToast?.(why(error)); }
    render({ scroll: true });
    tell();
  }

  /** O campo cresce com o texto, até um teto (depois rola), como no chat do Claude. */
  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(220, input.scrollHeight)}px`;
  }

  async function ask(text, { again = false } = {}) {
    const q = String(text || '').trim();
    if (!q || busy || (!has('conversaSend') && !has('conversaControl'))) return;
    const command = C.commandOf?.(q);
    const runLocal = Boolean(command && has('conversaControl'));
    if (runLocal || again) redo = false; // ação local e "Gerar de novo" não trocam a pergunta antiga
    const replace = redo && Boolean(data.conv?.id);
    busy = true; live = ''; thought = ''; thinkAt = 0; thinkEnd = 0; openThinks.delete('live'); localAction = runLocal ? command : null; step = { step: runLocal ? (command === 'test-now' ? 'cortex-test' : command === 'idle-only' ? 'cortex-idle' : command === 'in-use' ? 'cortex-in-use' : command.startsWith('quiet-') ? 'cortex-quiet' : command.startsWith('cpu-bench-') ? 'cpu-bench' : 'local-bench') : 'juntando' }; pendingQuestion = q;
    input.value = '';
    grow();
    render({ scroll: true }); tell();
    const id = data.conv?.id || null;
    try {
      if (runLocal) {
        const answer = await runCommand(command);
        take(await bridge.conversaControl(id, q, answer));
      } else {
        // O sismógrafo mora aqui na tela (src/brain.js): vai junto para o pacote da pergunta.
        let sismografo = null;
        try { const s = Nexo.store?.brain?.sismografo?.(); if (s?.temp) sismografo = { temp: s.temp, regimes: (s.regimes || []).slice(0, 1) }; } catch { sismografo = null; }
        take(await bridge.conversaSend(id, q, { ...(replace ? { refazer: true } : {}), ...(sismografo ? { sismografo } : {}) }));
      }
      const reply = msgs()[msgs().length - 1];
      if (reply?.role === 'erro' && reply.kind === 'desconectado') connected = false;
    } catch (error) {
      data = { ...data, conv: { ...data.conv, msgs: [...msgs(), { role: 'user', text: q, at: Date.now() }, { role: 'erro', text: why(error), at: Date.now() }] } };
    } finally {
      busy = false; localAction = null; step = null; pendingQuestion = ''; live = ''; thought = ''; redo = false; stopTick();
      render({ scroll: true }); tell();
      if (!input.disabled && Nexo.inSala?.('conversa')) input.focus();
    }
  }

  async function act(promise) {
    try { take(await promise); } catch (error) { showToast?.(why(error)); }
    render({ scroll: true });
  }

  async function togglePack(force) {
    const open = typeof force === 'boolean' ? force : pack.hidden;
    pack.hidden = !open;
    packBtn.setAttribute('aria-expanded', String(open));
    packBtn.classList.toggle('is-on', open);
    if (!open || !has('conversaPreview')) return;
    const body = $('cv-pack-body');
    body.innerHTML = '<p class="cv-note">Montando…</p>';
    try {
      const p = await bridge.conversaPreview();
      body.innerHTML = `<p class="cv-note">Junto com cada pergunta vão as últimas falas desta conversa e este resumo, montado na hora a partir da memória do Cortex. Antes de sair do PC, o Nexo ainda esconde o seu usuário, a pasta pessoal, e-mails, IPs, endereços MAC e chaves. Nada muda no PC por causa da conversa.</p><pre>${escapeHtml(p.pack)}</pre>`;
    } catch (error) { body.innerHTML = `<p class="cv-note">${escapeHtml(why(error))}</p>`; }
  }

  input.addEventListener('input', () => { grow(); if (!busy) send.disabled = !input.value.trim(); });
  /** Editar a última pergunta: o texto volta para a caixa e o envio troca a pergunta e a resposta dela. */
  function editLast() {
    const all = msgs();
    const i = lastUserIndex(all);
    if (busy || i < 0) return;
    redo = true;
    input.value = all[i].text;
    grow(); render();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function cancelEdit() { redo = false; input.value = ''; grow(); render(); }
  function stop() {
    if (localAction === 'test-now' && has('cortexCancelActive')) bridge.cortexCancelActive().catch(() => {});
    else if (localAction?.startsWith('cpu-bench-') && has('cancelCpuBench')) bridge.cancelCpuBench().catch(() => {});
    else if ((localAction === 'memory-bench' || localAction === 'disk-bench') && has('cancelLocalBench')) bridge.cancelLocalBench().catch(() => {});
    else if (!localAction && has('conversaCancel')) bridge.conversaCancel().catch(() => {});
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void ask(input.value); return; }
    // Atalhos: ↑ com a caixa vazia edita a última pergunta; Esc cancela a edição.
    if (event.key === 'ArrowUp' && !input.value && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) { event.preventDefault(); editLast(); return; }
    if (event.key === 'Escape' && redo) { event.preventDefault(); cancelEdit(); }
  });
  // Esc para a resposta (a caixa fica desligada enquanto ele responde, então o atalho vale na sala toda).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !busy || !Nexo.inSala?.('conversa') || event.defaultPrevented) return;
    if (document.querySelector('#modal-root > *')) return; // uma janela por cima tem o Esc dela
    event.preventDefault();
    stop();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) { stop(); return; }
    void ask(input.value);
  });
  search.addEventListener('input', renderList);
  list.addEventListener('keydown', (event) => {
    const field = event.target.closest('[data-cv-rename]');
    if (!field) return;
    if (event.key === 'Escape') { editing = null; renderList(); }
    if (event.key === 'Enter') { event.preventDefault(); const id = field.dataset.cvRename; editing = null; if (field.value.trim()) void act(bridge.conversaRename(id, field.value)); else renderList(); }
  });
  list.addEventListener('focusout', (event) => { if (event.target.closest('[data-cv-rename]') && editing) { editing = null; setTimeout(renderList, 0); } });
  box.addEventListener('click', (event) => {
    const idea = event.target.closest('[data-cv-idea]');
    if (idea) { void ask(idea.dataset.cvIdea); return; }
    const open = event.target.closest('[data-cv-open]');
    if (open) { if (!busy && open.dataset.cvOpen !== data.conv?.id) { pack.hidden = true; void act(bridge.conversaGet(open.dataset.cvOpen)); } return; }
    const edit = event.target.closest('[data-cv-edit]');
    if (edit) { editing = edit.dataset.cvEdit; renderList(); return; }
    const del = event.target.closest('[data-cv-del]');
    if (del) {
      const id = del.dataset.cvDel;
      if (armedDelete && armedDelete.id === id && armedDelete.until > Date.now()) { armedDelete = null; void act(bridge.conversaDelete(id)); } else { armedDelete = { id, until: Date.now() + 4000 }; renderList(); setTimeout(renderList, 4100); }
      return;
    }
    const retry = event.target.closest('[data-cv-retry]');
    if (retry) { void ask(msgs()[Number(retry.dataset.cvRetry)]?.text, { again: true }); return; }
    if (event.target.closest('[data-cv-edit-last]')) { editLast(); return; }
    const pin = event.target.closest('[data-cv-pin]');
    if (pin && has('conversaPin')) { const c = data.convs.find((x) => x.id === pin.dataset.cvPin); void act(bridge.conversaPin(pin.dataset.cvPin, !c?.fixada)); return; }
    const place = event.target.closest('[data-cv-place]');
    if (place) {
      const [kind, id] = place.dataset.cvPlace.split(':');
      if (kind === 'sala') Nexo.showCortexPart?.(id, { scroll: true }); else Nexo.go?.(id);
      return;
    }
    const code = event.target.closest('[data-cv-code]');
    if (code) {
      const text = code.closest('.cv-code')?.querySelector('code')?.textContent || '';
      navigator.clipboard?.writeText(text).then(() => { code.textContent = 'Copiado'; setTimeout(() => { code.textContent = 'Copiar'; }, 1600); }).catch(() => showToast?.('Não consegui copiar.'));
      return;
    }
    const link = event.target.closest('[data-cv-link]');
    if (link) {
      event.preventDefault();
      const url = link.dataset.cvLink;
      let host = '';
      try { host = new URL(url).hostname; } catch { return; }
      // Primeiro clique mostra para onde vai; o segundo (em 5 s) abre no navegador. Nada abre sozinho.
      if (armedLink && armedLink.url === url && armedLink.until > Date.now() && has('conversaOpenLink')) { armedLink = null; bridge.conversaOpenLink(url).catch((e) => showToast?.(why(e))); return; }
      armedLink = { url, until: Date.now() + 5000 };
      showToast?.(`Este link abre ${host} no navegador. Clique de novo para abrir.`);
      return;
    }
    const copy = event.target.closest('[data-cv-copy]');
    if (copy) {
      navigator.clipboard?.writeText(msgs()[Number(copy.dataset.cvCopy)]?.text || '').then(() => {
        copy.innerHTML = I.check; copy.classList.add('is-done');
        setTimeout(() => { copy.innerHTML = I.copy; copy.classList.remove('is-done'); }, 1600);
      }).catch(() => showToast?.('Não consegui copiar.'));
      return;
    }
    const rate = event.target.closest('[data-cv-rate]');
    if (rate && has('conversaRate') && data.conv?.id) {
      const i = Number(rate.dataset.cvRate);
      const voto = msgs()[i]?.voto === rate.dataset.voto ? null : rate.dataset.voto;
      void act(bridge.conversaRate(data.conv.id, i, voto));
      return;
    }
    const inv = event.target.closest('[data-cv-inv]');
    if (inv && has('cortexConvite')) { void answerInvite(Number(inv.dataset.cvInv), inv.dataset.esc); return; }
    const col = event.target.closest('[data-cv-col]');
    if (col && has('cortexColateral')) { bridge.cortexColateral(col.dataset.cvCol, col.dataset.resp).catch((e) => showToast?.(why(e))).finally(() => { void loadMind(); }); return; }
    const action = event.target.closest('[data-cv]')?.dataset.cv;
    if (action === 'parar-teste' && has('cortexCancelActive')) { bridge.cortexCancelActive().then(() => showToast?.('Parei o teste. Ele volta tudo ao original e não conta.')).catch((e) => showToast?.(why(e))); return; }
    if (action === 'conectar') Nexo.spotlight?.(document.getElementById('ia-sheet'));
    if (action === 'pack') void togglePack();
    if (action === 'nova' && !busy) { pack.hidden = true; redo = false; void act(bridge.conversaNew()).then(() => input.focus()); }
    if (action === 'exportar' && data.conv?.id && has('conversaExport')) {
      bridge.conversaExport(data.conv.id).then((r) => { if (r?.ok) showToast?.('Conversa exportada em Markdown.'); }).catch((e) => showToast?.(why(e)));
    }
    if (action === 'fim') { scrollToEnd(); $('cv-end').hidden = true; }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (busy && s && typeof s.step === 'string') { step = s; render(); tell(); } });
  if (has('onConversaThought')) bridge.onConversaThought((d) => {
    if (!busy || localAction || live || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !thought;
    thought += d.add;
    if (first) { thinkAt = Date.now(); thinkTick = setInterval(tickThink, 1000); render({ scroll: true }); tell(); return; }
    if (!liveFrame) liveFrame = requestAnimationFrame(paintLive);
  });
  if (has('onConversaDelta')) bridge.onConversaDelta((d) => {
    if (!busy || localAction || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !live;
    if (first && thought) { thinkEnd = Date.now(); stopTick(); }
    live += d.add;
    if (first) { render({ scroll: true }); tell(); return; }
    if (!liveFrame) liveFrame = requestAnimationFrame(paintLive);
  });
  Nexo.on?.('ia', (s) => { iaState = s; const was = connected; connected = Boolean(s?.ready ?? s?.connected); if (was !== connected) { render(); tell(); } else renderPick(); });
  // O "Pensou por" aberto continua aberto quando a conversa redesenha.
  log.addEventListener('toggle', (event) => {
    const d = event.target.closest?.('[data-cv-think]');
    if (!d) return;
    if (d.open) openThinks.add(d.dataset.cvThink); else openThinks.delete(d.dataset.cvThink);
  }, true);
  scroller.addEventListener('scroll', () => { const btn = $('cv-end'); if (btn) btn.hidden = nearEnd(); }, { passive: true });
  $('cv-pick')?.addEventListener('change', (event) => { if (has('conversaModel')) void act(bridge.conversaModel(data.conv?.id || null, event.target.value)); });
  Nexo.on?.('cortex-part', (p) => { if (p !== 'conversa') return; void loadMind(); if (loaded) render({ scroll: true }); else void load(); });
  // O Cortex pensou sozinho, abriu um pedido ou mudou de humor: a Conversa relê (no máximo a cada 3 s).
  if (has('onCortexUpdate')) bridge.onCortexUpdate((p) => {
    if (!p || !(p.repouso || p.convites || p.inv != null || p.propostas) || !Nexo.inSala?.('conversa')) return;
    if (Date.now() - mindAt > 3000) void loadMind();
  });
  if (Nexo.cortexPart?.() === 'conversa') { void load(); void loadMind(); }
  render();
})();
