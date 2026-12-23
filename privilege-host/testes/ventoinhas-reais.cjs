/*
 * As ventoinhas da placa num Windows de verdade, pelo serviço instalado (só no CI, .github/workflows/privilege-host.yml). O
 * driver é de mentira (nvml-falsa.c) e guarda o giro num arquivo, então dá para ver quem devolve as ventoinhas quando o jogo
 * fecha, quando o app some, quando o serviço para e quando ele é morto na hora.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createBroker } = require('../../electron/broker/broker-client.cjs');
const { createVentoinhas } = require('../../electron/perf/ventoinhas.cjs');

const SYSTEM32 = path.join(process.env.SystemRoot, 'System32');
const PASTA = 'C:\\nexo-nvml';
const DLL = path.join(SYSTEM32, 'nvml.dll');
const FALSA = path.join(__dirname, 'nvml-falsa.dll'); // o fluxo do CI compila aqui, a partir de nvml-falsa.c
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const sc = (acao) => run(path.join(SYSTEM32, 'sc.exe'), [acao, 'NexoBroker']);
const rodando = async () => /RUNNING/.test((await sc('query')).stdout);
const calor = (graus) => fs.writeFileSync(path.join(PASTA, 'calor.txt'), String(graus));

/** [modo, giro] de cada ventoinha; modo 0 é a placa mandando. O serviço pode estar gravando neste instante. */
async function placa() {
  for (let i = 0; i < 50; i += 1) {
    try { const n = fs.readFileSync(path.join(PASTA, 'estado.txt'), 'utf8').trim().split(' ').map(Number); if (n.length === 4) return [n.slice(0, 2), n.slice(2)]; } catch { /* tenta de novo */ }
    await espera(10);
  }
  throw new Error('estado.txt não abriu');
}
/** Quantos ms até a placa voltar a mandar nas duas; null se não voltou no prazo. */
async function devolvidaEm(prazo) {
  const inicio = Date.now();
  while (Date.now() - inicio < prazo) {
    if ((await placa()).every(([modo]) => modo === 0)) return Date.now() - inicio;
    await espera(100);
  }
  return null;
}
async function reiniciar(meio) {
  await sc('stop');
  for (let i = 0; i < 40 && !/STOPPED/.test((await sc('query')).stdout); i += 1) await espera(250);
  meio();
  await sc('start');
  for (let i = 0; i < 40 && !await rodando(); i += 1) await espera(250);
}

async function principal() {
  fs.mkdirSync(PASTA, { recursive: true });
  fs.writeFileSync(path.join(PASTA, 'estado.txt'), '0 30 0 30');
  calor(65);
  const broker = createBroker({ net, run });
  const pedir = (on) => broker.pedir('gpu-fans', { on });
  assert.deepEqual(((r) => [r.ok, r.motivo])(await pedir(true)), [true, 'sem-nvidia'], 'sem o driver da NVIDIA, nada acontece');
  await reiniciar(() => fs.copyFileSync(FALSA, DLL));

  const cuidado = createVentoinhas({ ligado: () => true, pedir });
  await cuidado.comecou({ pid: 1, name: 'Jogo' });
  console.log('com o jogo aberto:', cuidado.ultimo(), await placa());
  assert.deepEqual(await placa(), [[1, 65], [1, 65]]);
  calor(80);
  await espera(4500);
  assert.deepEqual(await placa(), [[1, 100], [1, 100]], 'esquentou: 100% em duas rodadas');
  await cuidado.terminou();
  assert.deepEqual((await placa()).map(([modo]) => modo), [0, 0], 'o jogo fechou');

  await pedir(true);
  fs.writeFileSync(path.join(PASTA, 'calor.txt'), 'sem leitura');
  const semLeitura = await devolvidaEm(6000);
  assert.ok(semLeitura !== null, 'sem temperatura, a placa volta a mandar');
  assert.equal((await pedir(true)).motivo, 'sem-leitura');
  await pedir(false);
  calor(65);

  await pedir(true);
  const semApp = await devolvidaEm(45000);
  assert.ok(semApp !== null && semApp > 20000, `o app sumiu: devolvida em ${semApp} ms`);

  await pedir(true);
  assert.deepEqual((await placa()).map(([modo]) => modo), [1, 1]);
  assert.equal((await run(path.join(SYSTEM32, 'taskkill.exe'), ['/F', '/IM', 'Nexo.PrivilegeHost.exe'])).code, 0);
  assert.deepEqual((await placa()).map(([modo]) => modo), [1, 1], 'morto na hora, ninguém devolveu ainda');
  const morto = await devolvidaEm(30000);
  assert.ok(morto !== null, 'o Windows abriu o serviço de novo, e ele devolveu');
  assert.ok(await rodando());

  for (let i = 0; i < 40; i += 1) { try { await pedir(true); break; } catch { await espera(250); } }
  assert.deepEqual((await placa()).map(([modo]) => modo), [1, 1]);
  await sc('stop');
  const parado = await devolvidaEm(8000);
  assert.ok(parado !== null, 'o serviço devolve ao parar');
  await reiniciar(() => fs.rmSync(DLL));
  fs.rmSync(PASTA, { recursive: true });
  console.log('devolvidas em ms:', { semLeitura, semApp, morto, parado });
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
