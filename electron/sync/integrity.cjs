/*
 * Sync 2.0: conferência de integridade e auto-reparo (item 13).
 *
 * Os dois lados (este PC e o servidor) montam a mesma árvore de Merkle em 2 níveis sobre o que sabem: as folhas são
 * "etiqueta:HLC" de cada registro; 16 baldes pela primeira letra da etiqueta; a raiz junta os 16. Se a raiz bate, está
 * tudo igual. Se não bate, só os baldes diferentes são baixados e reenviados ("re-sync cirúrgico"), em vez de tudo.
 * SHA-256 aqui (o servidor da Cloudflare tem SHA-256 nativo); o BLAKE3 confere cada pacote (payload.cjs).
 */
'use strict';
const crypto = require('node:crypto');
const E2EE = require('./e2ee.cjs');

/** Ordem por unidade de código (igual em qualquer idioma do sistema: a mesma do servidor e da assinatura). */
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const BUCKETS = '0123456789abcdef'.split('');
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** [{ tag, hlc }] → { root, buckets: { '0': hash, ... } }. A mesma conta do servidor (server/src/routes/sync-v2.js). */
function merkle(leaves) {
  const groups = Object.fromEntries(BUCKETS.map((b) => [b, []]));
  for (const leaf of leaves) if (leaf && groups[String(leaf.tag)[0]]) groups[String(leaf.tag)[0]].push(`${leaf.tag}:${leaf.hlc}`);
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b, sha(groups[b].toSorted(byCodeUnit).join('\n'))]));
  return { root: sha(BUCKETS.map((b) => buckets[b]).join('')), buckets };
}

/** Folhas deste PC: só os dados (o cofre de contas é conferido à parte, inteiro). */
function localLeaves(store, tagKey) {
  return store.all().filter((record) => record.kind !== 'cofre').map((record) => ({ tag: E2EE.tagOf(tagKey, record.id), hlc: record.hlc, id: record.id }));
}

/** Baldes que diferem entre a árvore daqui e a do servidor. */
function diff(local, remote) {
  if (!remote?.buckets || local.root === remote.root) return [];
  return BUCKETS.filter((b) => local.buckets[b] !== remote.buckets[b]);
}

/**
 * Conferência completa. transport: { merkle(), pullBucket(b) → deltas }. applyDeltas(deltas): aplica (LWW).
 * Registros daqui que o servidor não tem (ou tem mais velhos) voltam para a fila. Devolve o relatório.
 */
async function verify({ store, keys, transport, applyDeltas }) {
  const before = localLeaves(store, keys.tag);
  const mine = merkle(before);
  const theirs = await transport.merkle();
  const buckets = diff(mine, theirs);
  let pulled = 0; let requeued = 0;
  for (const bucket of buckets) {
    // eslint-disable-next-line no-await-in-loop -- um balde por vez (poucos e pequenos)
    const remote = await transport.pullBucket(bucket);
    pulled += (await applyDeltas(remote)).applied;
    const serverHas = new Map(remote.map((delta) => [delta.tag, delta.hlc]));
    const resend = localLeaves(store, keys.tag).filter((leaf) => leaf.tag[0] === bucket && (!serverHas.has(leaf.tag) || serverHas.get(leaf.tag) < leaf.hlc));
    store.tx(() => { for (const leaf of resend) store.db.prepare('INSERT OR IGNORE INTO pending (id) VALUES (?)').run(leaf.id); });
    requeued += resend.length;
  }
  const after = merkle(localLeaves(store, keys.tag));
  return { ok: buckets.length === 0, checkedAt: Date.now(), records: before.length, divergentBuckets: buckets, pulled, requeued, root: after.root, serverRoot: theirs?.root || null };
}

module.exports = { BUCKETS, merkle, localLeaves, diff, verify };
