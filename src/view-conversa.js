/*
 * Cortex → sala Conversa ("A Câmara dos Ecos"; IA na nuvem, fatia 2). A pessoa pergunta; o Cortex responde com a
 * memória dele (o pacote vai junto a cada pergunta, src/ia/conversa.js) e o modelo grátis que o Nexo escolheu.
 *  - Sem IA conectada: a sala explica e leva até Ajustes → Conexões → IA na nuvem.
 *  - Enquanto espera: o fio do Cortex trabalhando e o passo de verdade (juntando a memória, qual modelo, troca de modelo
 *    ocupado, modelo pago dentro do teto), vindo do processo principal pelo evento 'conversa:step'. Dá para cancelar.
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
  const THREAD = '<span class="cv-thread" aria-hidden="true"><i></i><i></i><i></i></span>';

  function row(m, i) {
    if (m.role === 'user') return `<li class="cv-msg cv-you"><div class="cv-bubble">${escapeHtml(m.text)}</div><small>${m.at ? hm(m.at) : ''}</small></li>`;
    if (m.role === 'erro') {
      const retry = m.kind !== 'desconectado' && msgs[i - 1]?.role === 'user' ? `<button class="link" type="button" data-cv-retry="${i - 1}">Perguntar de novo</button>` : '';
      return `<li class="cv-msg cv-erro"><div class="cv-bubble"><svg aria-hidden="true"><use href="#i-alert"/></svg><p>${escapeHtml(m.text)}</p>${retry}</div></li>`;
    }
    const meta = [m.at ? hm(m.at) : '', m.model ? C.modelName(m.model) : '', m.via === 'pago' ? 'modelo pago' : 'grátis', Number.isFinite(m.ms) ? secs(m.ms) : ''].filter(Boolean).join(' · ');
    return `<li class="cv-msg cv-cortex"><span class="cv-sigil" aria-hidden="true"><svg><use href="#i-spool"/></svg></span><div class="cv-bubble">${toHtml(m.text)}</div><small>${escapeHtml(meta)}</small></li>`;
  }
  const WELCOME = '<li class="cv-msg cv-cortex cv-welcome"><span class="cv-sigil" aria-hidden="true"><svg><use href="#i-spool"/></svg></span><div class="cv-bubble"><p>Eu sou o Cortex. Pode perguntar sobre lentidões, travadas, as peças deste PC ou o que eu já investiguei aqui.</p><p>Eu respondo com o que a minha memória guarda e digo quando algo ainda é só suspeita. Nesta versão eu só converso: mudar alguma coisa continua sendo pelos botões do Nexo.</p></div></li>';

  function render() {
    const ready = has('conversaSend');
    off.hidden = connected !== false && ready;
    room.hidden = !off.hidden;
    if (!ready) { off.innerHTML = '<p class="muted">A conversa com o Cortex está disponível no aplicativo desktop.</p>'; return; }
    if (connected === false) {
      off.innerHTML = `<div class="cv-silence"><span class="cv-sigil big" aria-hidden="true"><svg><use href="#i-chat"/></svg></span>
        <h3>A câmara está em silêncio</h3>
        <p>Para conversar com o Cortex, conecte a IA na nuvem (OpenRouter). Ela é opcional e tem modelos grátis. Sem ela, o Nexo continua completo.</p>
        <p class="muted">A cada pergunta vai junto um resumo do que o Cortex sabe deste PC, sem o nome do PC, o seu usuário, IPs ou chaves. Dá para ver esse resumo antes.</p>
        <button class="btn primary" type="button" data-cv="conectar">Conectar a IA na nuvem</button></div>`;
      return;
    }
    const items = msgs.map(row);
    if (busy) {
      if (pendingQuestion) items.push(row({ role: 'user', text: pendingQuestion, at: Date.now() }, -1));
      items.push(`<li class="cv-msg cv-cortex cv-thinking"><span class="cv-sigil" aria-hidden="true"><svg><use href="#i-spool"/></svg></span><div class="cv-bubble">${THREAD}<p>${escapeHtml(stepText(step))}</p><button class="link" type="button" data-cv="cancelar">Cancelar</button></div></li>`);
    }
    log.innerHTML = (msgs.length || busy ? '' : WELCOME) + items.join('');
    ideas.hidden = busy || msgs.length > 2;
    ideas.innerHTML = C.SUGESTOES.map((q) => `<button type="button" class="cv-idea" data-cv-idea="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    send.disabled = busy;
    input.disabled = busy;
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

  form.addEventListener('submit', (event) => { event.preventDefault(); ask(input.value); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); ask(input.value); }
  });
  box.addEventListener('click', (event) => {
    const idea = event.target.closest('[data-cv-idea]');
    if (idea) { ask(idea.dataset.cvIdea); return; }
    const retry = event.target.closest('[data-cv-retry]');
    if (retry) { ask(msgs[Number(retry.dataset.cvRetry)]?.text); return; }
    const action = event.target.closest('[data-cv]')?.dataset.cv;
    if (action === 'conectar') Nexo.spotlight?.(document.getElementById('ia-sheet'));
    if (action === 'cancelar' && has('conversaCancel')) bridge.conversaCancel().catch(() => {});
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
      body.innerHTML = `<p class="muted">Junto com cada pergunta vão as últimas falas desta conversa e este resumo, montado na hora a partir da memória do Cortex. Antes de sair do PC, o Nexo ainda esconde o seu usuário, a pasta pessoal, e-mails, IPs, endereços MAC e chaves. Nada é mudado no PC por causa da conversa.</p><pre>${escapeHtml(p.pack)}</pre>`;
    } catch (error) { body.innerHTML = `<p class="muted">${escapeHtml(why(error))}</p>`; }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (busy && s && typeof s.step === 'string') { step = s; render(); tell(); } });
  Nexo.on?.('ia', (s) => { const was = connected; connected = Boolean(s?.connected); if (was !== connected) { render(); tell(); } });
  Nexo.on?.('cortex-part', (p) => { if (p === 'conversa' && !loaded) load(); else if (p === 'conversa') render(); });
  if (Nexo.cortexPart?.() === 'conversa') load();
  render();
})();
