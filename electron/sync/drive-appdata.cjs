/*
 * Sync 2.0, Plano 1: Google Drive, pasta oculta do app (appDataFolder), item 64. Escopo drive.appdata ("não
 * sensível" para o Google: sem a auditoria CASA). A pasta não aparece no Drive da pessoa e só o Nexo enxerga.
 * Custo zero: a cota do Drive é a da própria pessoa; a API REST padrão aguenta muito mais que o sync usa.
 *
 * Arquivos: ver file-transport.cjs (lotes e estados .nxb, já cifrados ponta a ponta antes de sair do PC).
 */
'use strict';
const { authorized, dateOf } = require('./cloud-oauth.cjs');

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

function createDriveFiles({ oauth, fetch }) {
  let lastDate = null;
  async function call(url, init, what) {
    const response = await authorized(oauth, fetch, url, init);
    lastDate = dateOf(response) ?? lastDate;
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json())?.error?.message || ''; } catch { /* sem corpo */ }
      throw Object.assign(new Error(`Google Drive (${what}): ${detail || response.status}`), { status: response.status, offline: false, permanent: response.status >= 400 && response.status < 500 && response.status !== 429 });
    }
    return response;
  }
  return {
    name: 'drive',
    async list() {
      const out = [];
      let page = null;
      do {
        const params = new URLSearchParams({ spaces: 'appDataFolder', fields: 'nextPageToken,files(id,name,size)', pageSize: '1000', orderBy: 'createdTime' });
        if (page) params.set('pageToken', page);
        // eslint-disable-next-line no-await-in-loop -- páginas em sequência
        const data = await (await call(`${API}?${params}`, { method: 'GET' }, 'listar')).json();
        for (const file of data.files || []) out.push({ id: file.id, name: file.name, size: Number(file.size) || 0 });
        page = data.nextPageToken || null;
      } while (page);
      return out;
    },
    /** Envio "multipart": metadados (nome, pasta appDataFolder) + conteúdo, num pedido só. */
    async put(name, buffer) {
      const boundary = `nexo${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
      const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`);
      const body = Buffer.concat([head, buffer, Buffer.from(`\r\n--${boundary}--`)]);
      const data = await (await call(`${UPLOAD}?uploadType=multipart&fields=id,name,size`, { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body }, 'enviar')).json();
      return { id: data.id, name: data.name };
    },
    async get(id) { return Buffer.from(await (await call(`${API}/${encodeURIComponent(id)}?alt=media`, { method: 'GET' }, 'baixar')).arrayBuffer()); },
    async remove(id) { await call(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'apagar'); },
    async serverTime() { return lastDate; }
  };
}

module.exports = { createDriveFiles };
