/*
 * Cortex → sala Conversa ("A Câmara dos Ecos"; IA na nuvem, fatia 2). A pessoa pergunta; o Cortex responde com a
 * memória dele (o pacote vai junto a cada pergunta, src/ia/conversa.js) e o modelo grátis que o Nexo escolheu.
 *  - Sem IA conectada: a sala explica e leva até Ajustes → Conexões → IA na nuvem.
 *  - Visual de chat como o do Claude, num painel preto só na coluna da conversa (o cenário do Cortex continua em volta):
 *    a fala da pessoa em balão à direita, a do Cortex em texto corrido com "Copiar" embaixo, a caixa de escrever
 *    arredondada que cresce, o botão de enviar que vira "parar" enquanto ele pensa.
 *  - Enquanto espera: o sigilo do Cortex pulsando e o passo de verdade (juntando a memória, qual modelo, troca de modelo
 *    ocupado, modelo pago dentro do teto), vindo do processo principal pelo evento 'conversa:step'.
 *  - A resposta passa por NexoIaConversa.toHtml (escapa tudo antes; só negrito, código, listas e parágrafos).
 *  - "O que vai junto com a pergunta": o pacote exato que sairia agora, para conferir antes.
 * NexoConversaView.status() conta à câmara (view-cortex) se está conectado e pensando.
 */
(() => {
  const bridge = window.nexoDesktop;
  const C = window.NexoIaConversa;
  const box = document.getElementById('cx-conversa');
  if (!box || !C) return;
  const $ = (id) => document.getElementById(id);
  const log = $('cv-log');
  const input = $('cv-input');
  const form = $('cv-form');
  const send = $('cv-send');
  const ideas = $('cv-ideas');
  const off = $('cv-off');
  const room = $('cv-room');
  const packBox = $('cv-pack');
  const clearBtn = $('cv-clear');
  const has = (name) => typeof bridge?.[name] === 'function';

  let msgs = [];
  let loaded = false;
  let connected = null; // null = ainda não sei
  let busy = false;
  let step = null; // { step, model, via }
  let pendingQuestion = '';
  let clearArmed = 0;

  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || 'Não foi possível concluir.';
  const secs = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const toHtml = (text) => C.toHtml(text, escapeHtml);

  function stepText(s) {
    const name = s?.model ? C.modelName(s.model) : '';
    if (!s || s.step === 'juntando') return 'Juntando o que eu sei deste PC…';
    if (s.step === 'trocando') return `O modelo anterior estava ocupado. Tentando o ${name}…`;
    if (s.step === 'pago') return `Os modelos grátis não deram conta. Usando o modelo pago ${name}, dentro do seu teto…`;
    return `Perguntando ao ${name}…`;
  }
  const SIGIL = '<span class="cv-sigil" aria-hidden="true"><svg><use href="#i-spool"/></svg></span>';
  const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.5 8.5V6.7A2.2 2.2 0 0 0 13.3 4.5H6.7A2.2 2.2 0 0 0 4.5 6.7v6.6a2.2 2.2 0 0 0 2.2 2.2h1.8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.6" fill="currentColor"/></svg>';

  /* Como o chat do Claude: a fala da pessoa num balão à direita; a do Cortex é texto corrido, sem balão, com as
     ferramentas (copiar, modelo, tempo) numa linha discreta embaixo. */
  function row(m, i) {
    if (m.role === 'user') return `<li class="cv-msg cv-you"><div class="cv-bubble">${escapeHtml(m.text)}</div></li>`;
    if (m.role === 'erro') {
      const retry = m.kind !== 'desconectado' && msgs[i - 1]?.role === 'user' ? `<button class="cv-tool" type="button" data-cv-retry="${i - 1}">Perguntar de novo</button>` : '';
      return `<li class="cv-msg cv-erro"><svg aria-hidden="true"><use href="#i-alert"/></svg><p>${escapeHtml(m.text)}</p>${retry}</li>`;
    }
    const meta = [m.model ? C.modelName(m.model) : '', m.via === 'pago' ? 'modelo pago' : 'grátis', Number.isFinite(m.ms) ? secs(m.ms) : '', m.at ? hm(m.at) : ''].filter(Boolean).join(' · ');
    return `<li class="cv-msg cv-cortex"><div class="cv-text">${toHtml(m.text)}</div><div class="cv-tools"><button class="cv-tool" type="button" data-cv-copy="${i}" aria-label="Copiar resposta" title="Copiar">${COPY}<span>Copiar</span></button><small>${escapeHtml(meta)}</small></div></li>`;
  }
  function greet(h = new Date().getHours()) {
    if (h < 5) return 'Boa madrugada';
    if (h < 12) return 'Bom dia';
    return h < 18 ? 'Boa tarde' : 'Boa noite';
  }
  const welcome = () => `<li class="cv-hello">${SIGIL}<h3>${greet()}. O que você quer saber deste PC?</h3><p>Respondo com o que a minha memória guarda e digo quando algo ainda é só suspeita. Nesta versão eu só converso: mudar alguma coisa continua sendo pelos botões do Nexo.</p></li>`;

  function render() {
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
    const items = msgs.map(row);
    if (busy) {
      if (pendingQuestion) items.push(row({ role: 'user', text: pendingQuestion, at: Date.now() }, -1));
      items.push(`<li class="cv-msg cv-cortex cv-thinking">${SIGIL}<p class="cv-shimmer">${escapeHtml(stepText(step))}</p></li>`);
    }
    const empty = !msgs.length && !busy;
    room.classList.toggle('is-empty', empty);
    log.innerHTML = (empty ? welcome() : '') + items.join('');
    ideas.hidden = busy || msgs.length > 0;
    ideas.innerHTML = C.SUGESTOES.map((q) => `<button type="button" class="cv-idea" data-cv-idea="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    // O botão de enviar vira "parar" enquanto o Cortex pensa (como no chat do Claude).
    send.innerHTML = busy ? STOP : ARROW;
    send.classList.toggle('is-stop', busy);
    send.setAttribute('aria-label', busy ? 'Parar a resposta' : 'Perguntar');
    send.title = busy ? 'Parar' : 'Perguntar (Enter)';
    send.disabled = !busy && !input.value.trim();
    input.disabled = busy;
    const lastModel = [...msgs].reverse().find((m) => m.role === 'assistant' && m.model)?.model;
    $('cv-model').textContent = lastModel ? `Cortex · ${C.modelName(lastModel)}` : 'Cortex · IA na nuvem';
    clearBtn.hidden = !msgs.length;
    clearBtn.textContent = clearArmed > Date.now() ? 'Clique de novo para apagar' : 'Limpar conversa';
    log.scrollTop = log.scrollHeight;
  }

  const status = () => ({ connected, busy, model: busy && step?.model ? C.modelName(step.model) : null });
  window.NexoConversaView = { status };
  const tell = () => Nexo.emit?.('conversa', status());

  async function load() {
    if (!has('conversaGet')) { render(); return; }
    try {
      const [ia, conv] = await Promise.all([has('iaGet') ? bridge.iaGet().catch(() => null) : null, bridge.conversaGet()]);
      if (ia) connected = Boolean(ia.connected);
      msgs = conv.msgs || [];
      busy = Boolean(conv.busy) || busy;
      loaded = true;
    } catch (error) { showToast?.(why(error)); }
    render();
    tell();
  }

  async function ask(text) {
    const q = String(text || '').trim();
    if (!q || busy || !has('conversaSend')) return;
    busy = true; step = { step: 'juntando' }; pendingQuestion = q;
    input.value = '';
    grow();
    render(); tell();
    try {
      const out = await bridge.conversaSend(q);
      msgs = out.msgs || msgs;
      if (out.reply?.role === 'erro' && out.reply.kind === 'desconectado') connected = false;
    } catch (error) {
      msgs = [...msgs, { role: 'user', text: q, at: Date.now() }, { role: 'erro', text: why(error), at: Date.now() }];
    } finally {
      busy = false; step = null; pendingQuestion = '';
      render(); tell();
      if (!input.disabled) input.focus();
    }
  }

  /** O campo cresce com o texto, até um teto (depois rola), como no chat do Claude. */
  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(220, input.scrollHeight)}px`;
  }
  input.addEventListener('input', () => { grow(); if (!busy) send.disabled = !input.value.trim(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) { if (has('conversaCancel')) bridge.conversaCancel().catch(() => {}); return; }
    ask(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); ask(input.value); }
  });
  box.addEventListener('click', (event) => {
    const idea = event.target.closest('[data-cv-idea]');
    if (idea) { ask(idea.dataset.cvIdea); return; }
    const retry = event.target.closest('[data-cv-retry]');
    if (retry) { ask(msgs[Number(retry.dataset.cvRetry)]?.text); return; }
    const copy = event.target.closest('[data-cv-copy]');
    if (copy) {
      const text = msgs[Number(copy.dataset.cvCopy)]?.text || '';
      navigator.clipboard?.writeText(text).then(() => {
        copy.classList.add('is-done'); copy.querySelector('span').textContent = 'Copiado';
        setTimeout(() => { copy.classList.remove('is-done'); const label = copy.querySelector('span'); if (label) label.textContent = 'Copiar'; }, 1600);
      }).catch(() => showToast?.('Não consegui copiar.'));
      return;
    }
    const action = event.target.closest('[data-cv]')?.dataset.cv;
    if (action === 'conectar') Nexo.spotlight?.(document.getElementById('ia-sheet'));
  });
  clearBtn.addEventListener('click', async () => {
    if (clearArmed <= Date.now()) { clearArmed = Date.now() + 4000; render(); setTimeout(render, 4100); return; }
    clearArmed = 0;
    try { const out = await bridge.conversaClear(); msgs = out.msgs || []; } catch (error) { showToast?.(why(error)); }
    render();
  });
  packBox.addEventListener('toggle', async () => {
    if (!packBox.open || !has('conversaPreview')) return;
    const body = $('cv-pack-body');
    try {
      const p = await bridge.conversaPreview();
      body.innerHTML = `<p class="cv-note">Junto com cada pergunta vão as últimas falas desta conversa e este resumo, montado na hora a partir da memória do Cortex. Antes de sair do PC, o Nexo ainda esconde o seu usuário, a pasta pessoal, e-mails, IPs, endereços MAC e chaves. Nada é mudado no PC por causa da conversa.</p><pre>${escapeHtml(p.pack)}</pre>`;
    } catch (error) { body.innerHTML = `<p class="cv-note">${escapeHtml(why(error))}</p>`; }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (busy && s && typeof s.step === 'string') { step = s; render(); tell(); } });
  Nexo.on?.('ia', (s) => { const was = connected; connected = Boolean(s?.connected); if (was !== connected) { render(); tell(); } });
  Nexo.on?.('cortex-part', (p) => { if (p === 'conversa' && !loaded) load(); else if (p === 'conversa') render(); });
  if (Nexo.cortexPart?.() === 'conversa') load();
  render();
})();
