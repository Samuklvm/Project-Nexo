/* v0.11.18, itens 68 e 69: escudo de energia, vigia dos processos e retratos de queda nativa (electron/lifecycle/). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPowerShield, PRAZO_MS } = require('../electron/lifecycle/power-shield.cjs');
const { createWatchdog, TRAVADA_MS, TRAVADA_ESCONDIDA_MS } = require('../electron/lifecycle/watchdog.cjs');
const Nativas = require('../electron/lifecycle/quedas-nativas.cjs');
const { createUtilityHost } = require('../electron/runtime/utility-host.cjs');
const { createLabSystem } = require('../electron/lab-system.cjs');

/** Relógio de mentira: agendar/cancelar/now e avancar(ms). */
function relogio() {
  let t = 0;
  let id = 0;
  const fila = new Map();
  return {
    now: () => t,
    agendar: (f, ms) => { id += 1; fila.set(id, { f, em: t + ms }); return id; },
    cancelar: (qual) => fila.delete(qual),
    passar: (ms) => { t += ms; },
    avancar(ms) {
      const fim = t + ms;
      for (;;) {
        const prox = [...fila].filter(([, x]) => x.em <= fim).sort((a, b) => a[1].em - b[1].em)[0];
        if (!prox) break;
        fila.delete(prox[0]);
        t = prox[1].em;
        prox[1].f();
      }
      t = fim;
    }
  };
}
const respirar = () => new Promise((resolve) => { setImmediate(resolve); });

/* ---------- escudo de energia ---------- */
function escudo() {
  const r = relogio();
  const chamadas = [];
  const avisos = [];
  const blocker = { start: (tipo) => { chamadas.push(tipo); return 7; }, stop: (id) => chamadas.push(`solta ${id}`) };
  return { r, chamadas, avisos, e: createPowerShield({ blocker, registrar: (x) => avisos.push(x), now: r.now, agendar: r.agendar, cancelar: r.cancelar }) };
}

test('energia: um bloqueio só para várias tarefas, solto quando a última termina (mesmo com erro)', async () => {
  const { e, chamadas } = escudo();
  const solta = e.segurar('lab');
  await assert.rejects(e.durante('análise', async () => { assert.deepEqual(e.status(), { segurando: true, motivos: ['lab', 'análise'] }); throw new Error('x'); }), /x/);
  assert.deepEqual(chamadas, ['prevent-app-suspension'], 'a tela continua podendo apagar');
  solta();
  solta();
  assert.deepEqual(chamadas, ['prevent-app-suspension', 'solta 7']);
  assert.equal(e.status().segurando, false);
});

test('energia: quem esqueceu de soltar não deixa o PC acordado para sempre', () => {
  const { e, r, chamadas, avisos } = escudo();
  e.segurar('lab');
  r.avancar(3 * 60 * 60 * 1000);
  assert.deepEqual(chamadas, ['prevent-app-suspension', 'solta 7']);
  assert.match(avisos[0], /lab segurou/);
});

test('energia: dormir roda em ordem, cabe em 1,2 s, segue depois de uma falha e diz o que faltou', () => {
  const { e, r, avisos } = escudo();
  const ordem = [];
  e.aoDormir('a', (resta) => { ordem.push(['a', resta]); r.passar(500); });
  e.aoDormir('b', (resta) => { ordem.push(['b', resta]); r.passar(800); throw new Error('quebrou'); });
  e.aoDormir('c', () => ordem.push('c'));
  const out = e.dormir();
  assert.equal(PRAZO_MS, 1200);
  assert.deepEqual(ordem, [['a', 1200], ['b', 700]]);
  assert.deepEqual(out, { ms: 1300, feitos: ['a'], falhas: ['b: quebrou'], semTempo: ['c'] });
  assert.match(avisos[0], /b: quebrou; c \(sem tempo\)/);
});

test('laboratório: ao dormir, o plano da pessoa volta na hora, sem esperar promessa; fora de um teste não faz nada', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-lab-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const A = '381b4222-f694-41f0-9685-ff5bb260df2e';
  const B = '11111111-2222-3333-4444-555555555555';
  const sincronas = [];
  const run = async (_file, args) => ({ code: 0, stdout: args[0] === '/duplicatescheme' ? `GUID: ${B}  (Clone)` : args[0] === '/list' ? `GUID: ${A}  (Equilibrado) *` : `GUID: ${A}  (Equilibrado)` });
  const lab = createLabSystem({ run, runSync: (...a) => sincronas.push(a), runPowerShell: async () => ({ code: 0, stdout: '' }), fs, path, dir, bench: async () => ({}), readTemp: async () => 40, cpuLoad: async () => 1, onBattery: async () => false });
  assert.equal(lab.restoreNow(900), false);
  await lab.begin();
  assert.equal(lab.restoreNow(900), true);
  assert.deepEqual(sincronas, [['powercfg', ['/setactive', A], 900]]);
  assert.equal(await lab.hasPendingLock(), true, 'a trava fica: a volta completa ainda vai rodar');
});

/* ---------- vigia ---------- */
function vigia(extra = {}) {
  const r = relogio();
  const feitos = [];
  const registros = [];
  const janela = { frente: true, visivel: true };
  const v = createWatchdog({
    tela: { recarregar: () => feitos.push('recarregou'), derrubar: () => { feitos.push('derrubou'); v.telaCaiu({ reason: 'crashed' }); }, naFrente: () => janela.frente, visivel: () => janela.visivel },
    registrar: (x) => registros.push(x), reabrir: () => feitos.push('reabriu'), now: r.now, agendar: r.agendar, cancelar: r.cancelar, ...extra
  });
  return { r, v, feitos, registros, janela };
}

test('vigia: a tela que cai recarrega; na 3ª queda em 5 minutos para de insistir e pergunta', async () => {
  const perguntas = [];
  const { v, r, feitos, registros } = vigia({ perguntar: async (tipo) => { perguntas.push(tipo); return 'reabrir'; } });
  assert.equal(v.telaCaiu({ reason: 'clean-exit' }), 'ignorada');
  assert.equal(v.telaCaiu({ reason: 'crashed' }), 'recarregada');
  r.passar(6 * 60 * 1000);
  assert.equal(v.telaCaiu({ reason: 'oom' }), 'recarregada', 'a primeira já ficou para trás');
  assert.equal(v.telaCaiu({ reason: 'oom' }), 'recarregada');
  assert.equal(v.telaCaiu({ reason: 'oom' }), 'desistiu');
  await respirar();
  assert.deepEqual(perguntas, ['caiu']);
  assert.deepEqual(feitos, ['recarregou', 'recarregou', 'recarregou', 'reabriu']);
  assert.equal(registros.length, 1);
});

test('vigia: com a janela na bandeja, a pergunta espera a janela aparecer', async () => {
  const perguntas = [];
  const { v, janela } = vigia({ perguntar: async (tipo) => { perguntas.push(tipo); return 'esperar'; } });
  janela.visivel = false;
  for (let i = 0; i < 3; i += 1) v.telaCaiu({ reason: 'crashed' });
  await respirar();
  assert.deepEqual(perguntas, []);
  janela.visivel = true;
  v.mostrou();
  await respirar();
  assert.deepEqual(perguntas, ['caiu']);
});

test('vigia: tela travada na frente pergunta depois de 15 s; se ela voltar durante a pergunta, nada é recarregado', async () => {
  let responder;
  const { v, r, feitos } = vigia({ perguntar: () => new Promise((resolve) => { responder = resolve; }) });
  v.travou();
  r.avancar(TRAVADA_MS - 1);
  assert.equal(responder, undefined);
  r.avancar(1);
  v.voltou();
  responder('recarregar');
  await respirar();
  assert.deepEqual(feitos, []);
  v.travou();
  r.avancar(TRAVADA_MS);
  responder('recarregar');
  await respirar();
  assert.deepEqual(feitos, ['derrubou', 'recarregou'], 'a queda provocada recarrega e não conta como queda');
});

test('vigia: atrás de um jogo nunca abre pergunta; escondida recarrega; o tempo dormindo não conta', () => {
  const perguntas = [];
  const { v, r, feitos, janela } = vigia({ perguntar: async (tipo) => { perguntas.push(tipo); return 'esperar'; } });
  janela.frente = false;
  v.travou();
  r.avancar(10 * TRAVADA_ESCONDIDA_MS);
  assert.deepEqual([perguntas, feitos], [[], []]);
  v.voltou();
  janela.visivel = false;
  v.travou();
  r.avancar(TRAVADA_MS - 1);
  v.dormiu();
  r.avancar(TRAVADA_ESCONDIDA_MS + 1);
  assert.deepEqual(feitos, [], 'o relógio recomeçou ao dormir');
  r.avancar(TRAVADA_MS);
  assert.deepEqual(feitos, ['derrubou', 'recarregou']);
});

test('vigia: processo auxiliar acima de 700 MB em duas leituras é reiniciado, nunca no meio de um teste', () => {
  let mb = 800;
  let livre = false;
  let reinicios = 0;
  const { v, registros } = vigia({ metricas: () => [{ pid: 9, type: 'Utility', memory: { workingSetSize: mb * 1024 } }], podeReiniciar: () => livre, utility: { status: () => ({ pid: 9 }), reiniciar: () => { reinicios += 1; } } });
  v.conferirMemoria();
  v.conferirMemoria();
  assert.equal(reinicios, 0);
  livre = true;
  v.conferirMemoria();
  assert.equal(reinicios, 1);
  mb = 100;
  for (let i = 0; i < 3; i += 1) v.conferirMemoria();
  assert.equal(reinicios, 1);
  mb = 1600;
  v.conferirMemoria();
  v.conferirMemoria();
  assert.deepEqual(registros.map((x) => x.message), ['O processo auxiliar do Nexo passou do limite de memória e foi reiniciado', 'O Nexo está usando muita memória', 'O processo auxiliar do Nexo passou do limite de memória e foi reiniciado']);
});

test('processo auxiliar: queda avisada só pelo child-process-gone (sem exit) sobe outro; vivo, nada acontece', () => {
  const r = relogio();
  const procs = [];
  const eventos = [];
  let existe = true;
  const host = createUtilityHost({
    fork: () => { const ouvintes = {}; const p = { pid: 100 + procs.length, on: (n, f) => { ouvintes[n] = f; }, postMessage() {}, kill() {}, ouvintes }; procs.push(p); return p; },
    entrada: 'x', ligado: () => true, now: r.now, agendar: r.agendar, vivo: () => existe, aoEvento: (tipo, info) => eventos.push([tipo, info])
  });
  const v = createWatchdog({ tela: {}, utility: host });
  host.iniciar();
  assert.equal(v.processoCaiu({ type: 'GPU', reason: 'crashed' }), false);
  assert.equal(v.processoCaiu({ type: 'Utility', name: 'Network Service', reason: 'crashed' }), false);
  v.processoCaiu({ type: 'Utility', name: 'Nexo Utility', reason: 'crashed' });
  r.avancar(5000);
  assert.equal(procs.length, 1);
  existe = false;
  v.processoCaiu({ type: 'Utility', name: 'Nexo Utility', reason: 'crashed' });
  r.avancar(5000);
  assert.equal(procs.length, 2);
  assert.deepEqual(eventos.find(([tipo]) => tipo === 'caiu')[1], { codigo: null, motivo: 'crashed' });
  procs[0].ouvintes.exit(0);
  assert.equal(host.status().pid, 101, 'o exit atrasado do processo antigo não derruba o novo');
  host.reiniciar();
  procs[1].ouvintes.exit(0);
  assert.deepEqual([host.status().pid, host.status().quedas], [102, 1], 'reiniciar a pedido não conta como queda');
});

/* ---------- retratos de queda ---------- */
test('quedas nativas: nada é enviado, ficam só os 3 mais novos de até 14 dias e conta o que é novo', async (t) => {
  const opcoes = [];
  assert.equal(Nativas.ligar({ start: (o) => opcoes.push(o) }), true);
  assert.deepEqual(opcoes, [{ uploadToServer: false }]);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-dmp-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const agora = Date.now();
  await fs.mkdir(path.join(dir, 'reports'));
  for (const [nome, dias] of [['a', 0.1], ['b', 1], ['c', 2], ['d', 3], ['e', 30]]) {
    for (const fim of ['dmp', 'meta']) await fs.writeFile(path.join(dir, 'reports', `${nome}.${fim}`), 'x'); // eslint-disable-line no-await-in-loop
    const quando = new Date(agora - dias * 86400000);
    await fs.utimes(path.join(dir, 'reports', `${nome}.dmp`), quando, quando); // eslint-disable-line no-await-in-loop
  }
  const out = await Nativas.conferir({ fs, path, dir, desde: agora - 1.5 * 86400000, now: () => agora });
  assert.deepEqual(out, { novas: 2, guardadas: 3 });
  assert.deepEqual((await fs.readdir(path.join(dir, 'reports'))).sort(), ['a.dmp', 'a.meta', 'b.dmp', 'b.meta', 'c.dmp', 'c.meta']);
  assert.deepEqual(await Nativas.conferir({ fs, path, dir: path.join(dir, 'nao-existe') }), { novas: 0, guardadas: 0 });
});

test('ligação: todo canal da lista de tarefas longas existe', () => {
  const fontes = require('./helpers/fontes.cjs').joined('main.cjs');
  const { LONGAS } = require('../electron/ipc/vida.cjs');
  for (const canal of LONGAS) assert.ok(fontes.includes(`registerIpcHandler('${canal}'`), canal);
});
