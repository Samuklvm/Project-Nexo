'use strict';
/*
 * 0.11.19, fatia 19.2 (itens 11, 12, 13, 21 e 22): o manifesto com ponteiros, a bancada de leitura, o bloqueio de
 * super-recursão, a forense da Caixa-Preta e as macros. A memória é de verdade; só a IA é falsa.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Cortex = require('../src/cortex/cortex.cjs');
const Forense = require('../src/cortex/rlm/forense.cjs');
const Manifesto = require('../src/cortex/rlm/manifesto.cjs');
const { BLOCOS, SAIDA_MAX, criarRepl } = require('../src/cortex/rlm/rlm-repl.cjs');
const { LIMITES, investigar, lerPasso } = require('../src/cortex/rlm/investigador.cjs');
const { MACROS, chanceDaSoma } = require('../src/cortex/rlm/macros.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const MIN = 60000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const T0 = new Date(2026, 11, 20, 21, 0, 0).getTime();
const pausa = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const abertas = [];
test.after(() => { for (const { memory, dir } of abertas) { memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } });
function memoria(agora = () => T0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-rlm-'));
  const aberta = createMemory({ dir, now: agora });
  assert.equal(aberta.ok, true, aberta.error);
  abertas.push({ memory: aberta.memory, dir });
  return aberta.memory;
}
const minuto = (t, mais = {}) => ({ t, cpu: 20, mem: 50, gpu: 10, disk: 5, temp: 50, cpuTemp: 50, clock: 4, clockRatio: 1, culprit: null, ...mais });

/** O anel de uma travada: sonda a cada 4 s, quadros a cada 1 s, com o valor da outra fonte repetido. */
function anel(em) {
  const out = [];
  let sonda = {};
  for (let s = -120; s <= 0; s += 1) {
    if (s % 4 === 0) {
      sonda = { cpu: 30 + (Math.abs(s) % 3), gpu: 80, dpc: s >= -8 ? 3.5 : 0.3 + (Math.abs(s) % 5) / 100, vramDed: 7000, vramShr: s >= -20 ? 1500 + Math.abs(s) : 200 + (Math.abs(s) % 7) };
      out.push({ t: em + s * 1000, ...sonda, fps: 90, worstMs: 14, jogo: true });
    }
    out.push({ t: em + s * 1000 + 300, ...sonda, fps: s === 0 ? 20 : 90 + (Math.abs(s) % 2), worstMs: s === 0 ? 310 : 14, jogo: true });
  }
  return out.filter((a) => a.t <= em + 300);
}
function travada(memory, em = T0 - HORA) {
  const id = memory.addEvent({ kind: 'incidente', at: em + 300, data: { motivo: 'travadinha', jogo: true, n: 150, sinais: [{ id: 'vram' }] } });
  memory.camera.put(`incidente:${id}`, anel(em));
  return id;
}

/* ---------- forense ---------- */

test('forense: cada valor tem dono e idade, e leitura velha vira ausente', () => {
  const em = T0;
  const linhas = Forense.juntar(anel(em), em + 300);
  const ultima = linhas.at(-1);
  assert.equal(ultima.s, 0);
  assert.equal(ultima.worstMs, 310);
  assert.ok(ultima.idadeSonda < 4.1);
  // a sonda para 30 s antes: o processador some das últimas linhas, os quadros continuam
  const parou = anel(em).filter((a) => a.t < em - 30000 || a.t % 1000 === 300).map((a) => (a.t < em - 30000 ? a : { ...a, cpu: 31, gpu: 80, dpc: 0.3, vramShr: 200, vramDed: 7000 }));
  const fim = Forense.juntar(parou, em + 300).at(-1);
  assert.equal(fim.cpu, undefined, 'valor repetido não passa por novo');
  assert.equal(fim.worstMs, 310);
});

test('forense: a cadeia sai na ordem em que as coisas mudaram', () => {
  const passos = Forense.cadeia(anel(T0), T0 + 300);
  assert.deepEqual(passos.map((p) => p.campo), ['vramShr', 'dpc', 'fps', 'worstMs']);
  assert.ok(passos[0].s <= -20 && passos[0].s >= -21);
  assert.equal(passos[0].normal < 210, true);
  assert.deepEqual(Forense.cadeia([], T0), []);
  const calmo = anel(T0).filter((a) => a.t < T0 - 40000);
  assert.deepEqual(Forense.cadeia(calmo, T0), [], 'sem leitura perto da travada, não inventa');
});

test('forense: a leitura da placa entra com o atraso dela, ou não entra', () => {
  const p = { at: T0 + 400, temperatureCelsius: 83, clockMhz: 1500, powerW: 219.6, limits: { power: true, thermal: false, hardware: false, idle: false } };
  assert.deepEqual(Forense.placaNaHora(p, T0), { atrasoMs: 400, temp: 83, clock: 1500, watts: 220, segurando: ['limite de energia'] });
  assert.equal(Forense.placaNaHora({ ...p, at: T0 + 9000 }, T0), null);
  assert.equal(Forense.placaNaHora(null, T0), null);
});

/* ---------- manifesto ---------- */

function memoriaCheia() {
  const memory = memoria();
  for (let i = 3 * 1440; i > 0; i -= 1) memory.addMinute(minuto(T0 - i * MIN, { cpu: 20 + (i % 10), cpuTemp: 50 + (i % 10) }));
  for (let i = 0; i < 300; i += 1) memory.addEvent({ kind: 'lentidao', at: T0 - (300 - i) * 10 * MIN, data: { kind: 'cpu', value: 90 + (i % 9), culprit: `programa-${i}.exe` } });
  for (let i = 0; i < 40; i += 1) memory.record('lembranca', { data: { texto: `Lembrança número ${i} sobre o driver de vídeo e as quedas de quadros deste PC` } });
  memory.addEvent({ kind: 'sessao', at: T0 - 2 * HORA, data: { jogo: true, game: 'Jogo Teste', from: T0 - 4 * HORA, to: T0 - 2 * HORA, fps: { avg: 88.4, p1Low: 40 }, verdict: 'gpu' } });
  return { memory, travada: travada(memory) };
}

test('manifesto: cabe no teto, mostra toda parte e cada ponteiro abre o original inteiro', async () => {
  const { memory, travada: id } = memoriaCheia();
  const texto = Manifesto.montar({ memory, agora: T0, investigacoes: [{ inv: 5, at: T0 - DIA, sintoma: 'calor', status: 'aberta' }] });
  assert.ok(texto.length <= Manifesto.MAX_CHARS, `${texto.length}`);
  assert.ok(texto.length > 3000, 'usa o espaço que tem');
  for (const titulo of ['Investigações', 'Travadas', 'Sessões', 'Lentidões', 'Lembranças', 'Os últimos dias']) assert.ok(texto.includes(titulo), titulo);
  assert.match(texto, /Lentidões \(mais 2\d\d: grep_logs com tipo lentidao\)/);
  const curto = Manifesto.montar({ memory, agora: T0, maxChars: 2000 });
  assert.ok(curto.length <= 2000);
  for (const titulo of ['Travadas', 'Sessões', 'Lentidões', 'Lembranças']) assert.ok(curto.includes(titulo), titulo);

  const repl = criarRepl({ memory, agora: () => T0, indice: (n) => Manifesto.montar({ memory, agora: T0, maxChars: n }) });
  const ponteiros = [...new Set([...texto.matchAll(/\[([erm]:[\d-]+)\]/g)].map((m) => m[1]))].filter((p) => p !== 'r:5');
  assert.ok(ponteiros.length > 40);
  for (const ref of ponteiros) {
    // eslint-disable-next-line no-await-in-loop
    const r = await repl.executar('inspect_manifest', { ref });
    assert.equal(r.erro, undefined, `${ref}: ${r.erro}`);
  }
  const aberto = await repl.executar('inspect_manifest', { ref: `[e:${id}]` });
  assert.deepEqual(aberto.dados, memory.evento(id).data);
});

test('manifesto: memória vazia e ponteiros tortos', () => {
  assert.match(Manifesto.montar({ memory: memoria(), agora: T0 }), /ainda está vazia/);
  assert.equal(Manifesto.lerPonteiro('e:12; DROP TABLE eventos'), null);
  assert.equal(Manifesto.lerPonteiro('m:2026-02-31'), null);
  assert.deepEqual(Manifesto.lerPonteiro('[r:7]'), { tipo: 'registro', id: 7 });
  assert.equal(Manifesto.lerQuando('2026-12-20 21:00'), T0);
  assert.equal(Manifesto.lerQuando('ontem'), null);
});

/* ---------- a bancada ---------- */

test('bancada: toda resposta cabe, nada escreve na memória e argumento torto volta explicado', async () => {
  const { memory, travada: id } = memoriaCheia();
  const antes = [memory._db.prepare('SELECT COUNT(*) AS n FROM registros').get().n, memory._db.prepare('SELECT COUNT(*) AS n FROM eventos').get().n];
  const repl = criarRepl({ memory, agora: () => T0, indice: (n) => Manifesto.montar({ memory, agora: T0, maxChars: n }) });
  const pedidos = [
    ['inspect_manifest', {}], ['slice_timeline', { em: `e:${id}` }], ['slice_timeline', { em: 'm:2026-12-19' }], ['slice_timeline', { em: '2026-12-20 20:00', antes: 600, depois: 30 }],
    ['grep_logs', { tipo: 'lentidao' }], ['grep_logs', { texto: 'driver' }], ['fts5_query', { pergunta: 'quedas de quadros' }], ['compute_stats', { campo: 'cpuTemp', com: 'cpu', dias: 7 }],
    ['macro', { nome: 'diagnose_stutter_chain', ref: `e:${id}` }], ['macro', { nome: 'audit_session_bottleneck' }], ['macro', { nome: 'correlate_thermal_and_whea' }]
  ];
  for (const [nome, args] of pedidos) {
    // eslint-disable-next-line no-await-in-loop
    const r = await repl.executar(nome, args);
    assert.equal(r.erro, undefined, `${nome}: ${r.erro}`);
    assert.ok(JSON.stringify(r).length <= SAIDA_MAX + 200, `${nome}: ${JSON.stringify(r).length}`);
  }
  assert.deepEqual([memory._db.prepare('SELECT COUNT(*) AS n FROM registros').get().n, memory._db.prepare('SELECT COUNT(*) AS n FROM eventos').get().n], antes);

  const conta = await repl.executar('compute_stats', { campo: 'cpuTemp', com: 'cpu', dias: 7 });
  assert.equal(conta.correlacao, 1);
  assert.equal(conta.maior, 59);
  assert.match((await repl.executar('compute_stats', { campo: 'senha' })).erro, /recusados/);
  assert.match((await repl.executar('constructor', {})).erro, /não existe/);
  assert.match((await repl.executar('slice_timeline', { em: 'e:999999' })).erro, /Não achei/);
  assert.match((await repl.executar('grep_logs', { tipo: "x' OR 1" })).erro, /Tipo/);
});

test('super-recursão: texto pequeno é recusado, blocos têm teto e um bloco não abre outro', async () => {
  const { memory } = memoriaCheia();
  let chamadas = 0;
  const perguntar = async () => { chamadas += 1; return 'o programa se repete [e:3]'; };
  const base = { memory, agora: () => T0, indice: () => '' };
  const repl = criarRepl({ ...base, perguntar });
  assert.match((await repl.executar('sub_llm_map', { pergunta: 'o quê?', tipo: 'sessao' })).erro, /cabe na conversa/);
  assert.equal(chamadas, 0, 'texto pequeno não gasta cota');
  const r = await repl.executar('sub_llm_map', { pergunta: 'o que se repete?', tipo: 'lentidao' });
  assert.equal(chamadas, BLOCOS);
  assert.equal(r.blocosLidos, BLOCOS);
  assert.ok(r.blocosNoTotal > BLOCOS, 'e diz que não leu tudo');
  assert.match((await criarRepl({ ...base, perguntar, profundidade: 1 }).executar('sub_llm_map', { pergunta: 'x', tipo: 'lentidao' })).erro, /não pode/);
  assert.equal(chamadas, BLOCOS);
});

/* ---------- macros ---------- */

test('macro: o gargalo da sessão em porcento do tempo, ao lado das anteriores', () => {
  const memory = memoria();
  const sessao = (de, avg) => memory.addEvent({ kind: 'sessao', at: de + HORA, data: { jogo: true, game: 'Jogo', from: de, to: de + HORA - 1, fps: { avg } } });
  sessao(T0 - 3 * DIA, 100); sessao(T0 - 2 * DIA, 110);
  for (let i = 0; i < 60; i += 1) memory.addMinute(minuto(T0 - 2 * HORA + i * MIN, { gpu: i < 45 ? 99 : 60, cpu: i < 6 ? 95 : 40 }));
  sessao(T0 - 2 * HORA, 70);
  const r = MACROS.audit_session_bottleneck({ memory, agora: T0 });
  assert.deepEqual(r.gargalos.map((g) => [g.gargalo, g.porcentoDoTempo]), [['placa de vídeo no limite', 75], ['processador cheio', 10]]);
  assert.deepEqual(r.fpsDasAnteriores, { media: 105, sessoes: 2 });
  assert.match(MACROS.audit_session_bottleneck({ memory: memoria(), agora: T0 }).erro, /sessão/);
});

test('macro: calor e WHEA só se ligam quando o acaso não explica, e uma rajada conta uma vez', () => {
  const montar = (hora) => {
    const memory = memoria();
    for (let i = 0; i < 10 * 1440; i += 1) { const t = T0 - 10 * DIA + i * MIN; memory.addMinute(minuto(t, { cpuTemp: new Date(t).getHours() === 15 ? 85 : 50 + (i % 5) })); }
    for (let d = 1; d <= 6; d += 1) for (let k = 0; k < 3; k += 1) memory.addEvent({ kind: 'whea', at: new Date(2026, 11, 20 - d, hora(d), 30, k).getTime(), data: { id: 17 } });
    return MACROS.correlate_thermal_and_whea({ memory, agora: T0 });
  };
  const quente = montar(() => 15);
  assert.equal(quente.avisos, 18);
  assert.equal(quente.casos, 6, 'a rajada de 3 é um caso');
  assert.ok(quente.maisQuenteQuePorcentoDoTempo >= 95);
  assert.ok(quente.chanceDeSerAcaso <= 0.001);
  assert.match(quente.leitura, /mais nas horas quentes/);
  const solto = montar((d) => [2, 5, 9, 15, 19, 23][d - 1]);
  assert.match(solto.leitura, /não se concentram/);
  assert.equal(MACROS.correlate_thermal_and_whea({ memory: memoria(), agora: T0 }).avisos, 0);
  assert.ok(Math.abs(chanceDaSoma(1.5, 3) - 0.5) < 1e-12);
  assert.ok(Math.abs(chanceDaSoma(1.5, 2) - 0.125) < 1e-12);
  assert.ok(Math.abs(chanceDaSoma(8, 12) - chanceDaSoma(8 * 13 / 12, 13)) < 0.02, 'a conta exata e a aproximada se encontram');
});

/* ---------- a investigação em passos ---------- */

const roteiro = (respostas) => { const vistas = []; return { vistas, pensar: async (m) => { vistas.push(m.map((x) => x.content).join('\n')); return respostas[Math.min(vistas.length, respostas.length) - 1]; } }; };

test('investigação: olha, lê e responde; número que ninguém mediu derruba a resposta', async () => {
  const { memory, travada: id } = memoriaCheia();
  const base = { pergunta: 'O que veio antes da travada?', manifesto: 'índice', memory, agora: () => T0, indice: () => 'índice' };
  const boa = roteiro([`A memória da placa parece cheia.\nVER: macro {"nome": "diagnose_stutter_chain", "ref": "e:${id}"}`, 'ACHADO: suspeita: a memória emprestada passou de 1500 MB 20 s antes [e:' + id + '].']);
  const r = await investigar({ ...base, pensar: boa.pensar });
  assert.match(r.texto, /1500 MB/);
  assert.equal(r.chamadas, 2);
  assert.deepEqual(r.passos, ['macro']);
  assert.match(boa.vistas[1], /vramShr/, 'a segunda chamada viu o exame');
  const inventou = await investigar({ ...base, pensar: roteiro(['ACHADO: a placa chegou a 987 graus.']).pensar });
  assert.equal(inventou.motivo, 'numero');
  assert.match(inventou.recusada, /987/);
  assert.equal((await investigar({ ...base, pensar: roteiro(['ACHADO: [NADA]']).pensar })).motivo, 'nada');
});

test('investigação: para sozinha no limite, no pedido repetido e com resposta sem formato', async () => {
  const { memory } = memoriaCheia();
  const base = { pergunta: 'x', manifesto: 'índice', memory, agora: () => T0, indice: () => 'índice' };
  let n = 0;
  const teimosa = await investigar({ ...base, pensar: async () => { n += 1; return `VER: compute_stats {"campo": "cpu", "dias": ${n}}`; } });
  assert.equal(n, LIMITES.chamadas);
  assert.equal(teimosa.motivo, 'vazia');
  const gastona = roteiro(['VER: sub_llm_map {"pergunta": "o que se repete?", "tipo": "lentidao"}', 'o programa se repete']);
  const r = await investigar({ ...base, pensar: gastona.pensar });
  assert.ok(gastona.vistas.length <= LIMITES.chamadas, `${gastona.vistas.length}`);
  assert.equal(r.chamadas, gastona.vistas.length, 'os blocos entram na conta');
  const repetida = roteiro(['VER: compute_stats {"campo": "cpu"}']);
  await investigar({ ...base, pensar: repetida.pensar });
  assert.equal(repetida.vistas.length, 2);
  assert.equal((await investigar({ ...base, pensar: async () => 'não sei' })).chamadas, 1);
  assert.deepEqual(lerPasso('<think>ACHADO: não</think>\n**VER:** grep_logs {"tipo": "sessao"}'), { ver: { nome: 'grep_logs', args: { tipo: 'sessao' } } });
});

test('Cortex: a travada guardada vira uma investigação sozinha, e os avisos WHEA entram uma vez só', async () => {
  const env = { t: T0 };
  const memory = memoria(() => env.t);
  const pedidos = [];
  const cortex = Cortex.createCortex({
    memory: { ok: true, memory }, rhythm: createRhythm(), now: () => env.t, rotulo: (k) => k, idleSec: () => 1200, onBattery: () => false,
    gameInForeground: async () => false, iaConnected: () => true, isGame: () => false, emit: () => {}, log: () => {}, busy: async () => false,
    pensar: async (mensagens, { motivo }) => { pedidos.push(motivo); return motivo === 'travada' ? 'ACHADO: suspeita: a memória emprestada à placa subiu antes da travada.' : '[NADA]'; }
  });
  assert.equal(cortex.observeWhea([{ at: T0 - HORA, id: 17 }, { at: T0 - 2 * HORA, id: 47 }]), 2);
  assert.equal(cortex.observeWhea([{ at: T0 - HORA, id: 17 }, { at: T0 - HORA, id: 18 }]), 1);
  assert.equal(memory.countEvents('whea'), 3);
  const inc = cortex.observeIncidente({ at: T0 - 5 * MIN + 300, motivo: 'travadinha', jogo: true, quadroMs: 310, amostras: anel(T0 - 5 * MIN) }, { placa: { at: T0 - 5 * MIN + 900, temperatureCelsius: 80 } });
  assert.equal(memory.evento(inc.id).data.placa.temp, 80);
  for (let i = 0; i < 60 && !pedidos.includes('travada'); i += 1) {
    env.t += MIN;
    // eslint-disable-next-line no-await-in-loop
    await cortex.tick();
    // eslint-disable-next-line no-await-in-loop
    for (let k = 0; k < 6; k += 1) await pausa();
  }
  assert.ok(pedidos.includes('travada'), pedidos.join(','));
  const achado = memory.list('lembranca', { limit: 20 }).find((r) => String(r.data.chave).startsWith('forense:'));
  assert.match(achado.data.texto, /emprestada à placa/);
  assert.match((await cortex.consultar('inspect_manifest', {})).indice, /Travadas/);
  cortex.stop();
});
