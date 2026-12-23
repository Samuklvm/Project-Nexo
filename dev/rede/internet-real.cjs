/*
 * O teste da internet cheia contra a Cloudflare (só no CI, .github/workflows/rede.yml), com um teto pequeno. Rede fora do ar ou
 * servidor recusando (429, 5xx) só avisa: isso não diz nada sobre o Nexo. Qualquer outra falha reprova, porque é o que a pessoa
 * veria (foi assim que o endereço sem HTTP/2 apareceu).
 */
'use strict';

const assert = require('node:assert/strict');
const { createCarga } = require('../../electron/net/carga.cjs');

const DE_FORA = /^(?:ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|sem-resposta|resposta-(?:429|5\d\d))$/;
createCarga({ teto: { download: 60e6, envio: 30e6 }, passoMs: 500 })().then((r) => {
  console.log(JSON.stringify(r));
  assert.ok(r.parada.ping > 0 && r.download.mbps > 0 && r.envio.mbps > 0);
}, (erro) => {
  const motivo = String(erro.code || erro.message);
  if (!DE_FORA.test(motivo)) throw erro;
  console.log(`::warning::a Cloudflare não respondeu ao teste: ${motivo}`);
}).then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
