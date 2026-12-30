/*
 * Listas públicas da CDN (v0.11.18, item 57): as regras das flags e a Biblioteca de Métodos, copiadas do servidor a cada
 * 30 min, e o catálogo de IAs (0.11.19, item 54), lido do OpenRouter (.github/workflows/cdn.yml).
 * Os drivers que deram problema em vários PCs (0.11.21) saem do servidor, uma vez por dia (server/src/routes/drivers-mesh.js).
 * Os avisos por versão do Windows (item 61) saem de config/avisos-windows.json. Ler daqui não gasta pedido do servidor e, sem mudança, a resposta é 304 sem corpo.
 *
 *  - Fontes em ordem: a CDN do Nexo na Cloudflare; se ela falhar, o jsDelivr. A reserva pode estar 12 h atrasada, então
 *    só entra quando a cópia guardada neste PC já passou de um dia (ou não existe).
 *  - A cópia guardada vale sem internet. Lista fora do formato é ignorada: fica a anterior.
 *  - O pedido não leva nada do PC: nem código, nem versão, nem classe de hardware. Quem escolhe o que vale é o app.
 *
 *   createCdn({ fs, pasta, fetchImpl, now, fontes }) → { guardada(nome), ler(nome) } → documento ou null
 */
'use strict';

const path = require('node:path');
const Catalogo = require('../ia/catalogo.cjs');
const Malha = require('../drivers/malha.cjs');

const FONTES = ['https://nexo-cdn.nexo-device-care.workers.dev', 'https://cdn.jsdelivr.net/gh/Samuklvm/Project-Nexo@cdn'];
const DIA = 24 * 3600 * 1000;
const MAX_BYTES = 2 * 1024 * 1024;
const LISTAS = {
  'flags.json': (doc) => doc?.v === 1 && Array.isArray(doc.flags),
  'biblioteca.json': (doc) => doc?.v === 1 && Array.isArray(doc.itens) && Array.isArray(doc.revogados),
  'drivers.json': Malha.formato,
  'ai-catalog.json': Catalogo.formato,
  'avisos-windows.json': (doc) => doc?.v === 1 && Array.isArray(doc.avisos) && doc.avisos.every((a) => /^\d{4,6}(\.\d{1,6})?$/.test(a?.build) && Array.isArray(a.ajustes))
};

function createCdn({ fs, pasta, fetchImpl, now = Date.now, fontes = FONTES, timeoutMs = 15000 }) {
  const arquivo = (nome) => path.join(typeof pasta === 'function' ? pasta() : pasta, nome);

  function copia(nome) {
    try {
      const salvo = JSON.parse(fs.readFileSync(arquivo(nome), 'utf8'));
      return LISTAS[nome](salvo.doc) ? salvo : null;
    } catch { return null; } // primeira vez, ou arquivo estragado: baixa de novo
  }
  function guardar(nome, salvo) {
    try {
      fs.mkdirSync(path.dirname(arquivo(nome)), { recursive: true });
      fs.writeFileSync(`${arquivo(nome)}.tmp`, JSON.stringify(salvo));
      fs.renameSync(`${arquivo(nome)}.tmp`, arquivo(nome));
    } catch { /* disco cheio ou travado: a lista vale assim mesmo, só não fica guardada */ }
  }

  /** Uma fonte: o que guardar, ou null se ela não serviu. */
  async function baixar(fonte, nome, salvo) {
    const etag = salvo?.fonte === fonte ? salvo.etag : null;
    try {
      const response = await fetchImpl(`${fonte}/${nome}`, { cache: 'no-store', headers: { accept: 'application/json', ...(etag ? { 'if-none-match': etag } : {}) }, signal: AbortSignal.timeout(timeoutMs) });
      if (etag && response.status === 304) return { ...salvo, at: now() };
      if (!response.ok) return null;
      const texto = await response.text();
      if (texto.length > MAX_BYTES) return null;
      const doc = JSON.parse(texto);
      return LISTAS[nome](doc) ? { fonte, etag: response.headers.get('etag'), at: now(), doc } : null;
    } catch { return null; }
  }

  async function ler(nome) {
    const salvo = copia(nome);
    for (const [i, fonte] of fontes.entries()) {
      const idade = salvo ? now() - salvo.at : Infinity;
      if (i > 0 && idade >= 0 && idade < DIA) break;
      // eslint-disable-next-line no-await-in-loop -- a reserva só depois que a principal falhou
      const novo = await baixar(fonte, nome, salvo);
      if (novo) { guardar(nome, novo); return novo.doc; }
    }
    return salvo?.doc || null;
  }

  return { ler, guardada: (nome) => copia(nome)?.doc || null };
}

module.exports = { FONTES, LISTAS, createCdn };
