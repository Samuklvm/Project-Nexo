/*
 * Conectar, chave própria e desconectar: parte de electron/ia.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const Precos = require('../../src/ia/pricing-catalog.js');
const { PERFIS, simular } = require('../../src/ia/simulador-custo.js');

module.exports = function instalar(ctx) {
  const {
    KEY_RE, Models, PAID, PAID_NOTICE, Providers, QUEUE, adopt, anyProvider, ask, byok,
    iaError, invalidOf, keys, liberar, load, log, now, persistentOf, provPub, providerOf,
    providerState, refreshKeyInfo, refreshModels, refreshProviderModels, saveProvider,
    savePublic, saveSecret, serve, utcDay, vault
  } = ctx;
  async function state() {
    await load();
    await Promise.all([ctx.secret && refreshKeyInfo(false).catch(() => null), ctx.acharLocal()]);
    for (const p of QUEUE) if (keys[p.id]) await refreshProviderModels(p, false).catch(() => null); // eslint-disable-line no-await-in-loop
    const ranked = ctx.pub.models ? Models.rankFree(ctx.pub.models.list, now()) : [];
    const providers = QUEUE.map(providerState);
    const b = byok();
    /** O modelo pago para a tela: o preço de hoje, a virada anunciada e o custo de um mês em cada perfil. */
    const pagoPub = (m) => {
      const p = Precos.precoEm(m, now());
      const virada = Precos.proximaVirada(m, now());
      const mes = Object.fromEntries(Object.keys(PERFIS).map((k) => [k, simular(m, k, now())]));
      return { id: m.id, label: m.label, in: p.in, out: p.out, mes, ...(virada ? { virada } : {}) };
    };
    const paidKeys = PAID.map((p) => ({
      id: p.id, name: p.name, keyHint: p.keyHint,
      connected: Boolean(keys[p.id]), persistent: Boolean(keys[p.id]) && Boolean(persistentOf[p.id]), invalid: Boolean(invalidOf[p.id]),
      model: (ctx.pagoEscolhido(p, b.model[p.id]) || Providers.paidModel(p, b.model[p.id])).id,
      models: ctx.pagosValidos(p).map(pagoPub)
    }));
    return {
      ready: Boolean(ctx.secret || anyProvider()),
      groq: providers[0],
      providers,
      paidKeys,
      byok: { capUsd: b.capUsd, spentUsd: b.spentUsd, month: b.month, ...ctx.teto.estado() },
      connected: Boolean(ctx.secret),
      source: ctx.secret ? ctx.secret.source : null,
      persistent: Boolean(ctx.secret) && ctx.persistent,
      vault: vault(),
      invalid: Boolean(ctx.keyInfo && ctx.keyInfo.invalid),
      key: ctx.keyInfo && !ctx.keyInfo.invalid ? { freeTier: ctx.keyInfo.freeTier, daily: ctx.keyInfo.daily, usageMonthly: ctx.keyInfo.usageMonthly, limitRemaining: ctx.keyInfo.limitRemaining } : null,
      recommended: ctx.pub.recommended,
      alternatives: ranked.slice(1, 4).map((m) => ({ id: m.id, name: m.name })),
      freeCount: ranked.length,
      modelsAt: ctx.pub.models ? ctx.pub.models.at : null,
      changed: ctx.pub.changed,
      exhaustedUntil: ctx.pub.exhaustedUntil > now() ? ctx.pub.exhaustedUntil : 0,
      usedToday: ctx.pub.count && ctx.pub.count.day === utcDay(now()) ? ctx.pub.count.n : 0,
      paid: { ...ctx.pub.paid },
      paidNotice: PAID_NOTICE
    };
  }

  /** OpenRouter em 1 clique (A1): PKCE + loopback em electron/ia/openrouter-oauth.cjs; aqui só guarda a chave. */
  async function connectOAuth() {
    await load();
    if (ctx.oauth.hasOAuthCallbackPending()) throw iaError('Já tem uma conexão em andamento. Termine no navegador ou espere 5 minutos.');
    let key;
    try { key = await ctx.oauth.conectar(); } catch (e) {
      throw iaError(e && e.message ? e.message : 'O login do OpenRouter não deu certo.', e && e.kind === 'cancelado' ? 'cancelado' : 'erro');
    }
    if (!KEY_RE.test(key)) throw iaError('O OpenRouter não devolveu a chave. Tente conectar de novo.');
    await adopt(key, 'oauth');
    return state();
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
    ctx.secret = null;
    ctx.keyInfo = null;
    await saveSecret();
    return state();
  }

  async function setPaid(patch = {}) {
    await load();
    const cap = Number(patch.capUsd);
    ctx.pub.paid = { on: patch.on === undefined ? ctx.pub.paid.on : patch.on === true, capUsd: Number.isFinite(cap) ? Math.max(0, Math.min(1000, Math.round(cap * 100) / 100)) : ctx.pub.paid.capUsd };
    await savePublic();
    return state();
  }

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
    liberar(p.id);
    if (p.local) ctx.pub.localAuto = true;
    await saveProvider(p.id);
    await savePublic();
    return state();
  }

  async function disconnectProvider(id) {
    await load();
    const p = providerOf(id);
    if (p.local) { ctx.pub.localAuto = false; await savePublic(); } // ela não volta sozinha
    delete keys[p.id];
    invalidOf[p.id] = false;
    await saveProvider(p.id);
    return state();
  }

  async function test() {
    await load();
    for (const id of ['openrouter', ...QUEUE.map((p) => p.id)]) liberar(id); // a pessoa pediu: tenta mesmo quem estava em pausa
    const started = now();
    const out = await ask([
      { role: 'system', content: 'Você é a IA do Nexo Device Care, um app que cuida de PCs. Responda em português do Brasil, em uma frase curta.' },
      { role: 'user', content: 'Diga em uma frase que a conexão está funcionando.' }
    ], { maxTokens: 120 });
    return { ...out, ms: now() - started, state: await state() };
  }

  /** O teto local das chaves pagas e o modelo de cada uma. */
  async function setByok(patch = {}) {
    await load();
    const b = byok();
    const cap = Number(patch.capUsd);
    if (Number.isFinite(cap)) b.capUsd = Math.max(0, Math.min(1000, Math.round(cap * 100) / 100));
    const tk = Number(patch.tokensDia);
    if (Number.isFinite(tk)) b.tokensDia = Math.max(0, Math.min(1e8, Math.round(tk)));
    if (Number.isFinite(cap) || Number.isFinite(tk)) b.avisados = []; // teto novo: os avisos valem de novo
    if (patch.model && typeof patch.model === 'object') {
      for (const p of PAID) {
        const id = patch.model[p.id];
        if (typeof id === 'string' && p.models.some((m) => m.id === id)) b.model[p.id] = id;
      }
    }
    await savePublic();
    return state();
  }

  async function dismissChange() { await load(); ctx.pub.changed = null; await savePublic(); return state(); }

  /** Resposta na hora (sem rede) para o Cortex: há uma chave guardada e o OpenRouter não a recusou. Na 1ª vez só começa a ler. */
  function connectedNow() {
    if (!ctx.loaded) { load().catch((e) => log('ia', e)); return false; }
    return (Boolean(ctx.secret) && !(ctx.keyInfo && ctx.keyInfo.invalid)) || QUEUE.some((p) => serve(p, true) && !invalidOf[p.id]);
  }

  const refreshAll = async (force) => {
    await refreshModels(force === true);
    for (const p of QUEUE) if (keys[p.id]) await refreshProviderModels(p, force === true).catch((e) => log('ia', e)); // eslint-disable-line no-await-in-loop
    return state();
  };
  Object.assign(ctx, {
    connectOAuth, connectedNow, disconnect, disconnectProvider, dismissChange, refreshAll, setByok, setKey,
    setPaid, setProviderKey, state, test
  });
};
