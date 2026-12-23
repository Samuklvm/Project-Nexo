'use strict';
// 0.11.19 (itens 43 e 50): voltar atrás na conversa sem perder nada por 30 dias, e o começo de uma conversa longa resumido
// por referência em 450 a 650 tokens.
const test = require('node:test');
const assert = require('node:assert/strict');
const { C, createConversa, memFs, path } = require('./ia-conversa.comum.cjs');
const { CURTO, podarPacote, resumir, tokens } = require('../electron/conversa-resumo.cjs');
const { DIAS } = require('../electron/conversa-pontos.cjs');

const DIA = 86400000;
function montar(opts = {}) {
  const r = { agora: 1e12, pedidos: [], fs: opts.fs || memFs(), acoes: null };
  r.now = () => (r.agora += 1000);
  const ia = {
    ask: async (messages) => { r.pedidos.push(messages); return { text: opts.resposta || `resposta ${r.pedidos.length}`, model: 'm/x:free', via: 'gratis' }; },
    cotaBaixa: () => r.baixa === true
  };
  r.abrir = () => createConversa({ fs: r.fs, path, dir: '/d', ia, now: r.now, executor: opts.executor || null, context: async () => ({}) });
  r.c = r.abrir();
  return r;
}
const textos = (v) => v.conv.msgs.map((m) => m.text);
async function tres(r) {
  let v = await r.c.send(null, 'um');
  v = await r.c.send(v.atual, 'dois');
  return r.c.send(v.atual, 'três');
}

test('voltar: o trecho sai, o texto volta para a caixa, e trazer de volta põe tudo no lugar', async () => {
  const r = montar();
  const v = await tres(r);
  const antes = textos(v);
  const volta = await r.c.ponto(v.atual, 'voltar', 2);
  assert.equal(volta.texto, 'dois');
  assert.deepEqual(textos(volta), ['um', 'resposta 1']);
  const [p] = volta.conv.pontos;
  assert.deepEqual([p.de, p.n, p.ajustes], [2, 4, 0]);
  assert.equal(Math.round((p.ate - r.agora) / DIA), DIAS);
  await r.c.send(v.atual, 'outro caminho');
  assert.ok(!JSON.stringify(r.pedidos.at(-1)).includes('três'), 'a IA não recebe o que saiu');
  const trouxe = await r.c.ponto(v.atual, 'trazer', p.id);
  assert.deepEqual(textos(trouxe), antes);
  assert.equal(trouxe.conv.pontos[0].n, 2, 'o outro caminho também fica guardado');
  await assert.rejects(r.c.ponto(v.atual, 'voltar', 1), /./, 'só volta até uma pergunta');
  await assert.rejects(r.c.ponto(v.atual, 'trazer', 'nada'), /guardado/);
  await assert.rejects(r.c.ponto(v.atual, 'inventado', 1), /./);
});

test('editar a última pergunta guarda a versão anterior, e dá para passar por todas', async () => {
  const r = montar();
  let v = await r.c.send(null, 'a');
  v = await r.c.send(v.atual, 'b', { refazer: true });
  v = await r.c.send(v.atual, 'c', { refazer: true });
  const vistas = [];
  for (let i = 0; i < 3; i += 1) { v = await r.c.ponto(v.atual, 'trazer', v.conv.pontos[0].id); vistas.push(v.conv.msgs[0].text); } // eslint-disable-line no-await-in-loop
  assert.deepEqual([...vistas].sort(), ['a', 'b', 'c']);
});

test('trecho de um caminho que não existe mais não aparece solto no meio de outro', async () => {
  const r = montar();
  const v = await tres(r);
  await r.c.ponto(v.atual, 'voltar', 4);
  let x = await r.c.ponto(v.atual, 'voltar', 0);
  assert.equal(x.conv.pontos.length, 1);
  for (const q of ['x', 'y', 'z']) x = await r.c.send(v.atual, q); // eslint-disable-line no-await-in-loop
  assert.deepEqual(x.conv.pontos.map((p) => p.de), [0], 'o de 4 falas era do outro caminho');
});

test('fica guardado em disco, some depois de 30 dias e junto com a conversa', async () => {
  const r = montar();
  const v = await tres(r);
  await r.c.ponto(v.atual, 'voltar', 2);
  assert.equal((await r.abrir().get(v.atual)).conv.pontos.length, 1, 'abre de novo com o ponto');
  r.agora += (DIAS + 1) * DIA;
  assert.equal((await r.abrir().get(v.atual)).conv.pontos.length, 0);
  const w = await r.c.send(null, 'segredo');
  await r.c.ponto(w.atual, 'voltar', 0);
  assert.match(r.fs.files.get(path.join('/d', 'conversa-pontos.json')), /segredo/);
  await r.c.apagar(w.atual);
  assert.doesNotMatch(r.fs.files.get(path.join('/d', 'conversa-pontos.json')), /segredo/);
});

test('voltar não mexe no PC: a próxima IA fica sabendo do ajuste que ainda vale, e um clique desfaz', async () => {
  const feita = { id: 'a1', tool: 'cortex_modos', classe: 'reversivel', args: { modo: 'x' }, estado: 'feito', resumo: 'Liguei o modo', at: 5, desfazer: { modo: 'y' } };
  const pedidos = [];
  const executor = {
    list: () => [], prompt: () => '', nomes: () => ['cortex_modos'], permissao: async () => 'pedir', resultsText: () => '',
    handle: async () => [feita], sessaoDe: (msgs) => { pedidos.push(msgs); return {}; },
    answer: async (a, op) => { assert.equal(op, 'desfazer'); return { ...a, estado: 'desfeito' }; }
  };
  const r = montar({ executor });
  r.fs.files.set(path.join('/d', 'conversa.json'), JSON.stringify({ v: 2, atual: 'c1', convs: [{ id: 'c1', titulo: 'x', at: 1, msgs: [{ role: 'user', text: 'liga', at: 1 }, { role: 'assistant', text: 'liguei', at: 2, acoes: [feita] }] }] }));
  let v = await r.c.ponto('c1', 'voltar', 0);
  assert.equal(v.conv.pontos[0].ajustes, 1);
  await r.c.send('c1', 'e agora?');
  assert.match(r.pedidos.at(-1)[0].content, /cortex_modos .*continua valendo no PC/);
  assert.ok(JSON.stringify(pedidos.at(-1)).includes('cortex_modos'), 'a política de segurança também conta a ação que saiu da conversa');
  v = await r.c.ponto('c1', 'desfazer', (await r.c.get('c1')).conv.pontos[0].id);
  assert.deepEqual(v.desfeitos, { feitos: 1, falhas: 0 });
  assert.equal(v.conv.pontos[0].ajustes, 0);
  await r.c.send('c1', 'e agora?');
  assert.doesNotMatch(r.pedidos.at(-1)[0].content, /continua valendo no PC/);
});

const FALAS = Array.from({ length: 30 }, (_, i) => ({
  n: i + 1, m: i % 2 ? { role: 'assistant', text: `Resposta ${i + 1}. ${'O disco e a memória estão dentro do normal hoje. '.repeat(8)}` } : { role: 'user', text: i === 4 ? 'O driver da NVIDIA 560.94 travou o Hollow Knight?' : `Pergunta ${i + 1} sobre o monitor, o som e outras coisas do dia a dia do PC` }
}));

test('resumo: 450 a 650 tokens, com a fala que tem a ver com a pergunta e o número de cada uma', () => {
  const r = resumir({ falas: FALAS, pergunta: 'qual driver da nvidia eu falei?' });
  assert.ok(tokens(r) >= 450 && tokens(r) <= 650, `${tokens(r)} tokens`);
  assert.match(r, /#5 pessoa: "O driver da NVIDIA 560\.94 travou/);
  assert.match(r, /Sem espaço aqui: as que começam em #/);
  const ns = [...r.matchAll(/^- #(\d+)/gm)].map((m) => Number(m[1]));
  assert.deepEqual(ns, [...ns].sort((a, b) => a - b), 'na ordem da conversa');
  assert.equal(resumir({ falas: [], pergunta: 'x' }), '');
  assert.match(resumir({ falas: FALAS.slice(0, 2), pergunta: '???' }), /#1 pessoa/, 'sem palavra nenhuma, vão as mais recentes');
});

test('resumo: o que foi feito no PC pesa mais que a palavra da IA', () => {
  const falas = [
    { n: 1, m: { role: 'user', text: 'oi' } }, { n: 2, m: { role: 'assistant', text: 'temperatura temperatura temperatura' } },
    { n: 3, m: { role: 'user', text: 'mede' } }, { n: 4, m: { role: 'assistant', text: 'pronto', acoes: [{ tool: 'nexo_medir', resumo: 'temperatura 71 graus' }] } },
    { n: 5, m: { role: 'user', text: 'nada' } }, { n: 6, m: { role: 'assistant', text: 'nada' } }
  ];
  const r = resumir({ falas, pergunta: 'temperatura', teto: 97 });
  assert.match(r, /#3 pessoa: "mede"/);
  assert.doesNotMatch(r, /#1 pessoa/);
});

test('resumo em japonês: acha a fala sem espaços entre as palavras', () => {
  const falas = FALAS.map((f) => (f.n === 3 ? { n: 3, m: { role: 'user', text: 'グラフィックの温度が高いです' } } : f));
  assert.match(resumir({ falas, pergunta: '温度はどうでしたか' }), /#3 pessoa: "グラフィック/);
});

test('conversa longa: o começo vai em resumo; /compact encurta e "ler inteira" volta ao normal', async () => {
  const r = montar({ resposta: `Certo. ${'Texto da resposta com detalhes do PC. '.repeat(30)}` });
  let v = await r.c.send(null, 'Meu mouse Logitech G305 falha no meio do jogo');
  for (let i = 0; i < 6; i += 1) v = await r.c.send(v.atual, `Pergunta número ${i} sobre outra coisa`); // eslint-disable-line no-await-in-loop
  v = await r.c.send(v.atual, 'e aquele mouse?');
  const [sistema, ...falas] = r.pedidos.at(-1);
  assert.match(sistema.content, /#1 pessoa: "Meu mouse Logitech G305/);
  assert.ok(v.reply.resumidas > 0);
  const inteiras = falas.length;
  v = await r.c.ponto(v.atual, 'resumir', true);
  assert.equal(v.conv.resumoAte, v.conv.msgs.length - 2);
  await r.c.send(v.atual, 'oi');
  assert.ok(r.pedidos.at(-1).length - 1 < inteiras);
  assert.equal((await r.abrir().get(v.atual)).conv.resumoAte, v.conv.resumoAte, 'continua depois de fechar o app');
  v = await r.c.ponto(v.atual, 'resumir', false);
  assert.equal(v.conv.resumoAte, 0);
  assert.equal(r.c.fala(1).texto, 'Meu mouse Logitech G305 falha no meio do jogo');
  assert.match(r.c.fala(999).erro, /não existe/);
});

test('cota no fim: só a última ida e volta vai inteira, mesmo com uma resposta enorme', async () => {
  const r = montar({ resposta: 'x'.repeat(5000) });
  let v = await r.c.send(null, 'primeira');
  v = await r.c.send(v.atual, 'segunda');
  r.baixa = true;
  await r.c.send(v.atual, 'terceira');
  const m = r.pedidos.at(-1);
  assert.deepEqual(m.map((x) => x.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(m[1].content, 'segunda');
  assert.ok(m[1].content.length + m[2].content.length <= CURTO.historyChars);
  assert.match(m[0].content, /#1 pessoa: "primeira"/);
});

test('pacote podado: fica o topo, o título do item e o que tem a ver com a pergunta', () => {
  const linhas = ['Humor: calmo', 'PC: Ryzen', 'Agora: 12%', 'Investigações:', ...Array.from({ length: 40 }, (_, i) => `- 0${i % 9}/12 memória ocupada na rodada ${i}: não provado, só aparece junto`), 'Propostas de otimização:', '- Trocar o plano de energia: provada.'];
  const p = podarPacote(linhas.join('\n'), 'o plano de energia funcionou?');
  assert.ok(p.length <= CURTO.packChars);
  assert.match(p, /^Humor: calmo\nPC: Ryzen\nAgora: 12%\n/);
  assert.match(p, /Propostas de otimização:\n- Trocar o plano de energia: provada\.$/);
  assert.equal(podarPacote('curto', 'x'), 'curto');
});

test('conversa que passa de 200 falas: o ponto e o resumo descem junto com ela', async () => {
  const r = montar();
  const msgs = Array.from({ length: 199 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `f${i}`, at: i + 1 }));
  r.fs.files.set(path.join('/d', 'conversa.json'), JSON.stringify({ v: 2, atual: 'c1', convs: [{ id: 'c1', titulo: 'x', at: 1, resumoAte: 100, msgs }] }));
  await r.c.ponto('c1', 'voltar', 198);
  let v = await r.c.send('c1', 'nova');
  assert.equal(v.conv.msgs.length, C.LIMITS.stored);
  assert.deepEqual([v.conv.pontos[0].de, v.conv.resumoAte], [198, 100]);
  v = await r.c.send('c1', 'mais uma');
  assert.deepEqual([v.conv.pontos[0].de, v.conv.resumoAte], [196, 98]);
  v = await r.c.ponto('c1', 'trazer', v.conv.pontos[0].id);
  assert.equal(v.conv.msgs.at(-1).text, 'f198');
});
