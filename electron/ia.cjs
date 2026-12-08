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
 */
const Models = require('../src/ia/models.js');
const Stream = require('../src/ia/stream.js');
const { loopbackAuthorize } = require('./account.cjs');
const { makeRedactor } = require('./error-log.cjs');

const API = 'https://openrouter.ai/api/v1';
const AUTH_URL = 'https://openrouter.ai/auth';
const KEY_RE = /^sk-or-[A-Za-z0-9_-]{20,200}$/;
const MODELS_TTL = 3600000; // a lista de modelos vale 1 h
const KEY_INFO_TTL = 300000; // o resumo da chave (cota do dia, gasto) vale 5 min
const MAX_PAGES = 6;
const TRY_MODELS = 3; // modelos grátis tentados por pergunta antes de desistir
const PAID_NOTICE = 'Chaves e modelos pagos ainda estão em construção: essa parte deve mudar nas próximas versões. O que você configurar aqui continua funcionando.';
const HEADERS = { 'HTTP-Referer': 'https://nexodevicecare.vercel.app', 'X-Title': 'Nexo Device Care' };

function iaError(message, kind = 'erro') { return Object.assign(new Error(message), { kind }); }

function createIa({ fs, path, dir, fetch, safeStorage, openExternal, createServer, randomBytes, home = '', user = '', now = Date.now, timeoutMs = 60000, idleMs = 30000, attemptMs = 120000, log = () => {} }) {
  const SECRET = () => path.join(dir, 'ia.bin');
  const PUBLIC = () => path.join(dir, 'ia.json');
  const baseRedact = makeRedactor({ home, user });
  const redact = (text) => baseRedact(text)
    .replace(/\bsk-or-[A-Za-z0-9_-]{8,}/g, '<chave oculta>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
    .replace(/\b[0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}\b/gi, '<mac>');

  let secret = null; // { key, source, connectedAt }
  let persistent = false;
  let pub = { paid: { on: false, capUsd: 0 }, models: null, recommended: null, changed: null, exhaustedUntil: 0, count: { day: null, n: 0 } };
  let keyInfo = null; // { at, ... }
  let loaded = false;
  let connecting = false;

  const vault = () => Boolean(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());

  async function load() {
    if (loaded) return;
    loaded = true;
    try { pub = { ...pub, ...JSON.parse(await fs.readFile(PUBLIC(), 'utf8')) }; } catch { /* primeira vez */ }
    pub.paid = { on: pub.paid?.on === true, capUsd: Number.isFinite(Number(pub.paid?.capUsd)) ? Math.max(0, Math.min(1000, Number(pub.paid.capUsd))) : 0 };
    if (!vault()) return;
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

  async function request(pathname, { method = 'GET', body, signal, key = secret && secret.key, ms = timeoutMs } = {}) {
    const timeout = AbortSignal.timeout(ms);
    const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const headers = { ...HEADERS, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
    let response;
    try {
      response = await fetch(`${API}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: sig });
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
  async function streamChat(body, { signal, onContent, onHidden }) {
    const local = new AbortController();
    let why = null;
    let timer = null;
    const arm = (ms, reason) => { clearTimeout(timer); timer = setTimeout(() => { why = reason; local.abort(); }, ms); };
    const total = setTimeout(() => { why = 'demorou'; local.abort(); }, attemptMs);
    const sig = signal ? AbortSignal.any([signal, local.signal]) : local.signal;
    const userCut = () => Boolean(signal && signal.aborted);
    const headers = { ...HEADERS, Authorization: `Bearer ${secret.key}`, 'Content-Type': 'application/json' };
    try {
      arm(timeoutMs, 'sem-resposta');
      let response;
      try {
        response = await fetch(`${API}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: sig });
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
          if (msg.reasoning) onHidden('raciocinio', String(msg.reasoning));
          if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) onHidden('ferramenta', JSON.stringify(msg.tool_calls).slice(0, 4000));
          onContent(String(msg.content || ''));
        }
        return { ok, status: ok ? response.status : (response.ok ? Number(json.error.code) || 502 : response.status), headers: response.headers, json, finish: ok ? 'stop' : null };
      }
      let error = null;
      let finish = null;
      const parser = Stream.createSSEParser((ev) => {
        if (ev.done || !ev.json) return;
        const j = ev.json;
        if (j.error) { error = j.error; return; }
        const ch = Array.isArray(j.choices) && j.choices[0] ? j.choices[0] : null;
        if (!ch) return;
        const d = ch.delta || ch.message || {};
        if (d.reasoning) onHidden('raciocinio', String(d.reasoning));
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
      return { ok: true, status: response.status, headers: response.headers, json: null, finish: finish || 'stop' };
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
  function countUse() {
    const day = utcDay(now());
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
   * Se todos caírem depois de já ter texto, a resposta parcial volta com incomplete: true (nada do que a pessoa já leu
   * some). Cancelar: erro 'cancelado' com o texto que já tinha chegado em partial.
   */
  async function ask(messages, { signal, maxTokens = 400, onStep = null, onDelta = null } = {}) {
    const step = (data) => { if (typeof onStep === 'function') try { onStep(data); } catch { /* a tela é opcional */ } };
    await load();
    if (!secret) throw iaError('Conecte o OpenRouter primeiro.', 'desconectado');
    const clean = (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m && m.role) ? m.role : 'user', content: redact(String((m && m.content) || '')).slice(0, 12000) }));
    if (!clean.length) throw iaError('Pergunta vazia.');
    await refreshModels(false).catch((e) => log('ia', e));
    const ranked = recommend();
    const tried = [];
    const writers = []; // modelos que escreveram parte da resposta, na ordem
    const resumed = []; // { from, to, at }: onde um modelo caiu e o outro continuou
    let shown = ''; // a resposta visível até agora (só cresce)
    let lastVia = 'gratis';
    let thought = 0; // caracteres de raciocínio/ferramentas guardados no buffer invisível
    const emit = (add) => {
      if (!add) return;
      shown += add;
      if (typeof onDelta === 'function') try { onDelta(add); } catch { /* a tela é opcional */ }
    };
    const body = (model, msgs) => ({ model, messages: msgs, max_tokens: Math.max(16, Math.min(4000, Math.round(maxTokens))), stream: true });
    const attempt = async (model, via) => {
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
        if (!thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
      };
      const onContent = (text) => {
        const visible = think.feed(text);
        if (think.thinking && !thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
        if (visible) push(visible);
      };
      const r = await streamChat(body(model, resuming ? Stream.resumeMessages(clean, redact(before)) : clean), { signal, onContent, onHidden });
      if (r.ok) {
        push(think.flush(), true);
        if (shown.trim() && shown !== before) {
          countUse(); await savePublic();
          return { done: true, model, via, finish: r.finish };
        }
        return { failure: { kind: 'ocupado', retryOther: true, stop: false } }; // resposta vazia: outro modelo
      }
      // Caiu: o pedaço que ainda estava segurado (meia palavra) fica de fora; o que a pessoa já viu continua.
      const f = Models.classifyFailure({ status: r.status, headers: r.headers, body: r.json, timeout: r.timeout });
      log('ia', `${model}: ${f.kind} (${r.status})${r.midStream ? ' no meio da resposta' : ''}`, 'aviso');
      return { failure: f };
    };
    const finish = (out) => ({ text: shown.trim(), model: writers.length ? writers[writers.length - 1] : out.model, via: out.via, tried: [...tried], writers: [...writers], resumed: [...resumed], thought, ...(out.incomplete ? { incomplete: true } : {}), ...(out.finish === 'length' ? { truncated: true } : {}) });
    const run = async (model, via) => {
      lastVia = via;
      const had = shown.length;
      const lastWriter = writers[writers.length - 1];
      let out;
      try { out = await attempt(model, via); } catch (e) {
        if (e && e.kind === 'cancelado') e.partial = shown.trim();
        throw e;
      }
      if (had && (out.done || shown.length > had)) resumed.push({ from: lastWriter, to: model, at: had });
      return out;
    };

    let stop = null;
    if (!(pub.exhaustedUntil > now())) {
      for (const m of ranked.slice(0, TRY_MODELS)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez: o próximo só se este falhar
        const out = await run(m.id, 'gratis');
        if (out.done) return finish(out);
        if (out.failure.kind === 'modelo') pub.models = pub.models ? { ...pub.models, at: 0 } : null; // atualiza a lista na próxima
        if (out.failure.stop) { stop = out.failure; break; }
      }
      if (stop && stop.kind === 'cota-diaria') { pub.exhaustedUntil = Models.nextUtcMidnight(now()); await savePublic(); }
    } else stop = { kind: 'cota-diaria' };

    const partial = () => (shown.trim() ? finish({ via: lastVia, incomplete: true }) : null);
    if (stop && (stop.kind === 'chave' || stop.kind === 'sem-credito')) {
      if (partial()) return partial();
      throw iaError(stop.kind === 'chave' ? 'O OpenRouter recusou a chave. Conecte de novo.' : 'A conta do OpenRouter está com crédito negativo, e isso bloqueia até os modelos grátis. Resolva no site do OpenRouter.', stop.kind);
    }
    // Pago: só se a pessoa ligou, com teto, e se os grátis não deram conta.
    if (await paidAllowed().catch(() => false)) {
      const twin = ranked.map((m) => Models.paidTwin(pub.models.list, m.id)).find(Boolean);
      if (twin) {
        const out = await run(twin.id, 'pago');
        if (out.done) return finish(out);
      }
    }
    if (partial()) return partial();
    if (stop && stop.kind === 'cota-diaria') throw iaError('A cota grátis de hoje no OpenRouter acabou. Ela volta à meia-noite (horário universal, 21 h em Brasília).', 'cota-diaria');
    if (stop && stop.kind === 'por-minuto') throw iaError('Muitas perguntas em pouco tempo. Espere um minuto e tente de novo.', 'por-minuto');
    if (!ranked.length) throw iaError('Não achei nenhum modelo grátis no OpenRouter agora. Tente de novo mais tarde.', 'sem-modelo');
    throw iaError('Os modelos grátis estão todos ocupados agora. Tente de novo em instantes.', 'ocupado');
  }

  async function test() {
    const started = now();
    const out = await ask([
      { role: 'system', content: 'Você é a IA do Nexo Device Care, um app que cuida de PCs. Responda em português do Brasil, em uma frase curta.' },
      { role: 'user', content: 'Diga em uma frase que a conexão está funcionando.' }
    ], { maxTokens: 120 });
    return { ...out, ms: now() - started, state: await state() };
  }

  async function state() {
    await load();
    if (secret) await refreshKeyInfo(false).catch(() => null);
    const ranked = pub.models ? Models.rankFree(pub.models.list, now()) : [];
    return {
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

  async function dismissChange() { await load(); pub.changed = null; await savePublic(); return state(); }

  /** Resposta na hora (sem rede) para o Cortex: há uma chave guardada e o OpenRouter não a recusou. Na 1ª vez só começa a ler. */
  function connectedNow() {
    if (!loaded) { load().catch((e) => log('ia', e)); return false; }
    return Boolean(secret) && !(keyInfo && keyInfo.invalid);
  }

  return { state, connectedNow, connectOAuth, setKey, disconnect, setPaid, refreshModels: async (force) => { await refreshModels(force === true); return state(); }, ask, test, dismissChange, _redact: redact };
}

module.exports = { createIa, KEY_RE, PAID_NOTICE };
