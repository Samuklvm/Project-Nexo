/*
 * A memória de espera num Windows de verdade (só no CI, .github/workflows/privilege-host.yml), pelo serviço instalado: com
 * folga ele não mexe em nada; com a memória cheia de arquivos guardados, ela volta a ficar livre.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createBroker } = require('../../electron/broker/broker-client.cjs');
const { precisaLimpar } = require('../../electron/perf/memoria-de-espera.cjs');

const GB = 1024 ** 3;
const BLOCO = 64 * 1024 * 1024;
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const emGB = (m) => m && Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number((v / GB).toFixed(2))]));

async function principal() {
  const broker = createBroker({ net, run });
  const pedir = () => broker.pedir('memory-standby');
  const folga = await pedir();
  console.log('com folga:', folga.limpou, folga.motivo, emGB(folga.antes));
  assert.deepEqual([folga.ok, folga.limpou, folga.motivo], [true, false, 'folga']);
  assert.ok(Math.abs(folga.antes.total - os.totalmem()) < 0.1 * GB);

  // Metade da memória ocupada de verdade, e o resto cheio de arquivo já lido.
  const presos = [];
  while (os.freemem() > os.totalmem() * 0.5) presos.push(Buffer.alloc(BLOCO * 4, presos.length + 1));
  const arquivo = path.join(os.tmpdir(), 'nexo-espera.bin');
  const fd = fs.openSync(arquivo, 'w');
  let cheia = null;
  try {
    const bloco = Buffer.alloc(BLOCO, 7);
    for (let i = 0; i < 400 && !cheia; i += 1) {
      fs.writeSync(fd, bloco);
      if (i % 8 !== 7) continue;
      fs.fsyncSync(fd);
      const agora = await pedir(); // o próprio serviço diz quanto há: enquanto sobra, ele responde "folga"
      if (agora.motivo !== 'folga') cheia = agora;
    }
  } finally { fs.closeSync(fd); fs.rmSync(arquivo, { force: true }); }
  assert.ok(cheia, 'a memória não chegou a encher');
  console.log('cheia:', cheia.limpou, emGB(cheia.antes), '→', emGB(cheia.depois));
  assert.equal(cheia.limpou, true);
  assert.equal(precisaLimpar(cheia.antes), true, 'o app e o serviço fazem a mesma conta');
  assert.ok(cheia.depois.livre > cheia.antes.livre + GB, 'o que estava em espera ficou livre');
  assert.ok(presos.every((b, i) => b[0] === (i + 1) % 256 && b.at(-1) === (i + 1) % 256), 'nenhum programa perdeu o que estava usando');
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
