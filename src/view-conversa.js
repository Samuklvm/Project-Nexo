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
 * A resposta passa por NexoIaConversa.toHtml (escapa tudo antes; só negrito, código, listas e parágrafos).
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
  let iaState = null;
  let editing = null; // id da conversa sendo renomeada
  let armedDelete = null; // { id, until }
  const msgs = () => data.conv?.msgs || [];

  const why = (error) => String((error && error.message) || '').replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '') || 'Não foi possível concluir.';
  const secs = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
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

  function row(m, i, all) {
    if (m.role === 'user') return `<li class="cv-msg cv-you"><div class="cv-bubble">${escapeHtml(m.text)}</div></li>`;
    if (m.role === 'erro') {
      const retry = m.kind !== 'desconectado' && all[i - 1]?.role === 'user' ? `<button class="cv-link" type="button" data-cv-retry="${i - 1}">Perguntar de novo</button>` : '';
      return `<li class="cv-msg cv-erro">${I.alert}<p>${escapeHtml(m.text)}</p>${retry}</li>`;
    }
    const who = Array.isArray(m.writers) && m.writers.length > 1 ? m.writers.map((w) => C.modelName(w)).join(' + ') : m.model ? C.modelName(m.model) : '';
    const meta = [who, m.via === 'local' ? 'ação local' : m.via === 'pago' ? 'modelo pago' : PROV_NAMES[m.via] ? `pelo ${PROV_NAMES[m.via]}` : '', Number.isFinite(m.ms) ? secs(m.ms) : '', m.at ? hm(m.at) : ''].filter(Boolean).join(' · ');
    let prevUser = -1;
    for (let k = i - 1; k >= 0; k -= 1) if (all[k].role === 'user') { prevUser = k; break; }
    let note = '';
    if (m.parada) note = '<p class="cv-cut">Você parou a resposta aqui.</p>';
    else if (m.incompleta) note = `<p class="cv-cut">A resposta parou no meio: os modelos grátis caíram. ${prevUser < 0 ? '' : `<button class="cv-link" type="button" data-cv-retry="${prevUser}">Gerar de novo</button>`}</p>`;
    else if (m.resumed) note = `<p class="cv-cut cv-cut-soft" title="Um modelo caiu no meio da resposta e outro continuou da mesma frase.">${m.resumed > 1 ? `Continuada ${m.resumed} vezes` : 'Continuada'} por outro modelo, sem perder o começo.</p>`;
    return `<li class="cv-msg cv-cortex"><div class="cv-text">${toHtml(m.text)}</div>${note}
      <div class="cv-tools">${tool(`data-cv-copy="${i}"`, I.copy, 'Copiar')}${tool(`data-cv-rate="${i}" data-voto="bom"`, I.up, 'Boa resposta', m.voto === 'bom')}${tool(`data-cv-rate="${i}" data-voto="ruim"`, I.down, 'Resposta ruim', m.voto === 'ruim')}${prevUser < 0 ? '' : tool(`data-cv-retry="${prevUser}"`, I.again, 'Gerar de novo')}<small>${escapeHtml(meta)}</small></div></li>`;
  }
  function greet(h = new Date().getHours()) {
    if (h < 5) return 'Boa madrugada';
    if (h < 12) return 'Bom dia';
    return h < 18 ? 'Boa tarde' : 'Boa noite';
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
      return `<li class="cv-side-item${on ? ' is-on' : ''}${data.busy === c.id ? ' is-busy' : ''}"><button class="cv-side-open" type="button" data-cv-open="${escapeHtml(c.id)}"${on ? ' aria-current="true"' : ''}><span>${escapeHtml(c.titulo)}</span><small>${escapeHtml(when(c.at))}</small></button>
        <span class="cv-side-acts">${tool(`data-cv-edit="${escapeHtml(c.id)}"`, I.pen, 'Renomear')}${tool(`data-cv-del="${escapeHtml(c.id)}"`, I.trash, armed ? 'Clique de novo para apagar' : 'Apagar conversa', armed)}</span></li>`;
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
    const all = msgs();
    const items = all.map((m, i) => row(m, i, all));
    if (busy) {
      if (pendingQuestion) items.push(row({ role: 'user', text: pendingQuestion, at: Date.now() }, -1, all));
      items.push(live ? liveRow() : `<li class="cv-msg cv-cortex cv-thinking">${SIGIL}<p class="cv-shimmer">${escapeHtml(stepText(step))}</p></li>`);
    }
    const empty = !all.length && !busy;
    room.classList.toggle('is-empty', empty);
    log.innerHTML = (empty ? welcome() : '') + items.join('');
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
    input.placeholder = all.length ? 'Responder' : 'Pergunte ao Cortex sobre este PC';
    const lastReply = [...all].reverse().find((m) => m.role === 'assistant');
    const model = lastReply?.model || iaState?.recommended?.id;
    const name = model ? C.modelName(model) : 'Cortex';
    $('cv-model').textContent = name;
    $('cv-tier').textContent = lastReply?.via === 'local' ? 'Local' : lastReply?.via === 'pago' ? 'Pago' : 'Grátis';
    $('cv-chip-text').textContent = busy ? (live ? 'Escrevendo…' : 'Pensando…') : name;
    $('cv-chip').classList.toggle('is-busy', busy);
    renderList();
    if (scroll) requestAnimationFrame(scrollToEnd);
  }

  /** A resposta sendo escrita: o texto até agora com um cursor no fim e, se o modelo trocou no meio, o aviso. */
  function liveRow() {
    const swap = step?.step === 'retomando' ? `<p class="cv-cut cv-shimmer">${escapeHtml(stepText(step))}</p>` : '';
    return `<li class="cv-msg cv-cortex cv-live" aria-live="off"><div class="cv-text">${toHtml(live)}</div>${swap}</li>`;
  }
  const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  /** Atualiza só a linha ao vivo (uma vez por quadro), sem redesenhar a conversa inteira a cada palavra. */
  function paintLive() {
    liveFrame = 0;
    if (!busy || !live) return;
    const row = log.querySelector('.cv-live');
    if (!row) { render({ scroll: true }); return; }
    const follow = nearEnd();
    row.outerHTML = liveRow();
    if (follow) scroller.scrollTop = scroller.scrollHeight;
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
        if (cur?.emUso) { const out = await bridge.cortexSetSettings({ emUso: false }); wasInUse = out?.ok === true; }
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

  async function ask(text) {
    const q = String(text || '').trim();
    if (!q || busy || (!has('conversaSend') && !has('conversaControl'))) return;
    const command = C.commandOf?.(q);
    const runLocal = Boolean(command && has('conversaControl'));
    busy = true; live = ''; localAction = runLocal ? command : null; step = { step: runLocal ? (command === 'test-now' ? 'cortex-test' : command === 'idle-only' ? 'cortex-idle' : command === 'in-use' ? 'cortex-in-use' : command.startsWith('quiet-') ? 'cortex-quiet' : command.startsWith('cpu-bench-') ? 'cpu-bench' : 'local-bench') : 'juntando' }; pendingQuestion = q;
    input.value = '';
    grow();
    render({ scroll: true }); tell();
    const id = data.conv?.id || null;
    try {
      if (runLocal) {
        const answer = await runCommand(command);
        take(await bridge.conversaControl(id, q, answer));
      } else take(await bridge.conversaSend(id, q));
      const reply = msgs()[msgs().length - 1];
      if (reply?.role === 'erro' && reply.kind === 'desconectado') connected = false;
    } catch (error) {
      data = { ...data, conv: { ...data.conv, msgs: [...msgs(), { role: 'user', text: q, at: Date.now() }, { role: 'erro', text: why(error), at: Date.now() }] } };
    } finally {
      busy = false; localAction = null; step = null; pendingQuestion = ''; live = '';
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
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void ask(input.value); }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) {
      if (localAction === 'test-now' && has('cortexCancelActive')) bridge.cortexCancelActive().catch(() => {});
      else if (localAction?.startsWith('cpu-bench-') && has('cancelCpuBench')) bridge.cancelCpuBench().catch(() => {});
      else if ((localAction === 'memory-bench' || localAction === 'disk-bench') && has('cancelLocalBench')) bridge.cancelLocalBench().catch(() => {});
      else if (!localAction && has('conversaCancel')) bridge.conversaCancel().catch(() => {});
      return;
    }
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
    if (retry) { void ask(msgs()[Number(retry.dataset.cvRetry)]?.text); return; }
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
    const action = event.target.closest('[data-cv]')?.dataset.cv;
    if (action === 'conectar') Nexo.spotlight?.(document.getElementById('ia-sheet'));
    if (action === 'pack') void togglePack();
    if (action === 'nova' && !busy) { pack.hidden = true; void act(bridge.conversaNew()).then(() => input.focus()); }
  });

  if (has('onConversaStep')) bridge.onConversaStep((s) => { if (busy && s && typeof s.step === 'string') { step = s; render(); tell(); } });
  if (has('onConversaDelta')) bridge.onConversaDelta((d) => {
    if (!busy || localAction || !d || typeof d.add !== 'string' || !d.add) return;
    const first = !live;
    live += d.add;
    if (first) { render({ scroll: true }); tell(); return; }
    if (!liveFrame) liveFrame = requestAnimationFrame(paintLive);
  });
  Nexo.on?.('ia', (s) => { iaState = s; const was = connected; connected = Boolean(s?.ready ?? s?.connected); if (was !== connected) { render(); tell(); } });
  Nexo.on?.('cortex-part', (p) => { if (p !== 'conversa') return; if (loaded) render({ scroll: true }); else void load(); });
  if (Nexo.cortexPart?.() === 'conversa') void load();
  render();
})();
