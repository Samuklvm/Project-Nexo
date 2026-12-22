/*
 * Sync 2.0: sync pela rede de casa, PC a PC (item 16). Para deltas grandes (memória do Cortex, muitas sessões) não
 * gastarem nuvem: dois PCs do mesmo cofre na mesma rede trocam direto.
 *
 *  - Achar: mDNS/DNS-SD (`_nexo-sync._tcp.local`, mdns.cjs). O TXT leva uma marca do cofre que muda todo dia
 *    (HMAC da subchave LAN com a data): só PCs do mesmo cofre se reconhecem, e a marca não serve para rastrear.
 *  - Conectar: TLS 1.3 com PSK (chave pré-compartilhada) derivada da chave do cofre, com troca (EC)DHE e sigilo futuro;
 *    TLS 1.2 ECDHE-PSK só se o outro lado não fizer PSK no 1.3.
 *    Sem certificado: quem não tem a chave não completa o aperto de mão. E os deltas já vão cifrados ponta a ponta.
 *  - Trocar: "olá (até onde vi de você)" → o outro manda o que tem de mais novo → este manda o dele. Cada lado guarda
 *    até onde viu do outro (cursor lan:<pc>). A LAN acelera; o servidor/Drive continua garantindo que nada se perde.
 *  - Só liga quando a pessoa liga (abre uma porta TCP: o Windows pode perguntar no Firewall).
 */
'use strict';
const crypto = require('node:crypto');
const tlsDefault = require('node:tls');
const Mdns = require('./mdns.cjs');
const Payload = require('./payload.cjs');
const Queue = require('./queue.cjs');
const { t } = require('../../src/i18n.js');

const CIPHERS = 'ECDHE-PSK-CHACHA20-POLY1305:ECDHE-PSK-AES256-CBC-SHA';
// TLS 1.3 quando os dois lados têm; 1.2 com ECDHE-PSK só se o outro lado não fizer PSK no 1.3.
const TLS = { ciphers: CIPHERS, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.3' };
const FRAME_MAX = 32 * 1024 * 1024;
const TIMEOUT_MS = 20000;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Marca do cofre do dia (16 hex) e a identidade PSK (o que vai em claro no aperto de mão). */
const vaultMark = (lanKey, now) => crypto.createHmac('sha256', lanKey).update(`marca|${dayOf(now)}`).digest('hex').slice(0, 16);
const pskOf = (lanKey, now) => crypto.createHmac('sha256', lanKey).update(`psk|${dayOf(now)}`).digest();

/** Quadros: 4 bytes de tamanho + NXB1 (Brotli + BLAKE3). */
function frame(value) { const body = Payload.pack(value, { quality: 5 }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); }
function reader(socket) {
  let buffer = Buffer.alloc(0);
  const waiting = [];
  const ready = [];
  let failure = null;
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const size = buffer.readUInt32BE(0);
      if (size > FRAME_MAX) { failure = new Error('Quadro grande demais na LAN.'); socket.destroy(failure); break; }
      if (buffer.length < 4 + size) break;
      let value;
      try { value = Payload.unpackJson(buffer.subarray(4, 4 + size)); } catch (error) { failure = error; socket.destroy(error); break; }
      buffer = buffer.subarray(4 + size);
      if (waiting.length) waiting.shift().resolve(value); else ready.push(value);
    }
  });
  const fail = (error) => { failure = failure || error || new Error(t('sincronia.lanFechada')); while (waiting.length) waiting.shift().reject(failure); };
  socket.on('error', fail);
  socket.on('close', () => fail());
  return () => (ready.length ? Promise.resolve(ready.shift()) : failure ? Promise.reject(failure) : new Promise((resolve, reject) => waiting.push({ resolve, reject })));
}

function createLanSync({ engine, store, deviceId, now = Date.now, tls = tlsDefault, openSocket = Mdns.openSocket, hostName = deviceId, log = () => {} }) {
  let server = null; let mdns = null; let port = 0;
  const peers = new Map(); // deviceId → { host, port, seenAt }
  const lanKey = () => { const keys = engine.keys(); if (!keys) throw new Error(t('sincronia.semChaveSyncNestePc')); return keys.lan; };
  const withVault = () => engine.categories().cofre === true;

  /** O que este PC tem de mais novo que `since` (selado como delta, igual ao que vai para a nuvem). O que nasceu no
   *  outro PC não volta para ele (sem eco). */
  function outgoing(since, includeVault, peer) {
    const keys = engine.keys();
    return store.since(since).filter((record) => record.origin !== peer && (includeVault || record.kind !== 'cofre')).map((record) => Queue.sealRecord(record, keys, { now }));
  }
  const maxHlc = (deltas, fallback) => deltas.reduce((max, delta) => (delta.hlc > max ? delta.hlc : max), fallback || '');
  function receive(peer, message) {
    const deltas = Array.isArray(message?.deltas) ? message.deltas.map((delta) => ({ ...delta, device: peer })) : [];
    const result = engine.applyDeltas(deltas);
    if (deltas.length) store.setCursor(`lan:${peer}`, maxHlc(deltas, store.cursor(`lan:${peer}`, '')));
    return { ...result, received: deltas.length };
  }

  function handle(socket) {
    const next = reader(socket);
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('LAN: tempo esgotado.')));
    (async () => {
      const hello = await next();
      if (hello?.op !== 'ola' || !/^[A-Za-z0-9_-]{4,64}$/.test(String(hello.device || ''))) throw new Error('LAN: saudação inválida.');
      const mine = outgoing(hello.since || '', hello.cofre === true && withVault(), hello.device);
      socket.write(frame({ op: 'dados', device: deviceId, deltas: mine, since: store.cursor(`lan:${hello.device}`, '') }));
      const theirs = await next();
      receive(hello.device, theirs);
      socket.end();
    })().catch((error) => { log('lan', error); socket.destroy(); });
  }

  async function start() {
    if (server) return { port };
    const key = lanKey();
    server = tls.createServer({ ...TLS, pskIdentityHint: 'nexo', pskCallback: (_socket, identity) => (identity === `nexo-${vaultMark(key, now())}` ? pskOf(key, now()) : null) }, handle);
    server.on('error', (error) => log('lan', error));
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '0.0.0.0', () => { server.removeListener('error', reject); resolve(); }); });
    port = server.address().port;
    mdns = await openSocket();
    mdns.on('message', (packet, rinfo) => {
      let parsed;
      try { parsed = Mdns.parse(packet); } catch { return; }
      if (!parsed.response && parsed.questions.some((q) => q.name === Mdns.SERVICE && (q.type === Mdns.TYPE.PTR || q.type === Mdns.TYPE.ANY))) {
        mdns.send(Mdns.answer({ instance: `nexo-${deviceId}`, host: hostName, port, txt: { v: vaultMark(key, now()), pc: deviceId } }), Mdns.PORT, Mdns.GROUP);
      }
      if (parsed.response) {
        const txt = parsed.records.find((r) => r.type === Mdns.TYPE.TXT)?.data;
        const srv = parsed.records.find((r) => r.type === Mdns.TYPE.SRV)?.data;
        if (txt?.v === vaultMark(key, now()) && txt.pc && txt.pc !== deviceId && srv?.port) peers.set(txt.pc, { deviceId: txt.pc, host: rinfo.address, port: srv.port, seenAt: now() });
      }
    });
    mdns.on('error', (error) => log('lan', error));
    return { port };
  }

  /** Pergunta na rede quem está lá; espera `ms` pelas respostas. */
  async function browse(ms = 1500) {
    if (!mdns) await start();
    mdns.send(Mdns.query(), Mdns.PORT, Mdns.GROUP);
    await new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });
    return [...peers.values()].filter((peer) => now() - peer.seenAt < 10 * 60000);
  }

  /** Troca com um PC achado. Devolve { received, sent, applied }. */
  function syncWith(peer) {
    const key = lanKey();
    return new Promise((resolve, reject) => {
      const socket = tls.connect({ ...TLS, host: peer.host, port: peer.port, pskCallback: () => ({ psk: pskOf(key, now()), identity: `nexo-${vaultMark(key, now())}` }), checkServerIdentity: () => undefined });
      const next = reader(socket);
      socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('LAN: tempo esgotado.')));
      socket.once('error', reject);
      socket.once('secureConnect', async () => {
        try {
          socket.write(frame({ op: 'ola', device: deviceId, since: store.cursor(`lan:${peer.deviceId}`, ''), cofre: withVault() }));
          const reply = await next();
          const got = receive(peer.deviceId, reply);
          const mine = outgoing(reply.since || '', withVault(), peer.deviceId);
          socket.end(frame({ op: 'dados', device: deviceId, deltas: mine }));
          resolve({ ...got, sent: mine.length });
        } catch (error) { socket.destroy(); reject(error); }
      });
    });
  }

  async function stop() {
    await new Promise((resolve) => { if (server) server.close(() => resolve()); else resolve(); });
    try { mdns?.close(); } catch { /* fechado */ }
    server = null; mdns = null; port = 0; peers.clear();
  }

  return { start, browse, syncWith, stop, peers: () => [...peers.values()], get port() { return port; }, running: () => Boolean(server) };
}

module.exports = { createLanSync, vaultMark, CIPHERS };
