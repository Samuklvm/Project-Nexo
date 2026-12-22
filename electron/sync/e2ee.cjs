/*
 * Sync 2.0: criptografia ponta a ponta (item 12) e chaves por dispositivo (itens 14 e 15).
 *
 *  - Chave-mestra: 32 bytes aleatórios, gerados no primeiro PC. Ela nunca vai ao servidor em claro.
 *  - Frase de recuperação: as 24 palavras do padrão BIP39 (256 bits + 8 de conferência), em português ou inglês.
 *    Quem tem as palavras tem a chave; o Nexo mostra uma vez e confere se a pessoa anotou.
 *  - Subchaves (HKDF-SHA256): dados, cofre de contas, etiquetas opacas (o servidor não vê o nome de nada), LAN e
 *    prova de posse da chave (o servidor guarda só um hash dessa prova).
 *  - Cada registro: AES-256-GCM com IV aleatório de 12 bytes e o id do registro como dado associado (um registro
 *    copiado para outro id não abre).
 *  - Senha opcional / arquivo .nexoseed: Argon2id (19 MiB, 2 passadas; padrão mínimo da OWASP) embrulha a chave.
 *  - PC novo: gera um par ECDH P-384; um PC já aprovado embrulha a chave-mestra para ele (ECDH + HKDF + AES-GCM).
 *    P-384 em vez de X25519: é a curva que o aviso de criptografia de dez/2026 pede até o ML-KEM chegar ao Electron.
 *  - No disco, a chave-mestra fica cifrada pelo cofre do sistema (safeStorage assíncrono quando existe). Sem cofre,
 *    ela vale só enquanto o app está aberto (mesma regra das chaves de IA).
 */
'use strict';
const { vaultDe, ehTemporario } = require('../vault-async.cjs');
const crypto = require('node:crypto');
const fsSync = require('node:fs');
const path = require('node:path');
const { argon2idAsync } = require('@noble/hashes/argon2');
const { t } = require('../../src/i18n.js');

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const ARGON = { t: 2, m: 19456, p: 1 };
const LISTS = {};
function wordlist(lang) {
  if (!LISTS[lang]) {
    const words = fsSync.readFileSync(path.join(__dirname, `bip39-${lang}.txt`), 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
    if (words.length !== 2048) throw new Error(`Lista de palavras ${lang} incompleta.`);
    LISTS[lang] = words;
  }
  return LISTS[lang];
}
const normalizeWord = (word) => String(word || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const randomKey = () => crypto.randomBytes(32);
const isKey = (key) => Buffer.isBuffer(key) && key.length === 32;
const assertKey = (key) => { if (!isKey(key)) throw new Error(t('sincronia.chaveSyncInvalida')); };

/** 24 palavras a partir da chave-mestra (BIP39: 256 bits + os 8 primeiros bits do SHA-256 dela). */
function phraseFromKey(key, lang = 'pt') {
  assertKey(key);
  const words = wordlist(lang);
  const check = crypto.createHash('sha256').update(key).digest()[0];
  const bits = [...key].map((b) => b.toString(2).padStart(8, '0')).join('') + check.toString(2).padStart(8, '0');
  return Array.from({ length: 24 }, (_, i) => words[Number.parseInt(bits.slice(i * 11, i * 11 + 11), 2)]);
}

/** Chave-mestra a partir das 24 palavras (português ou inglês, acentos e maiúsculas tanto faz). Erro diz o porquê. */
function keyFromPhrase(phrase) {
  const given = (Array.isArray(phrase) ? phrase : String(phrase || '').split(/\s+/)).map(normalizeWord).filter(Boolean);
  if (given.length !== 24) throw Object.assign(new Error(t('sincronia.fraseTemPalavrasSao24', { given: given.length })), { code: 'tamanho' });
  for (const lang of ['pt', 'en']) {
    const index = new Map(wordlist(lang).map((w, i) => [normalizeWord(w), i]));
    if (!given.every((w) => index.has(w))) continue;
    const bits = given.map((w) => index.get(w).toString(2).padStart(11, '0')).join('');
    const key = Buffer.from(Array.from({ length: 32 }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
    if (crypto.createHash('sha256').update(key).digest()[0] !== Number.parseInt(bits.slice(256), 2)) throw Object.assign(new Error(t('sincronia.algumaPalavraEstaTrocadaConferencia')), { code: 'conferencia' });
    return key;
  }
  throw Object.assign(new Error(t('sincronia.haPalavrasNaoSaoLista')), { code: 'palavra' });
}

/** Subchave para um uso (HKDF-SHA256 com rótulo fixo). */
const subkey = (master, label) => { assertKey(master); return Buffer.from(crypto.hkdfSync('sha256', master, Buffer.from('nexo-sync-v1'), Buffer.from(`nexo:${label}`), 32)); };

/** Cifra texto ou bytes. Saída: base64url de [versão | IV | cifrado | etiqueta GCM]. */
function encrypt(key, plain, aad = '') {
  assertKey(key);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(aad)));
  const body = Buffer.concat([cipher.update(Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain), 'utf8')), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, body, cipher.getAuthTag()]).toString('base64url');
}
/** Abre o que `encrypt` fez; chave errada, id trocado ou byte mexido dão erro (nada sai pela metade). */
function decrypt(key, box, aad = '') {
  assertKey(key);
  const raw = Buffer.from(String(box || ''), 'base64url');
  if (raw.length < 1 + IV_BYTES + TAG_BYTES || raw[0] !== VERSION) throw Object.assign(new Error(t('sincronia.dadoCifradoFormatoDesconhecido')), { code: 'formato' });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(1, 1 + IV_BYTES));
  decipher.setAAD(Buffer.from(String(aad)));
  decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
  try { return Buffer.concat([decipher.update(raw.subarray(1 + IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]); }
  catch { throw Object.assign(new Error(t('sincronia.naoAbriuChaveErradaOu')), { code: 'autenticacao' }); }
}
const encryptJson = (key, value, aad) => encrypt(key, JSON.stringify(value), aad);
const decryptJson = (key, box, aad) => JSON.parse(decrypt(key, box, aad).toString('utf8'));

/** Etiqueta opaca de um registro (o servidor guarda e compara, mas não sabe o que é). 32 hex. */
const tagOf = (tagKey, id) => crypto.createHmac('sha256', tagKey).update(String(id)).digest('hex').slice(0, 32);
/** Prova de que este PC tem a chave-mestra (o servidor guarda só o SHA-256 dela). */
const keyProof = (master) => crypto.createHmac('sha256', subkey(master, 'prova')).update('nexo-tenho-a-chave').digest('base64url');

/** Argon2id de uma senha (assíncrono: não trava a janela). */
async function passwordKey(password, salt, params = ARGON) {
  const text = String(password || '');
  if (text.length < 8) throw Object.assign(new Error(t('sincronia.senhaPrecisaPeloMenos8')), { code: 'senha-curta' });
  return Buffer.from(await argon2idAsync(text, salt, { ...params, dkLen: 32 }));
}
const clampInt = (value, min, max) => Math.min(max, Math.max(min, Math.floor(Number(value)) || min));
async function wrapWithPassword(master, password, params = ARGON) {
  if (params.t < ARGON.t || params.m < ARGON.m) throw new Error(t('sincronia.parametrosArgon2idAbaixoMinimo'));
  const salt = crypto.randomBytes(16);
  const key = await passwordKey(password, salt, params);
  return { kdf: 'argon2id', t: params.t, m: params.m, p: params.p, salt: salt.toString('base64url'), box: encrypt(key, master, 'nexo-chave-mestra') };
}
async function unwrapWithPassword(wrapped, password) {
  if (wrapped?.kdf !== 'argon2id') throw new Error(t('sincronia.embrulhoSenhaDesconhecido'));
  // O arquivo diz os parâmetros, mas nunca abaixo do mínimo (um arquivo forjado não rebaixa o custo do Argon2id).
  const params = { t: clampInt(wrapped.t, ARGON.t, 10), m: clampInt(wrapped.m, ARGON.m, 262144), p: clampInt(wrapped.p, ARGON.p, 4) };
  const key = await passwordKey(password, Buffer.from(String(wrapped.salt), 'base64url'), params);
  try { return decrypt(key, wrapped.box, 'nexo-chave-mestra'); }
  catch { throw Object.assign(new Error(t('sincronia.senhaErrada')), { code: 'senha' }); }
}

/* ---------- PC novo: par ECDH P-384 e embrulho da chave-mestra para ele ---------- */
function deviceKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  return { publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'), privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url') };
}
const pubFrom = (b64) => crypto.createPublicKey({ key: Buffer.from(String(b64), 'base64url'), format: 'der', type: 'spki' });
const privFrom = (b64) => crypto.createPrivateKey({ key: Buffer.from(String(b64), 'base64url'), format: 'der', type: 'pkcs8' });
const boxKey = (secret, eph, to) => Buffer.from(crypto.hkdfSync('sha256', secret, Buffer.from(`${eph}|${to}`), Buffer.from('nexo:aprovar-pc'), 32));
/** Código curto (6 letras) para a pessoa comparar nos dois PCs antes de aprovar. */
const approvalCode = (publicKey) => crypto.createHash('sha256').update(String(publicKey)).digest().readUIntBE(0, 4).toString(32).toUpperCase().padStart(7, '0').slice(-6);

function wrapForDevice(master, devicePublicKey) {
  assertKey(master);
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  const ephPub = eph.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const secret = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: pubFrom(devicePublicKey) });
  return { eph: ephPub, box: encrypt(boxKey(secret, ephPub, devicePublicKey), master, 'nexo-aprovar-pc') };
}
function unwrapForDevice(wrapped, privateKey, publicKey) {
  const secret = crypto.diffieHellman({ privateKey: privFrom(privateKey), publicKey: pubFrom(wrapped.eph) });
  const key = decrypt(boxKey(secret, wrapped.eph, publicKey), wrapped.box, 'nexo-aprovar-pc');
  assertKey(key);
  return key;
}

/* ---------- Guardar a chave neste PC (cofre do sistema) ---------- */
function createKeyring({ fs, file, safeStorage }) {
  let memory = null;
  const cofre = vaultDe(safeStorage); // só assíncrono (0.11.18, item 23)
  return {
    async load() {
      if (memory) return memory;
      if (!(await cofre.disponivel())) return null;
      let raw;
      try { raw = await fs.readFile(file); } catch { return null; }
      try {
        const { texto, reselar } = await cofre.abrir(raw);
        memory = JSON.parse(texto);
        if (reselar) await this.save(memory).catch(() => {}); // a chave do sistema mudou: grava de novo
        return memory;
      } catch (e) { if (ehTemporario(e)) throw e; return null; } // chaveiro trancado: quem chamou avisa e não recria a chave
    },
    /** Guarda { master (base64url), devicePrivate?, devicePublic? }. Sem cofre: só na memória (persistent: false). */
    async save(data) {
      memory = data;
      if (!(await cofre.disponivel())) return { persistent: false };
      const tmp = `${file}.tmp`;
      await fs.writeFile(tmp, await cofre.selar(JSON.stringify(data)));
      await fs.rename(tmp, file);
      return { persistent: true };
    },
    async clear() { memory = null; await fs.rm(file, { force: true }).catch(() => {}); }
  };
}

module.exports = {
  ARGON, wordlist, randomKey, isKey, phraseFromKey, keyFromPhrase, subkey, encrypt, decrypt, encryptJson, decryptJson,
  tagOf, keyProof, wrapWithPassword, unwrapWithPassword, deviceKeyPair, approvalCode, wrapForDevice, unwrapForDevice, createKeyring
};
