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
 */
const Models = require('../src/ia/models.js');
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

function createIa({ fs, path, dir, fetch, safeStorage, openExternal, createServer, randomBytes, home = '', user = '', now = Date.now, timeoutMs = 60000, log = () => {} }) {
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
   * Uma pergunta, sem streaming (a retomada no meio da frase é a fatia 3). -> { text, model, via, tried }
   * messages: [{ role, content }] — o conteúdo passa pelo redator antes de sair do PC.
 * onStep({ step: 'perguntando' | 'trocando' | 'pago', model, via, n }): avisa cada modelo tentado (a sala Conversa
 * mostra isso enquanto espera).
   */
  async function ask(messages, { signal, maxTokens = 400, onStep = null } = {}) {
    const step = (data) => { if (typeof onStep === 'function') try { onStep(data); } catch { /* a tela é opcional */ } };
    await load();
    if (!secret) throw iaError('Conecte o OpenRouter primeiro.', 'desconectado');
    const clean = (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m && m.role) ? m.role : 'user', content: redact(String((m && m.content) || '')).slice(0, 12000) }));
    if (!clean.length) throw iaError('Pergunta vazia.');
    await refreshModels(false).catch((e) => log('ia', e));
    const ranked = recommend();
    const tried = [];
    const body = (model) => ({ model, messages: clean, max_tokens: Math.max(16, Math.min(4000, Math.round(maxTokens))), stream: false });
    const attempt = async (model, via) => {
      tried.push(model);
      let kind = tried.length > 1 ? 'trocando' : 'perguntando';
      if (via === 'pago') kind = 'pago';
      step({ step: kind, model, via, n: tried.length });
      const r = await request('/chat/completions', { method: 'POST', body: body(model), signal });
      if (r.ok) {
        const text = r.json && r.json.choices && r.json.choices[0] && r.json.choices[0].message ? String(r.json.choices[0].message.content || '') : '';
        if (text.trim()) { countUse(); await savePublic(); return { text, model, via, tried: [...tried] }; }
        return { failure: { kind: 'ocupado', retryOther: true, stop: false } }; // resposta vazia: outro modelo
      }
      const f = Models.classifyFailure({ status: r.status, headers: r.headers, body: r.json, timeout: r.timeout });
      log('ia', `${model}: ${f.kind} (${r.status})`, 'aviso');
      return { failure: f };
    };

    let stop = null;
    if (!(pub.exhaustedUntil > now())) {
      for (const m of ranked.slice(0, TRY_MODELS)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez: o próximo só se este falhar
        const out = await attempt(m.id, 'gratis');
        if (out.text !== undefined) return out;
        if (out.failure.kind === 'modelo') pub.models = pub.models ? { ...pub.models, at: 0 } : null; // atualiza a lista na próxima
        if (out.failure.stop) { stop = out.failure; break; }
      }
      if (stop && stop.kind === 'cota-diaria') { pub.exhaustedUntil = Models.nextUtcMidnight(now()); await savePublic(); }
    } else stop = { kind: 'cota-diaria' };

    if (stop && (stop.kind === 'chave' || stop.kind === 'sem-credito')) {
      throw iaError(stop.kind === 'chave' ? 'O OpenRouter recusou a chave. Conecte de novo.' : 'A conta do OpenRouter está com crédito negativo, e isso bloqueia até os modelos grátis. Resolva no site do OpenRouter.', stop.kind);
    }
    // Pago: só se a pessoa ligou, com teto, e se os grátis não deram conta.
    if (await paidAllowed().catch(() => false)) {
      const twin = ranked.map((m) => Models.paidTwin(pub.models.list, m.id)).find(Boolean);
      if (twin) {
        const out = await attempt(twin.id, 'pago');
        if (out.text !== undefined) return out;
      }
    }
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
