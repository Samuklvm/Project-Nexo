/* v0.11.19, item 59: os canais do reinício (electron/ipc/reinicio-seguro.cjs), num Windows de mentira. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const LIVRE = { estado: 0, som: [], microfone: [], janelas: [] };

function abrir(t, { leitura = LIVRE, motivos = [], elevar = { result: { ok: true } } } = {}) {
  const canais = new Map();
  const feitos = [];
  const original = Module._load;
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', plataforma));
  const electron = { app: { getAppMetrics: () => [{ pid: 900 }] }, powerMonitor: { getSystemIdleTime: () => 0 } };
  const nx = {
    coletor: 'coletor.exe', leituras: { pedidos: async () => null }, energia: { status: () => ({ motivos }) },
    runCode: async (arquivo, args) => { feitos.push([arquivo, ...args]); return { code: 0, stdout: arquivo === 'coletor.exe' ? JSON.stringify(leitura) : '' }; },
    runPowerShellCode: async () => ({ stdout: JSON.stringify({ update: true }) }),
    crumb() {}, noteInterruption() {}, sendToWindow() {}, pontoDeRetomada: (motivo) => feitos.push(['guardar', motivo]),
    elevate: async (tarefa) => { feitos.push(['elevate', tarefa]); return elevar; }, yieldCortex: async () => feitos.push(['cortex-parou']),
    registerIpcHandler: (canal, f) => canais.set(canal, f)
  };
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? electron : original(pedido, ...resto));
  try {
    delete require.cache[require.resolve('../electron/ipc/reinicio-seguro.cjs')];
    require('../electron/ipc/reinicio-seguro.cjs')(nx);
  } finally { Module._load = original; }
  t.after(() => nx.reinicioSeguro.contagem.cancelarPedido());
  return { nx, chamar: (canal, ...args) => canais.get(canal)({}, ...args), feitos: () => feitos.filter(([nome]) => nome !== 'coletor.exe') };
}
const estado = (r, id) => r.portoes.find((p) => p.id === id).estado;

test('a tela recebe o motivo do reinício e os portões numa leitura só, sem mudar nada', async (t) => {
  const app = abrir(t);
  const info = await app.chamar('system:reboot-info');
  assert.deepEqual([info.pendente, info.motivos, info.livre, info.at], [true, ['atualizacao'], true, null]);
  assert.deepEqual(app.feitos(), []);
});

test('chamada em andamento segura o reinício; o segundo clique segue', async (t) => {
  const app = abrir(t, { leitura: { ...LIVRE, microfone: [{ pid: 5, nome: 'Discord' }] } });
  const resposta = await app.chamar('system:restart', {});
  assert.equal(resposta.bloqueado, true);
  assert.equal(estado(resposta, 'audio'), 'bloqueado');
  assert.equal(app.nx.reinicioSeguro.contagem.quando(), null);
  assert.deepEqual(app.feitos(), []);
  assert.ok((await app.chamar('system:restart', { mesmoAssim: true })).at > Date.now());
  assert.deepEqual(app.feitos(), [['cortex-parou']], 'o teste do Cortex devolve os valores antes');
  assert.deepEqual(await app.chamar('system:restart-abort'), { ok: true });
  assert.equal(app.nx.reinicioSeguro.contagem.quando(), null);
});

test('um processo do próprio Nexo não segura; um trabalho dele no meio, sim', async (t) => {
  const escuta = abrir(t, { leitura: { ...LIVRE, microfone: [{ pid: 900, nome: 'x' }] } });
  assert.equal((await escuta.chamar('system:restart', {})).ok, true);
  const ocupado = abrir(t, { motivos: ['system:repair'] });
  assert.equal(estado(await ocupado.chamar('system:restart', {}), 'testes'), 'bloqueado');
  assert.equal((await abrir(t, { motivos: ['reboot:continue'] }).chamar('system:restart', {})).ok, true, 'o teste com reinício é quem pede o reinício');
});

test('direto na BIOS também confere antes, e recusar o administrador não é erro', async (t) => {
  const sujo = abrir(t, { leitura: { ...LIVRE, janelas: [{ pid: 5, nome: 'Notepad', marca: true }] } });
  assert.equal((await sujo.chamar('system:restart', { firmware: true })).bloqueado, true);
  assert.deepEqual(sujo.feitos(), []);
  const recusado = abrir(t, { elevar: { declined: true } });
  assert.deepEqual(await recusado.chamar('system:restart', { firmware: true }), { declined: true });
  assert.deepEqual(recusado.feitos().at(-1), ['elevate', 'restart-firmware']);
});
