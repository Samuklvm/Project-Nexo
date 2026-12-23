/* v0.11.19, item 61: a atualização do Windows desfaz um ajuste adotado, e o Nexo põe de volta sem tocar no que é da pessoa. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { SCRIPT, chaveDe, decidir, evento, interpretar } = require('../electron/system/drift-guardian.cjs');
const { LISTAS } = require('../electron/runtime/cdn.cjs');
const { createSemJanela } = require('../electron/broker/sem-janela.cjs');
const { createStatePersist } = require('../electron/runtime/state-persist.cjs');
const { interpret } = require('../electron/system-scan.cjs');

const T0 = Date.UTC(2026, 11, 10);
const H = 3600000;
const HAGS = { id: 'hags', antes: [1], depois: [2], at: T0 };
const KB = 'Atualização Cumulativa para Windows 11 (KB5072033)';

function veredito({ valor, visto = { at: T0 + 10 * H, build: '26100.1' }, eventos = [], build = '26100.1', soltos = {}, disponivel = true, desde = T0, at = T0 }) {
  const ajuste = { ...HAGS, at };
  const r = decidir({ ajustes: [ajuste], lidos: new Map([['hags', { available: disponivel, values: valor }]]), vistos: visto ? { [chaveDe(ajuste)]: visto } : {}, soltos,
    eventos, build, agora: T0 + 30 * H, desde, deFabrica: (_id, v) => v[0] === null });
  return Object.keys(r).find((nome) => r[nome].length) || 'nada';
}
const instalou = (h) => ({ tipo: 'instalou', at: T0 + h * H, kb: null });

test('separa o que a atualização desfez do que a pessoa mudou', () => {
  assert.equal(veredito({ valor: [2] }), 'certos');
  assert.equal(veredito({ valor: [1] }), 'daPessoa', 'nenhuma atualização no meio');
  assert.equal(veredito({ valor: [1], eventos: [instalou(9)] }), 'daPessoa', 'a atualização foi antes da última vez certa');
  assert.equal(veredito({ valor: [1], eventos: [instalou(12)] }), 'sozinhos');
  assert.equal(veredito({ valor: [null], eventos: [instalou(12)] }), 'sozinhos', 'o padrão do Windows também é a atualização');
  assert.equal(veredito({ valor: [7], eventos: [instalou(12)] }), 'daPessoa', 'um valor que não é o de antes nem o padrão alguém escolheu');
  assert.equal(veredito({ valor: [1], eventos: [{ ...instalou(12), tipo: 'baixou' }] }), 'daPessoa', 'só baixar não mexe em nada');
  assert.equal(veredito({ valor: [1], build: '26200.5' }), 'sozinhos', 'a versão do Windows mudou');
  assert.equal(veredito({ valor: [1], eventos: [instalou(12)], disponivel: false }), 'nada', 'política da empresa: não se mexe');
  assert.equal(veredito({ valor: [1], eventos: [instalou(12)], soltos: { [chaveDe(HAGS)]: 1 } }), 'nada');
});

test('visto certo há mais de um dia antes da atualização é dúvida; adotado antes do guardião não é dele', () => {
  assert.equal(veredito({ valor: [1], visto: { at: T0 - 20 * H, build: '26100.1' }, eventos: [instalou(12)] }), 'duvidas');
  assert.equal(veredito({ valor: [1], visto: null, eventos: [instalou(12)] }), 'sozinhos', 'adotado hoje conta como visto certo hoje');
  assert.equal(veredito({ valor: [1], visto: null, eventos: [instalou(12)], desde: T0 + H }), 'daPessoa');
});

test('registro do Windows: antivírus e apps da Loja não contam; o KB sai do título', () => {
  assert.deepEqual(evento({ id: 19, at: 5, titulo: KB }), { tipo: 'instalou', at: 5, kb: 'KB5072033' });
  assert.equal(evento({ id: 43, at: 5, titulo: 'NVIDIA - Display - 32.0.15.6636' }).tipo, 'comecou');
  for (const titulo of ['Atualização de Inteligência de Segurança do Microsoft Defender Antivirus - KB2267602 (Versão 1.4)', '9NBLGGH4NNS1-Microsoft.DesktopAppInstaller']) assert.equal(evento({ id: 19, at: 5, titulo }), null, titulo);
  assert.equal(evento({ ok: true, k: 'atual' }), null, 'a resposta do coletor ao pedido não é um aviso');
  assert.deepEqual(interpretar([{ id: 19, at: 9, titulo: '' }, { id: 43, at: 3, titulo: '' }]).map((e) => e.at), [3, 9]);
  assert.equal(interpretar({ id: 19, at: 9 }).length, 1, 'o PowerShell entrega um item só sem a lista');
  assert.match(SCRIPT(T0 + 0.5), new RegExp(`FromUnixTimeMilliseconds\\(${T0}\\)`));
});

test('a leitura do Raio-X traz a versão do Windows; o arquivo de avisos do repositório tem a forma que o app aceita', () => {
  assert.equal(interpret({ __build: '26100.4652' }).build, '26100.4652');
  assert.equal(interpret({ __build: '.' }).build, null);
  const avisos = LISTAS['avisos-windows.json'];
  assert.equal(avisos(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'avisos-windows.json'), 'utf8'))), true);
  assert.equal(avisos({ v: 1, avisos: [{ build: '26100', ajustes: ['hags'] }] }), true);
  assert.equal(avisos({ v: 1, avisos: [{ build: '', ajustes: ['hags'] }] }), false, 'versão vazia valeria para todos os PCs');
});

/** Um Windows de mentira, com o guardião e o ajuste que espera o reinício de verdade. */
function abrir(t, { servico = true, recusa = false, avisos = [], runs = [] } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-guardiao-'));
  const persist = createStatePersist({ file: path.join(pasta, 'state.db'), now: () => Date.now() });
  const canais = new Map();
  const pc = { valores: { hags: [2] }, build: '26100.1', inteira: true, eventos: [], uac: 0, avisos: 0, memoria: [], leituras: 0, falar: null, fechou: 0, jogo: false };
  const { elevate, semJanela } = createSemJanela(async () => { pc.uac += 1; return recusa ? { declined: true } : { result: { ok: true } }; });
  const nada = () => {};
  const nx = {
    abrirEstado: () => persist, broker: { status: async () => ({ ligado: servico, verbos: ['registry-set', 'optimizer-set'] }) }, crumb: nada, labState: { running: false }, optState: { running: false }, semJanela,
    sendToWindow: nada, notifyOnce: () => { pc.avisos += 1; }, registerIpcHandler: (canal, f) => canais.set(canal, f), emJogo: () => pc.jogo, deepAnalysis: { isRunning: () => false }, rebootTest: { active: async () => false },
    runPowerShellCode: async () => ({ code: 0, stdout: JSON.stringify(pc.eventos) }), cdn: { ler: async () => ({ v: 1, avisos }) }, cortex: { observeEvent: (e) => pc.memoria.push(e) },
    winEvents: { disponivel: () => true, abrir: ({ atual, aoLer }) => { assert.equal(atual, true); pc.falar = aoLer; return { fechar: () => { pc.fechou += 1; } }; } },
    optimizerSystem: { loadStore: async () => ({ runs }) },
    systemScan: {
      scan: async () => { pc.leituras += 1; return { supported: true, inteira: pc.inteira, build: pc.build, items: Object.entries(pc.valores).map(([id, values]) => ({ id, values: pc.inteira ? values : [null], available: true })) }; },
      lidos: () => new Map(Object.entries(pc.valores)),
      apply: async (mudancas) => {
        if (!servico && !(await elevate('registry-tweaks', {})).result?.ok) throw new Error('sem permissão');
        for (const m of mudancas) pc.valores[m.id] = m.values;
        return { failed: [] };
      }
    }
  };
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  const original = Module._load;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? { app: { whenReady: () => new Promise(nada) } } : original(pedido, ...resto));
  try {
    for (const parte of ['ajuste-adiado', 'guardiao']) { delete require.cache[require.resolve(`../electron/ipc/${parte}.cjs`)]; require(`../electron/ipc/${parte}.cjs`)(nx); }
  } finally { Module._load = original; Object.defineProperty(process, 'platform', plataforma); }
  t.after(() => { persist.close(); fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); });
  pc.chamar = (canal, dado) => canais.get(canal)({}, dado);
  pc.adotar = (...lista) => pc.chamar('guardiao:diario', { valendo: lista });
  /** Passa o tempo do relógio de mentira e deixa as promessas andarem. */
  pc.passar = async (ms) => { t.mock.timers.tick(ms); for (let i = 0; i < 40; i += 1) await new Promise(setImmediate); };
  pc.instalar = (titulo = KB) => { const linha = { k: 'atual', id: 19, at: Date.now(), titulo }; pc.eventos.push(linha); pc.falar(linha); };
  pc.nx = nx;
  return pc;
}

test('portão da fatia: a atualização desfaz o ajuste e ele volta em menos de 60 s, sem janela nem aviso', async (t) => {
  const pc = abrir(t);
  await pc.adotar(HAGS);
  await pc.passar(45000);
  assert.equal(pc.leituras, 1, 'conferiu logo depois de a pessoa adotar');
  await pc.passar(H);
  pc.valores.hags = [1];
  const antes = Date.now();
  pc.instalar();
  for (let i = 0; i < 59 && pc.valores.hags[0] !== 2; i += 1) await pc.passar(1000);
  assert.deepEqual(pc.valores.hags, [2]);
  assert.ok(Date.now() - antes < 60000);
  assert.deepEqual([pc.uac, pc.avisos], [0, 0], 'em silêncio');
  assert.deepEqual([pc.memoria[0].kind, pc.memoria[0].data], ['drift-reconciled', { ids: ['hags'], kbs: ['KB5072033'] }]);
  const { aviso, anotar } = await pc.chamar('guardiao:ver');
  assert.equal(aviso, null);
  assert.deepEqual(anotar.map((a) => a.itens[0].id), ['hags'], 'o Diário recebe a nota');
  await pc.chamar('guardiao:diario', { valendo: [HAGS], anotadoAte: anotar[0].at });
  assert.deepEqual((await pc.chamar('guardiao:ver')).anotar, [], 'uma vez só');
  assert.equal(pc.nx.optState.running, false);
});

test('a pessoa mudou por fora: sai da guarda e nenhuma atualização futura mexe nela', async (t) => {
  const pc = abrir(t);
  await pc.adotar(HAGS);
  await pc.passar(45000);
  pc.valores.hags = [1];
  await pc.passar(6 * H);
  pc.build = '26200.1';
  pc.instalar();
  await pc.passar(20000);
  assert.deepEqual([pc.valores.hags, (await pc.chamar('guardiao:ver')).aviso], [[1], null]);
});

test('leitura que falhou, jogo aberto e definição de antivírus não disparam nada', async (t) => {
  const pc = abrir(t);
  await pc.adotar(HAGS);
  await pc.passar(45000);
  pc.instalar('Security Intelligence Update KB2267602');
  await pc.passar(30000);
  assert.equal(pc.leituras, 1);
  pc.inteira = false;
  pc.instalar();
  await pc.passar(15000);
  assert.deepEqual([pc.leituras, pc.memoria.length], [2, 0], 'tudo vazio não é "o Windows desfez tudo"');
  pc.inteira = true; pc.jogo = true; pc.valores.hags = [1];
  pc.instalar();
  await pc.passar(15000);
  assert.equal(pc.leituras, 2, 'no meio do jogo, espera');
  pc.jogo = false;
  await pc.passar(2 * 60000);
  assert.deepEqual(pc.valores.hags, [2]);
});

test('sem o serviço: um cartão pergunta, e a permissão só abre com o clique', async (t) => {
  const pc = abrir(t, { servico: false });
  await pc.adotar(HAGS);
  await pc.passar(45000);
  await pc.passar(H);
  pc.valores.hags = [1];
  pc.instalar();
  await pc.passar(15000);
  assert.deepEqual([pc.valores.hags, pc.uac, pc.avisos], [[1], 0, 1]);
  const { aviso } = await pc.chamar('guardiao:ver');
  assert.equal(aviso.itens[0].id, 'hags');
  await pc.passar(6 * H);
  assert.equal(pc.avisos, 1, 'não pergunta de novo enquanto o cartão espera');
  assert.equal((await pc.chamar('guardiao:resolver', { id: aviso.id, acao: 'repor' })).aviso, null);
  assert.deepEqual([pc.valores.hags, pc.uac], [[2], 1]);
  await assert.rejects(pc.chamar('guardiao:resolver', { id: aviso.id, acao: 'apagar' }));
});

test('permissão recusada mantém o cartão; "deixar assim" solta o ajuste', async (t) => {
  const pc = abrir(t, { servico: false, recusa: true });
  await pc.adotar(HAGS);
  await pc.passar(45000);
  await pc.passar(H);
  pc.valores.hags = [1];
  pc.instalar();
  await pc.passar(15000);
  const { aviso } = await pc.chamar('guardiao:ver');
  assert.equal((await pc.chamar('guardiao:resolver', { id: aviso.id, acao: 'repor' })).aviso.id, aviso.id);
  assert.equal((await pc.chamar('guardiao:resolver', { id: aviso.id, acao: 'deixar' })).aviso, null);
  pc.instalar();
  await pc.passar(15000);
  assert.deepEqual([pc.valores.hags, (await pc.chamar('guardiao:ver')).aviso], [[1], null]);
});

test('problema conhecido nesta versão do Windows: o ajuste não volta nem é oferecido', async (t) => {
  const pc = abrir(t, { avisos: [{ build: '26100', ajustes: ['hags'] }] });
  await pc.adotar(HAGS);
  await pc.passar(45000);
  await pc.passar(H);
  pc.valores.hags = [1];
  pc.instalar();
  await pc.passar(15000);
  assert.deepEqual([pc.valores.hags, (await pc.chamar('guardiao:ver')).aviso], [[1], null]);
});

test('desfeito pela terceira vez na mesma versão: em vez de teimar, pergunta', async (t) => {
  const pc = abrir(t);
  await pc.adotar(HAGS);
  await pc.passar(45000);
  for (const esperado of [2, 2, 1]) {
    await pc.passar(H);
    pc.valores.hags = [1];
    pc.instalar();
    await pc.passar(15000);
    assert.deepEqual(pc.valores.hags, [esperado]);
  }
  assert.equal((await pc.chamar('guardiao:ver')).aviso.itens.length, 1);
});

test('o que vale vem do Diário e das otimizações; sem ajuste nenhum, o coletor não fica aberto por isto', async (t) => {
  const registro = { id: 'c1', kind: 'scan', ok: true, target: { id: 'hags' }, before: [1], after: [2] };
  const runs = [{ id: 'opt-1', at: T0, records: [registro] }];
  const pc = abrir(t, { runs });
  await pc.nx.guardiao.conferir();
  assert.ok(pc.falar, 'a otimização sozinha já liga a guarda');
  pc.valores.hags = [1];
  await pc.passar(1000);
  pc.instalar();
  await pc.passar(15000);
  assert.deepEqual((await pc.chamar('guardiao:ver')).anotar[0].itens, [{ id: 'hags', run: 'opt-1' }]);
  registro.undone = true;
  await pc.nx.guardiao.conferir();
  assert.equal(pc.fechou, 1);
  await pc.chamar('guardiao:diario', { valendo: [{ id: 'nao-existe', antes: [1], depois: [2], at: 1 }, { id: 'hags', antes: [{}], depois: [2], at: 1 }] });
  assert.deepEqual(pc.nx.abrirEstado().load('ajustes.guardiao.diario').value.valendo, [], 'só ajuste do catálogo, com valor simples');
});
