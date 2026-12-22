/*
 * Sync 2.0: o motor. Junta as peças (store, fila, cripto, transporte) num ciclo só:
 *   capturar (seções da tela + memória do Cortex) → selar lotes → enviar o que está na hora → baixar desde o cursor →
 *   aplicar (LWW, sem eco) → contar conflitos → avisar o cursor ao servidor.
 * E as entradas do cofre: primeiro PC (cria a chave e mostra as 24 palavras), entrar com as palavras, pedir aprovação a
 * outro PC (código de 6 letras para conferir) e aprovar um PC novo.
 *
 * Nada aqui fala com a tela nem com o Electron: quem chama injeta store, keyring, transporte e relógio.
 */
'use strict';
const E2EE = require('./e2ee.cjs');
const Delta = require('./delta.cjs');
const Queue = require('./queue.cjs');
const Integrity = require('./integrity.cjs');
const Store = require('./store.cjs');
const { createHlc } = require('./crdt.cjs');
const { t } = require('../../src/i18n.js');

const PULL_PAGES = 20;

function keysFrom(master) {
  return { master, dados: E2EE.subkey(master, 'dados'), cofre: E2EE.subkey(master, 'cofre'), tag: E2EE.subkey(master, 'etiqueta'), lan: E2EE.subkey(master, 'lan') };
}

function createSyncEngine({ store, keyring, transport, deviceId, name = 'PC', appVersion = null, now = Date.now, memoryReader = null, log = () => {} }) {
  const hlc = createHlc({ deviceId, now, last: store.meta('hlc', null) });
  let keys = null;
  let queue = null;
  let running = null;
  const persistClock = () => store.setMeta('hlc', hlc.last());
  const categories = () => ({ ...Delta.DEFAULT_CATEGORIES, ...(store.meta('categorias', {}) || {}) });
  const note = (patch) => store.setMeta('estado', { ...(store.meta('estado', {}) || {}), ...patch });
  const serverTime = (t) => { hlc.setServerTime(t); };
  if (transport) transport.onServerTime = serverTime;

  async function unlock() {
    if (keys) return true;
    const saved = await keyring.load();
    if (!saved?.master) return false;
    const master = Buffer.from(saved.master, 'base64url');
    if (!E2EE.isKey(master)) return false;
    keys = keysFrom(master);
    queue = Queue.createQueue({ store, keys, now });
    return true;
  }
  async function remember(master, extra = {}) {
    const saved = (await keyring.load()) || {};
    const result = await keyring.save({ ...saved, ...extra, master: master.toString('base64url') });
    keys = keysFrom(master);
    queue = Queue.createQueue({ store, keys, now });
    return result;
  }
  async function devicePair() {
    const saved = (await keyring.load()) || {};
    if (saved.devicePublic && saved.devicePrivate) return { publicKey: saved.devicePublic, privateKey: saved.devicePrivate };
    const pair = E2EE.deviceKeyPair();
    await keyring.save({ ...saved, devicePublic: pair.publicKey, devicePrivate: pair.privateKey });
    return pair;
  }

  /* ---------- Entrada no cofre ---------- */
  /** Primeiro PC da conta: cria a chave-mestra e devolve as 24 palavras (mostradas uma vez). */
  async function createVault({ lang = 'pt' } = {}) {
    const master = E2EE.randomKey();
    const pair = await devicePair();
    await transport.initVault({ publicKey: pair.publicKey, proof: E2EE.keyProof(master), name, appVersion });
    const saved = await remember(master);
    note({ vault: 'aberto', criadoEm: now() });
    return { words: E2EE.phraseFromKey(master, lang), persistent: saved.persistent };
  }
  /** PC que já tem as 24 palavras: entra direto (o servidor confere a prova, não as palavras). */
  async function joinWithPhrase(words) { return joinWithKey(E2EE.keyFromPhrase(words)); }
  /** Entra no cofre com a chave-mestra (das 24 palavras ou de um backup .nexoseed): o servidor confere a prova. */
  async function joinWithKey(master) {
    if (!E2EE.isKey(master)) throw new Error(t('sincronia.chaveSyncInvalida'));
    const pair = await devicePair();
    if (transport?.register) await transport.register({ publicKey: pair.publicKey, proof: E2EE.keyProof(master), name, appVersion });
    const saved = await remember(master);
    note({ vault: 'aberto', entrouEm: now() });
    return { ok: true, persistent: saved.persistent };
  }
  /** Guarda uma chave-mestra já conferida (backup .nexoseed) sem falar com o servidor (offline, Drive, OneDrive). */
  async function adoptKey(master) { const saved = await remember(master); note({ vault: 'aberto', entrouEm: now() }); return { ok: true, persistent: saved.persistent }; }
  /** PC sem as palavras: pede para entrar; o código aparece aqui e no PC que vai aprovar. */
  async function requestJoin() {
    const pair = await devicePair();
    const answer = await transport.register({ publicKey: pair.publicKey, name, appVersion });
    note({ vault: answer.status === 'aprovado' ? 'aberto' : 'pendente' });
    return { status: answer.status, code: E2EE.approvalCode(pair.publicKey) };
  }
  /** Pergunta ao servidor se algum PC já aprovou este; se sim, abre a chave embrulhada. */
  async function checkApproval() {
    if (await unlock()) return { status: 'aprovado' };
    const me = await transport.me();
    if (me.status !== 'aprovado' || !me.wrapped) return { status: me.status, hasVault: me.hasVault };
    const pair = await devicePair();
    const master = E2EE.unwrapForDevice(me.wrapped, pair.privateKey, pair.publicKey);
    await remember(master);
    note({ vault: 'aberto', aprovadoEm: now() });
    return { status: 'aprovado' };
  }
  /** Este PC (já no cofre) aprova outro. `publicKey`: a que a pessoa conferiu pelo código. */
  async function approveDevice(target, publicKey) {
    if (!(await unlock())) throw new Error(t('sincronia.estePcAindaNaoTem'));
    return transport.approve(target, E2EE.wrapForDevice(keys.master, publicKey), publicKey);
  }
  async function listDevices() {
    const data = await transport.devices();
    return { ...data, devices: (data.devices || []).map((device) => ({ ...device, code: device.publicKey ? E2EE.approvalCode(device.publicKey) : null })) };
  }
  /** As 24 palavras de novo (para anotar), só com a chave aberta neste PC. */
  async function phrase(lang = 'pt') { if (!(await unlock())) throw new Error(t('sincronia.semChaveSyncNestePc')); return E2EE.phraseFromKey(keys.master, lang); }

  /* ---------- Ciclo ---------- */
  /** O que a tela mandou (seções) + a memória nova do Cortex entram no store. */
  function capture(sections) {
    const cats = categories();
    const changed = Delta.captureSections({ store, hlc, sections, origin: deviceId, categories: cats })
      + Delta.captureMemory({ store, hlc, reader: memoryReader, origin: deviceId, deviceId, categories: cats });
    persistClock();
    return changed;
  }
  /**
   * Grava registros do cofre de contas (kind 'cofre'). O valor fica cifrado também no sync.db (subchave do cofre): chave
   * de API nunca fica em claro no disco. Valor igual não muda nada (o hash é do valor aberto, guardado junto).
   */
  function captureVault(records) {
    if (!keys) throw new Error(t('sincronia.semChaveSyncNestePc'));
    let changed = 0;
    store.tx(() => {
      for (const record of records) {
        const current = store.get(record.id);
        if (current?.value?.sum && current.value.sum === Store.hashOf(record.value)) continue;
        const value = { sum: Store.hashOf(record.value), box: E2EE.encryptJson(keys.cofre, record.value, record.id) };
        if (store.putLocal({ id: record.id, section: 'cofre', kind: 'cofre', value, hlc: () => hlc.tick() }, { origin: deviceId })) changed += 1;
      }
    });
    persistClock();
    return changed;
  }
  /** Abre o valor de um registro do cofre (para importar a conta neste PC). */
  const openVault = (record) => (keys && record?.value?.box ? E2EE.decryptJson(keys.cofre, record.value.box, record.id) : null);
  function applyDeltas(deltas) {
    const records = [];
    let corrupt = 0;
    const withVault = categories().cofre === true;
    for (const delta of deltas) {
      if (delta?.kind === 'cofre' && !withVault) continue; // cofre desligado neste PC: nem entra no sync.db
      const record = Queue.openDelta(delta, keys);
      if (!record) { corrupt += 1; continue; }
      hlc.receive(record.hlc, hlc.serverNow());
      records.push(record);
    }
    const result = store.applyRemote(records);
    persistClock();
    const stats = store.meta('contagem', { conflitos: 0, estragados: 0, aplicados: 0 });
    store.setMeta('contagem', { conflitos: stats.conflitos + result.conflicts, estragados: stats.estragados + corrupt, aplicados: stats.aplicados + result.applied });
    return { ...result, corrupt };
  }
  /** O que a trava de relógio corrigiu lá fora também é corrigido aqui (relógio adiantado não vence para sempre). */
  function lowerClamped(deltas, adjusted) {
    if (!adjusted || typeof adjusted !== 'object') return;
    const changes = [];
    for (const delta of deltas) {
      const to = adjusted[delta.event];
      if (!to) continue;
      const opened = Queue.openDelta(delta, keys);
      if (opened) changes.push({ id: opened.id, from: delta.hlc, to });
    }
    if (changes.length) store.lowerHlc(changes);
  }
  async function pushDue() {
    queue.seal();
    let sent = 0; let failed = 0;
    for (const batch of queue.due(20)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- um lote por vez, na ordem
        const answer = await transport.push(batch.deltas);
        queue.ack(batch.batch);
        lowerClamped(batch.deltas, answer?.adjusted);
        sent += batch.deltas.length;
      } catch (error) {
        failed += 1;
        queue.fail(batch.batch, error, { attempts: batch.attempts, permanent: error?.permanent === true });
        if (error?.offline || error?.status === 401 || error?.status === 403) break; // sem rede ou sem permissão: o resto espera
      }
    }
    return { sent, failed };
  }
  async function pullFrom(kind) {
    const name = `${transport.name}:${kind}`;
    let cursor = store.cursor(name, '0');
    let applied = 0; let conflicts = 0; let corrupt = 0;
    for (let page = 0; page < PULL_PAGES; page += 1) {
      // eslint-disable-next-line no-await-in-loop -- páginas em sequência (o cursor de uma é o começo da outra)
      const data = kind === 'cofre' ? await transport.vault(cursor) : await transport.pull(cursor);
      const result = applyDeltas(data.deltas);
      applied += result.applied; conflicts += result.conflicts; corrupt += result.corrupt;
      cursor = String(data.cursor ?? cursor);
      store.setCursor(name, cursor);
      if (!data.more) break;
    }
    return { applied, conflicts, corrupt, cursor };
  }
  /** Um ciclo completo. Nunca roda dois ao mesmo tempo. */
  function syncOnce({ sections = null } = {}) {
    if (running) return running;
    running = (async () => {
      if (!(await unlock())) return { skipped: 'sem-chave' };
      if (sections) capture(sections);
      else capture({});
      const started = now();
      let push = null;
      try {
        push = await pushDue();
        const pull = await pullFrom('dados');
        const vault = categories().cofre ? await pullFrom('cofre') : null;
        if (transport.reportCursor) await transport.reportCursor(Number(pull.cursor) || 0).catch(() => {});
        note({ ultimoSync: now(), ultimoErro: null, duracaoMs: now() - started });
        return { ok: true, push, pull, vault };
      } catch (error) {
        note({ ultimoErro: { message: String(error?.message || error).slice(0, 200), at: now(), offline: Boolean(error?.offline), status: error?.status || null } });
        if (!error?.offline) log('sync', error);
        return { ok: false, push, error: String(error?.message || error), offline: Boolean(error?.offline), status: error?.status || null };
      }
    })().finally(() => { running = null; });
    return running;
  }
  async function verify() {
    if (!(await unlock())) throw new Error(t('sincronia.semChaveSyncNestePc'));
    const report = await Integrity.verify({ store, keys, transport, applyDeltas: async (deltas) => applyDeltas(deltas) });
    note({ integridade: report });
    return report;
  }

  function status() {
    const estado = store.meta('estado', {}) || {};
    return {
      deviceId, transport: transport?.name || null, unlocked: Boolean(keys), vault: keys ? 'aberto' : (estado.vault || 'sem-cofre'),
      queue: queue ? queue.stats() : { batches: 0, pendingRecords: store.pendingCount() }, cursors: store.cursors(), sections: store.sections(),
      counts: store.meta('contagem', { conflitos: 0, estragados: 0, aplicados: 0 }), categories: categories(),
      lastSyncAt: estado.ultimoSync || null, lastError: estado.ultimoErro || null, integrity: estado.integridade || null, clock: hlc.last()
    };
  }
  function setCategories(patch) {
    const next = { ...categories() };
    for (const name of Delta.CATEGORIES) if (typeof patch?.[name] === 'boolean') next[name] = patch[name];
    store.setMeta('categorias', next);
    return next;
  }

  return {
    hlc, openVault, unlock, adoptKey, createVault, joinWithPhrase, joinWithKey, requestJoin, checkApproval, approveDevice, listDevices, phrase, capture, captureVault,
    applyDeltas, syncOnce, verify, status, setCategories, categories, merged: () => Delta.mergedSections(store, categories()),
    keys: () => keys, setTransport: (next) => { transport = next; if (next) next.onServerTime = serverTime; }
  };
}

module.exports = { createSyncEngine, keysFrom };
