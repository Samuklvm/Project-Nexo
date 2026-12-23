'use strict';
// 0.11.19 (item 35): a pessoa passa na frente do Cortex, um laço no fundo é barrado, e a parte da cota que fica para ela
// é aprendida do uso dela.
const test = require('node:test');
const assert = require('node:assert/strict');
const { POR_HORA, chaveDe, criarGovernador, prioridadeDe } = require('../electron/ia/governador.cjs');
const { criarOrcamentoFundo } = require('../electron/ia/orcamento-fundo.cjs');

const HORA = 3600000;
const DIA = 24 * HORA;
const falha = (id, _vars, kind) => Object.assign(new Error(id), { kind });
const solta = () => { let resolve; const p = new Promise((r) => { resolve = r; }); return { p, resolve }; };
const vez = () => new Promise((r) => { setImmediate(r); });
function gov(o = {}) {
  const env = { t: Date.UTC(2026, 11, 22, 15) };
  return Object.assign(env, criarGovernador({ now: () => env.t, falha, respiroMs: 0, ...o }));
}

test('prioridade: a pessoa, o apoio a um pedido dela e o fundo', () => {
  assert.deepEqual([prioridadeDe({}), prioridadeDe({ freeOnly: true, fundo: false }), prioridadeDe({ freeOnly: true }), prioridadeDe({ soPago: true })], [0, 1, 2, 2]);
  assert.equal(chaveDe([{ role: 'user', content: 'a' }]), chaveDe([{ role: 'user', content: 'a', extra: 1 }]));
  assert.notEqual(chaveDe([{ role: 'user', content: 'a' }]), chaveDe([{ role: 'user', content: 'b' }]));
});

test('o fundo espera a pessoa terminar e mais o respiro; a pessoa não espera ninguém', async () => {
  const g = gov({ respiroMs: 40 });
  const [dela, fundo] = [solta(), solta()];
  const ordem = [];
  const p2antes = g.governar(2, {}, async () => { ordem.push('fundo 1'); await fundo.p; });
  await vez();
  const p0 = g.governar(0, {}, async () => { ordem.push('pessoa'); await dela.p; });
  let fim = 0;
  const p2 = g.governar(2, {}, async () => { ordem.push('fundo 2'); return Date.now() - fim; });
  await new Promise((r) => { setTimeout(r, 60); });
  assert.deepEqual(ordem, ['fundo 1', 'pessoa'], 'o de antes segue na internet; o novo espera');
  fim = Date.now();
  dela.resolve();
  await p0;
  assert.ok(await p2 >= 30, 'só depois do respiro');
  fundo.resolve();
  await p2antes;
  assert.deepEqual(g.estado(), { naFrente: 0, fundo: 0, naHora: 2 });
});

test('espera demais ou cancelada: o fundo desiste com o motivo, sem chamar a IA', async () => {
  const g = gov({ esperaMaxMs: 30 });
  const dela = solta();
  const p0 = g.governar(0, {}, () => dela.p);
  const nunca = () => assert.fail('não era para rodar');
  await assert.rejects(g.governar(2, {}, nunca), (e) => e.message === 'fundoEsperou' && e.kind === 'ocupado');
  const corte = new AbortController();
  const p2 = criarGovernador({ falha, respiroMs: 0 });
  const outra = p2.governar(0, {}, () => dela.p);
  const esperando = p2.governar(2, { signal: corte.signal }, nunca);
  corte.abort();
  await assert.rejects(esperando, (e) => e.kind === 'cancelado');
  dela.resolve();
  await Promise.all([p0, outra]);
});

test('IA deste PC: a pergunta da pessoa corta o fundo que está nela, e só ele', async () => {
  const g = gov();
  const corta = (signal) => new Promise((_, rej) => { signal.addEventListener('abort', () => rej(falha('cancelado', null, 'cancelado')), { once: true }); });
  const local = g.governar(2, {}, (signal) => g.noLocal(signal, () => corta(signal)));
  let nuvemCortada = false;
  const nuvem = solta();
  const naNuvem = g.governar(2, {}, (signal) => { signal.addEventListener('abort', () => { nuvemCortada = true; }); return nuvem.p; });
  await vez();
  const cortado = assert.rejects(local, (e) => e.kind === 'cancelado');
  assert.equal(await g.governar(0, {}, async () => 'resposta'), 'resposta');
  await cortado;
  nuvem.resolve('ok');
  assert.equal(await naNuvem, 'ok');
  assert.equal(nuvemCortada, false);
});

test('laço: a mesma pergunta para na quarta vez em 6 h; perguntas diferentes, no teto da hora', async () => {
  const g = gov();
  const chave = chaveDe([{ role: 'user', content: 'de novo' }]);
  for (let i = 0; i < 3; i += 1) await g.governar(2, { chave }, async () => {}); // eslint-disable-line no-await-in-loop
  await assert.rejects(g.governar(2, { chave }, async () => {}), (e) => e.kind === 'repetida');
  g.t += 6 * HORA + 1;
  await g.governar(2, { chave }, async () => {});
  g.t += HORA + 1;
  for (let i = 0; i < POR_HORA; i += 1) await g.governar(2, { chave: `c${i}` }, async () => {}); // eslint-disable-line no-await-in-loop
  await assert.rejects(g.governar(2, { chave: 'mais' }, async () => {}), (e) => e.message === 'fundoDemais');
  await g.governar(0, {}, async () => {});
  await g.governar(2, { conta: false }, async () => {}); // medir modelos não conta
  g.t += HORA + 1;
  await g.governar(2, { chave: 'mais' }, async () => {});
});

test('cota: a parte da pessoa cresce com o dia em que ela mais usou, cai depois de 14 dias e volta do disco', () => {
  const env = { t: Date.UTC(2026, 11, 1, 12) };
  const o = criarOrcamentoFundo({ now: () => env.t });
  const cabe = (x, op) => { let n = 0; while (x.pode('openrouter', 'm', 0, op) && n < 100) { x.registrar('openrouter', 'm'); env.t += 61000; n += 1; } return n; };
  assert.equal(o.parteDela('openrouter', 'm'), 0.5);
  for (let i = 0; i < 32; i += 1) o.registrar('openrouter', 'm', 0, { pessoa: true });
  assert.equal(o.parteDela('openrouter', 'm'), 0.8, '32 de 50, com 25% de folga');
  for (let i = 0; i < 18; i += 1) o.registrar('openrouter', 'm', 0, { pessoa: true });
  assert.equal(o.parteDela('openrouter', 'm'), 0.9, 'o Cortex nunca fica sem nada');
  env.t += DIA;
  const volta = criarOrcamentoFundo({ now: () => env.t, uso: JSON.parse(JSON.stringify(o.usoDela())) });
  assert.equal(volta.parteDela('openrouter', 'm'), 0.9);
  assert.equal(cabe(volta), 5, 'num dia novo o fundo só tem 10% de 50');
  assert.equal(cabe(volta, { apoio: true }), 35, 'o apoio a um pedido dela vai até 80%');
  env.t += 14 * DIA;
  assert.equal(volta.parteDela('openrouter', 'm'), 0.5, 'uso antigo não conta mais');
  assert.doesNotThrow(() => criarOrcamentoFundo({ uso: { openrouter: 'x', groq: { a: 1, 20000: -3 } } }));
});
