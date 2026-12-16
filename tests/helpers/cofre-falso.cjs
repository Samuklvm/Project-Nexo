/*
 * safeStorage falso, só assíncrono (0.11.18): o mesmo formato do Electron 46 (isAsyncEncryptionAvailable,
 * encryptStringAsync, decryptStringAsync com { shouldReEncrypt, result }). `disponivel` pode ser uma função para o
 * teste ligar e desligar o cofre.
 */
function cofreFalso({ disponivel = true, cifrar = (s) => Buffer.from(`enc:${s}`), decifrar = (b) => String(b).replace(/^enc:/, ''), reselar = false } = {}) {
  const ok = typeof disponivel === 'function' ? disponivel : () => disponivel;
  return {
    isAsyncEncryptionAvailable: async () => Boolean(ok()),
    encryptStringAsync: async (s) => { if (!ok()) throw new Error('sem cofre'); return Buffer.from(cifrar(s)); },
    decryptStringAsync: async (b) => { if (!ok()) throw new Error('sem cofre'); return { shouldReEncrypt: Boolean(reselar), result: decifrar(Buffer.from(b)) }; }
  };
}
module.exports = { cofreFalso };
