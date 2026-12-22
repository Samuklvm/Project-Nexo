/*
 * Sync 2.0, Plano 1: OneDrive, pasta do app (Microsoft Graph /me/drive/special/approot), item 65. Escopo
 * Files.ReadWrite.AppFolder: o Nexo só enxerga "Aplicativos/Nexo" no OneDrive da pessoa. Para quem usa conta Microsoft.
 * Arquivo acima de 4 MB (um estado grande) vai por sessão de envio em pedaços de 320 KiB × 10.
 */
'use strict';
const { authorized, dateOf } = require('./cloud-oauth.cjs');
const { t } = require('../../src/i18n.js');

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SIMPLE_MAX = 4 * 1024 * 1024;
const CHUNK = 320 * 1024 * 10;

function createOneDriveFiles({ oauth, fetch }) {
  let lastDate = null;
  async function call(url, init, what, { auth = true } = {}) {
    const response = auth ? await authorized(oauth, fetch, url, init) : await fetch(url, init);
    lastDate = dateOf(response) ?? lastDate;
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json())?.error?.message || ''; } catch { /* sem corpo */ }
      throw Object.assign(new Error(`OneDrive (${what}): ${detail || response.status}`), { status: response.status, permanent: response.status >= 400 && response.status < 500 && response.status !== 429 });
    }
    return response;
  }
  const pathOf = (name) => `${GRAPH}/me/drive/special/approot:/${encodeURIComponent(name)}:`;
  return {
    name: 'onedrive',
    async list() {
      const out = [];
      let url = `${GRAPH}/me/drive/special/approot/children?$select=id,name,size&$top=999`;
      while (url) {
        // eslint-disable-next-line no-await-in-loop -- páginas em sequência
        const data = await (await call(url, { method: 'GET' }, 'listar')).json();
        for (const item of data.value || []) if (!item.folder) out.push({ id: item.id, name: item.name, size: Number(item.size) || 0 });
        url = typeof data['@odata.nextLink'] === 'string' && data['@odata.nextLink'].startsWith(`${GRAPH}/`) ? data['@odata.nextLink'] : null;
      }
      return out;
    },
    async put(name, buffer) {
      if (buffer.length <= SIMPLE_MAX) {
        const data = await (await call(`${pathOf(name)}/content`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: buffer }, 'enviar')).json();
        return { id: data.id, name: data.name };
      }
      const session = await (await call(`${pathOf(name)}/createUploadSession`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) }, 'abrir envio')).json();
      if (!/^https:\/\/[^/]+\.(?:sharepoint\.com|onedrive\.com|live\.com|microsoft\.com)\//.test(String(session.uploadUrl || ''))) throw new Error(t('sincronia.onedriveEnderecoEstranho'));
      let data = null;
      for (let start = 0; start < buffer.length; start += CHUNK) {
        const part = buffer.subarray(start, Math.min(buffer.length, start + CHUNK));
        // A URL da sessão já autoriza o envio: o token da pessoa NÃO vai junto (regra da Microsoft).
        // eslint-disable-next-line no-await-in-loop -- pedaços em ordem
        const response = await call(session.uploadUrl, { method: 'PUT', headers: { 'content-range': `bytes ${start}-${start + part.length - 1}/${buffer.length}` }, body: part }, 'enviar pedaço', { auth: false });
        if (response.status === 200 || response.status === 201) data = await response.json();
      }
      return { id: data?.id, name: data?.name || name };
    },
    async get(id) { return Buffer.from(await (await call(`${GRAPH}/me/drive/items/${encodeURIComponent(id)}/content`, { method: 'GET' }, 'baixar')).arrayBuffer()); },
    async remove(id) { await call(`${GRAPH}/me/drive/items/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'apagar'); },
    async serverTime() { return lastDate; }
  };
}

module.exports = { createOneDriveFiles };
