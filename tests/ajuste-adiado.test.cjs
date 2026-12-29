/* v0.11.19, item 60: o ajuste que espera o próximo reinício e volta sozinho se o PC cair com ele valendo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { OBSERVAR_MS, SCRIPT, decidir, interpretar } = require('../electron/system/deferred-reboot.cjs');
const { createSemJanela } = require('../electron/broker/sem-janela.cjs');
const { createStatePersist } = require('../electron/runtime/state-persist.cjs');

const T0 = Date.UTC(2026, 11, 1);
const H = 3600000;
const inicio = (h) => ({ tipo: 'inicio', at: T0 + h * H });
const queda = (h, como = 'sem-aviso') => ({ tipo: 'queda', at: T0 + h * H, como });
const ITEM = { chave: 'scan:hags', at: T0 };
const veredito = (eventos, agora = T0 + 24 * H) => {
  const r = decidir([ITEM], eventos, agora);
  return Object.keys(r).find((nome) => r[nome].length);
};

test('só conta a queda que aconteceu com o ajuste já valendo', () => {
  assert.equal(veredito([]), 'esperando', 'ninguém reiniciou ainda');
  assert.equal(veredito([inicio(1)]), 'esperando', 'reiniciou por bem e segue de pé');
  assert.equal(veredito([inicio(1), queda(1)]), 'esperando', 'o evento 41 do primeiro início conta uma queda de antes de o ajuste valer');
  assert.equal(veredito([inicio(1), inicio(3)]), 'esperando');
  assert.equal(veredito([inicio(1), inicio(3), queda(3)]), 'culpados');
  assert.equal(veredito([inicio(1), queda(1), inicio(3), queda(3)]), 'culpados');
  assert.equal(veredito([inicio(-5), queda(-5), inicio(1)]), 'esperando', 'queda de antes do ajuste');
});

test('uma semana valendo sem cair: o ajuste fica, e uma queda depois disso não é dele', () => {
  const semana = OBSERVAR_MS / H;
  assert.equal(veredito([inicio(1)], T0 + (semana + 2) * H), 'estaveis');
  assert.equal(veredito([inicio(1), inicio(semana + 30), queda(semana + 30)], T0 + (semana + 40) * H), 'estaveis');
  assert.equal(veredito([], T0 + 100 * 24 * H), 'estaveis', 'sem nenhum início no registro por três meses, desiste');
});

test('leitura do Windows: ordem pelo número do registro, início rápido não conta e o jeito da queda', () => {
  const lido = interpretar([
    { id: 41, n: 9, at: T0 + 5, codigo: '0', botao: '0' }, { id: 12, n: 8, at: T0 + 9 }, // relógio acertado no meio: vale o número
    { id: 12, n: 1, at: T0 }, { id: 27, n: 2, at: T0 + 1000, tipo: '1' }, // início rápido
    { id: 12, n: 3, at: T0 + 2000 }, { id: 27, n: 4, at: T0 + 3000, tipo: '0' },
    { id: 41, n: 5, at: T0 + 3000, codigo: '278', botao: '0' }, { id: 41, n: 6, at: T0 + 3000, codigo: '0', botao: '133', segurou: 'false' }
  ]);
  assert.deepEqual(lido.map((e) => [e.tipo, e.como || null]), [['inicio', null], ['queda', 'tela-azul'], ['queda', 'botao'], ['inicio', null], ['queda', 'sem-aviso']]);
  assert.deepEqual([interpretar(null), interpretar({ id: 12, n: 1, at: 5 }).length], [[], 1], 'o PowerShell entrega um item só sem a lista');
  assert.match(SCRIPT(T0 + 0.5), new RegExp(`FromUnixTimeMilliseconds\\(${T0}\\)`));
});

/** Um Windows de mentira: o registro em `valores`, o serviço ligado ou não, e o que o log de eventos conta. */
function abrir(t, { servico = true, eventos = () => [], recusa = false, runs = [], pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-adiado-')), valores = { hags: [2], gamedvr: [1, 1] } } = {}) {
  const canais = new Map();
  const saidas = { uac: 0, avisos: [], tela: [] };
  const persist = createStatePersist({ file: path.join(pasta, 'state.db') });
  const uac = async () => { saidas.uac += 1; return recusa ? { declined: true, code: 1223 } : { code: 0, result: { ok: true, failed: [] } }; };
  const { elevate, semJanela } = createSemJanela(uac);
  const gravar = async (mudancas) => {
    const r = servico ? { result: { ok: true } } : await elevate('registry-tweaks', {});
    if (!r.result?.ok) throw new Error('sem permissão');
    for (const m of mudancas) valores[m.id] = m.values;
    return { failed: [] };
  };
  const optState = { running: false };
  const nx = {
    abrirEstado: () => persist, broker: { status: async () => ({ ligado: servico, verbos: servico ? ['registry-set', 'optimizer-set'] : [] }) },
    crumb() {}, labState: { running: false }, optState, semJanela, sendToWindow: (canal, dado) => saidas.tela.push([canal, dado]), notifyOnce: (chave, titulo) => saidas.avisos.push(titulo),
    registerIpcHandler: (canal, f) => canais.set(canal, f),
    runPowerShellCode: async () => ({ code: 0, stdout: JSON.stringify(eventos()) }),
    systemScan: { scan: async () => ({ items: Object.entries(valores).map(([id, values]) => ({ id, values })) }), apply: gravar },
    optimizerSystem: { loadStore: async () => ({ runs }), revertRun: async (id, ids) => { await gravar([]); for (const r of runs[0].records) { if (ids.includes(r.id)) r.undone = true; } } }
  };
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  const original = Module._load;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? { app: { whenReady: () => new Promise(() => {}) } } : original(pedido, ...resto));
  try {
    delete require.cache[require.resolve('../electron/ipc/ajuste-adiado.cjs')];
    require('../electron/ipc/ajuste-adiado.cjs')(nx);
  } finally { Module._load = original; Object.defineProperty(process, 'platform', plataforma); }
  t.after(() => { persist.close(); fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); });
  return { nx, valores, saidas, optState, persist, chamar: async (canal, ...args) => (await canais.get(canal)({}, ...args)).aviso };
}
/** O log depois de a pessoa reiniciar e o PC cair: evento 41 no segundo início. */
const caiu = () => { const t = Date.now(); return [{ id: 12, n: 1, at: t + 1000 }, { id: 12, n: 2, at: t + 2000 }, { id: 41, n: 3, at: t + 2001, codigo: '278' }]; };
const LIGAR = [{ id: 'hags', values: [2] }];
const ANTES = new Map([['hags', [null]]]);

test('com o serviço: depois do evento 41 o valor de antes volta sozinho, sem abrir janela, e a tela conta', async (t) => {
  const pc = abrir(t, { eventos: caiu });
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  await pc.nx.adiados.conferir();
  assert.deepEqual(pc.valores.hags, [null]);
  assert.equal(pc.saidas.uac, 0);
  const [[canal, aviso]] = pc.saidas.tela;
  assert.deepEqual([canal, aviso.estado, aviso.como, aviso.itens[0].voltou, aviso.itens[0].scan], ['adiados:aviso', 'devolvido', 'tela-azul', true, 'hags']);
  assert.match(aviso.itens[0].nome, /\S/);
  assert.equal(pc.saidas.avisos.length, 1);
  await pc.nx.adiados.conferir();
  assert.equal(pc.saidas.avisos.length, 1, 'uma queda é contada uma vez');
  assert.equal((await pc.chamar('adiados:ver')).id, aviso.id, 'o cartão espera a pessoa ver');
  assert.equal(await pc.chamar('adiados:resolver', { id: aviso.id, acao: 'visto' }), null);
  assert.equal(await pc.chamar('adiados:ver'), null);
  assert.equal(pc.optState.running, false);
});

test('sem o serviço: ninguém abre a permissão sozinho; o cartão pergunta e o clique devolve', async (t) => {
  const pc = abrir(t, { servico: false, eventos: caiu });
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  await pc.nx.adiados.conferir();
  assert.deepEqual([pc.valores.hags, pc.saidas.uac], [[2], 0]);
  const aviso = await pc.chamar('adiados:ver');
  assert.equal(aviso.estado, 'pedir');
  assert.equal((await pc.chamar('adiados:resolver', { id: aviso.id, acao: 'devolver' })).estado, 'devolvido');
  assert.deepEqual([pc.valores.hags, pc.saidas.uac], [[null], 1]);
  await assert.rejects(pc.chamar('adiados:resolver', { id: aviso.id, acao: 'apagar' }));
});

test('permissão recusada: o cartão continua; "manter" tira o ajuste da espera', async (t) => {
  const pc = abrir(t, { servico: false, recusa: true, eventos: caiu });
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  await pc.nx.adiados.conferir();
  const { id } = await pc.chamar('adiados:ver');
  assert.equal((await pc.chamar('adiados:resolver', { id, acao: 'devolver' })).estado, 'pedir');
  assert.equal(await pc.chamar('adiados:resolver', { id, acao: 'manter' }), null);
  await pc.nx.adiados.conferir();
  assert.deepEqual([pc.valores.hags, await pc.chamar('adiados:ver')], [[2], null]);
});

test('o que a pessoa trocou depois é dela: a queda não mexe', async (t) => {
  const pc = abrir(t, { eventos: caiu });
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  pc.valores.hags = [1]; // mudou por fora do Nexo
  await pc.nx.adiados.conferir();
  assert.deepEqual([pc.valores.hags, await pc.chamar('adiados:ver'), pc.saidas.avisos.length], [[1], null, 0]);
});

test('só entra o que espera reinício e deu certo; desfazer tira da espera', async (t) => {
  const pc = abrir(t);
  const itens = () => pc.persist.load('ajustes.adiados')?.value.itens.map((i) => i.chave) || [];
  pc.nx.adiados.raioX([{ id: 'gamedvr', values: [0, 0] }], new Map([['gamedvr', [1, 1]]]), []);
  pc.nx.adiados.raioX(LIGAR, ANTES, ['hags']);
  assert.deepEqual(itens(), [], 'vale na hora, ou o Windows recusou');
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  assert.deepEqual(itens(), ['scan:hags']);
  pc.nx.adiados.raioX([{ id: 'hags', values: [null], revert: true }], new Map([['hags', [2]]]), []);
  assert.deepEqual(itens(), []);
  pc.nx.adiados.raioX(LIGAR, ANTES, []);
  pc.nx.adiados.raioX([{ id: 'hags', values: [null] }], new Map([['hags', [2]]]), []);
  assert.deepEqual(itens(), [], 'escolher de volta o valor antigo também encerra');
});

test('ajuste do otimizador volta pelo registro da própria otimização', async (t) => {
  const registro = { id: 'r1', kind: 'pagefile', ok: true, reboot: 'reiniciar', title: 'Arquivo de paginação', before: false, after: true };
  const pc = abrir(t, { eventos: caiu, runs: [{ id: 'opt-1', records: [registro] }] });
  pc.nx.adiados.plano('opt-1', [registro, { id: 'r2', kind: 'nic', ok: true, reboot: 'nao' }, { id: 'r3', kind: 'pagefile', ok: false, reboot: 'reiniciar' }]);
  await pc.nx.adiados.conferir();
  assert.equal(registro.undone, true);
  const aviso = await pc.chamar('adiados:ver');
  assert.deepEqual(aviso.itens, [{ nome: 'Arquivo de paginação', voltou: true, scan: null, run: 'opt-1', registro: 'r1' }]);
  pc.nx.adiados.plano('opt-1', [{ ...registro, undone: false }]);
  pc.nx.adiados.desfeito('opt-1', ['r1']);
  assert.deepEqual(pc.persist.load('ajustes.adiados').value.itens, []);
});

test('a placa que o serviço devolveu sozinho vira cartão, sem o Nexo mexer em nada', async (t) => {
  const pc = abrir(t);
  const registro = { id: 'r1', kind: 'irq', ok: true, reboot: 'reiniciar', title: 'RTX 4070 por mensagem', before: null, after: true };
  pc.nx.adiados.plano('opt-1', [registro]);
  pc.nx.adiados.voltouSozinho('opt-1', [registro]);
  const aviso = await pc.chamar('adiados:ver');
  assert.deepEqual([aviso.como, aviso.estado, aviso.itens], ['sem-confirmar', 'devolvido', [{ nome: registro.title, voltou: true, scan: null, run: 'opt-1', registro: 'r1' }]]);
  assert.deepEqual(pc.saidas.tela, [['adiados:aviso', aviso]]);
  assert.deepEqual([pc.persist.load('ajustes.adiados').value.itens, pc.saidas.uac, pc.saidas.avisos.length], [[], 0, 1]);
});

test('dentro de semJanela a permissão do Windows nunca abre, nem num passo de dentro', async () => {
  let abriu = 0;
  const { elevate, semJanela } = createSemJanela(async () => { abriu += 1; return { code: 0 }; });
  const fundo = async () => { await new Promise(setImmediate); return elevate('registry-tweaks', {}); };
  assert.equal((await semJanela(fundo)).declined, true);
  assert.equal(abriu, 0);
  await fundo();
  assert.equal(abriu, 1, 'fora dela, pede como sempre');
});
