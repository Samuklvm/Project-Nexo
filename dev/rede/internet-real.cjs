/*
 * O teste da internet cheia contra a Cloudflare (só no CI, .github/workflows/rede.yml), igual ao que a pessoa roda. Rede fora do ar ou
 * servidor recusando (429, 5xx) só avisa: isso não diz nada sobre o Nexo. Qualquer outra falha reprova, porque é o que a pessoa
 * veria (foi assim que o endereço sem HTTP/2 apareceu).
 */
'use strict';

const assert = require('node:assert/strict');
const { createCarga } = require('../../electron/net/carga.cjs');

const DE_FORA = /^(?:ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|sem-resposta|resposta-(?:429|5\d\d))$/;
createCarga()().then((r) => {
  console.log(JSON.stringify(r));
  for (const n of [r.parada.ping, r.download.mbps, r.download.ping, r.download.rpm, r.envio.mbps, r.envio.ping, r.envio.rpm]) assert.ok(n > 0);
  assert.ok(r.parada.ping < 60, 'o tempo gasto no servidor saiu do ping');
}, (erro) => {
  const motivo = String(erro.code || erro.message);
  if (!DE_FORA.test(motivo)) throw erro;
  console.log(`::warning::a Cloudflare não respondeu ao teste: ${motivo}`);
}).then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
