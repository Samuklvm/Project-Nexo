/*
 * O pulso do PC num Windows de verdade (.github/workflows/sensor-host.yml), com o cliente do app:
 *   npm run build:sensors && npm run build:shm && node sensor-host/testes/pulso-real.cjs
 * Confere o ritmo (100 por segundo), se a hora de cada batida é a mesma do app, quanto isso gasta e se para quando mandam.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const { createProbe } = require('../../electron/probe.cjs');
const { createPulso100, monotonico } = require('../../electron/windows/pulso-100hz.cjs');

const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function principal() {
  const eventos = createWinEvents({ exe: path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe') });
  assert.equal(eventos.disponivel(), true);
  const pulso = createPulso100({ eventos: () => eventos, carregar: () => require(path.join(__dirname, '..', '..', 'native', 'shm', 'dist', 'nexo_shm.node')) });
  pulso.abrir();
  await espera(5000);
  pulso.colher();

  const inicio = Date.now();
  const inicioMono = monotonico();
  await espera(8000);
  const pausas = pulso.colher();
  const fim = Date.now();
  const lido = pulso.perto(inicio, fim);
  const horas = new Float64Array(pulso.buffer, 0, pulso.buffer.byteLength / 16);
  const ultima = Math.max(...horas);
  console.log(`${lido.batidas} batidas em ${fim - inicio} ms, pior atraso ${lido.piorMs.toFixed(2)} ms, ${pausas.length} pausa(s) do PC`);
  console.log(`última batida ${(monotonico() - ultima).toFixed(2)} ms antes de agora, pelo relógio do app`);
  assert.ok(lido.batidas > 600 && lido.batidas <= 810, `esperava perto de 800, vieram ${lido.batidas}`);
  assert.ok(ultima > inicioMono && ultima <= monotonico(), 'a hora do coletor e a do app são do mesmo contador');
  assert.ok(monotonico() - ultima < 1000, 'as duas horas têm de andar juntas');

  const amostras = [];
  const sonda = createProbe({ eventos, emit: (a) => amostras.push(a), spawnFn: () => { throw new Error('a sonda foi para o PowerShell'); } });
  sonda.start();
  for (let i = 0; i < 60 && amostras.length < 4; i += 1) await espera(500);
  const gastos = amostras.slice(1).map((a) => a.self.cpu);
  console.log('gasto do coletor com pulso e sonda ligados:', gastos.join(', '), '% do processador');
  assert.ok(gastos.length >= 3 && Math.min(...gastos) < 2);
  assert.equal(amostras.at(-1).sys.vramForaMB === undefined || Number.isFinite(amostras.at(-1).sys.vramForaMB), true);

  pulso.fechar();
  await espera(1000);
  assert.deepEqual([pulso.ligado(), pulso.colher()], [false, []]);
  pulso.abrir();
  await espera(2000);
  pulso.colher();
  assert.ok(pulso.perto(Date.now() - 1000, Date.now()).batidas > 50, 'volta a ligar');
  sonda.stop();
  pulso.fechar();
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
