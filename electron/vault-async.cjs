/*
 * Cofre do sistema, só assíncrono (0.11.18, itens 23 a 25). O Electron 46 tira o safeStorage síncrono
 * (isEncryptionAvailable / encryptString / decryptString); tudo no Nexo que cifra ou decifra passa por aqui, com
 * isAsyncEncryptionAvailable / encryptStringAsync / decryptStringAsync. A regra estática em security-static.test.cjs
 * recusa qualquer chamada síncrona no código.
 *
 *  - abrir(buf) -> { texto, reselar }: `reselar` (shouldReEncrypt) diz que a chave do sistema mudou; quem leu grava de
 *    novo com selar(). Dado gravado pelo síncrono antigo abre aqui também.
 *  - Chaveiro do Linux trancado ou fora do ar: o erro sai com code 'COFRE_TEMPORARIO' e uma frase clara. Quem lê
 *    NÃO pode gravar por cima depois disso (perderia o que está guardado); tenta de novo mais tarde.
 *  - envelope v2 (connections.bin e outros arquivos novos): JSON { v: 2, backend, keyEncrypted, data (base64) }.
 */
'use strict';

const { t } = require('../src/i18n.js');

const TEMPORARIO = /temporar|locked|unavailable|not available|no such interface|timed? ?out/i;
const cache = new WeakMap();

function erroTemporario(causa) {
  const e = new Error(t('sincronia.cofre.chaveiroSistemaEstaTrancadoOu'));
  e.code = 'COFRE_TEMPORARIO';
  e.cause = causa;
  return e;
}

/** O nome do cofre usado, para o envelope e o diagnóstico. */
function backendDe(safeStorage, platform) {
  if (platform === 'win32') return 'dpapi-async';
  if (platform === 'darwin') return 'keychain-async';
  let b = 'unknown';
  try { b = typeof safeStorage?.getSelectedStorageBackend === 'function' ? String(safeStorage.getSelectedStorageBackend()) : 'unknown'; } catch { /* antes do ready */ }
  if (b === 'basic_text') return 'texto-basico';
  if (b === 'gnome_libsecret') return 'secret-service-async';
  if (/^kwallet/.test(b)) return 'kwallet-async';
  return 'secret-service-async';
}

function createVault({ safeStorage, platform = process.platform } = {}) {
  const tem = (nome) => typeof safeStorage?.[nome] === 'function';
  // Pergunta sempre (depois da primeira, o Electron responde na hora): o chaveiro do Linux pode voltar ou sair.
  async function disponivel() {
    if (!tem('isAsyncEncryptionAvailable') || !tem('encryptStringAsync') || !tem('decryptStringAsync')) return false;
    try { return (await safeStorage.isAsyncEncryptionAvailable()) === true; } catch { return false; }
  }

  /** { disponivel, backend, fraco }: fraco = Linux sem chaveiro (o "cofre" é uma senha fixa, não protege de verdade). */
  async function estado() {
    const backend = backendDe(safeStorage, platform);
    return { disponivel: await disponivel(), backend, fraco: backend === 'texto-basico' };
  }

  async function selar(texto) {
    if (!(await disponivel())) throw Object.assign(new Error(t('sincronia.cofre.semCofreSistemaNestePc')), { code: 'SEM_COFRE' });
    try { return Buffer.from(await safeStorage.encryptStringAsync(String(texto))); } catch (e) {
      throw TEMPORARIO.test(String(e?.message || e)) ? erroTemporario(e) : e;
    }
  }

  async function abrir(buf) {
    if (!(await disponivel())) throw Object.assign(new Error(t('sincronia.cofre.semCofreSistemaNestePc')), { code: 'SEM_COFRE' });
    let r;
    try { r = await safeStorage.decryptStringAsync(Buffer.from(buf)); } catch (e) {
      throw TEMPORARIO.test(String(e?.message || e)) ? erroTemporario(e) : e;
    }
    if (r && typeof r === 'object' && r.isTemporarilyUnavailable === true) throw erroTemporario(null);
    const texto = typeof r === 'string' ? r : r?.result;
    if (typeof texto !== 'string') throw new Error(t('sincronia.cofre.cofreDevolveuValorInvalido'));
    return { texto, reselar: Boolean(r && r.shouldReEncrypt === true) };
  }

  /** Texto -> conteúdo de arquivo no envelope v2 (cifrado se houver cofre; senão texto puro marcado). */
  async function envelope(texto) {
    const cifrado = await disponivel();
    const data = cifrado ? await selar(texto) : Buffer.from(String(texto), 'utf8');
    return Buffer.from(JSON.stringify({ v: 2, backend: cifrado ? backendDe(safeStorage, platform) : 'nenhum', keyEncrypted: cifrado, data: data.toString('base64') }), 'utf8');
  }

  /**
   * Conteúdo de arquivo -> { texto, reselar, legado }. Lê o envelope v2 e também os formatos antigos (bytes cifrados
   * pelo síncrono ou texto puro). `legado` ou `reselar` = quem leu deve gravar de novo com envelope().
   */
  async function abrirEnvelope(raw) {
    const buf = Buffer.from(raw);
    let env = null;
    try { env = JSON.parse(buf.toString('utf8')); } catch { env = null; }
    if (env && env.v === 2 && typeof env.data === 'string') {
      const data = Buffer.from(env.data, 'base64');
      if (!env.keyEncrypted) return { texto: data.toString('utf8'), reselar: await disponivel(), legado: false };
      const r = await abrir(data);
      return { ...r, legado: false };
    }
    if (env && typeof env === 'object') return { texto: buf.toString('utf8'), reselar: true, legado: true }; // JSON puro antigo (sem cofre)
    const r = await abrir(buf); // bytes do encryptString antigo
    return { ...r, legado: true };
  }

  return { abrir, abrirEnvelope, backend: () => backendDe(safeStorage, platform), disponivel, envelope, estado, selar };
}

/** Um cofre por safeStorage (o mesmo objeto do Electron em todo o processo principal). */
function vaultDe(safeStorage, platform = process.platform) {
  if (!safeStorage || typeof safeStorage !== 'object') return createVault({ safeStorage: null, platform });
  if (!cache.has(safeStorage)) cache.set(safeStorage, createVault({ safeStorage, platform }));
  return cache.get(safeStorage);
}

const ehTemporario = (e) => e?.code === 'COFRE_TEMPORARIO';

module.exports = { backendDe, createVault, ehTemporario, vaultDe };
