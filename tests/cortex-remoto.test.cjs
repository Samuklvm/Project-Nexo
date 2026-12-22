'use strict';
/*
 * O Cortex no processo auxiliar (0.11.18, itens 1 e 17): a ponte, o lado de dentro e o hospedeiro, com o host e o
 * serviço de verdade. O "processo" é simulado: as mensagens passam por structuredClone, como no Electron, e cair é
 * perder tudo o que ele tinha.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('node:events');
const { createUtilityHost } = require('../electron/runtime/utility-host.cjs');
const { instalar } = require('../electron/runtime/utility-servico.cjs');
const { criarPonte } = require('../electron/cortex-remoto/ponte.cjs');
const { criarLado } = require('../electron/cortex-remoto/lado.cjs');
const { METODOS, criarHospedeiro } = require('../electron/cortex-remoto/hospedeiro.cjs');
const { createCortex } = require('../src/cortex/cortex.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');

// os relógios do host não seguram o processo (unref): aqui, alguém precisa segurar
const vivo = setInterval(() => {}, 50);
test.after(() => clearInterval(vivo));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-remoto-'));
const volta = () => new Promise((r) => { setImmediate(r); });
const ate = async (cond, oque) => { for (let i = 0; i < 400; i += 1) { if (cond()) return; await new Promise((r) => { setTimeout(r, 5); }); } assert.fail(`não aconteceu: ${oque}`); };

/** Um utilityProcess de mentira: dentro dele rodam o utility-servico e o lado do Cortex de verdade. */
function processo(vivos) {
  const proc = Object.assign(new EventEmitter(), { pid: 100 + vivos.length, vivo: true });
  const parentPort = Object.assign(new EventEmitter(), { postMessage: (m) => { const c = structuredClone(m); setImmediate(() => { if (proc.vivo) proc.emit('message', c); }); } });
  const lado = criarLado({ enviar: (m) => parentPort.postMessage(m) });
  proc.sair = (codigo) => { if (!proc.vivo) return; proc.vivo = false; setImmediate(() => proc.emit('exit', codigo)); };
  proc.cair = () => { proc.vivo = false; lado.fechar(); proc.emit('exit', 1); };
  instalar(parentPort, { servicos: { cortex: lado }, sair: () => proc.sair(0) });
  proc.postMessage = (m) => { const c = structuredClone(m); setImmediate(() => { if (proc.vivo) parentPort.emit('message', { data: c }); }); };
  proc.kill = () => proc.sair(9);
  vivos.push(proc);
  return proc;
}

function montar({ ligada = true, deps = {} } = {}) {
  const dir = tmp();
  const vivos = [];
  const visto = { registros: [], emitidos: [], vividos: [], desistiu: 0, labCancel: 0 };
  const flag = { on: ligada };
  const host = createUtilityHost({ fork: () => processo(vivos), entrada: 'x', ligado: () => flag.on, agendar: (fn, ms) => setTimeout(fn, Math.min(ms, 20)) });
  const hospedeiro = criarHospedeiro({
    host, config: { dir, plataforma: 'win32', versao: '9.9.9' },
    deps: { busy: async () => false, gameInForeground: async () => false, snapshot: async () => null, labCancel: () => { visto.labCancel += 1; }, ...deps },
    ambiente: (completo) => ({ ociosoSeg: 0, bateria: false, ia: false, janela: true, imunidade: null, ...(completo ? { biblioteca: [['meujogo', 'game']], vistos: [] } : {}) }),
    aoEmitir: (canal, dados) => visto.emitidos.push([canal, dados]), aoViver: (e) => visto.vividos.push(e), aoRegistrar: (r) => visto.registros.push(r), aoDesistir: () => { visto.desistiu += 1; }
  });
  return { dir, vivos, visto, flag, host, hospedeiro };
}

test('o hospedeiro oferece todos os métodos do Cortex de verdade, e nenhum a mais', () => {
  const opened = createMemory({ dir: tmp() });
  const cortex = createCortex({ memory: opened });
  const reais = Object.keys(cortex).filter((k) => typeof cortex[k] === 'function' && !k.startsWith('_') && !['start', 'stop', 'settings', 'rhythm'].includes(k));
  assert.deepEqual([...METODOS].sort(), reais.sort());
  cortex.stop();
  opened.memory.close();
});

test('com a memória fechada, o Cortex desligado ainda responde a todos os métodos (a Conversa e as salas não quebram)', () => {
  const desligado = createCortex({ memory: { ok: false } });
  assert.equal(desligado.ativo, false);
  assert.deepEqual([...METODOS, 'settings', 'rhythm'].filter((m) => typeof desligado[m] !== 'function'), []);
});

test('ponte: os dois lados pedem ao mesmo tempo, o erro leva o motivo e o que não atravessa vira erro', async () => {
  const lados = {};
  const liga = (outro) => (m) => { const c = structuredClone(m); setImmediate(() => lados[outro].receber(c)); };
  lados.a = criarPonte({ enviar: liga('b'), atender: async (nome, [n]) => `a:${nome}:${n}` });
  lados.b = criarPonte({ enviar: liga('a'), atender: async (nome, [n]) => {
    if (nome === 'ocupado') throw Object.assign(new Error('já está rodando'), { motivo: 'ocupado', semCusto: true });
    if (nome === 'funcao') return { f: () => {} };
    return `b:${await lados.b.pedir(nome, [n + 1])}`;
  } });
  assert.deepEqual(await Promise.all([lados.a.pedir('x', [1]), lados.b.pedir('y', [5])]), ['b:a:x:2', 'a:y:5']);
  await assert.rejects(lados.a.pedir('ocupado'), { message: 'já está rodando', motivo: 'ocupado', semCusto: true });
  await assert.rejects(lados.a.pedir('funcao'), /could not be cloned/);
  assert.equal(lados.a.esperando(), 0);
  const presa = lados.a.pedir('x', [1]);
  lados.a.encerrar(new Error('saiu'));
  await assert.rejects(presa, /saiu/);
});

test('o Cortex abre lá, responde, grava na memória, e fechar solta o banco com tudo dentro', async () => {
  const t = montar();
  const { cortex, memoria, comecar } = await t.hospedeiro.abrir();
  assert.equal(cortex.ativo, true);
  await comecar();
  assert.equal(await memoria.getMeta('versao'), '9.9.9');
  const r = await cortex.setSettings({ permission: 'pedir' });
  assert.equal(r.ok, true);
  assert.equal(cortex.settings().permission, 'pedir', 'o espelho chega antes da resposta');
  assert.ok(t.visto.emitidos.some(([canal, d]) => canal === 'cortex:update' && d.settings));
  await cortex.setSettings({ pausa: true });
  assert.equal(t.visto.vividos.at(-1).codigo, 'pausou', 'a Caixa de Vidro também recebe de lá');
  await cortex.observeEvent({ kind: 'driver', at: Date.now(), data: { id: 'x' } });
  assert.ok(Array.isArray(await cortex.list({ limit: 5 })));
  const copia = path.join(tmp(), 'copia.db');
  assert.equal(await memoria.backup(copia), copia);
  await t.hospedeiro.fechar();
  assert.equal(t.host.status().pid, null);
  assert.equal(t.visto.desistiu, 0, 'fechar não é desistir');
  const depois = createMemory({ dir: t.dir });
  assert.equal(depois.memory.events({ kind: 'driver' }).length, 1);
  depois.memory.close();
});

test('flag desligada: abrir devolve null e nenhum processo sobe', async () => {
  const t = montar({ ligada: false });
  assert.equal(await t.hospedeiro.abrir(), null);
  assert.equal(t.vivos.length, 0);
});

test('o processo cai: o pedido no meio falha, o laboratório é cancelado, e o Cortex reabre com o que já tinha', async () => {
  const t = montar();
  const { cortex, memoria } = await t.hospedeiro.abrir();
  await cortex.setSettings({ permission: 'pedir' });
  const noMeio = cortex.stats();
  const observado = cortex.observeMinute({ t: Date.now(), cpu: 1 });
  await volta();
  t.vivos[0].cair();
  await assert.rejects(noMeio, { code: 'CORTEX_REINICIOU' });
  assert.equal(await observado, null, 'quem só avisa não recebe rejeição');
  assert.equal(t.visto.labCancel, 1);
  // pedido feito com o processo fora do ar espera ele voltar
  assert.equal((await cortex.stats()).config.permission, 'pedir');
  assert.equal(t.vivos.length, 2);
  await ate(() => t.visto.registros.length >= 1, 'o registro da queda');
  await memoria.getMeta('versao');
  await t.hospedeiro.fechar();
});

test('três quedas: desiste uma vez só, com o banco solto para o processo principal abrir', async () => {
  const t = montar();
  const { cortex } = await t.hospedeiro.abrir();
  for (let i = 0; i < 3; i += 1) { await ate(() => t.vivos.length === i + 1, `processo ${i + 1}`); await cortex.stats(); t.vivos[i].cair(); }
  assert.equal(t.visto.desistiu, 1);
  await assert.rejects(cortex.stats());
  await new Promise((r) => { setTimeout(r, 40); });
  assert.equal(t.vivos.length, 3, 'não sobe de novo');
  const aqui = createMemory({ dir: t.dir });
  assert.equal(aqui.ok, true);
  aqui.memory.close();
});

test('a chave desligada com o app aberto traz o Cortex de volta para o processo principal', async () => {
  const t = montar();
  await t.hospedeiro.abrir();
  t.flag.on = false;
  t.host.conferir();
  await ate(() => t.visto.desistiu === 1, 'desistir');
  assert.equal(t.host.status().pid, null);
});

test('ambiente: jogo da biblioteca é jogo, e leitura velha conta como pessoa no PC', () => {
  let hora = 1000;
  let deps = null;
  const saidas = [];
  const lado = criarLado({
    enviar: (m) => saidas.push(m), now: () => hora, criarMemoria: () => ({ ok: true, memory: { close() {} } }),
    criarCortex: (d) => { deps = d; return { ativo: true, settings: () => ({}), rhythm: () => ({}), stop() {} }; }
  });
  lado.receber({ tipo: 'cortex', op: 'pedido', id: 1, nome: 'abrir', args: [{ dir: 'x', plataforma: 'linux', tem: ['bench', 'labRun'], saude: ['run'], ambiente: { ociosoSeg: 900, bateria: false, janela: true, ia: true, biblioteca: [['meujogo', 'game'], ['editor', 'app'], ['meujogo', 'app']], vistos: ['protegido'] } }] });
  assert.equal(deps.idleSec(), 900);
  assert.equal(deps.deepReady(), true);
  assert.deepEqual(['MeuJogo.exe', 'editor', 'protegido.exe', 'explorer'].map((n) => deps.isGame(n)), [true, false, true, false]);
  assert.equal(typeof deps.bench, 'function');
  assert.equal(deps.quiet, undefined, 'só o que o app disse que tem');
  hora += 11000;
  assert.equal(deps.idleSec(), 0);
  assert.equal(deps.deepReady(), false);
  lado.fechar();
});
