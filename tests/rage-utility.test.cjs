'use strict';

// Fatia 18.1c (v0.11.18, itens 1 a 3): utilityProcess, MessageChannelMain e pool de workers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
const { tamanhoPool, createWorkerPool } = require('../electron/runtime/worker-pool.cjs');
const Tarefas = require('../electron/runtime/utility-tarefas.cjs');
const { instalar } = require('../electron/runtime/utility-servico.cjs');
const { createUtilityHost, MAX_QUEDAS } = require('../electron/runtime/utility-host.cjs');
const { PADROES, createFlagsLocais, limpar } = require('../electron/runtime/flags-locais.cjs');
const { criarCliente } = require('../src/runtime/utility-canal.js');

const WORKER = path.join(raiz, 'electron', 'workers', 'tarefa.cjs');
const tique = () => new Promise((r) => setImmediate(r));

// Uma "porta" no formato do Electron: on('message', ({ data, ports }) => …) e postMessage(data, ports).
function parDePortas() {
  const a = new EventEmitter();
  const b = new EventEmitter();
  a.postMessage = (data, ports = []) => setImmediate(() => b.emit('message', { data, ports }));
  b.postMessage = (data, ports = []) => setImmediate(() => a.emit('message', { data, ports }));
  a.close = () => b.emit('close');
  b.close = () => a.emit('close');
  return [a, b];
}

test('pool: teto min(núcleos || 4, 8), nunca menos de 1', () => {
  assert.equal(tamanhoPool(undefined), 4);
  assert.equal(tamanhoPool(0), 4);
  assert.equal(tamanhoPool(1), 1);
  assert.equal(tamanhoPool(6), 6);
  assert.equal(tamanhoPool(32), 8);
  assert.equal(createWorkerPool({ arquivo: WORKER, tamanho: 64 }).stats().tamanho, 8);
});

test('pool: workers de verdade, sob demanda, no máximo o teto ao mesmo tempo', async () => {
  const pool = createWorkerPool({ arquivo: WORKER, tamanho: 2 });
  try {
    assert.equal(pool.stats().vivos, 0); // ninguém nasce sem trabalho
    const valores = Array.from({ length: 1000 }, (_, i) => i + 1);
    const tarefas = Array.from({ length: 8 }, () => pool.executar('estatistica.resumo', { valores }));
    assert.ok(pool.stats().vivos <= 2);
    const resultados = await Promise.all(tarefas);
    for (const r of resultados) { assert.equal(r.n, 1000); assert.equal(r.p50, 500.5); assert.equal(r.max, 1000); }
    const idx = await pool.executar('serie.lttb', { xs: valores, ys: valores.map((v) => Math.sin(v)), limite: 50 });
    assert.equal(idx.length, 50);
    await assert.rejects(pool.executar('nao.existe', {}), /tarefa desconhecida/);
    assert.equal(pool.stats().falhas, 1);
  } finally {
    await pool.fechar();
  }
  await assert.rejects(pool.executar('ping'), /pool fechado/);
});

test('pool: worker que cai é trocado e a tarefa dele falha (não fica pendurada)', async () => {
  let criados = 0;
  const criar = () => {
    criados += 1;
    const w = new EventEmitter();
    const primeiro = criados === 1;
    w.postMessage = ({ id }) => setImmediate(() => (primeiro ? w.emit('error', new Error('caiu')) : w.emit('message', { id, ok: true, valor: 7 })));
    w.terminate = () => {};
    return w;
  };
  const pool = createWorkerPool({ arquivo: 'x', tamanho: 1, criar });
  await assert.rejects(pool.executar('ping'), /caiu/);
  assert.equal(await pool.executar('ping'), 7);
  assert.equal(criados, 2);
  await pool.fechar();
});

test('tarefas: resumo, CUSUM do Cortex, LTTB e o limiar do que vai para o pool', () => {
  const r = Tarefas.resumo({ valores: [3, 1, 2, null, 'x', 4] });
  assert.deepEqual([r.n, r.media, r.p50, r.min, r.max], [4, 2.5, 2.5, 1, 4]);
  assert.equal(Tarefas.resumo({ valores: [] }).p95, null);
  const serie = Array.from({ length: 200 }, (_, i) => (i < 120 ? 50 + (i % 3) : 62));
  const alarmes = Tarefas.cusum({ valores: serie, warmup: 60 });
  assert.ok(alarmes.length >= 1 && alarmes[0].dir === 'sobe' && alarmes[0].i >= 120);
  assert.deepEqual([...Tarefas.lttb({ xs: [0, 1, 2, 3, 4, 5], ys: [0, 5, 1, 9, 2, 3], limite: 4 })], [0, 1, 3, 5]);
  assert.equal(Tarefas.pesada('estatistica.resumo', { valores: new Array(Tarefas.LIMIAR_PESADA) }), true);
  assert.equal(Tarefas.pesada('estatistica.resumo', { valores: [1, 2] }), false);
  assert.equal(Tarefas.pesada('ping', { valores: new Array(Tarefas.LIMIAR_PESADA) }), false);
  assert.throws(() => Tarefas.rodar('__proto__', {}), /desconhecida/);
  assert.throws(() => Tarefas.rodar('toString', {}), /desconhecida/);
});

test('serviço do utilityProcess: RPC, canal direto com a tela e saída limpa', async () => {
  const [principal, filho] = parDePortas();
  const usadas = [];
  const pool = { executar: async (t, d) => { usadas.push(t); return Tarefas.rodar(t, d); }, fechar: async () => { usadas.push('fechou'); } };
  let saiu = false;
  const servico = instalar(filho, { pool, sair: () => { saiu = true; } });
  const respostas = [];
  principal.on('message', ({ data }) => respostas.push(data));

  principal.postMessage({ tipo: 'rpc', id: 1, tarefa: 'estatistica.resumo', dados: { valores: [1, 2, 3] } });
  principal.postMessage({ tipo: 'rpc', id: 2, tarefa: 'estatistica.resumo', dados: { valores: new Array(Tarefas.LIMIAR_PESADA).fill(1) } });
  principal.postMessage({ tipo: 'rpc', id: 3, tarefa: 'nada' });
  for (let i = 0; i < 6; i += 1) await tique();
  assert.deepEqual(respostas.map((r) => [r.tipo, r.id, r.ok]), [['rpc', 1, true], ['rpc', 2, true], ['rpc', 3, false]]);
  assert.equal(respostas[0].valor.p50, 2);
  assert.deepEqual(usadas, ['estatistica.resumo']); // só a grande foi para o pool

  const [tela, lado] = parDePortas();
  const daTela = [];
  tela.on('message', ({ data }) => daTela.push(data));
  principal.postMessage({ tipo: 'canal' }, [lado]);
  for (let i = 0; i < 3; i += 1) await tique();
  assert.equal(servico.canais(), 1);
  tela.postMessage({ id: 9, tarefa: 'ping' });
  for (let i = 0; i < 3; i += 1) await tique();
  assert.equal(daTela[0].id, 9);
  assert.equal(daTela[0].valor.pong, true);

  principal.postMessage({ tipo: 'fim' });
  for (let i = 0; i < 4; i += 1) await tique();
  assert.ok(saiu);
  assert.ok(usadas.includes('fechou'));
});

// Um utilityProcess de mentira: um EventEmitter ligado ao serviço de verdade, que pode "cair".
function forkFalso(registro) {
  return (entrada, args, opcoes) => {
    const [principal, filho] = parDePortas();
    const proc = new EventEmitter();
    proc.pid = 1000 + registro.length;
    proc.postMessage = (data, ports) => principal.postMessage(data, ports);
    proc.kill = () => proc.emit('exit', 0);
    principal.on('message', ({ data }) => proc.emit('message', data));
    instalar(filho, { sair: () => proc.emit('exit', 0) });
    registro.push({ entrada, opcoes, proc });
    return proc;
  };
}

test('host: flag desligada roda aqui; ligada, roda no processo auxiliar', async () => {
  const registro = [];
  let ligada = false;
  const host = createUtilityHost({ fork: forkFalso(registro), entrada: 'utility.cjs', ligado: () => ligada });
  assert.equal(host.iniciar(), false);
  assert.equal((await host.chamar('estatistica.resumo', { valores: [5, 7] })).media, 6);
  assert.equal(registro.length, 0);
  assert.equal(host.status().modo, 'local');

  ligada = true;
  assert.equal((await host.chamar('ping')).pong, true);
  assert.equal(registro.length, 1);
  assert.equal(registro[0].opcoes.serviceName, 'Nexo Utility');
  assert.equal(host.status().modo, 'utility');
  await assert.rejects(host.chamar('nada'), /tarefa desconhecida/);
  host.parar();
});

test('host: queda roda o pendente aqui, reinicia com espera crescente e desiste depois de 3 em 1 minuto', async () => {
  const registro = [];
  const esperas = [];
  const eventos = [];
  let t = 0;
  const host = createUtilityHost({
    fork: forkFalso(registro), entrada: 'utility.cjs', ligado: () => true, now: () => t,
    aoEvento: (tipo) => eventos.push(tipo),
    agendar: (fn, ms) => { if (ms <= 8000) { esperas.push(ms); setImmediate(fn); } return { unref() {} }; }
  });
  host.iniciar();
  const pendente = host.chamar('estatistica.resumo', { valores: [1, 3] });
  registro[0].proc.emit('exit', 1); // cai antes de responder
  assert.equal((await pendente).media, 2); // rodou aqui
  for (let i = 0; i < 3; i += 1) await tique();
  assert.equal(registro.length, 2);
  t += 1000; registro[1].proc.emit('exit', 1);
  for (let i = 0; i < 3; i += 1) await tique();
  t += 1000; registro[2].proc.emit('exit', 1);
  for (let i = 0; i < 3; i += 1) await tique();
  assert.deepEqual(esperas, [1000, 2000]);
  assert.equal(registro.length, MAX_QUEDAS);
  assert.ok(host.status().desistiu);
  assert.deepEqual(eventos.filter((e) => e !== 'subiu'), ['caiu', 'caiu', 'caiu', 'desistiu']);
  assert.equal((await host.chamar('ping')).pong, true); // depois de desistir, tudo roda aqui
  assert.equal(host.status().modo, 'local');
});

test('host: tarefa que passa do tempo falha; canal da tela abre e reabre depois de reiniciar', async () => {
  const registro = [];
  const host = createUtilityHost({
    fork: (...a) => { const p = forkFalso(registro)(...a); return p; },
    MessageChannelMain: class { constructor() { [this.port1, this.port2] = parDePortas(); } },
    entrada: 'utility.cjs', ligado: () => true, timeoutMs: 5,
    agendar: (fn, ms) => { setTimeout(fn, ms > 100 ? 1 : ms); return {}; } // sem unref: o teste espera o timer
  });
  const enviadas = [];
  const tela = new EventEmitter();
  tela.isDestroyed = () => false;
  tela.postMessage = (canal, msg, ports) => enviadas.push({ canal, ports });
  assert.equal(host.abrirCanal(tela), false); // ainda sem processo: guarda a tela para quando subir
  host.iniciar();
  assert.equal(enviadas.length, 1);
  assert.equal(enviadas[0].canal, 'utility:canal');
  assert.equal(enviadas[0].ports.length, 1);

  registro[0].proc.postMessage = () => {}; // o processo para de responder
  await assert.rejects(host.chamar('ping'), /passou de 5 ms/);

  registro[0].proc.emit('exit', 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(registro.length, 2);
  assert.equal(enviadas.length, 2); // a tela recebeu uma porta nova
  tela.emit('destroyed');
  assert.equal(host.status().canais, 0);
  host.parar();
});

test('flags locais: padrão, arquivo e linha de comando (que vence); chave estranha não entra', () => {
  const arquivo = JSON.stringify({ 'app.utilityWorker': true, 'outra.coisa': true, 'app.x': 'sim' });
  assert.equal(createFlagsLocais().valor('app.utilityWorker'), false);
  assert.equal(createFlagsLocais({ arquivo: 'f', lerArquivo: () => arquivo }).valor('app.utilityWorker'), true);
  assert.equal(createFlagsLocais({ arquivo: 'f', lerArquivo: () => arquivo, argv: ['--nexo-flag=app.utilityWorker=0'] }).valor('app.utilityWorker'), false);
  assert.equal(createFlagsLocais({ argv: ['--nexo-flag=app.utilityWorker'] }).valor('app.utilityWorker'), true);
  assert.equal(createFlagsLocais({ argv: ['--nexo-flag=app.utilityWorker=talvez'] }).valor('app.utilityWorker'), false);
  assert.equal(createFlagsLocais({ arquivo: 'f', lerArquivo: () => { throw new Error('sem arquivo'); } }).valor('app.utilityWorker'), false);
  const f = createFlagsLocais({ arquivo: 'f', lerArquivo: () => arquivo });
  assert.deepEqual(Object.keys(f.todas()), Object.keys(PADROES));
  f.aplicar({ 'app.utilityWorker': false });
  assert.equal(f.valor('app.utilityWorker'), false);
});

test('flags no nexo-settings.json (item 28): valem por cima do flags.json, mudam na hora e a linha de comando continua vencendo', () => {
  const arquivos = { f: JSON.stringify({ 'app.utilityWorker': true, 'sync.lan': false }), a: JSON.stringify({ tray: true, flags: { 'app.utilityWorker': false, estranha: true } }) };
  const mudou = [];
  const f = createFlagsLocais({ arquivo: 'f', ajustes: 'a', lerArquivo: (n) => arquivos[n], argv: ['--nexo-flag=ia.ferramentas=0'], aoMudar: (c) => mudou.push(...c) });
  assert.deepEqual([f.valor('app.utilityWorker'), f.valor('sync.lan'), f.valor('ia.ferramentas')], [false, false, false]);
  f.aplicar({ 'app.utilityWorker': true, 'ia.ferramentas': true, 'sync.lan': false, tray: true });
  assert.deepEqual([f.valor('app.utilityWorker'), f.valor('ia.ferramentas')], [true, false], 'a chave da linha de comando não muda');
  assert.deepEqual(mudou, ['app.utilityWorker'], 'só avisa o que mudou de verdade');
  assert.deepEqual(limpar({ 'sync.lan': false, 'sync.automatico': 1, x: true }), { 'sync.lan': false });
  assert.deepEqual(limpar([true]), {});
});

test('host: desligar a flag com o app aberto desce o processo sem contar queda; religar sobe de novo', () => {
  let ligada = true; const procs = []; const eventos = [];
  const host = createUtilityHost({
    fork: () => { const p = new EventEmitter(); p.pid = procs.length + 1; p.recebidas = []; p.postMessage = (m) => p.recebidas.push(m); p.kill = () => {}; procs.push(p); return p; },
    entrada: 'x', ligado: () => ligada, agendar: () => ({ unref() {} }), aoEvento: (tipo) => eventos.push(tipo)
  });
  host.iniciar();
  ligada = false; host.conferir(); host.conferir();
  assert.deepEqual(procs[0].recebidas, [{ tipo: 'fim' }], 'pede para sair uma vez só');
  procs[0].emit('exit', 0);
  assert.deepEqual([host.status().modo, host.status().quedas], ['local', 0]);
  ligada = true; host.conferir();
  assert.equal(host.status().modo, 'utility');
  assert.equal(procs.length, 2);
  assert.ok(!eventos.includes('caiu'));
});

test('tela: o cliente pega a porta do preload, chama sem o processo principal e reenvia ao trocar de porta', async () => {
  const alvo = new EventEmitter();
  alvo.addEventListener = (tipo, fn) => alvo.on(tipo, fn);
  alvo.removeEventListener = (tipo, fn) => alvo.off(tipo, fn);
  const cliente = criarCliente({ alvo, timeoutMs: 1000 });
  await assert.rejects(cliente.chamar('ping'), /sem canal/);

  const recebidas = [];
  const portaSurda = { postMessage: (m) => recebidas.push(['velha', m]), addEventListener() {}, close() {} };
  alvo.emit('message', { source: {}, origin: 'null', data: { nexo: 'utility-canal' }, ports: [portaSurda] }); // de outra janela: ignora
  alvo.emit('message', { source: alvo, origin: 'https://outro.site', data: { nexo: 'utility-canal' }, ports: [portaSurda] }); // outra origem: ignora
  assert.equal(cliente.pronto(), false);
  alvo.emit('message', { source: alvo, origin: 'null', data: { nexo: 'utility-canal' }, ports: [portaSurda] });
  assert.equal(cliente.pronto(), true);
  const resposta = cliente.chamar('ping');
  assert.equal(cliente.pendentes(), 1);

  const nova = { postMessage: (m) => { recebidas.push(['nova', m]); setImmediate(() => nova.ouvinte({ data: { id: m.id, ok: true, valor: 'pong' } })); }, addEventListener(_t, fn) { nova.ouvinte = fn; }, close() {} };
  alvo.emit('message', { source: alvo, origin: 'null', data: { nexo: 'utility-canal' }, ports: [nova] });
  assert.equal(await resposta, 'pong');
  assert.deepEqual(recebidas.map((r) => r[0]), ['velha', 'nova']);
  cliente.fechar();
  assert.equal(cliente.pronto(), false);
});

test('fiação: main, preload, tela, asarUnpack e a lista de testes', () => {
  assert.match(ler('main.cjs'), /require\('\.\/electron\/ipc\/utility\.cjs'\)\(nx\);/);
  const preload = ler('preload.cjs');
  assert.match(preload, /getUtilityStatus: \(\) => call\('utility:status'\)/);
  assert.match(preload, /ipcRenderer\.on\('utility:canal'/);
  assert.match(preload, /window\.postMessage\(\{ nexo: 'utility-canal' \}, '\/', \[event\.ports\[0\]\]\)/); // só a mesma origem
  const html = ler('index.html');
  assert.ok(html.indexOf('src/runtime/utility-canal.js') > html.indexOf('src/core.js'));
  const pkg = require('../package.json');
  for (const f of ['electron/workers/**', 'electron/runtime/utility-servico.cjs', 'electron/runtime/utility-tarefas.cjs', 'electron/runtime/worker-pool.cjs', 'src/ui/lttb.js', 'src/cortex/raciocinio.js']) {
    assert.ok(pkg.build.asarUnpack.includes(f), f);
  }
  assert.match(pkg.scripts.test, /tests\/rage-utility\.test\.cjs/);
  // o processo auxiliar e os workers carregam de fora do app.asar
  assert.match(ler('electron/ipc/utility.cjs'), /app\.asar\.unpacked/);
});
