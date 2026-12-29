/*
 * O PC arrumado para o jogo aberto (0.11.20, item 62): em quais núcleos o jogo roda, quando o modo de energia sobe, a
 * ordem com o coletor e a volta de tudo no fim. O coletor de verdade roda no CI (sensor-host/testes/jogo-real.cjs).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { escolherNucleos, FUNDO } = require('../electron/perf/topology-scheduler.cjs');
const { MELHOR_DESEMPENHO, porqueNao } = require('../electron/perf/power-overlay.cjs');
const { createJogoAberto } = require('../electron/perf/jogo-aberto.cjs');
const { CATALOGO } = require('../electron/detect/anticheat.cjs');

const MB = 1024 * 1024;
const EQUILIBRADO = '00000000-0000-0000-0000-000000000000';
/** Núcleos em sequência: cada grupo é { n, classe, cache, parados }. */
function pc(grupos, bytes) {
  const nucleos = [];
  for (const g of grupos) for (let i = 0; i < g.n; i += 1) nucleos.push({ id: 256 + nucleos.length, grupo: 0, logico: nucleos.length, fisico: nucleos.length, cache: g.cache || 0, classe: g.classe || 0, parado: i < (g.parados || 0) });
  return { nucleos, caches: Object.entries(bytes).map(([logico, mb]) => ({ grupo: 0, logico: Number(logico), bytes: mb * MB })) };
}
const faixa = (de, n) => Array.from({ length: n }, (_, i) => 256 + de + i);

test('Ryzen X3D de dois blocos: o jogo prefere o bloco com o cache extra', () => {
  assert.deepEqual(escolherNucleos(pc([{ n: 16, cache: 0 }, { n: 16, cache: 16 }], { 0: 96, 16: 32 })), { motivo: 'cache', ids: faixa(0, 16) });
  assert.deepEqual(escolherNucleos(pc([{ n: 16, cache: 0 }, { n: 16, cache: 16 }], { 0: 32, 16: 96 })).ids, faixa(16, 16));
  assert.deepEqual(escolherNucleos(pc([{ n: 12, cache: 0 }, { n: 12, cache: 12 }], { 0: 96, 12: 32 })).ids, faixa(0, 12), '7900X3D: 6 núcleos por bloco');
  // 9950X3D2: os dois blocos têm o cache extra. Um só, e o que não está dormindo.
  assert.deepEqual(escolherNucleos(pc([{ n: 16, cache: 0 }, { n: 16, cache: 16 }], { 0: 96, 16: 96 })).ids, faixa(0, 16));
  assert.deepEqual(escolherNucleos(pc([{ n: 16, cache: 0, parados: 16 }, { n: 16, cache: 16 }], { 0: 96, 16: 96 })).ids, faixa(16, 16));
});

test('o driver da AMD escolheu o outro bloco para este jogo: o Nexo não briga com ele', () => {
  assert.deepEqual(escolherNucleos(pc([{ n: 16, cache: 0, parados: 14 }, { n: 16, cache: 16 }], { 0: 96, 16: 32 })), { motivo: 'estacionado', ids: [] });
  assert.equal(escolherNucleos(pc([{ n: 16, cache: 0, parados: 14 }, { n: 16, cache: 16, parados: 12 }], { 0: 96, 16: 32 })).motivo, 'cache', 'com tudo dormindo, ninguém escolheu nada');
});

test('Intel de dois tipos de núcleo: só quando os rápidos bastam sozinhos', () => {
  assert.deepEqual(escolherNucleos(pc([{ n: 16, classe: 1 }, { n: 16, classe: 0 }], { 0: 36 })), { motivo: 'rapidos', ids: faixa(0, 16) });
  assert.equal(escolherNucleos(pc([{ n: 12, classe: 1 }, { n: 8, classe: 0 }], { 0: 24 })).motivo, 'poucos', '13600K');
  assert.equal(escolherNucleos(pc([{ n: 8, classe: 1 }, { n: 16, classe: 0 }], { 0: 36 })).motivo, 'poucos', '285K, sem Hyper-Threading');
});

test('sem o que escolher, fica com o Windows', () => {
  assert.equal(escolherNucleos(pc([{ n: 16 }], { 0: 96 })).motivo, 'iguais', '9800X3D: um bloco só');
  assert.equal(escolherNucleos(pc([{ n: 16, cache: 0 }, { n: 16, cache: 16 }], { 0: 32, 16: 32 })).motivo, 'iguais', '9950X');
  assert.equal(escolherNucleos({}).motivo, 'sem-leitura');
});

test('o modo de energia só sobe na tomada, no plano Equilibrado e sem economia de energia', () => {
  const bom = { tomada: true, economia: false, equilibrado: true, modo: EQUILIBRADO };
  assert.equal(porqueNao(bom), null);
  assert.equal(porqueNao({ ...bom, tomada: false }), 'bateria');
  assert.equal(porqueNao({ ...bom, economia: true }), 'economia');
  assert.equal(porqueNao({ ...bom, equilibrado: false }), 'plano');
  assert.equal(porqueNao({ ...bom, modo: MELHOR_DESEMPENHO }), 'ja');
  assert.equal(porqueNao({ ...bom, modo: null }), 'sem-leitura');
  assert.equal(porqueNao(null), 'sem-leitura');
});

test('a lista de fundo não tem anti-cheat, antivírus, chamada, gravação nem quem cuida de mouse e luzes', () => {
  const lista = new Set(FUNDO.map((n) => n.toLowerCase()));
  for (const nome of [...CATALOGO.flatMap((ac) => ac.processos), 'msmpeng', 'discord', 'ms-teams', 'obs64', 'spotify', 'steamwebhelper', 'steam', 'icue', 'lghub', 'explorer', 'chrome', 'msedge', 'svchost', 'nvcontainer']) assert.equal(lista.has(nome), false, nome);
  assert.ok(FUNDO.every((n) => !/[;\n]/.test(n)));
});

const X3D = pc([{ n: 16, cache: 0 }, { n: 16, cache: 16 }], { 0: 96, 16: 32 });
const LIDO = { ...X3D, energia: { tomada: true, economia: false, equilibrado: true, modo: EQUILIBRADO }, antiCheat: false };
/** Um coletor de mentira: `respostas` troca o que ele diz a cada fato. */
function montar({ respostas = {}, ...opcoes } = {}) {
  const c = { pedidos: [], abertos: 0, resumos: [], relogios: [], ouvinte: null };
  const padrao = { ler: LIDO, nucleos: { erro: 0 }, fundo: { total: 3 }, abas: { total: 9 }, nexo: { total: 1 }, energia: { ok: true }, fim: { fundo: 3, energia: true } };
  const eventos = {
    disponivel: () => true,
    abrir(o) {
      assert.equal(o.jogo, true);
      c.abertos += 1; c.ouvinte = o;
      return {
        pedir(texto) {
          c.pedidos.push(texto);
          const fato = texto.split(' ')[0];
          const r = Object.hasOwn(respostas, fato) ? respostas[fato] : padrao[fato];
          if (r === 'cai') { o.aoSair('caiu'); return; }
          if (r) setImmediate(() => { o.aoLer({ fato: 'fim' }); o.aoLer(r === 'erro' ? { fato: 'erro' } : { fato, ...r }); });
        },
        fechar() { c.abertos -= 1; c.pedidos.push('(fechou)'); }
      };
    }
  };
  const setTimer = (fn, ms) => { const r = { fn, ms, unref() {} }; c.relogios.push(r); return r; };
  const clearTimer = (r) => { c.relogios = c.relogios.filter((x) => x !== r); };
  c.vence = async (ms) => { const r = c.relogios.find((x) => x.ms === ms); clearTimer(r); r.fn(); for (let i = 0; i < 6; i += 1) await new Promise(setImmediate); };
  c.cuidado = createJogoAberto({ eventos, aoMudar: (r) => c.resumos.push(r), agora: () => 1000, setTimer, clearTimer, ...opcoes });
  return c;
}
const JOGO = { pid: 4242, name: 'Jogo' };

test('o jogo abre: núcleos, fundo e energia; fecha: tudo volta antes de o coletor ser solto', async () => {
  const c = montar();
  await c.cuidado.comecou(JOGO);
  assert.deepEqual(c.resumos.at(-1), { nome: 'Jogo', em: 1000, aberto: true, nucleos: 'cache', fundo: 3, abas: 9, energia: 'subiu', memoria: 0 });
  assert.deepEqual(c.pedidos.map((p) => p.split(' ')[0]), ['ler', 'fundo', 'abas', 'nexo', 'nucleos', 'energia']);
  assert.equal(c.pedidos[4], `nucleos 4242 ${faixa(0, 16).join(',')}`);
  assert.equal(c.pedidos[5], `energia ${MELHOR_DESEMPENHO}`);
  await c.cuidado.terminou();
  assert.deepEqual(c.pedidos.slice(-2), ['fim', '(fechou)']);
  assert.equal(c.resumos.at(-1).aberto, false);
  assert.equal(c.abertos, 0);
  assert.equal(c.relogios.length, 0);
  await c.cuidado.terminou();
  assert.equal(c.pedidos.at(-1), '(fechou)');
});

test('um jogo que não deixa é anotado e nunca mais é perguntado', async () => {
  const c = montar({ respostas: { nucleos: { erro: 5 } } });
  await c.cuidado.comecou(JOGO);
  assert.equal(c.resumos.at(-1).nucleos, 'negado');
  assert.equal(c.resumos.at(-1).energia, 'subiu', 'o resto não depende do jogo');
  await c.cuidado.comecou(JOGO); // o observador caiu e viu o mesmo jogo de novo
  await c.cuidado.terminou();
  assert.equal(c.pedidos.filter((p) => p.startsWith('nucleos')).length, 1);
  await c.cuidado.comecou({ ...JOGO, pid: 99 });
  assert.equal(c.pedidos.filter((p) => p.startsWith('nucleos')).length, 2, 'outro processo é outra pergunta');
});

test('memória de espera: só com o ajuste ligado, e o total solto se soma no resumo', async () => {
  const vistos = [];
  const memoria = { ligada: () => true, cuidar: async (lida, pid) => { vistos.push([lida.frente, pid]); return 500; } };
  const c = montar({ memoria, respostas: { memoria: { memoria: {}, frente: 7 } } });
  await c.cuidado.comecou(JOGO);
  assert.equal(c.resumos.at(-1).memoria, 500);
  await c.vence(120000);
  assert.equal(c.resumos.at(-1).memoria, 1000);
  assert.equal('pid' in c.resumos.at(-1), false, 'o número do processo não vai para a tela');
  assert.deepEqual(vistos, [[7, 4242], [7, 4242]]);
  const desligado = montar({ memoria: { ...memoria, ligada: () => false } });
  await desligado.cuidado.comecou(JOGO);
  assert.equal(desligado.pedidos.some((p) => p.startsWith('memoria')), false);
});

test('com um anti-cheat aberto, o processo do jogo não é tocado', async () => {
  const c = montar({ respostas: { ler: { ...LIDO, antiCheat: true } } });
  await c.cuidado.comecou(JOGO);
  assert.equal(c.resumos.at(-1).nucleos, 'anti-cheat');
  assert.equal(c.pedidos.some((p) => p.startsWith('nucleos')), false);
});

test('desligado, com um teste medindo ou sem o coletor, nada acontece', async () => {
  for (const opcoes of [{ ligado: () => false }, { ocupado: () => true }]) {
    const c = montar(opcoes);
    assert.equal(await c.cuidado.comecou(JOGO), null);
    assert.deepEqual(c.pedidos, []);
  }
  assert.equal(await createJogoAberto({ eventos: null }).comecou(JOGO), null);
});

test('o coletor que cai, recusa ou não responde não prende ninguém', async () => {
  const caiu = montar({ respostas: { nucleos: 'cai' } });
  await caiu.cuidado.comecou(JOGO);
  assert.equal(caiu.resumos.at(-1).aberto, false);
  await caiu.cuidado.terminou();
  assert.equal(caiu.pedidos.at(-1).split(' ')[0], 'nucleos', 'não há mais com quem falar');

  const recusou = montar({ respostas: { energia: 'erro', nucleos: { erro: 87 } } });
  await recusou.cuidado.comecou(JOGO);
  assert.deepEqual([recusou.resumos.at(-1).energia, recusou.resumos.at(-1).nucleos], ['recusado', 'recusado']);

  const mudo = montar({ respostas: { ler: null, fim: null } });
  const feito = mudo.cuidado.comecou(JOGO);
  await new Promise(setImmediate);
  await mudo.vence(5000); await mudo.vence(5000);
  assert.equal(await feito, null);
  assert.equal(mudo.abertos, 0);
  assert.deepEqual(mudo.resumos, []);
});

test('quem abre no meio do jogo também entra, e a queda no meio aparece', async () => {
  const respostas = { fundo: { total: 3 } };
  const c = montar({ respostas });
  await c.cuidado.comecou(JOGO);
  respostas.fundo = { total: 5 };
  await c.vence(120000);
  assert.equal(c.resumos.at(-1).fundo, 5);
  assert.ok(c.relogios.some((r) => r.ms === 120000), 'a próxima ronda está marcada');
  c.ouvinte.aoSair('caiu');
  assert.equal(c.cuidado.ultimo().aberto, false);
  assert.equal(c.relogios.length, 0);
});

test('o Nexo fechando no meio do jogo espera a volta, mas não para sempre', async () => {
  const c = montar();
  assert.equal(c.cuidado.aoSair(), null);
  await c.cuidado.comecou(JOGO);
  const avisos = c.resumos.length;
  await c.cuidado.aoSair();
  assert.deepEqual(c.pedidos.slice(-2), ['fim', '(fechou)']);
  assert.equal(c.resumos.length, avisos, 'o estado do app já fechou: ninguém grava mais nada');

  const mudo = montar({ respostas: { fim: null } });
  await mudo.cuidado.comecou(JOGO);
  const saida = mudo.cuidado.aoSair();
  await mudo.vence(1500);
  await saida;
});

test('no app: depois do plano de energia do jogo, e a volta na ordem inversa', () => {
  const ler = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replaceAll('\r\n', '\n');
  const detect = ler('electron', 'ipc', 'detect.cjs');
  assert.match(detect, /silencio\.conferir\(\)\.then\(\(\) => nx\.perfisJogo\.comecou\(game\)\)\.then\(\(\) => nx\.jogoAberto\.comecou\(game\)\)/);
  assert.match(detect, /jogoAberto\.terminou\(\)\.then\(\(\) => nx\.perfisJogo\.terminou\(\)\)\.then\(\(\) => nx\.silencio\.conferir\(\)\)/);
  assert.match(ler('main.cjs'), /\[nx\.fecharCortex\(\), nx\.jogoAberto\.aoSair\(\)\]/);
  const nucleos = ler('sensor-host', 'NucleosDoPc.cs');
  assert.match(nucleos, /PodeAjustarPouco = 0x2000/, 'o menor acesso que serve: não lê nem mexe na memória do jogo');
  assert.doesNotMatch(nucleos + ler('sensor-host', 'FundoLeve.cs'), /SetProcessAffinityMask|SetPriorityClass|ReadProcessMemory/);
});
