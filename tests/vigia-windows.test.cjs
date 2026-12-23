/*
 * O vigia de travadas do Windows (v0.11.20, fatia 20.1, itens 1 a 7), do lado do app. Os eventos em si são conferidos em
 * tests/privilege-host.test.cjs (bytes) e, num Windows de verdade, em privilege-host/testes e sensor-host/testes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createEtwRam } = require('../electron/windows/etw-ram.cjs');
const { createBroker } = require('../electron/broker/broker-client.cjs');
const { CATALOGO } = require('../electron/detect/anticheat.cjs');
const { criarMarcas, sinais, TIPOS } = require('../src/cortex/marcas.cjs');
const { NO_DO_SINAL } = require('../src/cortex/grafo-incidentes.cjs');
const { servicoFalso } = require('./helpers/servico-falso.cjs');

const RAIZ = path.join(__dirname, '..');
const ler = (...partes) => fs.readFileSync(path.join(RAIZ, ...partes), 'utf8').replace(/\r\n/g, '\n');
const respirar = () => new Promise((resolve) => { setImmediate(resolve); });

/** Um vigia com o serviço, o coletor e o relógio de mentira. */
function montar({ responder = () => ({ n: 0, marcas: [] }) } = {}) {
  const v = { agora: 100000, pedidos: [], marcas: [], tique: null, perguntas: [], ouvinte: null, zerou: 0, disponivel: true };
  const eventos = { disponivel: () => v.disponivel, abrir: (o) => { v.ouvinte = o; return { perguntar: (pid) => v.perguntas.push(pid), fechar: () => { v.ouvinte = null; } }; } };
  v.vigia = createEtwRam({
    pedir: async (args) => { v.pedidos.push(args); return responder(args, v); }, eventos: () => eventos,
    marcas: { comecar: () => { v.zerou += 1; }, marcar: (m) => v.marcas.push(m) }, now: () => v.agora,
    setTimer: (fn, ms) => { assert.equal(ms, 10000); v.tique = fn; return 1; }, clearTimer: () => { v.tique = null; }
  });
  return v;
}

test('em jogo, repete o pedido e traz só o que é novo; ao sair, manda parar', async () => {
  const marca = (n) => ({ tipo: 'irq', de: n, at: n + 3, valor: 3, quem: 'nvlddmkm.sys' });
  let n = 0;
  const v = montar({ responder: (args) => { if (!args.on) return {}; n += 1; return { n, marcas: [marca(n), { tipo: 'programa', de: 1, at: 1, valor: 1, quem: 'nvidia-smi.exe' }], eventos: 5, cpu: 0.1, pior: { ms: 3, quem: 'nvlddmkm.sys' } }; } });
  v.vigia.entrar(77);
  v.vigia.entrar(77);
  await respirar();
  assert.deepEqual([v.zerou, v.pedidos], [1, [{ on: true, pid: 77, since: 0 }]]);
  v.vigia.entrar(null); // ninguém soube dizer quem joga agora: continua o mesmo
  v.tique();
  await respirar();
  v.vigia.entrar(88);
  await v.vigia.colher();
  assert.deepEqual(v.pedidos.slice(1), [{ on: true, pid: 77, since: 1 }, { on: true, pid: 88, since: 2, now: true }], 'só a travada pede para esperar os eventos deste instante');
  assert.deepEqual(v.marcas, [marca(1), marca(2), marca(3)], 'o que o próprio Nexo abre para medir não conta');
  assert.deepEqual(v.vigia.estado(), { eventos: 5, perdidos: 0, cpu: 0.1, leve: false, entrega: 0, pior: { ms: 3, quem: 'nvlddmkm.sys' } });
  v.vigia.sair();
  v.vigia.sair();
  await respirar();
  assert.deepEqual(v.pedidos.slice(3), [{ on: false }]);
  assert.deepEqual([v.tique, v.ouvinte, v.vigia.ligado()], [null, null, false]);
  await v.vigia.colher();
  assert.equal(v.pedidos.length, 4, 'fora do jogo não pergunta nada');
});

test('a travada no meio de um pedido espera um pedido novo, e sair no meio não deixa o serviço ligado', async () => {
  const portas = [];
  const v = montar({ responder: (args) => (args.on ? new Promise((resolve) => { portas.push(resolve); }) : {}) });
  v.vigia.entrar(5);
  v.vigia.entrar(50);
  await respirar();
  let colheu = false;
  const colheita = v.vigia.colher().then(() => { colheu = true; });
  portas[0]({ n: 1, marcas: [] });
  await respirar();
  assert.deepEqual([colheu, v.pedidos.length], [false, 2], 'o pedido que já andava pode ter lido antes da travada');
  portas[1]({ n: 2, marcas: [] });
  await colheita;
  v.tique();
  await respirar();
  v.vigia.sair();
  assert.equal(v.pedidos.filter((p) => p.on === false).length, 0, 'o "pare" iria chegar antes do pedido');
  portas[2]({ n: 3, marcas: [{ tipo: 'irq', de: 1, at: 1, valor: 9, quem: 'x.sys' }] });
  await respirar();
  assert.deepEqual([v.pedidos.at(-1), v.marcas], [{ on: false }, []]);
});

test('sem o serviço, desiste por 10 minutos; o coletor continua dizendo quem segura o jogo', async () => {
  const v = montar({ responder: () => { throw new Error('o serviço do Nexo não está instalado'); } });
  v.vigia.entrar(77);
  await respirar();
  v.tique();
  await v.vigia.colher();
  assert.equal(v.pedidos.length, 1);
  v.agora += 10 * 60000;
  v.tique();
  await respirar();
  assert.equal(v.pedidos.length, 2);
  v.ouvinte.aoLer({ pid: 77, quem: 'gravador', ciclo: false });
  v.ouvinte.aoLer({ pid: 77, quem: null, ciclo: true });
  v.ouvinte.aoLer({ pid: 77, quem: null, ciclo: false, motivo: 'anticheat' });
  v.ouvinte.aoLer({ pid: 9, quem: 'outro', ciclo: false });
  assert.deepEqual(v.marcas.map((m) => [m.tipo, m.quem, m.at - m.de]), [['travado-por', 'gravador', 3000], ['impasse', null, 3000]]);
  v.vigia.sair();
  assert.equal(v.pedidos.length, 2, 'não há quem parar');
});

test('os quadros pararam de chegar: pergunta uma vez por parada', () => {
  const v = montar();
  v.vigia.quadros(10);
  v.vigia.entrar(77);
  for (const total of [0, 0, 0, 50, 100, 100, 100, 100, 130, 130, 130]) v.vigia.quadros(total);
  assert.deepEqual(v.perguntas, [77, 77]);
});

test('os sinais do Windows têm texto, causa conhecida e ordem', () => {
  const m = (tipo, extra = {}) => ({ tipo, valor: 42, quem: 'nvlddmkm.sys', comum: false, ...extra });
  const novos = ['whea', 'travado-por', 'impasse', 'irq', 'driver-soma', 'freio', 'pagina', 'vram-saiu', 'shader-novo', 'disco-lento', 'som', 'compositor', 'programa', 'usb-lento'];
  const todos = sinais(novos.toReversed().map((tipo) => m(tipo)));
  assert.deepEqual(todos.map((s) => s.id), novos.filter((tipo) => tipo !== 'driver-soma'), 'o atraso de um driver já diz o que a soma dele diria');
  for (const s of todos) assert.doesNotMatch(s.texto, /\{|cortex\.|undefined|null/, s.texto);
  assert.match(sinais([m('driver-soma')])[0].texto, /nvlddmkm\.sys.*42%/);
  assert.doesNotMatch(sinais([m('disco-lento', { quem: null })])[0].texto, /\{|null/);
  for (const tipo of Object.keys(NO_DO_SINAL)) assert.ok(Object.hasOwn(TIPOS, tipo) || ['vram', 'dwm', 'audio', 'shader', 'mouse8k', 'driver'].includes(tipo), tipo);
  // Tudo que o serviço sabe mandar tem de ser conhecido aqui.
  const doServico = [...ler('privilege-host', 'Instante.cs').matchAll(/(?:Pior|Somar|Gravar)\("([a-z-]+)"/g)].map((x) => x[1]);
  assert.ok(doServico.length >= 10);
  for (const tipo of doServico) assert.ok(Object.hasOwn(TIPOS, tipo), tipo);
  // Um programa que abre toda hora é o jeito deste PC, não a causa.
  const marcas = criarMarcas({ now: () => 0 });
  marcas.comecar();
  for (let s = 0; s < 100; s += 2) marcas.marcar({ tipo: 'programa', at: s * 1000, valor: 1, quem: 'x.exe' });
  assert.deepEqual(marcas.perto({ at: 98100, motivo: 'travadinha', quadroEm: 98100, quadroMs: 300 }).map((x) => x.comum), [true]);
});

test('cliente do serviço: a chave guardada poupa o Registro e é relida depois de uma falha', async (t) => {
  const caminho = process.platform === 'win32' ? `\\\\.\\pipe\\nexo-vigia-${process.pid}` : path.join(os.tmpdir(), `nexo-vigia-${process.pid}.sock`);
  let quebrar = false;
  const servico = await servicoFalso({ caminho, atender: () => { if (quebrar) throw new Error('recusado'); return { ok: true }; } });
  t.after(servico.fechar);
  let leituras = 0;
  let cair = false;
  const broker = createBroker({ net: { connect: (p) => net.connect(cair ? `${p}-nao-existe` : p) }, platform: 'win32', pipe: caminho, run: (...args) => { leituras += 1; return servico.run(...args); } });
  for (let i = 0; i < 3; i += 1) await broker.pedir('stutter-watch', { on: true }, { guardada: true });
  assert.equal(leituras, 1);
  await broker.pedir('status');
  assert.equal(leituras, 2, 'quem não pede a guardada lê sempre');
  quebrar = true;
  await assert.rejects(broker.pedir('stutter-watch', {}, { guardada: true }), /recusado/);
  assert.equal(leituras, 2);
  cair = true;
  await assert.rejects(broker.pedir('stutter-watch', {}, { guardada: true }));
  cair = false;
  quebrar = false;
  await broker.pedir('stutter-watch', {}, { guardada: true });
  assert.equal(leituras, 3);
});

test('o serviço ouve só na memória e o coletor não toca no jogo', () => {
  const rastro = ler('privilege-host', 'Rastro.cs');
  assert.match(rastro, /AO_VIVO = 0x100/);
  assert.doesNotMatch(rastro, /LogFileName|\.etl|OpenProcess|FileStream|File\./);
  const vigia = ler('privilege-host', 'VigiaDeTravadas.cs');
  assert.match(vigia, /MaxCpu = 0\.5/);
  assert.doesNotMatch(vigia + ler('privilege-host', 'Instante.cs'), /OpenProcess|File\.|Registry/);
  assert.match(ler('privilege-host', 'Verbos.cs'), /"stutter-watch" => VigiaDeTravadas\.Pedir\(args\)/);
  const wct = ler('sensor-host', 'WctProbe.cs');
  assert.doesNotMatch(wct, /OpenProcess\(|ReadProcessMemory/);
  assert.match(wct, /if \(AntiCheats\.Aberto\(processos\)\) return/);
  assert.match(wct, /if \(Marshal\.GetLastWin32Error\(\) == AcessoNegado\) return/);
  const lista = /Nomes = [^{]*\{([^}]*)\}/.exec(ler('sensor-host', 'AntiCheats.cs'))[1].match(/[\w]+/g);
  assert.deepEqual(lista.toSorted(), CATALOGO.flatMap((ac) => ac.processos).toSorted(), 'a mesma lista de electron/detect/anticheat.cjs');
  assert.match(ler('electron', 'ipc', 'monitor.cjs'), /await nx\.travadas\?\.colher\(\);\n\s+inc\.marcas = nx\.travadas\?\.perto\(inc\)/);
});
