/*
 * Chaves, estado e conta: parte de electron/ia.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { vaultDe, ehTemporario } = require('../vault-async.cjs');
const Capacidades = require('../../src/ia/capacidades.js');
const { criarVigia, limites } = require('./midstream-resume.cjs');

module.exports = function instalar(ctx) {
  const {
    ALL, API, HEADERS, KEY_RE, PAID, Providers, QUEUE, Stream, anthropic, attemptMs, dir, fetch, fs, home, falha,
    idleMs, log, makeRedactor, now, path, safeStorage, timeoutMs, user
  } = ctx;
  const SECRET = () => path.join(dir, 'ia.bin');
  const PUBLIC = () => path.join(dir, 'ia.json');
  const PROV_SECRET = (id) => path.join(dir, `ia-${id}.bin`);
  const redact = makeRedactor({ home, user }); // electron/scrubber.cjs: o mesmo redator do registro de erros

  ctx.secret = null; // { key, source, connectedAt }
  ctx.persistent = false;
  ctx.pub = { paid: { on: false, capUsd: 0 }, models: null, recommended: null, changed: null, exhaustedUntil: 0, count: { day: null, n: 0 }, groq: null };
  // Os provedores da fila: a chave de cada um ({ key, connectedAt }) nunca sai do processo principal.
  const keys = {};
  const persistentOf = {};
  const invalidOf = {};
  /** O que é público de um provedor (lista de modelos, modelos no limite, pausa da conta, uso do dia), em pub[id]. */
  const normalized = new WeakSet();
  const provPub = (id) => {
    if (ctx.pub[id] && normalized.has(ctx.pub[id])) return ctx.pub[id]; // o mesmo objeto: quem guardou a referência vê as mudanças
    const g = ctx.pub[id] && typeof ctx.pub[id] === 'object' ? ctx.pub[id] : {};
    ctx.pub[id] = {
      models: g.models && Array.isArray(g.models.list) ? g.models : null,
      limited: g.limited && typeof g.limited === 'object' ? g.limited : {},
      pausedUntil: Number(g.pausedUntil) || 0,
      count: g.count && g.count.day ? g.count : { day: null, n: 0 }
    };
    normalized.add(ctx.pub[id]);
    return ctx.pub[id];
  };
  /** A IA deste PC só entra quando ele deixa (local-discovery.cjs): nunca atrapalha um jogo, e no fundo só com o PC livre. */
  const serve = (p, fundo) => Boolean(keys[p.id]) && (!p.local || ctx.localPode(fundo).pode);
  const anyProvider = (fundo = false) => QUEUE.some((p) => serve(p, fundo)) || (PAID.some((p) => keys[p.id]) && byok().capUsd > 0);
  const monthOf = (t) => new Date(t).toISOString().slice(0, 7);
  /** O teto local das chaves pagas (o gasto e os avisos zeram a cada mês, UTC). A conta fica em teto-gasto.cjs. */
  const byok = () => {
    const b = ctx.pub.byok && typeof ctx.pub.byok === 'object' ? ctx.pub.byok : {};
    const month = monthOf(now());
    const mesmo = b.month === month;
    ctx.pub.byok = {
      capUsd: Number.isFinite(Number(b.capUsd)) ? Math.max(0, Math.min(1000, Number(b.capUsd))) : 0,
      month,
      spentUsd: mesmo && Number.isFinite(Number(b.spentUsd)) ? Math.max(0, Number(b.spentUsd)) : 0,
      tokensDia: Math.max(0, Math.min(1e8, Math.round(Number(b.tokensDia)) || 0)), // 0 = sem teto por dia
      dia: b.dia && typeof b.dia.em === 'string' && Number(b.dia.tokens) >= 0 ? { em: b.dia.em, tokens: Number(b.dia.tokens) } : null,
      avisados: mesmo && Array.isArray(b.avisados) ? b.avisados : [],
      model: b.model && typeof b.model === 'object' ? b.model : {},
      desempate: b.desempate === true // a chave paga pode desempatar as IAs grátis (enxame.cjs): só se a pessoa ligar
    };
    return ctx.pub.byok;
  };
  ctx.keyInfo = null; // { at, ... }
  ctx.loaded = false;
  ctx.connecting = false;

  // Cofre do sistema só assíncrono (0.11.18, item 23): vault() é o último estado conhecido, para o status síncrono.
  const cofre = vaultDe(safeStorage);
  ctx.cofreOk = false;
  const vault = () => ctx.cofreOk;
  const vaultAgora = async () => { ctx.cofreOk = await cofre.disponivel(); return ctx.cofreOk; };
  const cifrar = (texto) => cofre.selar(texto);
  /** Decifra; se a chave do sistema mudou (shouldReEncrypt), grava de novo com `regravar`. */
  async function decifrar(buf, regravar) {
    const r = await cofre.abrir(buf);
    if (r.reselar && regravar) await regravar().catch((e) => log('ia', e));
    return r.texto;
  }

  async function load() {
    if (ctx.loaded) return;
    ctx.loaded = true;
    try { ctx.pub = { ...ctx.pub, ...JSON.parse(await fs.readFile(PUBLIC(), 'utf8')) }; } catch { /* primeira vez */ }
    ctx.pub.paid = { on: ctx.pub.paid?.on === true, capUsd: Number.isFinite(Number(ctx.pub.paid?.capUsd)) ? Math.max(0, Math.min(1000, Number(ctx.pub.paid.capUsd))) : 0 };
    for (const p of ALL) provPub(p.id);
    if (!(await vaultAgora())) return;
    for (const p of ALL) {
      try {
        // eslint-disable-next-line no-await-in-loop -- poucos arquivos pequenos
        const g = JSON.parse(await decifrar(await fs.readFile(PROV_SECRET(p.id)), () => saveProvider(p.id)));
        if (g && p.keyRe.test(String(g.key || ''))) { keys[p.id] = g; persistentOf[p.id] = true; }
      } catch (e) { if (ehTemporario(e)) { ctx.loaded = false; log('ia', e); } /* sem esse provedor */ }
    }
    try {
      const raw = await fs.readFile(SECRET());
      const parsed = JSON.parse(await decifrar(raw, () => saveSecret()));
      if (parsed && KEY_RE.test(String(parsed.key || ''))) { ctx.secret = parsed; ctx.persistent = true; }
    } catch (e) { if (ehTemporario(e)) { ctx.loaded = false; log('ia', e); } /* nada conectado; chaveiro trancado: tenta de novo na próxima */ }
  }
  async function savePublic() {
    try { await fs.writeFile(PUBLIC(), JSON.stringify(ctx.pub)); } catch (e) { log('ia', e); }
  }
  async function saveSecret() {
    if (!ctx.secret) { ctx.persistent = false; await fs.rm(SECRET(), { force: true }).catch(() => {}); return; }
    if (!(await vaultAgora())) { ctx.persistent = false; return; } // sem cofre: só na memória
    await fs.writeFile(SECRET(), await cifrar(JSON.stringify(ctx.secret)));
    ctx.persistent = true;
  }

  async function saveProvider(id) {
    if (!keys[id]) { persistentOf[id] = false; await fs.rm(PROV_SECRET(id), { force: true }).catch(() => {}); return; }
    if (!(await vaultAgora())) { persistentOf[id] = false; return; }
    await fs.writeFile(PROV_SECRET(id), await cifrar(JSON.stringify(keys[id])));
    persistentOf[id] = true;
  }

  /** to: o provedor da fila ou nada (OpenRouter). Os outros não recebem os cabeçalhos de atribuição do OpenRouter. */
  async function request(pathname, { method = 'GET', body, signal, key = ctx.secret && ctx.secret.key, ms = timeoutMs, to = null, url = null } = {}) {
    const timeout = AbortSignal.timeout(ms);
    const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const token = to ? Providers.tokenOf(to, key) : key;
    const headers = { ...(to ? {} : HEADERS), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    let response;
    try {
      response = await fetch(url || `${to ? Providers.apiOf(to, key) : API}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: sig });
    } catch (e) {
      if (signal && signal.aborted) throw falha('cancelado', null, 'cancelado');
      return { ok: false, status: 0, headers: null, json: null, timeout: true, error: e };
    }
    let json = null;
    try { json = await response.json(); } catch { json = null; }
    // Erro no meio de uma resposta 200 (o OpenRouter manda { error } quando o provedor falha depois de aceitar).
    const ok = response.ok && !(json && json.error);
    return { ok, status: ok ? response.status : (response.ok ? Number(json.error.code) || 502 : response.status), headers: response.headers, json };
  }

  /*
   * Uma resposta em streaming. -> { ok, status, headers, json, timeout, finish, cut }
   *  onContent(texto): cada pedaço de texto da resposta (ainda com <think>, se o modelo mandar);
   *  onHidden(tipo, texto): raciocínio e ferramentas (o buffer invisível).
   * Erro antes de começar volta como JSON comum (status do HTTP). Erro no meio vem como evento { error } com HTTP 200;
   * conexão que cai, ou que passa idleMs sem mandar nada, vira cut: true (o que chegou até ali vale).
   * Resposta que não é SSE (provedor que ignorou o stream) é lida inteira e entregue de uma vez.
   */
  /** A chave do pedido, lida UMA vez no começo: desconectar no meio (keys[id] some, groq.key null) não vira TypeError. */
  const credOf = (to) => { const k = to ? keys[to.id] && keys[to.id].key : ctx.secret && ctx.secret.key; return typeof k === 'string' && k ? k : null; };

  /*
   * Anthropic (chave paga): vai pelo SDK oficial, com o mesmo fetch do resto do Nexo e sem as novas tentativas do SDK
   * (quem troca de modelo ou de provedor é a fila do Nexo). Devolve o mesmo formato do streamChat: os pedaços de texto
   * vão para onContent, o raciocínio (resumido) para onHidden, e os tokens no formato da OpenAI para o custo.
   */
  const anthropicClient = (key) => anthropic({ apiKey: key, fetch, maxRetries: 0, timeout: attemptMs });
  /** Um erro do SDK no formato que o Providers.classify lê (status, cabeçalhos e o corpo { error }). */
  const sdkFailure = (e) => {
    const status = Number(e && e.status) || 0;
    const json = e && e.error && typeof e.error === 'object' ? e.error : null;
    return { ok: false, status, headers: (e && e.headers) || null, json, timeout: !status };
  };
  async function streamAnthropic(body, { signal, onContent, onHidden, to, espera = null, cred = credOf(to) }) {
    if (!cred) return { ok: false, status: 401, headers: null, json: null, timeout: false };
    const local = new AbortController();
    const vigia = criarVigia({ limite: espera || limites({ timeoutMs, idleMs }), totalMs: attemptMs, parar: () => local.abort() });
    const sig = signal ? AbortSignal.any([signal, local.signal]) : local.signal;
    const userCut = () => Boolean(signal && signal.aborted);
    let wrote = false;
    let finish = null;
    // A Anthropic conta à parte o que leu e o que gravou no cache; aqui a entrada vira o total, como nos outros.
    const usage = { input: undefined, output: undefined, lidos: 0, escritos: 0 };
    const lerEntrada = (u) => {
      if (!Number.isFinite(u.input_tokens)) return;
      if (Number.isFinite(u.cache_read_input_tokens)) usage.lidos = u.cache_read_input_tokens;
      if (Number.isFinite(u.cache_creation_input_tokens)) usage.escritos = u.cache_creation_input_tokens;
      usage.input = u.input_tokens + usage.lidos + usage.escritos;
    };
    try {
      try {
        const stream = anthropicClient(cred).messages.stream(Providers.anthropicBody(body.model, body.messages, body.max_tokens), { signal: sig });
        for await (const ev of stream) {
          vigia.sinal(ev.type === 'content_block_delta' ? (ev.delta && ev.delta.type === 'thinking_delta' ? 'pensando' : 'texto') : 'rede');
          if (ev.type === 'message_start' && ev.message && ev.message.usage) lerEntrada(ev.message.usage);
          else if (ev.type === 'content_block_delta' && ev.delta) {
            if (ev.delta.type === 'text_delta' && ev.delta.text) { wrote = true; onContent(ev.delta.text); }
            else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) onHidden('raciocinio', ev.delta.thinking);
          } else if (ev.type === 'message_delta') {
            if (ev.delta && ev.delta.stop_reason) finish = Providers.anthropicFinish(ev.delta.stop_reason);
            if (ev.usage) {
              if (Number.isFinite(ev.usage.output_tokens)) usage.output = ev.usage.output_tokens;
              lerEntrada(ev.usage);
            }
          }
        }
      } catch (e) {
        if (userCut()) throw falha('cancelado', null, 'cancelado');
        if (Number(e && e.status)) return { ...sdkFailure(e), finish: 'error', midStream: wrote };
        // Sem status: a conexão caiu, passou do tempo ou veio um erro no meio do fluxo (sobrecarga): outro modelo tenta.
        log('ia', `${body.model}: fluxo cortado (${vigia.motivo || (e && e.message) || 'rede'})`, 'aviso');
        return { ok: false, status: 0, headers: null, json: null, timeout: true, cut: wrote, midStream: wrote, parado: vigia.motivo };
      }
      if (userCut()) throw falha('cancelado', null, 'cancelado');
      if (!finish) return { ok: false, status: 0, headers: null, json: null, timeout: true, cut: true, midStream: true };
      return { ok: true, status: 200, headers: null, json: null, finish, usage: { prompt_tokens: usage.input, completion_tokens: usage.output, prompt_tokens_details: { cached_tokens: usage.lidos, cache_write_tokens: usage.escritos } } };
    } finally {
      vigia.fim();
    }
  }
  async function streamChat(pedido, { signal, onContent, onHidden, to = null, espera = null, enviar = null }) {
    const body = Capacidades.sanear(pedido); // sem o que este modelo recusa com 400
    const cred = credOf(to);
    if (!cred) return { ok: false, status: 401, headers: null, json: null, timeout: false };
    if (to && to.sdk === 'anthropic') return streamAnthropic(body, { signal, onContent, onHidden, to, cred, espera });
    const local = new AbortController();
    const vigia = criarVigia({ limite: espera || limites({ timeoutMs, idleMs }), totalMs: attemptMs, parar: () => local.abort() });
    const sig = signal ? AbortSignal.any([signal, local.signal]) : local.signal;
    const userCut = () => Boolean(signal && signal.aborted);
    const token = to ? Providers.tokenOf(to, cred) : cred;
    const headers = { ...(to ? {} : HEADERS), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' };
    try {
      let response;
      try {
        response = enviar ? await enviar(body, sig) : await fetch(`${to ? Providers.apiOf(to, cred) : API}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: sig });
      } catch (e) {
        if (userCut()) throw falha('cancelado', null, 'cancelado');
        return { ok: false, status: 0, headers: null, json: null, timeout: true, parado: vigia.motivo, error: e };
      }
      const type = String((response.headers && typeof response.headers.get === 'function' && response.headers.get('content-type')) || '');
      if (!response.ok || !/event-stream/i.test(type) || !response.body) {
        let json = null;
        try { json = await response.json(); } catch { json = null; }
        if (userCut()) throw falha('cancelado', null, 'cancelado');
        if (!json && vigia.motivo) return { ok: false, status: 0, headers: response.headers, json: null, timeout: true, parado: vigia.motivo };
        // Falha dentro de um HTTP 200 (A3-p2): { error } no corpo, ou a escolha com finish_reason "error" e um pedaço do
        // texto. O pedaço não aparece: o próximo modelo responde do começo.
        const escolha = (json && Array.isArray(json.choices) && json.choices[0]) || {};
        if (response.ok && json && !json.error && (escolha.error || escolha.finish_reason === 'error')) json = { error: escolha.error || {} };
        const ok = response.ok && !(json && json.error);
        if (ok) {
          const msg = escolha.message || {};
          const why = msg.reasoning || msg.reasoning_content;
          if (why) onHidden('raciocinio', String(why));
          if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) onHidden('ferramenta', JSON.stringify(msg.tool_calls).slice(0, 4000));
          onContent(String(msg.content || ''));
        }
        return { ok, status: ok ? response.status : (response.ok ? Number(json.error.code) || 502 : response.status), headers: response.headers, json, finish: ok ? 'stop' : null, usage: ok && json && json.usage ? json.usage : null };
      }
      let error = null;
      let finish = null;
      let usage = null;
      const parser = Stream.createSSEParser((ev) => {
        if (ev.done || !ev.json) return;
        const j = ev.json;
        if (j.error) { error = j.error; return; }
        if (j.usage && typeof j.usage === 'object') usage = j.usage; // o último pedaço (com include_usage) traz os tokens
        const ch = Array.isArray(j.choices) && j.choices[0] ? j.choices[0] : null;
        if (!ch) return;
        if (ch.error) { error = ch.error; return; }
        const d = ch.delta || ch.message || {};
        const why = d.reasoning || d.reasoning_content; // OpenRouter manda reasoning; Groq/DeepSeek, reasoning_content
        if (why) { vigia.sinal('pensando'); onHidden('raciocinio', String(why)); }
        if (d.content || d.tool_calls) vigia.sinal('texto');
        if (Array.isArray(d.tool_calls) && d.tool_calls.length) onHidden('ferramenta', JSON.stringify(d.tool_calls).slice(0, 4000));
        if (typeof d.content === 'string' && d.content) onContent(d.content);
        if (ch.finish_reason) finish = ch.finish_reason;
      });
      const decoder = new TextDecoder();
      let cut = false;
      try {
        vigia.sinal('rede');
        for await (const chunk of response.body) {
          vigia.sinal('rede');
          parser.feed(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
          if (parser.done || error) break;
        }
        parser.feed(decoder.decode());
        parser.end();
      } catch (e) {
        if (userCut()) throw falha('cancelado', null, 'cancelado');
        cut = true;
        log('ia', `${body.model}: fluxo cortado (${vigia.motivo || (e && e.message) || 'rede'})`, 'aviso');
      }
      if (userCut()) throw falha('cancelado', null, 'cancelado');
      if (error) {
        return { ok: false, status: Number(error.code) || 502, headers: response.headers, json: { error }, finish: 'error', midStream: true };
      }
      if (finish === 'error') return { ok: false, status: 502, headers: response.headers, json: null, finish, midStream: true };
      // Sem [DONE] e sem motivo de fim: a conexão caiu no meio.
      if (cut || (!parser.done && !finish)) return { ok: false, status: 0, headers: response.headers, json: null, timeout: true, cut: true, midStream: true, parado: vigia.motivo };
      return { ok: true, status: response.status, headers: response.headers, json: null, finish: finish || 'stop', usage };
    } finally {
      vigia.fim();
    }
  }
  /** Para o cofre de contas do Sync 2.0: as chaves conectadas (nunca o endereço local do llama.cpp). */
  async function exportKeys() {
    await load();
    const out = {};
    if (ctx.secret && ctx.secret.key) out.openrouter = { key: ctx.secret.key, connectedAt: ctx.secret.connectedAt || null };
    for (const p of ALL) if (!p.local && keys[p.id] && keys[p.id].key) out[p.id] = { key: keys[p.id].key, connectedAt: keys[p.id].connectedAt || null };
    return out;
  }
  Object.assign(ctx, {
    anthropicClient, anyProvider, byok, exportKeys, invalidOf, keys, load, persistentOf, provPub, redact, request, serve,
    saveProvider, savePublic, saveSecret, sdkFailure, streamChat, vault
  });
};
