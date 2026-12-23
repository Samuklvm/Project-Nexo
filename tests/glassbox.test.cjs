'use strict';
// A tela da Caixa de Vidro (0.11.18, 18.5d parte 2): o que chega pela porta vira blocos, todo código tem tradução, e a
// frase do Cortex sai no idioma da tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const G = require('../src/cortex/glassbox.js');
const { ESTADOS: NOMES, createLiveStream } = require('../src/cortex/live-stream.js');
const { GUARDADOS, PASSOS, TRABALHOS, doRegistro } = require('../src/cortex/ciclos/mente.cjs');
const { MOTIVO } = require('../src/cortex/ciclos/pensamento.cjs');
const Narrate = require('../src/cortex/narrate.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const PT = JSON.parse(read('locales/pt-BR/cortex.json'));
const ev = (n, trace, mais = {}) => ({ n, at: 1000 * n, estado: 'RACIOCINANDO_LIVRE', codigo: 'pensamento', trace, inv: null, texto: null, cortes: null, dados: null, ...mais });
const inicio = (eventos, mais = {}) => ({ tipo: 'inicio', estado: { nome: 'VIGILANCIA_LOCAL', desde: 1 }, eventos, raciocinios: [], mais: false, ...mais });

test('modelo: passos seguidos do mesmo assunto viram um bloco, do mais novo ao mais antigo', () => {
  const m = G.criarModelo();
  const r = m.aplicar(inicio([ev(1, 'inv-1'), ev(2, 'inv-1', { inv: 1 }), ev(3, 'inv-2'), ev(4, 'inv-1')]));
  assert.equal(r.tudo, true);
  assert.deepEqual(m.blocos().map((b) => [b.trace, b.eventos.map((e) => e.n)]), [['inv-1', [4]], ['inv-2', [3]], ['inv-1', [1, 2]]]);
  assert.equal(m.blocos().at(-1).inv, 1);
});

test('modelo: um lote mexe só nos blocos que mudaram, e o raciocínio acompanha o assunto', () => {
  const m = G.criarModelo();
  m.aplicar(inicio([ev(1, 'a'), ev(2, 'b')]));
  const r = m.aplicar({ tipo: 'lote', estado: { nome: 'RACIOCINANDO_LIVRE', desde: 9 }, eventos: [ev(3, 'b')], pensando: { b: 'primeiro ' } });
  assert.deepEqual([[...r.blocos], r.tudo, r.estado], [['b2'], false, true]);
  m.aplicar({ tipo: 'lote', pensando: { b: 'depois' } });
  assert.deepEqual([m.blocos()[0].raciocinio, m.blocos()[0].aberto], ['primeiro depois', true]);
  m.aplicar({ tipo: 'lote', pensou: ['b'] });
  assert.equal(m.blocos()[0].aberto, false);
  m.aplicar({ tipo: 'lote', pensando: { b: 'x'.repeat(G.MAX.raciocinio + 50) } });
  assert.equal(m.blocos()[0].raciocinio.length, G.MAX.raciocinio, 'o raciocínio tem teto');
});

test('modelo: a página mais antiga entra por baixo e emenda o assunto que ela partiu ao meio', () => {
  const m = G.criarModelo();
  m.aplicar(inicio([ev(5, 'a'), ev(6, 'b')], { mais: true }));
  assert.deepEqual([m.mais(), m.antes()], [true, 5]);
  m.aplicar({ tipo: 'pagina', eventos: [ev(3, 'c'), ev(4, 'a')], raciocinios: [], mais: false });
  assert.deepEqual(m.blocos().map((b) => b.eventos.map((e) => e.n)), [[6], [4, 5], [3]]);
  assert.deepEqual([m.mais(), m.antes()], [false, 3]);
});

test('modelo: a tela guarda um teto de passos, e o que saiu volta pela página', () => {
  const m = G.criarModelo();
  m.aplicar(inicio([]));
  for (let n = 1; n <= G.MAX.eventos + 40; n += 1) m.aplicar({ tipo: 'lote', eventos: [ev(n, `t${n}`)], pensando: { [`t${n}`]: 'p' } });
  assert.equal(m.total(), G.MAX.eventos);
  assert.deepEqual([m.mais(), m.antes()], [true, 41]);
});

test('modelo: "Enquanto você estava fora" conta sem a vigília e some com o Entendi; mensagem estranha não quebra', () => {
  const m = G.criarModelo();
  assert.equal(m.aplicar({ tipo: 'fora', resumo: { porEstado: { VIGILANCIA_LOCAL: 90, RACIOCINANDO_LIVRE: 2, TESTANDO_HIPOTESE: 5 }, falas: [] } }).fora, true);
  assert.deepEqual(G.contagem(m.fora()), [{ estado: 'testando', n: 5 }, { estado: 'pensando', n: 2 }]);
  m.esquecerFora();
  assert.equal(m.fora(), null);
  for (const estranha of [null, 'x', {}, { tipo: 'lote' }, { tipo: 'pagina' }]) assert.doesNotThrow(() => m.aplicar(estranha));
});

test('a tela entende o que a linha do tempo de verdade manda', () => {
  let tocar = () => {};
  const linha = createLiveStream({ now: () => 5000, agendar: (fn) => { tocar = fn; return 1; }, desagendar: () => {} });
  const m = G.criarModelo();
  linha.ver({ estado: 'SURPRESA_DETECTADA', codigo: 'notei', inv: 4, texto: 'antes' });
  linha.conectar((msg) => m.aplicar(msg));
  linha.ver({ estado: 'RACIOCINANDO_LIVRE', codigo: 'plano', inv: 4, texto: 'depois' });
  linha.pensar('inv-4', 'porque sim');
  tocar();
  const [b] = m.blocos();
  assert.deepEqual([b.inv, b.eventos.map((e) => e.texto), b.raciocinio, m.estado().curto], [4, ['antes', 'depois'], 'porque sim', 'pensando']);
});

/* ---------- Textos ---------- */
const tem = (chave) => typeof PT[`cortex.mente.${chave}`] === 'string';
const temPlural = (chave) => tem(`${chave}_one`) && tem(`${chave}_other`);

test('os 8 estados têm nome, contagem e cor próprios', () => {
  const css = read('glassbox.css');
  assert.deepEqual(Object.keys(G.ESTADOS), NOMES);
  for (const curto of Object.values(G.ESTADOS)) {
    assert.ok(tem(`estado.${curto}`), curto);
    if (curto === 'vigiando') continue; // é o fundo: não conta nem ganha cor
    assert.ok(temPlural(`fora.${curto}`), `fora.${curto}`);
    assert.ok(css.includes(`[data-estado="${curto}"]`), `cor de ${curto}`);
  }
});

test('todo código que o Cortex conta tem a frase dele, e nenhuma frase sobra', () => {
  const fontes = ['src/cortex/ciclos/ajustes.cjs', 'src/cortex/ciclos/coordenador-ia.cjs', 'src/cortex/ciclos/enxame.cjs', 'src/cortex/ciclos/pensamento.cjs', 'src/cortex/ciclos/mente.cjs', 'electron/runtime/mente-viva.cjs'].map(read).join('\n');
  const codigos = new Set(['pensamento', 'plano', 'ia.pensar', ...Object.values(PASSOS).map((p) => p[1]), ...Object.values(GUARDADOS), ...Object.keys(TRABALHOS).map((k) => `trabalho.${k}`), ...Object.values(MOTIVO).map((m) => `ia.${m}`)]);
  for (const [, c] of fontes.matchAll(/codigo: '([a-z.-]+)'/g)) codigos.add(c);
  for (const [, on, off] of fontes.matchAll(/codigo: \w+ \? '(\w+)' : '(\w+)'/g)) { codigos.add(on); codigos.add(off); }
  for (const [, c] of fontes.matchAll(/'(mcp\.[a-z]+)'/g)) codigos.add(c);
  for (const [, m] of fontes.matchAll(/\{ motivo: '(coordenador)'/g)) codigos.add(`ia.${m}`);
  const comNumero = new Set(['conversa.lembrou']);
  for (const c of codigos) {
    const chave = `ev.${G.chaveDe(c)}`;
    assert.ok(comNumero.has(c) ? temPlural(chave) : tem(chave), `falta cortex.mente.${chave}`);
  }
  const usadas = new Set([...codigos].map((c) => G.chaveDe(c)));
  const sobras = Object.keys(PT).filter((k) => k.startsWith('cortex.mente.ev.')).map((k) => k.slice('cortex.mente.ev.'.length).replace(/_(one|other)$/, '')).filter((k) => !usadas.has(k));
  assert.deepEqual([...new Set(sobras)], []);
});

/** Liga as partes de verdade do processo principal (idioma e mente) com um Electron de mentira. */
function processoPrincipal() {
  const canais = {};
  const nx = { app: { whenReady: () => ({ then: () => {} }), on: () => {} }, registerIpcHandler: (nome, fn) => { canais[nome] = fn; }, settings: { uiLanguage: 'pt-BR' }, applySettings: async () => {} };
  const original = Module._load;
  Module._load = function carregar(nome, ...resto) { return nome === 'electron' ? { app: { getLocale: () => 'pt-BR', on: () => {} } } : original.call(this, nome, ...resto); };
  try { require('../electron/ipc/idioma.cjs')(nx); } finally { Module._load = original; }
  nx.iniciarIdioma();
  return { nx, trocar: (code) => canais['i18n:set-locale'](null, code) };
}

test('a frase do Cortex chega à linha do tempo no idioma da tela', async () => {
  const passo = { type: 'notei', label: 'Processador', value: 92, unit: '%', baseline: 18 };
  assert.ok(Narrate.kinds.includes(passo.type));
  const evento = doRegistro('pensamento', { inv: 3, data: { text: 'frase guardada', step: passo } });
  const { nx, trocar } = processoPrincipal();
  assert.equal(nx.narrarEvento(evento).texto, 'frase guardada', 'em português fica a frase guardada');
  await trocar('en');
  const fora = nx.narrarEvento(evento).texto;
  assert.notEqual(fora, 'frase guardada');
  assert.ok(fora.length > 5, fora);
  const pergunta = { estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.pensar', texto: null };
  assert.equal(nx.narrarEvento(pergunta), pergunta, 'evento sem passo segue igual');
  assert.equal('passo' in createLiveStream({ now: () => 1 }).ver(evento), false, 'o passo não fica guardado na linha do tempo');
  for (const modo of [/emit: emitir, viver: nx\.viver/, /aoEmitir: emitir, aoViver: nx\.viver/]) assert.match(read('electron/ipc/cortex.cjs'), modo);
});

/* ---------- Ligações ---------- */
test('a porta vem pelo preload, e "Questionar no Chat" leva o assunto junto da pergunta', () => {
  const preload = read('preload.cjs');
  for (const nome of ['abrir', 'fechar', 'cancelar']) assert.ok(preload.includes(`call('mente:${nome}')`), nome);
  assert.match(preload, /ipcRenderer\.on\('mente:porta'/);
  const acoes = read('src/view-conversa/acoes.js');
  assert.match(acoes, /\.\.\.\(trace \? \{ trace \} : \{\}\)/);
  assert.match(acoes, /sobre\(null\);/, 'o assunto vale para uma pergunta só');
  const html = read('index.html');
  for (const id of ['cx-mente', 'cv-sobre', 'cv-sobre-t']) assert.ok(html.includes(`id="${id}"`), id);
  const ordem = ['src/view-conversa.js', 'src/cortex/glassbox.js', 'src/view-cortex-glassbox.js'].map((s) => html.indexOf(`<script src="${s}">`));
  assert.ok(ordem[0] > 0 && ordem[0] < ordem[1] && ordem[1] < ordem[2]);
});
