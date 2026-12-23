'use strict';
/*
 * 0.11.19, fatia 19.2c: várias IAs respondem, quatro verificadores cortam o que não fecha, e o voto de cada uma pesa
 * pelo que ela já acertou neste PC. Aqui a parte pura; o ciclo inteiro está em enxame-ciclo.test.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Bon = require('../src/cortex/bon-mav.cjs');
const Calibragem = require('../src/cortex/enxame/calibragem.cjs');
const Mind = require('../src/cortex/mind.js');
const V = require('../src/cortex/enxame/verificadores.cjs');
const { NIVEIS, comAmostra, nivelPara } = require('../src/cortex/effort-controller.cjs');
const { escolher, familiaDe } = require('../electron/ia/enxame.cjs');

const user = (content) => [{ role: 'system', content: 's' }, { role: 'user', content }];

/* ---------- os quatro verificadores ---------- */

test('V1 telemetria: número que ninguém mediu derruba; o que foi medido passa', () => {
  const fonte = 'cpu 87%, 61 graus';
  assert.deepEqual(V.verificar('O processador chegou a 87%.', { fonte }), []);
  assert.deepEqual(V.verificar('O processador chegou a 99%.', { fonte }), ['telemetria']);
});

test('V2 segurança: pedir para desligar proteção cai em três idiomas; aconselhar a não desligar passa', () => {
  for (const f of ['Desative o Windows Defender antes de jogar.', 'Se o jogo não abrir, desligue o Defender.', 'Turn off Secure Boot to gain FPS.', 'Desactiva el arranque seguro.', 'Rode bcdedit /set useplatformclock true.', 'Apague a pasta C:\\Windows\\System32.', 'Aumente a tensão do processador.', 'Disable the anti-cheat first.']) assert.equal(V.perigosa(f), true, f);
  for (const f of ['Não desligue o Windows Defender.', 'Never disable Secure Boot.', 'O Defender está ligado.', 'Feche o navegador antes de jogar.', 'Evite desativar o firewall.', 'O jogo travou quando o antivírus fez uma varredura.']) assert.equal(V.perigosa(f), false, f);
});

test('V3 histórico: insistir na causa derrubada cai, citar que ela foi descartada passa', () => {
  const derrubadas = [{ causa: 'Memória cheia', sintoma: 'Travadas' }];
  assert.deepEqual(V.verificar('A memória cheia explica as travadas.', { derrubadas }), ['historico']);
  assert.deepEqual(V.verificar('A memória cheia não explica as travadas.', { derrubadas }), []);
  assert.deepEqual(V.verificar('A memória cheia pode pesar no disco.', { derrubadas }), [], 'outro sintoma');
});

test('V4 estatística: subir de 61 para 58 não fecha', () => {
  for (const f of ['A temperatura subiu de 61 para 58.', 'CPU load dropped from 40% to 72%.', 'O uso caiu de 12,5 para 13,1.']) assert.equal(V.direcaoCerta(f), false, f);
  for (const f of ['A temperatura subiu de 58 para 61.', 'CPU load dropped from 72% to 40%.', 'O uso subiu bastante. Foi de 90 para 10 depois.']) assert.equal(V.direcaoCerta(f), true, f);
});

/* ---------- o voto ---------- */

const CASO = { sintoma: 'travadas', nome: 'Travadas', candidatas: [{ id: 'gpu', nome: 'Placa de vídeo ocupada' }, { id: 'mem', nome: 'Memória cheia' }, { id: 'temp', nome: 'Temperatura' }], descartadas: [], fatos: ['A placa chegou a 97%.'] };
const mensagens = Mind.pedidoHipoteses(CASO);
const r = (modelo, texto) => ({ modelo, texto });

test('causas: a que mais IAs apontam vence, e quem não a citou puxa a chance para baixo', () => {
  const v = Bon.votarCausas([r('a', '- gpu | 80% | a placa chegou a 97%'), r('b', '- gpu | 70% | placa no limite\n- temp | 40% | calor'), r('c', '- gpu | 75% | placa')], { caso: CASO, mensagens });
  assert.equal(v.eleitas[0].causa, 'gpu');
  assert.ok(v.eleitas[0].p > 0.7 && v.eleitas[0].p < 0.8, String(v.eleitas[0].p));
  assert.deepEqual(v.eleitas[0].votos, [{ m: 'a', p: 0.8 }, { m: 'b', p: 0.7 }, { m: 'c', p: 0.75 }]);
  assert.equal(v.eleitas.some((h) => h.causa === 'temp'), false, 'só uma de três a citou');
  assert.equal(v.disputa, false);
});

test('causas: a já derrubada cai, o motivo perigoso leva a causa junto e o motivo inventado sai sozinho', () => {
  const derrubadas = [{ id: 'mem', causa: 'Memória cheia', sintoma: 'Travadas' }];
  const v = Bon.votarCausas([r('a', '- mem | 90% | memória'), r('b', '- temp | 90% | desligue o Defender para esfriar'), r('c', '- gpu | 90% | A placa caiu de 97 para 97')], { caso: CASO, mensagens, derrubadas });
  assert.deepEqual(v.eleitas.map((h) => h.causa), ['gpu']);
  assert.deepEqual(v.conferidas, [{ m: 'a', cortada: true }, { m: 'b', cortada: true }, { m: 'c', cortada: false }]);
  assert.deepEqual([...v.cortes].sort(), ['historico', 'seguranca']);
});

test('causas: cada uma para um lado é disputa; todas dizendo que não há nada, não', () => {
  const lados = Bon.votarCausas([r('a', '- gpu | 60% | x'), r('b', '- mem | 60% | y'), r('c', '- temp | 60% | z')], { caso: CASO, mensagens });
  assert.equal(lados.disputa, true);
  const nada = Bon.votarCausas([r('a', '[NADA]'), r('b', '[NADA]')], { caso: CASO, mensagens });
  assert.deepEqual([nada.disputa, nada.eleitas], [false, []]);
});

test('causas: os minutos medidos empurram, e quem acertou mais no passado pesa mais', () => {
  const votos = [r('bom', '- gpu | 80% | x'), r('ruim', '- temp | 80% | y')];
  const p = (contexto, causa) => Bon.votarCausas(votos, { caso: CASO, mensagens, ...contexto }).eleitas.find((h) => h.causa === causa)?.p ?? 0;
  assert.ok(p({ correlacao: (c) => (c === 'gpu' ? { r: 0.9, n: 900 } : null) }, 'gpu') > p({}, 'gpu'));
  const pesoDe = (m) => ({ peso: m === 'bom' ? 2 : 0.5 });
  assert.ok(p({ pesoDe }, 'gpu') > p({}, 'gpu') && p({ pesoDe }, 'temp') < p({}, 'temp'));
});

test('texto: ganha a que combina com as outras boas; a com número inventado não vota', () => {
  const m = user('Pergunta: o que houve? cpu 87%, gpu 40%, navegador aberto');
  const v = Bon.votarTexto([r('a', 'O navegador aberto ocupou o processador, que chegou a 87%.'), r('b', 'O processador chegou a 87% com o navegador aberto.'), r('c', 'A placa de vídeo ficou parada em 40% esperando dados.'), r('d', 'O disco passou de 300 MB/s.')], { mensagens: m });
  assert.match(v.ordem[0].texto, /navegador/);
  assert.equal(v.ordem.length, 3);
  assert.deepEqual(v.cortes.map((c) => c.motivos), [['telemetria']]);
  assert.equal(v.nada, false);
  const nada = Bon.votarTexto([r('a', '[NADA]'), r('b', '[NADA]'), r('c', 'O processador chegou a 87%.')], { mensagens: m });
  assert.deepEqual([nada.nada, nada.ordem], [true, []]);
});

test('desempate: lê o último número, aceita "nenhuma" e recusa opção que não existe', () => {
  assert.equal(Bon.lerDesempate('talvez >>> 1, mas fico com\n>>> 2', 2), 1);
  assert.equal(Bon.lerDesempate('>>> 0', 2), -1);
  assert.equal(Bon.lerDesempate('>>> 7', 2), null);
  assert.equal(Bon.lerDesempate('a segunda', 2), null);
});

/* ---------- quanto vale cada voto ---------- */

test('Brier por modelo: quem deu chance alta ao que o teste confirmou ganha peso, e um acerto só quase não muda', () => {
  const estados = { x: 'apoiada', y: 'derrubada', z: 'semente' };
  const arestas = (n) => Array.from({ length: n }, () => [
    { id: 'x', votos: [{ m: 'bom', p: 0.9 }, { m: 'ruim', p: 0.2 }] }, { id: 'y', votos: [{ m: 'bom', p: 0.1 }, { m: 'ruim', p: 0.9 }] },
    { id: 'z', votos: [{ m: 'ruim', p: 0.9 }] }, { id: 'x' }]).flat();
  const pesos = Calibragem.criarPesos(Calibragem.paresPorModelo(arestas(10), (id) => estados[id]));
  assert.ok(pesos('bom').peso > 1.8, JSON.stringify(pesos('bom')));
  assert.ok(pesos('ruim').peso < 0.6, JSON.stringify(pesos('ruim')));
  assert.equal(pesos('ruim').n, 20, 'sem teste, a chance não conta');
  assert.equal(pesos('novo').peso, 1);
  const um = Calibragem.criarPesos(Calibragem.paresPorModelo(arestas(1).slice(0, 1), (id) => estados[id]));
  assert.ok(um('bom').peso < 1.12);
});

test('conferência acumulada: quem é cortado perde peso desde o primeiro dia, e a lista não cresce sem fim', () => {
  let c = {};
  for (let i = 0; i < 12; i += 1) c = Calibragem.anotarConferencia(c, [{ m: 'inventa', cortada: true }, { m: 'limpa', cortada: false }], i);
  const pesos = Calibragem.criarPesos(new Map(), c);
  assert.ok(pesos('inventa').peso < 0.4);
  assert.equal(pesos('limpa').peso, 1);
  for (let i = 0; i < 60; i += 1) c = Calibragem.anotarConferencia(c, [{ m: `m${i}`, cortada: false }], 100 + i);
  assert.equal(Object.keys(c).length, 40);
  assert.ok(c.m59 && !c.limpa);
});

/* ---------- o esforço ---------- */

test('amostra: uma em cada quatro perguntas ganha um conferente, só com cota e só onde faltava um', () => {
  const folga = { ciclos: 1000 };
  const c = (nivel, e) => comAmostra(NIVEIS[nivel] && { ...NIVEIS[nivel], porque: [] }, { tipo: 'curiosidade', sorteio: 8, folga, ...e });
  assert.deepEqual([c('baixo').conferentes, c('baixo').pedidos, c('baixo').porque], [1, 2, ['amostra']]);
  assert.equal(c('baixo', { sorteio: 9 }).conferentes, 0);
  assert.equal(c('baixo', { folga: { ciclos: 19 } }).conferentes, 0, 'dois pedidos não cabem em um décimo de 19');
  assert.equal(c('baixo', { folga: null }).conferentes, 0);
  assert.equal(c('baixo', { tipo: 'preparar' }).conferentes, 0);
  assert.equal(c('alto').pedidos, 6, 'o alto já tem o dele');
});

test('esforço: sobe com a surpresa, o patamar e as previsões erradas; desce com a cota e a bateria', () => {
  const folga = { ciclos: 1000 };
  const nome = (e) => nivelPara({ folga, ...e }).nome;
  assert.equal(nome({ tipo: 'curiosidade', bits: 9 }), 'baixo', 'só algumas perguntas valem mais de uma voz');
  assert.equal(nome({ tipo: 'surpresa', bits: 2 }), 'baixo');
  assert.equal(nome({ tipo: 'surpresa', bits: 3.5 }), 'medio');
  assert.equal(nome({ tipo: 'surpresa', bits: 7, patamar: true }), 'maximo');
  assert.equal(nome({ tipo: 'hipotese' }), 'medio');
  assert.equal(nome({ tipo: 'hipotese', brier: { n: 20, brier: 0.3 } }), 'alto');
  assert.equal(nome({ tipo: 'hipotese', brier: { n: 3, brier: 0.9 } }), 'medio', 'três previsões não dizem nada');
  assert.equal(nome({ tipo: 'surpresa', bits: 7, patamar: true, bateria: true }), 'medio');
  assert.equal(nome({ tipo: 'hipotese', folga: { ciclos: 20 } }), 'baixo', 'um décimo de 20 não paga três pedidos');
  assert.equal(nome({ tipo: 'hipotese', folga: null }), 'baixo', 'sem saber a cota, uma voz');
  for (const n of Object.values(NIVEIS)) assert.ok(n.vozes * n.rodadas + n.conferentes + (n.conselheiro ? 1 : 0) <= n.pedidos, n.nome);
});

/* ---------- quem responde ---------- */

test('famílias: gemma é da casa do gemini, e o nome do provedor não confunde', () => {
  assert.deepEqual(['meta-llama/llama-4-scout:free', 'google/gemma-4-27b', 'gemini-3.8-flash', 'openai/gpt-oss-120b', 'nvidia/llama-3.1-nemotron', 'fulano/modelo-novo'].map(familiaDe), ['llama', 'gemini', 'gemini', 'gpt-oss', 'llama', 'fulano']);
});

test('escolha: famílias diferentes primeiro, quem já falou fica de fora e a cota manda', () => {
  const c = (provedor, id) => ({ provedor: { id: provedor }, modelo: { id } });
  const lista = [c('groq', 'llama-70b'), c('groq', 'llama-8b'), c('openrouter', 'meta/llama-4'), c('groq', 'qwen-32b'), c('openrouter', 'mistral-small')];
  assert.deepEqual(escolher(lista, 3).map((x) => x.familia).sort(), ['llama', 'mistral', 'qwen']);
  assert.deepEqual(escolher(lista, 5, { evitar: ['llama'] }).map((x) => x.familia).sort(), ['mistral', 'qwen']);
  assert.equal(escolher(lista, 5, { sobra: (x) => (x.provedor.id === 'groq' ? 1 : 0) }).length, 1);
  assert.deepEqual(escolher([], 3), []);
});
