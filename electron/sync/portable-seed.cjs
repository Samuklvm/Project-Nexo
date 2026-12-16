/*
 * Sync 2.0: backup portátil cifrado, a "Seed Biográfica" (item 17). Um arquivo .nexoseed leva tudo o que o sync sabe
 * (preferências, sessões, atividades, Conversa, memória do Cortex e, se a pessoa quiser, o cofre de contas) para um
 * PC novo, sem internet, num pendrive: "Novo PC em 1 clique".
 *
 * Formato: JSON com a chave-mestra embrulhada pela senha (Argon2id) e os dados comprimidos (Brotli + BLAKE3) e cifrados
 * (AES-256-GCM com a subchave "seed"). Sem a senha (ou as 24 palavras), o arquivo não abre.
 */
'use strict';
const E2EE = require('./e2ee.cjs');
const Payload = require('./payload.cjs');

const FORMAT = 'nexoseed';
const VERSION = 1;
const MAX_FILE = 64 * 1024 * 1024;

/** Monta o arquivo. withVault: incluir o cofre de contas (padrão: não). Devolve Buffer (JSON). */
async function exportSeed({ store, master, password, deviceName = 'PC', appVersion = null, withVault = false, now = Date.now, argon }) {
  if (!E2EE.isKey(master)) throw new Error('Sem chave do sync neste PC: crie o cofre ou entre com as 24 palavras antes.');
  const records = store.all().filter((record) => withVault || record.kind !== 'cofre');
  const packed = Payload.pack({ records, cursors: store.cursors().filter((c) => c.name.startsWith('memoria:')) });
  const envelope = {
    format: FORMAT, v: VERSION, createdAt: now(), from: String(deviceName).slice(0, 80), appVersion,
    count: records.length, withVault: Boolean(withVault),
    key: await E2EE.wrapWithPassword(master, password, argon),
    data: E2EE.encrypt(E2EE.subkey(master, 'seed'), packed, 'nexoseed-v1')
  };
  return Buffer.from(JSON.stringify(envelope), 'utf8');
}

/** Lê o cabeçalho sem senha (para a tela mostrar "de onde e de quando"). */
function peekSeed(buffer) {
  if (buffer.length > MAX_FILE) throw new Error('Arquivo grande demais para ser um .nexoseed.');
  let envelope;
  try { envelope = JSON.parse(buffer.toString('utf8')); } catch { throw Object.assign(new Error('Isso não é um arquivo .nexoseed.'), { code: 'formato' }); }
  if (envelope?.format !== FORMAT || envelope.v !== VERSION || !envelope.key || typeof envelope.data !== 'string') throw Object.assign(new Error('Isso não é um arquivo .nexoseed desta versão.'), { code: 'formato' });
  return { envelope, info: { createdAt: envelope.createdAt, from: envelope.from, appVersion: envelope.appVersion, count: envelope.count, withVault: envelope.withVault } };
}

/**
 * Abre com a senha: devolve { master, records, info }. Quem chama decide aplicar no store (applyRemote, sem eco) e
 * guardar a chave-mestra (este PC passa a ser do mesmo cofre).
 */
async function openSeed(buffer, password) {
  const { envelope, info } = peekSeed(buffer);
  const master = await E2EE.unwrapWithPassword(envelope.key, password);
  let content;
  try { content = Payload.unpackJson(E2EE.decrypt(E2EE.subkey(master, 'seed'), envelope.data, 'nexoseed-v1')); }
  catch (error) { throw Object.assign(new Error(`O arquivo abriu, mas os dados estão estragados (${error.code || 'erro'}).`), { code: 'estragado' }); }
  const records = Array.isArray(content.records) ? content.records : [];
  return { master, records, info };
}

/** Aplica o que veio do arquivo (LWW: o que este PC tem de mais novo fica). */
function applySeed({ store, records }) {
  return store.applyRemote(records.map((record) => ({ ...record, origin: record.origin || 'seed' })));
}

module.exports = { FORMAT, exportSeed, peekSeed, openSeed, applySeed };
