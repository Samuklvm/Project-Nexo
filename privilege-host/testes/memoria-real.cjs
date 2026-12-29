/*
 * A memória de espera num Windows de verdade (só no CI, .github/workflows/privilege-host.yml), pelo serviço instalado: com
 * folga ele não mexe em nada; com a memória cheia de arquivos guardados, ela volta a ficar livre. O PC do CI às vezes já
 * chega aqui cheio, por causa da compilação: aí a primeira limpeza é a prova, e a folga é conferida depois dela.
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
const POWERSHELL = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const emGB = (m) => m && Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number((v / GB).toFixed(3))]));

/** Ocupa metade da memória de verdade e enche o resto de arquivo já lido, até o serviço achar que é a hora. */
async function encher(pedir) {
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
  assert.ok(presos.every((b, i) => b[0] === (i + 1) % 256 && b.at(-1) === (i + 1) % 256), 'nenhum programa perdeu o que estava usando');
  return cheia;
}

async function principal() {
  const broker = createBroker({ net, run });
  const pedir = () => broker.pedir('memory-standby');
  const primeira = await pedir();
  console.log('ao chegar:', primeira.limpou, primeira.motivo, emGB(primeira.antes), '→', emGB(primeira.depois));
  const cheia = primeira.limpou ? primeira : await encher(pedir);
  assert.ok(cheia, 'a memória não chegou a encher');
  if (cheia !== primeira) console.log('cheia:', cheia.limpou, emGB(cheia.antes), '→', emGB(cheia.depois));
  assert.equal(cheia.limpou, true);
  assert.equal(precisaLimpar(cheia.antes), true, 'o app e o serviço fazem a mesma conta');
  assert.ok(cheia.depois.livre > cheia.antes.livre + GB, 'o que estava em espera ficou livre');

  // Outros programas usam a memória no meio da conta (o Windows Update, 2 GB em segundos): a leitura do serviço cabe entre
  // a do Windows de antes e a de depois dela.
  const contador = async () => Number((await run(POWERSHELL, ['-NoProfile', '-Command', '(Get-CimInstance Win32_PerfRawData_PerfOS_Memory).FreeAndZeroPageListBytes'])).stdout.trim());
  const antes = await contador();
  const folga = await pedir();
  const depois = await contador();
  assert.deepEqual([folga.ok, folga.limpou, folga.motivo], [true, false, 'folga']);
  assert.ok(Math.abs(folga.antes.total - os.totalmem()) < 0.1 * GB);
  console.log('livre pelo serviço:', emGB(folga.antes), 'pelo contador do Windows, antes e depois:', (antes / GB).toFixed(3), (depois / GB).toFixed(3));
  assert.ok(folga.antes.livre > Math.min(antes, depois) - GB && folga.antes.livre < Math.max(antes, depois) + GB, 'a memória livre é a mesma que o Windows conta');
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
