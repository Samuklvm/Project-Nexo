/*
 * O teste da internet cheia contra a Cloudflare (só no CI, .github/workflows/rede.yml), com um teto pequeno. Se o servidor
 * recusar ou a rede do CI não deixar, avisa e não reprova: isso não diz nada sobre o Nexo.
 */
'use strict';

const assert = require('node:assert/strict');
const { createCarga } = require('../../electron/net/carga.cjs');

createCarga({ teto: { download: 60e6, envio: 30e6 }, passoMs: 500 })().then((r) => {
  console.log(JSON.stringify(r));
  assert.ok(r.parada.ping > 0 && r.download.mbps > 0 && r.envio.mbps > 0);
}, (erro) => { console.log(`::warning::a Cloudflare não respondeu ao teste: ${erro.code || erro.message}`); }).then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
