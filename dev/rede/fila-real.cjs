/*
 * O teste da internet cheia contra uma fila de verdade (só no CI, .github/workflows/rede.yml): o kernel do Linux segura uma
 * "internet" de 40 Mbps e 20 ms num roteador entre este programa e dev/rede/servidor.cjs, cada um na sua rede.
 *
 *   node dev/rede/fila-real.cjs https://longe.teste:8443 ruim|boa
 *
 * "ruim" é um roteador com fila enorme; "boa", o mesmo com controle de fila (fq_codel), que é o que o Nexo aconselha.
 */
'use strict';

const assert = require('node:assert/strict');
const { createCarga } = require('../../electron/net/carga.cjs');
const { nivel, subida } = require('../../electron/net/rpm.cjs');

const [base, fila] = process.argv.slice(2);
createCarga()({ base }).then((r) => {
  console.log(fila, JSON.stringify(r), 'sobe', subida(r));
  assert.ok(r.parada.ping >= 18 && r.parada.ping < 60, 'o ping parado é o da rede');
  assert.ok(r.download.mbps > 28 && r.download.mbps < 44, 'a vazão do download é a da rede');
  assert.equal(nivel(r), fila === 'ruim' ? 'problema' : 'ok');
}).then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
