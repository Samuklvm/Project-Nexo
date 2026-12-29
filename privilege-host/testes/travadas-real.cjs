/*
 * O vigia de travadas num Windows de verdade (só no CI, .github/workflows/privilege-host.yml), pelo mesmo caminho do app:
 * electron/windows/etw-ram.cjs → serviço instalado → eventos do Windows. Confere que as marcas chegam com a hora certa, que
 * os drivers têm nome, quanto o vigia custa e que nada fica aberto no Windows depois.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { createBroker } = require('../../electron/broker/broker-client.cjs');
const { createEtwRam } = require('../../electron/windows/etw-ram.cjs');

const SYSTEM32 = path.join(process.env.SystemRoot, 'System32');
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const aberta = async (nome) => (await run(path.join(SYSTEM32, 'logman.exe'), ['query', nome, '-ets'])).code === 0;
const abertas = async () => [await aberta('NexoTravadas-Nucleo'), await aberta('NexoTravadas-Partes')];

const doWhoami = (m) => m.tipo === 'programa' && /^whoami\.exe$/i.test(m.quem);
const VEZES = 150;

async function principal() {
  const broker = createBroker({ net, run });
  const pedidos = [];
  const pedir = async (args) => { const em = Date.now(); const r = await broker.pedir('stutter-watch', args, { timeout: 8000, guardada: true }); pedidos.push({ ms: Date.now() - em, ...r, marcas: r.marcas?.length }); return r; };
  const marcas = [];
  const vigia = createEtwRam({ pedir, marcas: { comecar() {}, marcar: (m) => marcas.push(m) } });
  assert.deepEqual(await abertas(), [false, false]);
  vigia.entrar(process.pid);
  await vigia.colher();
  assert.deepEqual(await abertas(), [true, true], JSON.stringify(pedidos));

  const antes = Date.now();
  execFileSync(path.join(SYSTEM32, 'whoami.exe'));
  const depois = Date.now();
  const arquivo = path.join(os.tmpdir(), 'nexo-travadas.bin');
  const fd = fs.openSync(arquivo, 'w');
  for (let i = 0; i < 16; i += 1) fs.writeSync(fd, Buffer.alloc(4 * 1024 * 1024, i));
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.rmSync(arquivo);
  const pedido = Date.now();
  await vigia.colher();
  console.log(`marcas em ${Date.now() - pedido} ms; estado:`, vigia.estado());
  const programa = marcas.find(doWhoami);
  assert.ok(programa, `o programa que abriu não virou marca: ${JSON.stringify(marcas)}`);
  console.log('hora da marca:', programa.at - antes, 'ms depois do começo;', depois - programa.at, 'ms antes do fim');
  assert.ok(programa.at >= antes - 50 && programa.at <= depois + 50, 'a hora do evento é a do relógio do app');
  assert.ok(vigia.estado().entrega < 2500, 'as duas sessões chegaram até a hora do pedido');
  assert.ok(vigia.estado().eventos > 100, 'os eventos do núcleo chegam');
  assert.match(vigia.estado().pior.quem, /\.(sys|exe)$/i, 'os drivers têm nome');

  // A resposta tem que trazer o que acabou de acontecer, sempre: um evento que só chega no pedido seguinte fica fora da travada.
  const atrasadas = [];
  const gastos = [];
  for (let vez = 0; vez < VEZES; vez += 1) {
    const daqui = marcas.length;
    execFileSync(path.join(SYSTEM32, 'whoami.exe'));
    await vigia.colher();
    gastos.push(vigia.estado().cpu);
    if (!marcas.slice(daqui).some(doWhoami)) atrasadas.push(vez);
  }
  await vigia.colher();
  const chegaram = marcas.filter(doWhoami).length;
  console.log(`${VEZES} vezes: ${atrasadas.length} atrasadas (${atrasadas.join(', ')}), ${chegaram} de ${VEZES + 1} chegaram no fim`);
  assert.deepEqual([atrasadas.length, chegaram], [0, VEZES + 1]);

  await espera(45000);
  await vigia.colher();
  console.log('depois de 45 s:', vigia.estado(), 'pedidos:', pedidos.map((p) => p.ms));
  console.log('marcas:', JSON.stringify(marcas.slice(-40)));
  assert.equal(marcas.filter(doWhoami).length, VEZES + 1, 'uma marca não chega duas vezes');
  // O Windows conta o gasto em fatias de 15,6 ms: num pedido de 1 s, uma fatia só já vale 0,4% deste PC de 4 núcleos, e o
  // mesmo trabalho lê 0, 0,4 ou 0,8. Quem responde pelo teto é a média de todos os pedidos com trabalho.
  gastos.push(vigia.estado().cpu);
  const media = gastos.reduce((soma, gasto) => soma + gasto, 0) / gastos.length;
  console.log('gasto do vigia: média', media.toFixed(3), '%, maior', Math.max(...gastos), '% do processador');
  assert.ok(media > 0, 'o gasto do vigia não foi medido');
  assert.ok(media < 0.5, `o vigia gastou ${media}% do processador`);
  assert.equal(vigia.estado().leve, false);

  vigia.sair();
  await espera(2000);
  assert.deepEqual(await abertas(), [false, false], 'saiu do jogo: fecha na hora');
  // O app caiu com o jogo aberto: o serviço percebe sozinho.
  await pedir({ on: true, pid: process.pid, since: 0 });
  assert.deepEqual(await abertas(), [true, true]);
  await espera(42000);
  assert.deepEqual(await abertas(), [false, false], 'sem pedido por 30 s, para sozinho');
  // E, se o serviço parar com ele ligado, a sessão também não sobra.
  await pedir({ on: true, pid: process.pid, since: 0 });
  await run(path.join(SYSTEM32, 'sc.exe'), ['stop', 'NexoBroker']);
  await espera(4000);
  assert.deepEqual(await abertas(), [false, false], 'o serviço fecha o que abriu ao parar');
  await run(path.join(SYSTEM32, 'sc.exe'), ['start', 'NexoBroker']);
}

principal().then(() => { console.log('ok'); process.exit(0); }, (erro) => { console.error(erro); process.exit(1); });
