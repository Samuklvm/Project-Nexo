/*
 * O que o Nexo faz quando um jogo abre, com as peças do app ligadas umas nas outras como no app de verdade. Até a 0.11.20,
 * "há um teste medindo o PC?" era respondido com uma promessa, que vale sempre como "sim": o plano de energia do jogo, o PC
 * arrumado e a placa mais fria nunca ligavam, e os testes de cada peça sozinha não viam.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const RAIZ = path.join(__dirname, '..');
const EQUILIBRADO = '381b4222-f694-41f0-9685-ff5bb260df2e';
const ALTO = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const ECONOMICO = '961cc777-2547-4f9d-8174-7d86181b8a7a';
const NORMAL = '00000000-0000-0000-0000-000000000000';
const JOGO = { id: 'steam:1', gameId: 'steam:1', name: 'Jogo', pid: process.pid };

/** O coletor de mentira: responde tudo o que o cuidado do jogo pergunta e anota os pedidos. */
function coletor(pedidos) {
  const lido = { nucleos: [], caches: [], antiCheat: false, energia: { tomada: true, economia: false, equilibrado: true, modo: NORMAL } };
  return {
    disponivel: () => true,
    abrir: ({ aoLer }) => ({
      pedir(texto) { const [fato] = texto.split(' '); pedidos.push(fato); queueMicrotask(() => aoLer({ fato, total: 3, ok: true, erro: 0, ...(fato === 'ler' ? lido : {}) })); },
      fechar() {}
    })
  };
}

function abrirApp(testeComReinicio) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-no-app-'));
  fs.mkdirSync(path.join(dir, 'reboot-test'));
  const pedidos = { coletor: [], servico: [], planos: [], modo: NORMAL };
  const guardado = new Map();
  let plano = EQUILIBRADO;
  const nada = () => {};
  const canais = {};
  const nx = {
    IS_LINUX: false, settings: { autoSession: false, arrumarJogo: true, placaFria: true }, crumb: nada, sendToWindow: nada, registerIpcHandler: (canal, fn) => { canais[canal] = fn; }, showWindow: nada,
    labState: { running: false }, optState: { running: false }, winEvents: coletor(pedidos.coletor), memoriaDoPc: { espera: null }, copias: { guardar: nada }, reinicioSeguro: { contagem: {} },
    broker: { pedir: async (_verbo, { on }) => { pedidos.servico.push(on); return { motivo: null, calor: 60, giro: 50 }; } },
    listPowerPlans: async () => [{ guid: EQUILIBRADO, name: 'Equilibrado' }, { guid: ALTO, name: 'Alto' }],
    execFileAsync: async (_exe, args) => { if (args[0] === '/setactive') { [, plano] = args; pedidos.planos.push(plano); } return { stdout: `GUID: ${plano}` }; },
    library: { list: () => [JOGO], scan: async () => [], get: () => JOGO }, watcher: { start: nada, stop: nada, isRunning: () => true, current: () => null },
    activeBench: null, deepAnalysis: { isRunning: () => false }, coletor: 'coletor',
    runCode: async (_exe, [, novo]) => { if (novo) pedidos.modo = novo; return { stdout: JSON.stringify({ tomada: true, economia: false, equilibrado: true, modo: pedidos.modo }) }; },
    abrirEstado: () => ({ load: (k) => (guardado.has(k) ? { value: guardado.get(k) } : null), save: (k, v) => guardado.set(k, structuredClone(v)) })
  };
  guardado.set('jogos.perfis', { jogos: { [JOGO.id]: { nome: 'Jogo', plano: ALTO, planoNome: 'Alto' } }, aberto: null });
  const electron = { app: { on: nada, getPath: () => dir, getAppMetrics: () => [], isPackaged: true, whenReady: async () => {} }, BrowserWindow: { getFocusedWindow: () => null }, powerMonitor: { on: nada } };
  const original = Module._load;
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  Module._load = function carregar(nome, ...resto) { return nome === 'electron' ? electron : original.call(this, nome, ...resto); };
  Object.defineProperty(process, 'platform', { ...plataforma, value: 'win32' });
  try {
    for (const parte of ['reinicio', 'perfis-jogo', 'jogo-aberto', 'ventoinhas', 'silencio']) {
      delete require.cache[require.resolve(`../electron/ipc/${parte}.cjs`)];
      require(`../electron/ipc/${parte}.cjs`)(nx);
    }
  } finally { Module._load = original; }
  if (testeComReinicio) nx.rebootTest.running = () => true;
  return { nx, pedidos, canais, fim() { Object.defineProperty(process, 'platform', plataforma); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}

test('um jogo abre: o plano dele entra, o PC é arrumado e a placa é cuidada; no fim, tudo volta', async (t) => {
  const { nx, pedidos, fim } = abrirApp();
  t.after(fim);
  assert.equal(await nx.perfisJogo.comecou(JOGO), 'entrou');
  await nx.jogoAberto.comecou(JOGO);
  await nx.ventoinhas.comecou(JOGO);
  assert.deepEqual(pedidos.planos, [ALTO]);
  assert.ok(['ler', 'fundo', 'abas', 'energia'].every((fato) => pedidos.coletor.includes(fato)), pedidos.coletor.join(' '));
  assert.deepEqual(pedidos.servico, [true]);
  await nx.ventoinhas.terminou();
  await nx.jogoAberto.terminou();
  await nx.perfisJogo.terminou();
  assert.deepEqual([pedidos.planos.at(-1), pedidos.servico.at(-1), pedidos.coletor.at(-1)], [EQUILIBRADO, false, 'fim']);
});

test('nas horas de silêncio, o jogo tem o PC normal, sem ventoinha a mais nem energia no máximo; depois o silêncio volta', async (t) => {
  const { nx, pedidos, canais, fim } = abrirApp();
  t.after(fim);
  await nx.silencio.conferir();
  await canais['silencio:guardar'](null, { ligado: true, grade: '1'.repeat(168) });
  assert.deepEqual([pedidos.modo, nx.silencio.agora()], [ECONOMICO, true]);
  nx.watcher.current = () => JOGO;
  await nx.silencio.conferir();
  assert.equal(pedidos.modo, NORMAL);
  assert.equal((await nx.jogoAberto.comecou(JOGO)).energia, 'silencio');
  await nx.ventoinhas.comecou(JOGO);
  assert.deepEqual([pedidos.coletor.includes('energia'), pedidos.servico.includes(true)], [false, false]);
  await nx.jogoAberto.terminou();
  nx.watcher.current = () => null;
  await nx.silencio.conferir();
  assert.equal(pedidos.modo, ECONOMICO);
  await canais['silencio:guardar'](null, { ligado: false, grade: '1'.repeat(168) });
  assert.equal(pedidos.modo, NORMAL);
});

test('com um teste medindo o PC, nada disso muda', async () => {
  for (const liga of [(nx) => { nx.labState.running = true; }, (nx) => { nx.optState.running = true; }, null]) {
    const { nx, pedidos, fim } = abrirApp(!liga);
    liga?.(nx);
    assert.equal(await nx.perfisJogo.comecou(JOGO), 'ocupado');
    await nx.jogoAberto.comecou(JOGO);
    await nx.ventoinhas.comecou(JOGO);
    await nx.ventoinhas.terminou();
    assert.deepEqual([pedidos.planos, pedidos.coletor, pedidos.servico.includes(true)], [[], [], false]);
    fim();
  }
});

test('a resposta do teste com reinício é uma promessa: ninguém a usa sem esperar', () => {
  const ver = (pasta) => fs.readdirSync(path.join(RAIZ, pasta), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ver(`${pasta}/${e.name}`) : e.name.endsWith('.cjs') ? [`${pasta}/${e.name}`] : []));
  const soltas = [...ver('electron'), 'main.cjs'].flatMap((arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8').split('\n')
    .filter((linha) => !/^\s*(?:\*|\/\/|\/\*)/.test(linha) && /(?<!await (?:nx\.)?)\brebootTest\??\.active\(\)/.test(linha)).map((linha) => `${arquivo}: ${linha.trim()}`));
  assert.deepEqual(soltas, []);
});
