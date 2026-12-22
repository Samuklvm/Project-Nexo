'use strict';
// A Caixa de Vidro por dentro (0.11.18, 18.5d): a linha do tempo em RAM, o Cortex contando o que faz, a porta da tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const v8 = require('node:v8');
const vm = require('node:vm');
const { setup, lentidao, goDeep, tickUntil, T0, MIN } = require('./cortex-main.comum.cjs');
const { ESTADOS, MAX, DIA, createLiveStream } = require('../src/cortex/live-stream.js');
const { doRegistro } = require('../src/cortex/ciclos/mente.cjs');
const { FORA_MIN_MS, criarMenteViva } = require('../electron/runtime/mente-viva.cjs');
const { packText } = require('../src/ia/conversa.js');
const Coordenador = require('../src/cortex/coordenador.js');

/** Um relógio de lotes na mão: agendar guarda, tocar() roda. */
function lotes() {
  let fila = [];
  return { agendar: (fn) => { fila.push(fn); return fila.length; }, desagendar: () => { fila = []; }, tocar: () => { const f = fila; fila = []; f.forEach((fn) => fn()); }, pendentes: () => fila.length };
}
class Porta {
  constructor() { this.ouvintes = {}; this.fechada = false; }
  on(nome, fn) { this.ouvintes[nome] = fn; }
  start() {}
  close() { this.fechada = true; this.ouvintes.close?.(); }
}
class Canal { constructor() { this.port1 = new Porta(); this.port2 = new Porta(); this.port1.recebidas = []; this.port1.postMessage = (m) => this.port1.recebidas.push(m); Canal.ultimo = this; } }
const tela = () => ({ enviadas: [], isDestroyed: () => false, postMessage(nome, msg, portas) { this.enviadas.push([nome, portas.length]); } });

test('são 8 estados, nesta ordem, e o evento sai limpo', () => {
  assert.deepEqual(ESTADOS, ['VIGILANCIA_LOCAL', 'SURPRESA_DETECTADA', 'RECUPERANDO_MEMORIA', 'RACIOCINANDO_LIVRE', 'VERIFICANDO_CRITICOS', 'EXECUTANDO_FERRAMENTA', 'TESTANDO_HIPOTESE', 'CONSOLIDANDO_MEMORIA']);
  const l = createLiveStream({ now: () => T0 });
  assert.equal(l.ver({ estado: 'OUTRO', codigo: 'x' }), null);
  const e = l.ver({ estado: 'CONSOLIDANDO_MEMORIA', codigo: 'conclusao', inv: 7, texto: `  oi   ${'a'.repeat(900)}`, cortes: ['b', '', 'c', 'd', 'e'], dados: { n: 1, obj: {}, s: 'x'.repeat(200) } });
  assert.equal(e.trace, 'inv-7');
  assert.equal(e.texto.length, MAX.texto);
  assert.deepEqual(e.cortes, ['b', 'c', 'd']);
  assert.deepEqual(Object.keys(e.dados), ['n', 's']);
  assert.equal(l.ver({ estado: 'VIGILANCIA_LOCAL' }), null, 'sem codigo só o estado muda');
  assert.equal(l.estado().nome, 'VIGILANCIA_LOCAL');
  assert.equal(l.pagina().eventos.length, 1);
});

test('24 h cheias cabem em menos de 3 MB, com os tetos de 3.600 eventos e 120 raciocínios', () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  let t = T0;
  gc();
  const antes = process.memoryUsage().heapUsed;
  const l = createLiveStream({ now: () => t });
  for (let i = 0; i < 6000; i += 1) {
    t += 10000;
    l.ver({ estado: ESTADOS[i % 8], codigo: 'plano', trace: `t-${i % 200}`, texto: `${i} ${'pensamento '.repeat(14)}`, dados: { alvo: `bench:${i}` } });
    if (i % 20 === 0) { for (let k = 0; k < 30; k += 1) l.pensar(`t-${(i / 20) % 200}`, `${i}-${k} ${'razão '.repeat(20)}`); l.fechar(`t-${(i / 20) % 200}`); }
  }
  gc();
  const mb = (process.memoryUsage().heapUsed - antes) / 1048576;
  assert.ok(mb < 3, `${mb.toFixed(2)} MB`);
  assert.equal(l.resumo(0).total, MAX.eventos);
  const russo = createLiveStream({ now: () => t });
  gc();
  const base = process.memoryUsage().heapUsed;
  for (let i = 0; i < 5000; i += 1) { russo.ver({ estado: ESTADOS[1], codigo: 'plano', texto: `${i} ${'память '.repeat(40)}`, cortes: [`${i} ${'кэш '.repeat(30)}`] }); russo.pensar(`r-${i % 150}`, `${i} ${'мысль '.repeat(300)}`); }
  gc();
  const mbRusso = (process.memoryUsage().heapUsed - base) / 1048576;
  assert.ok(mbRusso < 3, `em russo: ${mbRusso.toFixed(2)} MB`);
  assert.ok(russo.resumo(0).total > 1500, 'no pior caso, com toda frase no limite, ainda guarda horas');
  t += DIA + 1;
  assert.equal(l.pagina().eventos.length, 0, 'depois de 24 h, sai');
});

test('quem olha recebe a página e depois lotes; sem ninguém, nenhum relógio roda', () => {
  const r = lotes();
  const l = createLiveStream({ now: () => T0, ...r });
  for (let i = 0; i < MAX.pagina + 5; i += 1) l.ver({ estado: 'VIGILANCIA_LOCAL', codigo: 'ritmo' });
  assert.equal(r.pendentes(), 0);
  const msgs = [];
  const largar = l.conectar((m) => msgs.push(m));
  assert.equal(msgs[0].tipo, 'inicio');
  assert.equal(msgs[0].eventos.length, MAX.pagina);
  assert.equal(msgs[0].mais, true);
  const resto = l.pagina(msgs[0].eventos[0].n);
  assert.deepEqual([resto.eventos.length, resto.mais], [5, false]);
  for (const letra of 'pensando') l.pensar('ia-1', letra);
  l.ver({ estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.reflexao', trace: 'ia-1' });
  assert.equal(r.pendentes(), 1, 'um lote só');
  r.tocar();
  assert.equal(msgs.length, 2);
  assert.deepEqual([msgs[1].pensando, msgs[1].eventos.length, msgs[1].estado.nome], [{ 'ia-1': 'pensando' }, 1, 'RACIOCINANDO_LIVRE']);
  largar();
  l.ver({ estado: 'VIGILANCIA_LOCAL', codigo: 'ritmo' });
  assert.equal(r.pendentes(), 0);
});

test('o Cortex de verdade conta a investigação inteira, na ordem, e nada muda sem quem olhe', async () => {
  const vistos = [];
  const t = setup();
  const com = setup({ viver: (e) => vistos.push(e) });
  for (const x of [t, com]) {
    x.cortex.observeEvent(lentidao(T0));
    await x.cortex.tick();
    await goDeep(x);
    await tickUntil(x, () => false, 12);
  }
  const passos = (x) => x.memory.list('pensamento', { limit: 1000 }).map((r) => r.data.text);
  assert.deepEqual(passos(com), passos(t), 'olhar não muda o que ele pensa');
  const estados = new Set(vistos.map((e) => e.estado));
  for (const e of ['SURPRESA_DETECTADA', 'RACIOCINANDO_LIVRE', 'RECUPERANDO_MEMORIA', 'VERIFICANDO_CRITICOS', 'TESTANDO_HIPOTESE', 'VIGILANCIA_LOCAL']) assert.ok(estados.has(e), e);
  assert.equal(vistos[0].codigo, 'notei');
  const teste = vistos.findIndex((e) => /^trabalho\./.test(e.codigo || ''));
  assert.ok(teste > 0);
  assert.ok(vistos.slice(teste + 1).some((e) => e.estado === 'VIGILANCIA_LOCAL' && !e.codigo), 'acabou: volta a vigiar');
});

test('"Pausar 24/7" corta o teste, segura o tique, sobrevive a reiniciar e solta', async () => {
  const t = setup();
  t.cortex.observeEvent(lentidao(T0));
  const r = t.cortex.setSettings({ pausa: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.settings.pausa, { on: true, desde: T0 });
  assert.equal(r.settings.chosen, false, 'pausar não escolhe a permissão pela pessoa');
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 5 }).length, 0);
  t.cortex.observeMinute({ t: T0 - MIN, cpu: 10 });
  assert.equal(t.memory.minutes({ from: 0, to: T0 }).length, 1, 'a memória segue anotando');
  assert.equal(setup({ memory: { ok: true, memory: t.memory } }).cortex.settings().pausa.on, true);
  t.cortex.setSettings({ pausa: false });
  assert.equal(t.cortex.settings().pausa, undefined);
  await t.cortex.tick();
  assert.equal(t.cortex.list({ limit: 5 }).length, 1, 'o que chegou na pausa é visto depois');
});

test('conclusão mostra as causas derrubadas; o coordenador diz o que cortou da IA', () => {
  const e = doRegistro('pensamento', { inv: 3, data: { text: 'Era o calor.', step: { type: 'conclusao', verdict: { refuted: ['disk>cpu'] } } } }, (k) => `nome de ${k}`);
  assert.deepEqual([e.estado, e.cortes], ['CONSOLIDANDO_MEMORIA', ['nome de disk>cpu']]);
  assert.equal(doRegistro('crenca', { data: {} }), null);
  const plano = Coordenador.ler(JSON.stringify({ hipoteses: [{ inv: 1, texto: 'O navegador aberto pesa no processador.' }, { inv: 99, texto: 'Uma investigação que nem existe.' }], medir: { inv: 1, acao: 'medir:bench:inventado' } }), { resumos: [{ inv: 1, medicoes: [] }] });
  assert.equal(plano.hipoteses.length, 1);
  assert.deepEqual(plano.cortadas, { total: 2, textos: ['Uma investigação que nem existe.'] });
});

test('a IA pensa ao vivo no trace certo, e cancelar corta a pergunta', async () => {
  const viva = criarMenteViva({ MessageChannelMain: Canal, now: () => T0 });
  const texto = await viva.raciocinar('ia-9', async ({ onThought }) => { onThought('primeiro '); onThought('depois'); return 'ok'; });
  assert.equal(texto, 'ok');
  assert.equal(viva.contar('ia-9').raciocinio, 'primeiro depois');
  const presa = viva.raciocinar('ia-10', ({ signal }) => new Promise((_ok, falha) => { signal.addEventListener('abort', () => falha(new Error('cancelado'))); }));
  assert.equal(viva.cancelar(), 1);
  await assert.rejects(presa, /cancelado/);
  assert.equal(viva.cancelar(), 0);
});

test('a porta: uma por vez, página sob demanda e o resumo de quem ficou fora', () => {
  let t = T0;
  const viva = criarMenteViva({ MessageChannelMain: Canal, now: () => t });
  const w = tela();
  assert.equal(viva.abrir(w), true);
  const primeira = Canal.ultimo.port1;
  assert.deepEqual(w.enviadas, [['mente:porta', 1]]);
  assert.equal(primeira.recebidas.at(-1).tipo, 'inicio', 'acabou de abrir: ninguém ficou fora');
  viva.abrir(w);
  assert.equal(primeira.fechada, true);
  const porta = Canal.ultimo.port1;
  viva.voltou();
  viva.saiu();
  viva.ver({ estado: 'CONSOLIDANDO_MEMORIA', codigo: 'conclusao', inv: 1, texto: 'Era o calor.', cortes: ['o disco'] });
  t += FORA_MIN_MS;
  viva.saiu(); // o PC parou depois de a janela sumir: vale a primeira saída
  viva.voltou();
  const fora = porta.recebidas.at(-1);
  assert.equal(fora.tipo, 'fora');
  assert.deepEqual([fora.resumo.desde, fora.resumo.total, fora.resumo.cortes, fora.resumo.falas[0].texto], [T0, 1, 1, 'Era o calor.']);
  viva.voltou();
  assert.equal(porta.recebidas.at(-1), fora, 'só uma vez');
  porta.ouvintes.message({ data: { tipo: 'mais', antes: 1 } });
  assert.deepEqual([porta.recebidas.at(-1).tipo, porta.recebidas.at(-1).eventos.length], ['pagina', 0]);
});

test('a Conversa aparece pelo que faz, e o pensamento questionado vai no pacote dela', () => {
  const viva = criarMenteViva({ MessageChannelMain: Canal, now: () => T0 });
  const c = viva.conversa();
  c.lembrou(3);
  c.agiu({ tool: 'pc_abrir_app' });
  c.agiu({ tool: 'pc_abrir_app', estado: 'bloqueado', resumo: 'O laboratório está medindo agora.' });
  c.fim();
  const lido = viva.contar('conversa-1');
  assert.deepEqual(lido.eventos.map((e) => e.codigo), ['conversa.pensando', 'conversa.lembrou', 'mcp.barrado']);
  const pacote = packText({ questionado: lido });
  assert.match(pacote, /está questionando este pensamento/);
  assert.match(pacote, /descartado: O laboratório está medindo agora\./);
  assert.equal(viva.contar('sumiu'), null);
  assert.doesNotMatch(packText({ questionado: null }), /questionando/);
});
