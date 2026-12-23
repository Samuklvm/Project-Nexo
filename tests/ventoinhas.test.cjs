/*
 * A placa de vídeo mais fria com o jogo aberto (0.11.20, item 64), do lado do app: ele só repete o pedido, e quem controla e
 * devolve é o serviço. As regras do giro: tests/privilege-host.test.cjs (C#). As quatro voltas, com o serviço de verdade:
 * privilege-host/testes/ventoinhas-reais.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PASSO_MS, createVentoinhas } = require('../electron/perf/ventoinhas.cjs');

const JOGO = { pid: 42, name: 'Jogo' };
const calma = async () => { for (let i = 0; i < 5; i += 1) await new Promise(setImmediate); };
function montar({ responder = () => ({ ok: true, motivo: null, calor: 65, giro: 65 }), ...opcoes } = {}) {
  const c = { pedidos: [], resumos: [], relogio: null };
  c.cuidado = createVentoinhas({
    ligado: () => true, agora: () => 1000, aoMudar: (r) => c.resumos.push(r),
    pedir: async (on) => { c.pedidos.push(on); return responder(on, c.pedidos.length); },
    setTimer: (fn, ms) => { assert.equal(ms, PASSO_MS); c.relogio = fn; return fn; }, clearTimer: (r) => { if (c.relogio === r) c.relogio = null; }, ...opcoes
  });
  c.passar = async () => { const fn = c.relogio; c.relogio = null; fn(); await calma(); };
  return c;
}

test('o pedido se repete enquanto o jogo está aberto, e no fim as ventoinhas são devolvidas', async () => {
  let giro = 65;
  const c = montar({ responder: () => ({ ok: true, motivo: null, calor: giro, giro }) });
  await c.cuidado.comecou(JOGO);
  giro = 90;
  await c.passar();
  giro = 70;
  await c.passar();
  assert.deepEqual(c.cuidado.ultimo(), { nome: 'Jogo', em: 1000, aberto: true, motivo: null, calor: 70, giro: 70, pico: 90 });
  await c.cuidado.terminou();
  assert.deepEqual(c.pedidos, [true, true, true, false]);
  assert.equal(c.relogio, null);
  assert.equal(c.cuidado.ultimo().aberto, false);
  await c.cuidado.terminou();
  assert.equal(c.pedidos.length, 4);
});

test('sem placa NVIDIA, driver velho ou notebook: pergunta uma vez por jogo e deixa quieto', async () => {
  for (const motivo of ['sem-nvidia', 'driver-antigo', 'sem-ventoinha']) {
    const c = montar({ responder: () => ({ ok: true, motivo }) });
    await c.cuidado.comecou(JOGO);
    assert.equal(c.relogio, null, motivo);
    await c.cuidado.terminou();
    assert.deepEqual(c.pedidos, [true]);
    assert.equal(c.cuidado.ultimo().motivo, motivo);
  }
});

test('outro programa mexendo: o app continua de olho, e o serviço é quem decide', async () => {
  const c = montar({ responder: () => ({ ok: true, motivo: 'outro-programa', calor: null, giro: null }) });
  await c.cuidado.comecou(JOGO);
  assert.notEqual(c.relogio, null);
  assert.equal(c.cuidado.ultimo().giro, null);
});

test('com um teste medindo o PC, as ventoinhas voltam ao normal até ele acabar', async () => {
  let medindo = false;
  const c = montar({ ocupado: () => medindo });
  await c.cuidado.comecou(JOGO);
  medindo = true;
  await c.passar();
  await c.passar();
  assert.equal(c.cuidado.ultimo().motivo, 'medindo');
  medindo = false;
  await c.passar();
  assert.deepEqual([c.pedidos, c.cuidado.ultimo().motivo], [[true, false, false, true], null]);
});

test('o serviço não responde: três tentativas, e uma falha solta não conta', async () => {
  const c = montar({ responder: (_on, n) => { if (n !== 2) throw new Error('sem serviço'); return { ok: true, motivo: null, calor: 60, giro: 55 }; } });
  await c.cuidado.comecou(JOGO);
  await c.passar();
  assert.equal(c.cuidado.ultimo().motivo, null);
  await c.passar(); await c.passar(); await c.passar();
  assert.equal(c.cuidado.ultimo().motivo, 'sem-servico');
  assert.equal(c.relogio, null);
});

test('o jogo fecha com um pedido no meio: a resposta atrasada não liga nada de novo', async () => {
  let soltar;
  const c = montar({ responder: (on) => (on ? new Promise((resolve) => { soltar = resolve; }) : { ok: true }) });
  const indo = c.cuidado.comecou(JOGO);
  await c.cuidado.terminou();
  soltar({ ok: true, motivo: null, calor: 80, giro: 100 });
  await indo;
  assert.deepEqual([c.pedidos, c.relogio, c.cuidado.ultimo().giro, c.cuidado.ultimo().aberto], [[true, false], null, null, false]);
});

test('desligado, nada é pedido', async () => {
  const c = montar({ ligado: () => false });
  await c.cuidado.comecou(JOGO);
  assert.deepEqual(c.pedidos, []);
});

test('no app: desligado de fábrica, e o serviço devolve em toda saída', () => {
  const ler = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replaceAll('\r\n', '\n');
  assert.match(ler('electron', 'ipc', 'preferencias.cjs'), /placaFria: false/);
  const programa = ler('privilege-host', 'Program.cs');
  assert.match(programa, /ProcessExit \+= \(_, _\) => Ventoinhas\.Sair\(\)/);
  assert.match(programa, /UnhandledException \+= \(_, _\) => Ventoinhas\.Sair\(\)/);
  assert.match(ler('privilege-host', 'Servico.cs'), /Ventoinhas\.DevolverSobras\(\)/);
  assert.match(ler('installer', 'servico.ps1'), /actions= restart\/5000\//, 'morto na hora, o Windows abre o serviço de novo');
  const nvml = ler('privilege-host', 'Nvml.cs');
  const pedidos = nvml.match(/\[DllImport\(Dll/g).length;
  assert.equal(nvml.match(/DefaultDllImportSearchPaths\(SoSystem32\)/g).length, pedidos, 'só a biblioteca de System32');
});
