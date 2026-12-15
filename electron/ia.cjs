/*
 * IA na nuvem (fatia 1): a conexão com o OpenRouter, com a conta da própria pessoa.
 *
 *  - Conectar: OAuth PKCE no navegador (o OpenRouter cria uma chave só para o Nexo e devolve para um servidor de
 *    loopback em localhost, porta aleatória, que vive só durante o login) ou colar uma chave (sk-or-…), grátis ou paga.
 *  - A chave fica cifrada no cofre do sistema (safeStorage) em ia.bin. Sem cofre, ela vale só até fechar o app: nunca
 *    vai para o disco em texto puro. A chave nunca sai do processo principal (a tela só vê "conectado").
 *  - Modelos: a lista pública do OpenRouter, guardada por 1 h; o Nexo recomenda o melhor grátis (src/ia/models.js) e,
 *    a cada uso, confere se ele continua grátis. Se deixou de ser, troca e avisa.
 *  - Cota: falha do provedor por trás do modelo (429 do pool compartilhado, 5xx, demora) pula para o PRÓXIMO modelo
 *    sem repetir o mesmo (repetir queima a cota do dia). O limite do dia da conta para tudo até a meia-noite UTC.
 *  - Modelos pagos: desligados por padrão. Ligados, só entram quando os grátis não respondem, e só enquanto o gasto do
 *    mês na conta estiver abaixo do teto que a pessoa escolheu. Aviso: essa parte ainda vai mudar em versões futuras.
 *  - Privacidade: antes de sair do PC, todo texto passa pelo mesmo redator do registro de erros (pasta pessoal, nome
 *    de usuário, e-mails, tokens e chaves) e ainda esconde IPs e endereços MAC.
 *  - Ao vivo (fatia 3): a resposta vem em streaming (SSE) e chega à tela palavra por palavra (onDelta). Raciocínio
 *    (delta.reasoning, <think>…</think>) e chamadas de ferramenta ficam num buffer invisível: nunca aparecem nem vão
 *    para o histórico. Se o modelo cai NO MEIO da resposta (erro dentro do fluxo, conexão cortada, 30 s sem nada), o
 *    próximo modelo recebe o que já foi escrito e continua da mesma frase (src/ia/stream.js tira o que ele repetir).
 *    A tela não perde nada do que já mostrou.
 *  - Groq (fatia 5, o primeiro provedor grátis além do OpenRouter): chave colada (gsk_…), cifrada em ia-groq.bin. É o
 *    próximo da fila: entra quando os grátis do OpenRouter não respondem (ou sozinho, sem OpenRouter), também no meio
 *    de uma resposta, continuando da mesma frase. O limite grátis do Groq é por modelo: um modelo no limite fica de lado
 *    até o retry-after e o próximo modelo do Groq tenta (src/ia/providers.js).
 *  - 0.11.15: NVIDIA NIM, Google AI Studio (Gemini) e Mistral entram na mesma fila, nessa ordem depois do Groq (a ordem
 *    do plano: os que não treinam com o que é enviado primeiro). Cada um tem a própria chave cifrada (ia-<id>.bin), os
 *    próprios modelos e o próprio jeito de limitar (por modelo ou pela conta inteira).
 */
const Models = require('../src/ia/models.js');
const Stream = require('../src/ia/stream.js');
const Providers = require('../src/ia/providers.js');
const { loopbackAuthorize } = require('./account.cjs');
const { makeRedactor } = require('./error-log.cjs');

const API = 'https://openrouter.ai/api/v1';
const AUTH_URL = 'https://openrouter.ai/auth';
const KEY_RE = /^sk-or-[A-Za-z0-9_-]{20,200}$/;
const MODELS_TTL = 3600000; // a lista de modelos vale 1 h
const KEY_INFO_TTL = 300000; // o resumo da chave (cota do dia, gasto) vale 5 min
const MAX_PAGES = 6;
const TRY_MODELS = 3; // modelos grátis tentados por pergunta antes de desistir
const THOUGHT_MAX = 8000; // o raciocínio guardado por resposta (o "Pensou por N s" da Conversa)
const PAID_NOTICE = 'Chaves e modelos pagos ainda estão em construção: essa parte deve mudar nas próximas versões. O que você configurar aqui continua funcionando.';
const HEADERS = { 'HTTP-Referer': 'https://nexodevicecare.vercel.app', 'X-Title': 'Nexo Device Care' };
const QUEUE = Providers.QUEUE; // a fila depois do OpenRouter: Groq → NVIDIA → Cloudflare → Gemini → Mistral → llama.cpp
const PAID = Providers.PAID; // chaves pagas de outros provedores, com teto local (só depois de todos os grátis)
const ALL = [...QUEUE, ...PAID];

function iaError(message, kind = 'erro') { return Object.assign(new Error(message), { kind }); }

/** O cliente oficial da Anthropic (o pacote só é carregado quando alguém usa uma chave dela). */
function anthropicSdk(options) {
  const sdk = require('@anthropic-ai/sdk');
  const Anthropic = sdk.default || sdk;
  return new Anthropic(options);
}

function createIa({ fs, path, dir, fetch, safeStorage, openExternal, createServer, randomBytes, anthropic = anthropicSdk, home = '', user = '', now = Date.now, timeoutMs = 60000, idleMs = 30000, attemptMs = 120000, log = () => {} }) {
  const SECRET = () => path.join(dir, 'ia.bin');
  const PUBLIC = () => path.join(dir, 'ia.json');
  const PROV_SECRET = (id) => path.join(dir, `ia-${id}.bin`);
  const baseRedact = makeRedactor({ home, user });
  const redact = (text) => baseRedact(text)
    .replace(/\bsk-or-[A-Za-z0-9_-]{8,}/g, '<chave oculta>')
    .replace(/\bgsk_[A-Za-z0-9]{8,}/g, '<chave oculta>')
    .replace(/\bnvapi-[A-Za-z0-9_-]{8,}/g, '<chave oculta>')
    .replace(/\bsk-(?!or-)[A-Za-z0-9_-]{16,}/g, '<chave oculta>')
    .replace(/\bAIza[A-Za-z0-9_-]{20,}/g, '<chave oculta>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
    .replace(/\b[0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}\b/gi, '<mac>');

  let secret = null; // { key, source, connectedAt }
  let persistent = false;
  let pub = { paid: { on: false, capUsd: 0 }, models: null, recommended: null, changed: null, exhaustedUntil: 0, count: { day: null, n: 0 }, groq: null };
  // Os provedores da fila: a chave de cada um ({ key, connectedAt }) nunca sai do processo principal.
  const keys = {};
  const persistentOf = {};
  const invalidOf = {};
  /** O que é público de um provedor (lista de modelos, modelos no limite, pausa da conta, uso do dia), em pub[id]. */
  const normalized = new WeakSet();
  const provPub = (id) => {
    if (pub[id] && normalized.has(pub[id])) return pub[id]; // o mesmo objeto: quem guardou a referência vê as mudanças
    const g = pub[id] && typeof pub[id] === 'object' ? pub[id] : {};
    pub[id] = {
      models: g.models && Array.isArray(g.models.list) ? g.models : null,
      limited: g.limited && typeof g.limited === 'object' ? g.limited : {},
      pausedUntil: Number(g.pausedUntil) || 0,
      count: g.count && g.count.day ? g.count : { day: null, n: 0 }
    };
    normalized.add(pub[id]);
    return pub[id];
  };
  const anyProvider = () => QUEUE.some((p) => keys[p.id]) || (PAID.some((p) => keys[p.id]) && byok().capUsd > 0);
  const monthOf = (t) => new Date(t).toISOString().slice(0, 7);
  /** O teto local das chaves pagas: { capUsd, month, spentUsd, model: { id -> modelo } } (o gasto zera a cada mês, UTC). */
  const byok = () => {
    const b = pub.byok && typeof pub.byok === 'object' ? pub.byok : {};
    const month = monthOf(now());
    pub.byok = {
      capUsd: Number.isFinite(Number(b.capUsd)) ? Math.max(0, Math.min(1000, Number(b.capUsd))) : 0,
      month,
      spentUsd: b.month === month && Number.isFinite(Number(b.spentUsd)) ? Math.max(0, Number(b.spentUsd)) : 0,
      model: b.model && typeof b.model === 'object' ? b.model : {}
    };
    return pub.byok;
  };
  let keyInfo = null; // { at, ... }
  let loaded = false;
  let connecting = false;

  const vault = () => Boolean(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());

  async function load() {
    if (loaded) return;
    loaded = true;
    try { pub = { ...pub, ...JSON.parse(await fs.readFile(PUBLIC(), 'utf8')) }; } catch { /* primeira vez */ }
    pub.paid = { on: pub.paid?.on === true, capUsd: Number.isFinite(Number(pub.paid?.capUsd)) ? Math.max(0, Math.min(1000, Number(pub.paid.capUsd))) : 0 };
    for (const p of ALL) provPub(p.id);
    if (!vault()) return;
    for (const p of ALL) {
      try {
        // eslint-disable-next-line no-await-in-loop -- poucos arquivos pequenos
        const g = JSON.parse(safeStorage.decryptString(await fs.readFile(PROV_SECRET(p.id))));
        if (g && p.keyRe.test(String(g.key || ''))) { keys[p.id] = g; persistentOf[p.id] = true; }
      } catch { /* sem esse provedor */ }
    }
    try {
      const raw = await fs.readFile(SECRET());
      const parsed = JSON.parse(safeStorage.decryptString(raw));
      if (parsed && KEY_RE.test(String(parsed.key || ''))) { secret = parsed; persistent = true; }
    } catch { /* nada conectado */ }
  }
  async function savePublic() {
    try { await fs.writeFile(PUBLIC(), JSON.stringify(pub)); } catch (e) { log('ia', e); }
  }
  async function saveSecret() {
    if (!secret) { persistent = false; await fs.rm(SECRET(), { force: true }).catch(() => {}); return; }
    if (!vault()) { persistent = false; return; } // sem cofre: só na memória
    await fs.writeFile(SECRET(), safeStorage.encryptString(JSON.stringify(secret)));
    persistent = true;
  }

  async function saveProvider(id) {
    if (!keys[id]) { persistentOf[id] = false; await fs.rm(PROV_SECRET(id), { force: true }).catch(() => {}); return; }
    if (!vault()) { persistentOf[id] = false; return; }
    await fs.writeFile(PROV_SECRET(id), safeStorage.encryptString(JSON.stringify(keys[id])));
    persistentOf[id] = true;
  }

  /** to: o provedor da fila ou nada (OpenRouter). Os outros não recebem os cabeçalhos de atribuição do OpenRouter. */
  async function request(pathname, { method = 'GET', body, signal, key = secret && secret.key, ms = timeoutMs, to = null, url = null } = {}) {
    const timeout = AbortSignal.timeout(ms);
    const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const token = to ? Providers.tokenOf(to, key) : key;
    const headers = { ...(to ? {} : HEADERS), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    let response;
    try {
      response = await fetch(url || `${to ? Providers.apiOf(to, key) : API}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: sig });
    } catch (e) {
      if (signal && signal.aborted) throw iaError('Cancelado.', 'cancelado');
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
  const credOf = (to) => { const k = to ? keys[to.id] && keys[to.id].key : secret && secret.key; return typeof k === 'string' && k ? k : null; };
  async function streamChat(body, { signal, onContent, onHidden, to = null }) {
    const cred = credOf(to);
    if (!cred) return { ok: false, status: 401, headers: null, json: null, timeout: false };
    if (to && to.sdk === 'anthropic') return streamAnthropic(body, { signal, onContent, onHidden, to, cred });
    const local = new AbortController();
    let why = null;
    let timer = null;
    const arm = (ms, reason) => { clearTimeout(timer); timer = setTimeout(() => { why = reason; local.abort(); }, ms); };
    const total = setTimeout(() => { why = 'demorou'; local.abort(); }, attemptMs);
    const sig = signal ? AbortSignal.any([signal, local.signal]) : local.signal;
    const userCut = () => Boolean(signal && signal.aborted);
    const token = to ? Providers.tokenOf(to, cred) : cred;
    const headers = { ...(to ? {} : HEADERS), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' };
    try {
      arm(timeoutMs, 'sem-resposta');
      let response;
      try {
        response = await fetch(`${to ? Providers.apiOf(to, cred) : API}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: sig });
      } catch (e) {
        if (userCut()) throw iaError('Cancelado.', 'cancelado');
        return { ok: false, status: 0, headers: null, json: null, timeout: true, error: e };
      }
      const type = String((response.headers && typeof response.headers.get === 'function' && response.headers.get('content-type')) || '');
      if (!response.ok || !/event-stream/i.test(type) || !response.body) {
        let json = null;
        try { json = await response.json(); } catch { json = null; }
        if (userCut()) throw iaError('Cancelado.', 'cancelado');
        const ok = response.ok && !(json && json.error);
        if (ok) {
          const msg = json && json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message : {};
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
        const d = ch.delta || ch.message || {};
        const why = d.reasoning || d.reasoning_content; // OpenRouter manda reasoning; Groq/DeepSeek, reasoning_content
        if (why) onHidden('raciocinio', String(why));
        if (Array.isArray(d.tool_calls) && d.tool_calls.length) onHidden('ferramenta', JSON.stringify(d.tool_calls).slice(0, 4000));
        if (typeof d.content === 'string' && d.content) onContent(d.content);
        if (ch.finish_reason) finish = ch.finish_reason;
      });
      const decoder = new TextDecoder();
      let cut = false;
      try {
        arm(idleMs, 'parado');
        for await (const chunk of response.body) {
          arm(idleMs, 'parado');
          parser.feed(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
          if (parser.done || error) break;
        }
        parser.feed(decoder.decode());
        parser.end();
      } catch (e) {
        if (userCut()) throw iaError('Cancelado.', 'cancelado');
        cut = true;
        log('ia', `${body.model}: fluxo cortado (${why || (e && e.message) || 'rede'})`, 'aviso');
      }
      if (userCut()) throw iaError('Cancelado.', 'cancelado');
      if (error) {
        return { ok: false, status: Number(error.code) || 502, headers: response.headers, json: { error }, finish: 'error', midStream: true };
      }
      if (finish === 'error') return { ok: false, status: 502, headers: response.headers, json: null, finish, midStream: true };
      // Sem [DONE] e sem motivo de fim: a conexão caiu no meio.
      if (cut || (!parser.done && !finish)) return { ok: false, status: 0, headers: response.headers, json: null, timeout: true, cut: true, midStream: true };
      return { ok: true, status: response.status, headers: response.headers, json: null, finish: finish || 'stop', usage };
    } finally {
      clearTimeout(timer);
      clearTimeout(total);
    }
  }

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
  async function streamAnthropic(body, { signal, onContent, onHidden, to, cred = credOf(to) }) {
    if (!cred) return { ok: false, status: 401, headers: null, json: null, timeout: false };
    const local = new AbortController();
    let why = null;
    let timer = null;
    const arm = (ms, reason) => { clearTimeout(timer); timer = setTimeout(() => { why = reason; local.abort(); }, ms); };
    const total = setTimeout(() => { why = 'demorou'; local.abort(); }, attemptMs);
    const sig = signal ? AbortSignal.any([signal, local.signal]) : local.signal;
    const userCut = () => Boolean(signal && signal.aborted);
    let wrote = false;
    let finish = null;
    const usage = { input: undefined, output: undefined };
    try {
      arm(timeoutMs, 'sem-resposta');
      try {
        const stream = anthropicClient(cred).messages.stream(Providers.anthropicBody(body.model, body.messages, body.max_tokens), { signal: sig });
        for await (const ev of stream) {
          arm(idleMs, 'parado');
          if (ev.type === 'message_start' && ev.message && ev.message.usage) usage.input = ev.message.usage.input_tokens;
          else if (ev.type === 'content_block_delta' && ev.delta) {
            if (ev.delta.type === 'text_delta' && ev.delta.text) { wrote = true; onContent(ev.delta.text); }
            else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) onHidden('raciocinio', ev.delta.thinking);
          } else if (ev.type === 'message_delta') {
            if (ev.delta && ev.delta.stop_reason) finish = Providers.anthropicFinish(ev.delta.stop_reason);
            if (ev.usage) {
              if (Number.isFinite(ev.usage.output_tokens)) usage.output = ev.usage.output_tokens;
              if (Number.isFinite(ev.usage.input_tokens)) usage.input = ev.usage.input_tokens;
            }
          }
        }
      } catch (e) {
        if (userCut()) throw iaError('Cancelado.', 'cancelado');
        if (Number(e && e.status)) return { ...sdkFailure(e), finish: 'error', midStream: wrote };
        // Sem status: a conexão caiu, passou do tempo ou veio um erro no meio do fluxo (sobrecarga): outro modelo tenta.
        log('ia', `${body.model}: fluxo cortado (${why || (e && e.message) || 'rede'})`, 'aviso');
        return { ok: false, status: 0, headers: null, json: null, timeout: true, cut: wrote, midStream: wrote };
      }
      if (userCut()) throw iaError('Cancelado.', 'cancelado');
      if (!finish) return { ok: false, status: 0, headers: null, json: null, timeout: true, cut: true, midStream: true };
      return { ok: true, status: 200, headers: null, json: null, finish, usage: { prompt_tokens: usage.input, completion_tokens: usage.output } };
    } finally {
      clearTimeout(timer);
      clearTimeout(total);
    }
  }

  // ---------- conexão ----------

  async function adopt(key, source) {
    const r = await request('/key', { key, ms: 20000 });
    if (!r.ok) {
      const f = Models.classifyFailure({ status: r.status, headers: r.headers, body: r.json, timeout: r.timeout });
      if (f.kind === 'chave') throw iaError('O OpenRouter não aceitou essa chave. Confira se ela foi copiada inteira ou crie outra.', 'chave');
      throw iaError('Não consegui falar com o OpenRouter agora. Tente de novo em instantes.', f.kind);
    }
    secret = { key, source, connectedAt: now() };
    keyInfo = { at: now(), ...readKeyInfo(r.json) };
    pub.exhaustedUntil = 0;
    await saveSecret();
    await savePublic();
  }

  async function connectOAuth() {
    await load();
    if (connecting) throw iaError('Já tem uma conexão em andamento. Termine no navegador ou espere 5 minutos.');
    connecting = true;
    try {
      const { code, verifier } = await loopbackAuthorize({
        host: '127.0.0.1', redirectHost: 'localhost', appName: 'Nexo', createServer, openExternal, ...(randomBytes ? { randomBytes } : {}),
        buildUrl: ({ redirectUri, challenge, state }) => `${AUTH_URL}?${new URLSearchParams({ callback_url: `${redirectUri}/callback`, code_challenge: challenge, code_challenge_method: 'S256', state, key_label: 'Nexo Device Care' })}`
      });
      const r = await request('/auth/keys', { method: 'POST', key: null, body: { code, code_verifier: verifier, code_challenge_method: 'S256' }, ms: 30000 });
      const key = r.ok && r.json && typeof r.json.key === 'string' ? r.json.key : null;
      if (!key || !KEY_RE.test(key)) throw iaError('O OpenRouter não devolveu a chave. Tente conectar de novo.');
      await adopt(key, 'oauth');
      return state();
    } finally { connecting = false; }
  }

  async function setKey(value) {
    await load();
    const key = String(value || '').trim();
    if (!KEY_RE.test(key)) throw iaError('Isso não parece uma chave do OpenRouter (ela começa com "sk-or-").', 'chave');
    await adopt(key, 'manual');
    return state();
  }

  async function disconnect() {
    await load();
    secret = null;
    keyInfo = null;
    await saveSecret();
    return state();
  }

  async function setPaid(patch = {}) {
    await load();
    const cap = Number(patch.capUsd);
    pub.paid = { on: patch.on === undefined ? pub.paid.on : patch.on === true, capUsd: Number.isFinite(cap) ? Math.max(0, Math.min(1000, Math.round(cap * 100) / 100)) : pub.paid.capUsd };
    await savePublic();
    return state();
  }

  // ---------- provedores da fila (Groq, NVIDIA, Gemini, Mistral) ----------

  const providerOf = (id) => {
    const p = Providers.byId(id);
    if (!p) throw iaError('Provedor desconhecido.');
    return p;
  };

  /** A lista de modelos do provedor (1 h). Cada provedor manda campos diferentes: guarda só o que o ranking usa. */
  async function refreshProviderModels(p, force = false, key = keys[p.id] && keys[p.id].key) {
    const g = provPub(p.id);
    if (!key) return g.models;
    if (!force && g.models && now() - g.models.at < MODELS_TTL) return g.models;
    if (p.sdk === 'anthropic') {
      // A lista fixa de modelos pagos já está no Nexo: aqui só confere se a chave é aceita (primeira página da lista).
      try {
        await anthropicClient(key).models.list({ limit: 1 }, { timeout: 20000 });
      } catch (e) {
        const r = sdkFailure(e);
        const f = Providers.classify(p, { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout }, now());
        if (f.kind === 'chave') invalidOf[p.id] = true;
        return { ...(g.models || {}), failure: f.kind };
      }
      invalidOf[p.id] = false;
      g.models = { at: now(), list: [] };
      return g.models;
    }
    const r = await request('/models', { key, ms: p.local ? 5000 : 20000, to: p, url: Providers.modelsUrl(p, key) });
    if (!r.ok) {
      const f = Providers.classify(p, { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout }, now());
      if (f.kind === 'chave') invalidOf[p.id] = true;
      return { ...(g.models || {}), failure: f.kind };
    }
    const list = r.json ? Providers.modelsFrom(r.json).filter((m) => m && typeof m.id === 'string').slice(0, 600).map((m) => ({
      id: m.id,
      active: m.active !== false,
      context_window: Number(m.context_window) || 0,
      ...(Number(m.max_context_length) ? { max_context_length: Number(m.max_context_length) } : {}),
      ...(m.capabilities && typeof m.capabilities === 'object' ? { capabilities: { completion_chat: m.capabilities.completion_chat !== false, function_calling: m.capabilities.function_calling === true } } : {}),
      ...(m.deprecation ? { deprecation: String(m.deprecation) } : {}),
      ...(m.task && typeof m.task === 'object' && m.task.name ? { task: { name: String(m.task.name) } } : {})
    })) : [];
    invalidOf[p.id] = false;
    g.models = { at: now(), list };
    return g.models;
  }
  const rankedOf = (p) => Providers.rank(p, provPub(p.id).models ? provPub(p.id).models.list : []);
  const freeOf = (p) => {
    const g = provPub(p.id);
    if (g.pausedUntil > now()) return [];
    return rankedOf(p).filter((m) => !(Number(g.limited[m.id]) > now()));
  };

  async function setProviderKey(id, value) {
    await load();
    const p = providerOf(id);
    let key = String(value || '').trim();
    if (p.local) { while (key.endsWith('/')) key = key.slice(0, -1); if (key.endsWith('/v1')) key = key.slice(0, -3); }
    if (!p.keyRe.test(key)) throw iaError(p.local ? 'Use o endereço do llama-server neste PC, como http://127.0.0.1:8080.' : `Isso não parece uma chave do ${p.name} (${p.keyHint}).`, 'chave');
    const models = await refreshProviderModels(p, true, key);
    if (models && models.failure) {
      if (models.failure === 'chave') throw iaError(`O ${p.name} não aceitou essa chave. Confira se ela foi copiada inteira ou crie outra.`, 'chave');
      throw iaError(p.local ? 'Não achei o llama-server nesse endereço. Confira se ele está rodando.' : `Não consegui falar com o ${p.name} agora. Tente de novo em instantes.`, models.failure);
    }
    keys[p.id] = { key, connectedAt: now() };
    invalidOf[p.id] = false;
    provPub(p.id).limited = {};
    provPub(p.id).pausedUntil = 0;
    await saveProvider(p.id);
    await savePublic();
    return state();
  }

  async function disconnectProvider(id) {
    await load();
    const p = providerOf(id);
    delete keys[p.id];
    invalidOf[p.id] = false;
    await saveProvider(p.id);
    return state();
  }

  // ---------- chave e modelos ----------

  function readKeyInfo(json) {
    const d = (json && json.data) || {};
    const daily = d.free_model_daily_requests && typeof d.free_model_daily_requests === 'object' ? d.free_model_daily_requests : null;
    const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)); // null = sem limite
    return {
      freeTier: d.is_free_tier === true,
      daily: daily ? { used: num(daily.used), limit: num(daily.limit), remaining: num(daily.remaining) } : null,
      usageMonthly: num(d.usage_monthly),
      limitRemaining: num(d.limit_remaining)
    };
  }
  async function refreshKeyInfo(force = false) {
    if (!secret) return null;
    if (!force && keyInfo && now() - keyInfo.at < KEY_INFO_TTL) return keyInfo;
    const r = await request('/key', { ms: 20000 });
    if (r.ok) keyInfo = { at: now(), ...readKeyInfo(r.json) };
    else if (Models.classifyFailure({ status: r.status, body: r.json, timeout: r.timeout }).kind === 'chave') keyInfo = { at: now(), invalid: true };
    return keyInfo;
  }

  const slim = (m) => ({
    id: m.id, name: m.name, created: m.created, context_length: m.context_length, expiration_date: m.expiration_date || null,
    pricing: m.pricing ? { prompt: m.pricing.prompt, completion: m.pricing.completion, request: m.pricing.request } : null,
    architecture: m.architecture ? { input_modalities: m.architecture.input_modalities, output_modalities: m.architecture.output_modalities } : null,
    supported_parameters: Array.isArray(m.supported_parameters) ? m.supported_parameters.filter((p) => ['tools', 'structured_outputs', 'response_format', 'reasoning', 'include_reasoning'].includes(p)) : []
  });

  async function refreshModels(force = false) {
    await load();
    if (!force && pub.models && now() - pub.models.at < MODELS_TTL) return pub.models;
    const all = [];
    let next = '/models';
    for (let page = 0; next && page < MAX_PAGES; page += 1) {
      // eslint-disable-next-line no-await-in-loop -- páginas em sequência (o "próximo" vem na resposta)
      const r = await request(next, { key: null, ms: 30000 });
      if (!r.ok || !r.json || !Array.isArray(r.json.data)) break;
      for (const m of r.json.data) if (m && typeof m.id === 'string' && !m.id.startsWith('~') && !m.alias_target) all.push(slim(m));
      const link = r.json.links && r.json.links.next;
      next = typeof link === 'string' && link.startsWith(`${API}/models`) ? link.slice(API.length) : typeof link === 'string' && link.startsWith('/models') ? link : null;
    }
    if (!all.length) return pub.models; // sem rede: fica a lista antiga
    pub.models = { at: now(), list: all };
    recommend();
    await savePublic();
    return pub.models;
  }

  /** Recalcula o recomendado; se o anterior deixou de ser grátis (ou sumiu), guarda o aviso da troca. */
  function recommend() {
    const ranked = Models.rankFree(pub.models ? pub.models.list : [], now());
    const top = ranked[0] || null;
    const before = pub.recommended;
    if (before && top && before.id !== top.id && !ranked.some((m) => m.id === before.id)) pub.changed = { from: before.name, to: top.name, at: now() };
    pub.recommended = top ? { id: top.id, name: top.name, reasons: top.reasons.slice(0, 4) } : null;
    return ranked;
  }

  // ---------- perguntar ----------

  const utcDay = (t) => new Date(t).toISOString().slice(0, 10);
  function countUse(to) {
    const day = utcDay(now());
    if (to) { const g = provPub(to.id); g.count = g.count.day === day ? { day, n: g.count.n + 1 } : { day, n: 1 }; return; }
    pub.count = pub.count && pub.count.day === day ? { day, n: pub.count.n + 1 } : { day, n: 1 };
  }

  async function paidAllowed() {
    if (!pub.paid.on || !(pub.paid.capUsd > 0)) return false;
    const info = await refreshKeyInfo(true);
    if (!info || info.invalid || info.usageMonthly === null) return false;
    return info.usageMonthly < pub.paid.capUsd && (info.limitRemaining === null || info.limitRemaining > 0);
  }

  /*
   * Uma pergunta, ao vivo. -> { text, model, via, tried, writers, resumed, thought, incomplete? }
   * messages: [{ role, content }] — o conteúdo passa pelo redator antes de sair do PC.
   * onStep({ step: 'perguntando' | 'trocando' | 'pago' | 'pensando' | 'retomando', model, via, n }): avisa cada modelo
   * tentado, quando ele está raciocinando (antes do texto) e quando um modelo caiu no meio e o próximo vai continuar.
   * onDelta(texto): o que entra a mais na resposta visível (só palavras inteiras; nunca encolhe).
   * prefer: id de um provedor conectado (groq, anthropic…) que a conversa escolheu; ele vai antes da fila de sempre.
   * onThought(texto): o raciocínio que chega (do campo reasoning ou das tags <think>), para o "Pensando…" da tela.
   *   Volta inteiro em reasoning (até THOUGHT_MAX) e o tempo pensando em thinkMs. Nunca entra na resposta visível.
   * Se todos caírem depois de já ter texto, a resposta parcial volta com incomplete: true (nada do que a pessoa já leu
   * some). Cancelar: erro 'cancelado' com o texto que já tinha chegado em partial.
   */
  async function ask(messages, { signal, maxTokens = 400, onStep = null, onDelta = null, onThought = null, prefer = null, freeOnly = false } = {}) {
    const step = (data) => { if (typeof onStep === 'function') try { onStep(data); } catch { /* a tela é opcional */ } };
    let reasoning = ''; // o raciocínio que a pessoa pode abrir depois ("Pensou por N s")
    let thinkAt = 0;
    let thinkEnd = 0;
    const addThought = (add) => {
      if (!add) return;
      if (!thinkAt) thinkAt = now();
      const room = THOUGHT_MAX - reasoning.length;
      if (room <= 0) return;
      const piece = add.slice(0, room);
      reasoning += piece;
      if (typeof onThought === 'function') try { onThought(piece); } catch { /* a tela é opcional */ }
    };
    await load();
    if (!secret && !anyProvider()) throw iaError('Conecte o OpenRouter (ou outro provedor grátis) primeiro, em Ajustes, Conexões.', 'desconectado');
    const clean = (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m && m.role) ? m.role : 'user', content: redact(String((m && m.content) || '')).slice(0, 12000) }));
    if (!clean.length) throw iaError('Pergunta vazia.');
    let ranked = [];
    if (secret) { await refreshModels(false).catch((e) => log('ia', e)); ranked = recommend(); }
    const tried = [];
    const writers = []; // modelos que escreveram parte da resposta, na ordem
    const resumed = []; // { from, to, at }: onde um modelo caiu e o outro continuou
    let shown = ''; // a resposta visível até agora (só cresce)
    let lastVia = 'gratis';
    let thought = 0; // caracteres de raciocínio/ferramentas guardados no buffer invisível
    let costUsd = 0; // o que esta resposta custou nas chaves pagas (0 nas grátis)
    let tokensUsed = null; // { in, out } quando o provedor pago informa
    const emit = (add) => {
      if (!add) return;
      if (thinkAt && !thinkEnd) thinkEnd = now();
      shown += add;
      if (typeof onDelta === 'function') try { onDelta(add); } catch { /* a tela é opcional */ }
    };
    const tokens = Math.max(16, Math.min(4000, Math.round(maxTokens)));
    const body = (model, msgs, to) => ({ model, messages: msgs, max_tokens: tokens, stream: true, ...Providers.extraBody(to, model, tokens) });
    const attempt = async (model, via, to) => {
      tried.push(model);
      const resuming = shown.length > 0;
      let kind = tried.length > 1 ? 'trocando' : 'perguntando';
      if (resuming) kind = 'retomando';
      else if (via === 'pago') kind = 'pago';
      step({ step: kind, model, via, n: tried.length });
      const think = Stream.createThinkFilter();
      const gate = Stream.createWordGate();
      const before = shown;
      let pending = resuming ? '' : null; // continuação guardada até dar para achar a repetição
      let wrote = false;
      let thinkingSaid = false;
      const push = (visible, final = false) => {
        let add = visible;
        if (pending !== null) {
          pending += add;
          if (!final && pending.length < Stream.RESUME_HOLD) return;
          add = Stream.joinResume(before, pending);
          pending = null;
        }
        const out = final ? gate.feed(add) + gate.flush() : gate.feed(add);
        if (out) { if (!wrote) { wrote = true; writers.push(model); } emit(out); }
      };
      const onHidden = (type, text) => {
        thought += text.length;
        think.hide(text);
        if (type === 'raciocinio') addThought(text);
        if (!thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
      };
      const onContent = (text) => {
        const h0 = think.hidden.length;
        const visible = think.feed(text);
        if (think.hidden.length > h0) addThought(think.hidden.slice(h0));
        if (think.thinking && !thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
        if (visible) push(visible);
      };
      const r = await streamChat(body(model, resuming ? Stream.resumeMessages(clean, redact(before)) : clean, to), { signal, onContent, onHidden, to });
      if (r.ok) {
        push(think.flush(), true);
        if (shown.trim() && shown !== before) {
          countUse(to);
          if (to && to.paid) {
            const u = r.usage || {};
            const spent = Providers.costUsd(to, model, { inTokens: Number.isFinite(u.prompt_tokens) ? u.prompt_tokens : undefined, outTokens: Number.isFinite(u.completion_tokens) ? u.completion_tokens : undefined, inChars: clean.reduce((n, m) => n + m.content.length, 0) + before.length, outChars: shown.length - before.length });
            const b = byok();
            b.spentUsd = Math.round((b.spentUsd + spent) * 1e6) / 1e6;
            costUsd = Math.round((costUsd + spent) * 1e6) / 1e6;
            if (Number.isFinite(u.prompt_tokens) || Number.isFinite(u.completion_tokens)) {
              const t = tokensUsed || { in: 0, out: 0 };
              tokensUsed = { in: t.in + (Number(u.prompt_tokens) || 0), out: t.out + (Number(u.completion_tokens) || 0) };
            }
          }
          await savePublic();
          return { done: true, model, via, finish: r.finish };
        }
        return { failure: { kind: 'ocupado', retryOther: true, stop: false } }; // resposta vazia: outro modelo
      }
      // Caiu: o pedaço que ainda estava segurado (meia palavra) fica de fora; o que a pessoa já viu continua.
      const input = { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout };
      const f = to ? Providers.classify(to, input, now()) : Models.classifyFailure(input);
      log('ia', `${to ? `${to.name} ` : ''}${model}: ${f.kind} (${r.status})${r.midStream ? ' no meio da resposta' : ''}`, 'aviso');
      return { failure: f };
    };
    const finish = (out) => {
      const thinkMs = thinkAt ? Math.max(0, (thinkEnd || now()) - thinkAt) : 0;
      return {
        text: shown.trim(), model: writers.length ? writers[writers.length - 1] : out.model, via: out.via, tried: [...tried], writers: [...writers], resumed: [...resumed], thought,
        reasoning: reasoning.trim(), thinkMs,
        ...(costUsd > 0 ? { costUsd } : {}), ...(tokensUsed ? { tokens: tokensUsed } : {}),
        ...(out.incomplete ? { incomplete: true } : {}), ...(out.finish === 'length' ? { truncated: true } : {}),
      };
    };
    const run = async (model, via, to = null) => {
      lastVia = via;
      const had = shown.length;
      const lastWriter = writers[writers.length - 1];
      let out;
      try { out = await attempt(model, via, to); } catch (e) {
        if (e && e.kind === 'cancelado') { e.partial = shown.trim(); e.reasoning = reasoning.trim(); e.thinkMs = thinkAt ? (thinkEnd || now()) - thinkAt : 0; }
        throw e;
      }
      if (had && (out.done || shown.length > had)) resumed.push({ from: lastWriter, to: model, at: had });
      return out;
    };

    // 2) O resto da fila, na ordem do plano: Groq → NVIDIA NIM → Gemini → Mistral. Groq e Gemini limitam por modelo
    // (o próximo modelo do mesmo provedor tenta); NVIDIA e Mistral limitam a conta (pausa o provedor inteiro).
    const stops = {}; // id -> o motivo de ele não ter respondido
    const done = new Set(); // provedores já tentados nesta pergunta (o preferido da conversa vai antes e não repete)
    const tryQueue = async (p) => {
      done.add(p.id);
      if (!keys[p.id]) return null;
      if (invalidOf[p.id]) { stops[p.id] = { kind: 'chave' }; return null; }
      await refreshProviderModels(p, false).catch((e) => log('ia', e));
      const g = provPub(p.id);
      const free = freeOf(p);
      if (!free.length) { stops[p.id] = { kind: 'limite' }; return null; }
      for (const m of free.slice(0, p.tries)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez
        const out = await run(m.id, p.id, p);
        if (out.done) { await savePublic(); return out; }
        const f = out.failure;
        if (f.kind === 'limite-modelo') g.limited[m.id] = now() + Math.max(60000, f.waitMs);
        if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs);
        if (f.kind === 'modelo' && g.models) g.models = { ...g.models, at: 0 };
        if (f.kind === 'chave') invalidOf[p.id] = true;
        stops[p.id] = f.stop ? f : { kind: 'limite' };
        if (f.stop || f.kind === 'limite') break;
      }
      return null;
    };
    // 4) Chaves pagas de outros provedores (OpenAI, Google, Anthropic), só com o teto local do mês ainda com folga.
    const tryPaid = async (p) => {
      done.add(p.id);
      const b = byok();
      if (!keys[p.id] || invalidOf[p.id] || !(b.capUsd > 0)) return null;
      const m = Providers.paidModel(p, b.model[p.id]);
      const g = provPub(p.id);
      if (!m || g.pausedUntil > now() || Number(g.limited[m.id]) > now()) return null;
      // O pior caso desta resposta (tudo o que vai + o limite de saída) precisa caber no que sobra do teto.
      const worst = Providers.costUsd(p, m.id, { inChars: clean.reduce((n, x) => n + x.content.length, 0) + shown.length, outTokens: tokens + 1536 });
      if (b.spentUsd + worst > b.capUsd) return null;
      const out = await run(m.id, 'pago', p);
      if (out.done) { await savePublic(); return out; }
      const f = out.failure;
      if (f.kind === 'chave') invalidOf[p.id] = true;
      if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs);
      if (f.kind === 'limite-modelo') g.limited[m.id] = now() + Math.max(60000, f.waitMs);
      return null;
    };

    // 0) O provedor escolhido para esta conversa (0.11.16) vai primeiro; se ele não der conta, segue a fila de sempre.
    // freeOnly (0.11.16): o pensamento em repouso do Cortex nunca gasta chave paga (pula o preferido pago e os passos 3 e 4).
    const preferred = prefer ? QUEUE.find((p) => p.id === prefer) || (freeOnly ? null : PAID.find((p) => p.id === prefer)) : null;
    if (preferred && keys[preferred.id]) {
      const out = QUEUE.includes(preferred) ? await tryQueue(preferred) : await tryPaid(preferred);
      if (out) return finish(out);
    }

    // 1) Os grátis do OpenRouter (se conectado).
    let stop = null;
    if (secret && !(pub.exhaustedUntil > now())) {
      for (const m of ranked.slice(0, TRY_MODELS)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez: o próximo só se este falhar
        const out = await run(m.id, 'gratis');
        if (out.done) return finish(out);
        if (out.failure.kind === 'modelo') pub.models = pub.models ? { ...pub.models, at: 0 } : null; // atualiza a lista na próxima
        if (out.failure.stop) { stop = out.failure; break; }
      }
      if (stop && stop.kind === 'cota-diaria') { pub.exhaustedUntil = Models.nextUtcMidnight(now()); await savePublic(); }
    } else if (secret) stop = { kind: 'cota-diaria' };

    // 2) O resto da fila (o preferido já foi).
    for (const p of QUEUE) {
      if (done.has(p.id)) continue;
      // eslint-disable-next-line no-await-in-loop -- um provedor por vez
      const out = await tryQueue(p);
      if (out) return finish(out);
    }
    await savePublic();
    const asked = QUEUE.filter((p) => keys[p.id]);

    const partial = () => (shown.trim() ? finish({ via: lastVia, incomplete: true }) : null);
    if (stop && (stop.kind === 'chave' || stop.kind === 'sem-credito')) {
      if (partial()) return partial();
      throw iaError(stop.kind === 'chave' ? 'O OpenRouter recusou a chave. Conecte de novo.' : 'A conta do OpenRouter está com crédito negativo, e isso bloqueia até os modelos grátis. Resolva no site do OpenRouter.', stop.kind);
    }
    // 3) Pago: só se a pessoa ligou, com teto, e se os grátis (OpenRouter e Groq) não deram conta.
    if (!freeOnly && secret && await paidAllowed().catch(() => false)) {
      const twin = ranked.map((m) => Models.paidTwin(pub.models.list, m.id)).find(Boolean);
      if (twin) {
        const out = await run(twin.id, 'pago');
        if (out.done) return finish(out);
      }
    }
    // 4) As chaves pagas que ainda não foram (o preferido já foi).
    for (const p of freeOnly ? [] : PAID) {
      if (done.has(p.id)) continue;
      // eslint-disable-next-line no-await-in-loop -- um provedor por vez
      const out = await tryPaid(p);
      if (out) return finish(out);
    }
    await savePublic();
    if (partial()) return partial();
    if (!secret) {
      if (asked.length === 1) {
        const p = asked[0];
        if (stops[p.id] && stops[p.id].kind === 'chave') throw iaError(`O ${p.name} recusou a chave. Cole uma chave nova em Ajustes, Conexões.`, 'chave');
        if (!rankedOf(p).length) throw iaError(`Não achei nenhum modelo de conversa no ${p.name} agora. Tente de novo mais tarde.`, 'sem-modelo');
        throw iaError(`Os modelos grátis do ${p.name} estão ocupados ou no limite agora. Tente de novo em alguns minutos.`, 'ocupado');
      }
      const refused = asked.filter((p) => stops[p.id] && stops[p.id].kind === 'chave');
      if (refused.length === asked.length) throw iaError(`${refused.map((p) => p.name).join(' e ')} recusaram a chave. Cole chaves novas em Ajustes, Conexões.`, 'chave');
      throw iaError(`Os provedores grátis (${asked.map((p) => p.name).join(', ')}) estão ocupados ou no limite agora. Tente de novo em alguns minutos.`, 'ocupado');
    }
    const names = asked.map((p) => p.name);
    const alsoOthers = names.length ? ` ${names.length === 1 ? `O ${names[0]} também não conseguiu` : `${names.join(', ')} também não conseguiram`} responder agora.` : '';
    if (stop && stop.kind === 'cota-diaria') throw iaError(`A cota grátis de hoje no OpenRouter acabou. Ela volta à meia-noite (horário universal, 21 h em Brasília).${alsoOthers}`, 'cota-diaria');
    if (stop && stop.kind === 'por-minuto') throw iaError(`Muitas perguntas em pouco tempo. Espere um minuto e tente de novo.${alsoOthers}`, 'por-minuto');
    if (!ranked.length && !names.length) throw iaError('Não achei nenhum modelo grátis no OpenRouter agora. Tente de novo mais tarde.', 'sem-modelo');
    throw iaError(`Os modelos grátis estão todos ocupados agora. Tente de novo em instantes.${names.length ? ` (Tentei também: ${names.join(', ')}.)` : ''}`, 'ocupado');
  }

  async function test() {
    const started = now();
    const out = await ask([
      { role: 'system', content: 'Você é a IA do Nexo Device Care, um app que cuida de PCs. Responda em português do Brasil, em uma frase curta.' },
      { role: 'user', content: 'Diga em uma frase que a conexão está funcionando.' }
    ], { maxTokens: 120 });
    return { ...out, ms: now() - started, state: await state() };
  }

  /** O resumo de um provedor da fila para a tela (sem a chave). */
  function providerState(p) {
    const g = provPub(p.id);
    const ranked = rankedOf(p);
    const free = freeOf(p);
    const nextModel = ranked.map((m) => Number(g.limited[m.id]) || 0).filter((t) => t > now()).sort((a, b) => a - b)[0] || 0;
    const paused = g.pausedUntil > now() ? g.pausedUntil : 0;
    return {
      id: p.id,
      name: p.name,
      keyHint: p.keyHint,
      trains: p.trains,
      connected: Boolean(keys[p.id]),
      persistent: Boolean(keys[p.id]) && Boolean(persistentOf[p.id]),
      invalid: Boolean(invalidOf[p.id]),
      model: free[0] ? { id: free[0].id, name: free[0].name, reasons: free[0].reasons } : null,
      alternatives: free.slice(1, 3).map((m) => ({ id: m.id, name: m.name })),
      modelCount: ranked.length,
      limitedUntil: paused || (ranked.length && !free.length ? nextModel : 0),
      usedToday: g.count && g.count.day === utcDay(now()) ? g.count.n : 0
    };
  }

  async function state() {
    await load();
    if (secret) await refreshKeyInfo(false).catch(() => null);
    for (const p of QUEUE) if (keys[p.id]) await refreshProviderModels(p, false).catch(() => null); // eslint-disable-line no-await-in-loop
    const ranked = pub.models ? Models.rankFree(pub.models.list, now()) : [];
    const providers = QUEUE.map(providerState);
    const b = byok();
    const paidKeys = PAID.map((p) => ({
      id: p.id, name: p.name, keyHint: p.keyHint,
      connected: Boolean(keys[p.id]), persistent: Boolean(keys[p.id]) && Boolean(persistentOf[p.id]), invalid: Boolean(invalidOf[p.id]),
      model: Providers.paidModel(p, b.model[p.id]).id,
      models: p.models.map((m) => ({ id: m.id, label: m.label, in: m.in, out: m.out }))
    }));
    return {
      ready: Boolean(secret || anyProvider()),
      groq: providers[0],
      providers,
      paidKeys,
      byok: { capUsd: b.capUsd, spentUsd: b.spentUsd, month: b.month },
      connected: Boolean(secret),
      source: secret ? secret.source : null,
      persistent: Boolean(secret) && persistent,
      vault: vault(),
      invalid: Boolean(keyInfo && keyInfo.invalid),
      key: keyInfo && !keyInfo.invalid ? { freeTier: keyInfo.freeTier, daily: keyInfo.daily, usageMonthly: keyInfo.usageMonthly, limitRemaining: keyInfo.limitRemaining } : null,
      recommended: pub.recommended,
      alternatives: ranked.slice(1, 4).map((m) => ({ id: m.id, name: m.name })),
      freeCount: ranked.length,
      modelsAt: pub.models ? pub.models.at : null,
      changed: pub.changed,
      exhaustedUntil: pub.exhaustedUntil > now() ? pub.exhaustedUntil : 0,
      usedToday: pub.count && pub.count.day === utcDay(now()) ? pub.count.n : 0,
      paid: { ...pub.paid },
      paidNotice: PAID_NOTICE
    };
  }

  /** O teto local das chaves pagas e o modelo de cada uma. */
  async function setByok(patch = {}) {
    await load();
    const b = byok();
    const cap = Number(patch.capUsd);
    if (Number.isFinite(cap)) b.capUsd = Math.max(0, Math.min(1000, Math.round(cap * 100) / 100));
    if (patch.model && typeof patch.model === 'object') {
      for (const p of PAID) {
        const id = patch.model[p.id];
        if (typeof id === 'string' && p.models.some((m) => m.id === id)) b.model[p.id] = id;
      }
    }
    await savePublic();
    return state();
  }

  async function dismissChange() { await load(); pub.changed = null; await savePublic(); return state(); }

  /** Resposta na hora (sem rede) para o Cortex: há uma chave guardada e o OpenRouter não a recusou. Na 1ª vez só começa a ler. */
  function connectedNow() {
    if (!loaded) { load().catch((e) => log('ia', e)); return false; }
    return (Boolean(secret) && !(keyInfo && keyInfo.invalid)) || QUEUE.some((p) => Boolean(keys[p.id]) && !invalidOf[p.id]);
  }

  const refreshAll = async (force) => {
    await refreshModels(force === true);
    for (const p of QUEUE) if (keys[p.id]) await refreshProviderModels(p, force === true).catch((e) => log('ia', e)); // eslint-disable-line no-await-in-loop
    return state();
  };
  return {
    state, connectedNow, connectOAuth, setKey, disconnect, setPaid,
    setProviderKey, disconnectProvider, setByok,
    setGroqKey: (value) => setProviderKey('groq', value),
    disconnectGroq: () => disconnectProvider('groq'),
    refreshModels: refreshAll, ask, test, dismissChange, _redact: redact
  };
}

module.exports = { createIa, KEY_RE, PAID_NOTICE };
