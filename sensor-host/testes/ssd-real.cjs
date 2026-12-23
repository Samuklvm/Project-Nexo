/*
 * O caminho do SSD num Windows de verdade (.github/workflows/sensor-host.yml): a resposta sobre o atalho dos jogos bate com a do
 * fsutil, a fila é medida e o arquivo do teste some, mesmo com o coletor encerrado no meio.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile, spawn } = require('node:child_process');
const { doColetor } = require('../../electron/deep-scan/ssd.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function principal() {
  const { stdout } = await rodar(EXE, ['--ssd-path'], { windowsHide: true, timeout: 20000 });
  console.log(stdout);
  const { volumes } = doColetor(stdout);
  assert.ok(volumes.some((v) => v.letra === 'C'));
  for (const v of volumes) {
    const dito = await rodar(systemTool('fsutil.exe'), ['bypassio', 'state', '/v', `${v.letra}:\\`], { windowsHide: true }).then((r) => r.stdout, (erro) => `${erro.stdout}${erro.message}`);
    console.log(v, '\n', dito);
    assert.equal(v.livre === null, !/BypassIo on/i.test(dito), 'o Nexo só fica sem resposta quando o fsutil também fica');
    if (v.livre === true) assert.match(dito, /is currently supported/i);
    if (v.livre === false) assert.doesNotMatch(dito, /is currently supported/i);
    if (v.driver) assert.ok(dito.toLowerCase().includes(v.driver.toLowerCase()), `${v.driver} é quem o fsutil também aponta`);
  }

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ssd-'));
  const inicio = Date.now();
  const medido = doColetor((await rodar(EXE, ['--ssd-path', pasta, '256'], { windowsHide: true, timeout: 45000 })).stdout);
  console.log(`em ${Date.now() - inicio} ms:`, medido.fila, medido.jogo);
  assert.deepEqual(medido.fila.map((p) => p.juntas), [1, 2, 4, 8, 16, 32]);
  assert.ok(medido.fila.every((p) => p.meio >= 10 && p.pior >= p.meio), 'abaixo de 10 µs seria a memória do Windows, não o disco');
  assert.ok(medido.jogo.mbs > 0);
  assert.deepEqual(fs.readdirSync(pasta), []);

  const cortado = spawn(EXE, ['--ssd-path', pasta, '256'], { stdio: 'ignore', windowsHide: true });
  await esperar(2500);
  assert.equal(fs.readdirSync(pasta).length, 1, 'o teste estava no meio');
  cortado.kill();
  // Quem apaga é o Windows, quando as leituras que já estavam no disco terminam: num disco lento, passa de 1 s.
  for (let i = 0; i < 100 && fs.readdirSync(pasta).length; i += 1) await esperar(200);
  assert.deepEqual(fs.readdirSync(pasta), [], 'encerrado no meio, o arquivo some do mesmo jeito');
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
