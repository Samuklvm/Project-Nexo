/* v0.11.19, item 62: o que está parado no início do Windows, quanto cada programa atrasou e o teste da espera. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const Inicio = require('../electron/perf/boot-optimizer.cjs');
const { MAX_PARES, cabeNoPc, createInicioAb } = require('../electron/perf/inicio-ab.cjs');
const { createStatePersist } = require('../electron/runtime/state-persist.cjs');
const Optimizer = require('../src/optimizer.js');

const T0 = Date.UTC(2026, 11, 1);
const H = 3600000;
const DIA = 24 * H;
const app = (name, exe, arquivo, extra = {}) => ({ source: 'run-hkcu', name, exe, arquivo, description: '', company: '', dentro: '', enabled: true, elevated: false, ...extra });
const EPIC = app('EpicGamesLauncher', 'EpicGamesLauncher.exe', 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe');
const DISCORD = app('Discord', 'Update.exe', 'C:\\Users\\ana\\AppData\\Local\\Discord\\Update.exe', { dentro: 'Discord.exe' });
const SPOTIFY = app('SpotifyAB.SpotifyMusic_zpdnekdrzrea0\\Spotify', '', '', { source: 'packaged', description: 'Spotify' });
const ONEDRIVE = app('OneDrive', 'OneDrive.exe', 'C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe', { company: 'Microsoft Corporation' });
const uso = (nome, ms, v = 0, q = 0) => ({ n: Inicio.rot13(nome), v, ms, q });

test('acha o programa pela pasta do produto, pelo executável, pelo AppUserModelID e pela família da Loja', () => {
  assert.deepEqual([...Inicio.nomesDoItem(DISCORD)], ['discord']);
  assert.deepEqual([...Inicio.nomesDoItem(SPOTIFY)], ['spotifyab.spotifymusic']);
  assert.ok(Inicio.nomesDoItem(EPIC).has('epic games'));
  const { uso: lido } = Inicio.interpretar({ uso: [uso('com.squirrel.Discord.Discord', 5), uso('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify', 6), uso('{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}\\Epic Games\\Launcher\\Portal\\Binaries\\Win32\\EpicGamesLauncher.exe', 7), uso('UEME_CTLSESSION', 8)] });
  assert.equal(lido.length, 3, 'as contas do próprio Explorer não são programas');
  assert.ok(lido[0].nomes.has('discord') && lido[1].nomes.has('spotifyab.spotifymusic') && lido[2].nomes.has('epic games'));
  assert.equal(Inicio.eDoItem('c:\\users\\ana\\appdata\\local\\discord\\app-1.0.9\\discord.exe', DISCORD), true);
  assert.equal(Inicio.eDoItem('c:\\program files\\windowsapps\\spotifyab.spotifymusic_1.2_x64__zpdnekdrzrea0\\spotify.exe', SPOTIFY), true);
  assert.equal(Inicio.eDoItem('c:\\program files (x86)\\epic games\\launcher\\outro.exe', EPIC), false);
});

/** Passa os dias: `usos(dia)` diz os totais daquele dia. */
function viver(dias, usos, itens = [EPIC, DISCORD], conta = true) {
  let estado = null;
  let leitura;
  for (let dia = 0; dia <= dias; dia += 1) {
    leitura = Inicio.interpretar({ conta, uso: [uso('Navegador.Outro', dia * H, dia), ...usos(dia)] });
    estado = Inicio.anotar(estado, { itens, leitura, agora: T0 + dia * DIA });
  }
  return { estado, parados: Inicio.parados(estado, { itens, leitura, agora: T0 + dias * DIA }) };
}

test('só diz "parado" depois de 14 dias comparados, com o PC em uso; usar o programa recomeça a conta', () => {
  const usos = (dia) => [uso(EPIC.arquivo, 9000, 3), uso('com.squirrel.Discord.Discord', dia * 60000)];
  assert.equal(viver(13, usos).parados.size, 0);
  assert.deepEqual([...viver(14, usos).parados], [['run-hkcu:EpicGamesLauncher', { dias: 14, conhecido: true }]]);
  assert.equal(viver(20, (dia) => [uso(EPIC.arquivo, dia < 10 ? 9000 : 60000, 3)], [EPIC]).parados.size, 0, 'usado há dez dias');
  assert.equal(viver(20, () => [uso(EPIC.arquivo, 9000, 3, T0 + 15 * DIA)], [EPIC]).parados.size, 0, 'o próprio Windows diz que abriu há cinco dias');
  assert.equal(viver(20, (dia) => [uso(EPIC.arquivo, dia < 10 ? 9000 : 0, 0)], [EPIC]).parados.size, 0, 'o total zerou: não dá para saber');
  assert.equal(viver(20, usos, [EPIC], false).parados.size, 0, 'contagem desligada no Windows');
});

test('uma viagem não faz tudo parecer abandonado', () => {
  let estado = null;
  const leitura = Inicio.interpretar({ uso: [uso('Navegador.Outro', H, 1), uso(EPIC.arquivo, 9000, 3)] });
  for (let dia = 0; dia <= 20; dia += 1) estado = Inicio.anotar(estado, { itens: [EPIC], leitura, agora: T0 + dia * DIA });
  assert.equal(Inicio.parados(estado, { itens: [EPIC], leitura, agora: T0 + 20 * DIA }).size, 0);
  assert.equal(Inicio.observados(estado, T0 + 20 * DIA), 14);
});

test('os eventos do Windows dizem quanto levou e quem segurou', () => {
  const eventos = Inicio.lerEventos([{ id: 100, at: T0, d: { BootTime: '42000', MainPathBootTime: '12000', BootPostBootTime: '30000' } }, { id: 101, at: T0, d: { Name: 'Discord.exe', TotalTime: '8000' } },
    { id: 101, at: T0 - DIA, d: { Name: 'Discord.exe', TotalTime: '2000' } }, { id: 103, at: T0, d: { Name: 'wuauserv', FriendlyName: 'Windows Update', TotalTime: '3000' } }, { id: 7, at: T0, d: {} }]);
  assert.deepEqual([...Inicio.atrasos(eventos)], [['discord.exe', 5000]]);
  assert.deepEqual(Inicio.inicios(eventos), [{ id: 100, at: T0, total: 42000, ateAreaMs: 12000, depoisMs: 30000 }]);
  assert.equal(Inicio.outrosAtrasos(eventos)[0].amigavel, 'Windows Update');
  assert.equal(Inicio.lerEventos(null), null, 'sem permissão não é o mesmo que nenhum evento');
  assert.match(Inicio.SCRIPT(T0 + 0.5), new RegExp(`FromUnixTimeMilliseconds\\(${T0}\\)`));
});

/** Logins de mentira: `demora(lado)` devolve quanto cada programa levou. */
function abrirTeste({ demora, depois = () => 0, sortear = () => true }) {
  const pc = { estado: null, valor: null, agora: T0, gravacoes: [] };
  const ab = createInicioAb({ ler: () => pc.estado, gravar: (e) => { pc.estado = structuredClone(e); }, aplicar: async (v) => { pc.valor = v; pc.gravacoes.push(v); }, sortear, now: () => pc.agora });
  pc.login = async () => { pc.agora += 12 * H; const lado = pc.valor === 0 ? 'com' : 'sem'; const inicio = pc.agora; pc.agora += 60000; await ab.sessao({ inicio, valor: pc.valor, apps: demora(lado), depoisMs: depois(lado) }); };
  pc.ate = async () => { let n = 0; while (ab.testando() && n < 100) { await pc.login(); n += 1; } return n; };
  return Object.assign(pc, { ab });
}
const jeito = (com, sem) => { let i = 0; return (lado) => { i += 1; const r = 1 + ((i * 7) % 5) / 50; const base = lado === 'com' ? com : sem; return { a: base * r, b: base * 1.5 * r }; }; };

test('o teste da espera mede pares de logins e devolve o valor de antes, ajudando ou não', async () => {
  const bom = abrirTeste({ demora: jeito(3000, 9000) });
  await bom.ab.comecar(null);
  assert.equal(bom.valor, 0);
  const logins = await bom.ate();
  assert.ok(logins < MAX_PARES * 2, `parou antes do limite: ${logins}`);
  assert.deepEqual([bom.valor, bom.ab.publico().veredito], [null, 'melhor']);
  assert.ok(bom.ab.publico().ganhoMs > 5000);
  const ruim = abrirTeste({ demora: jeito(9000, 3000), sortear: () => false });
  await ruim.ab.comecar(null);
  await ruim.ate();
  assert.deepEqual([ruim.valor, ruim.ab.publico().veredito], [null, 'pior']);
  const pesado = abrirTeste({ demora: jeito(3000, 9000), depois: (lado) => (lado === 'com' ? 90000 : 40000) });
  await pesado.ab.comecar(null);
  await pesado.ate();
  assert.equal(pesado.ab.publico().veredito, 'pesou', 'abre antes, mas o PC demora a sossegar');
  const igual = abrirTeste({ demora: jeito(5000, 5000) });
  await igual.ab.comecar(null);
  await igual.ate();
  assert.ok(['igual', 'inconclusivo'].includes(igual.ab.publico().veredito), igual.ab.publico().veredito);
  assert.equal(igual.valor, null);
});

test('o login em curso não conta, a mesma leitura não conta duas vezes, e o que a pessoa mudou é dela', async () => {
  const pc = abrirTeste({ demora: jeito(3000, 9000) });
  await pc.ab.comecar(null);
  await pc.ab.sessao({ inicio: T0 - H, valor: 0, apps: { a: 1, b: 1 } });
  assert.equal(pc.ab.publico().logins, 0, 'esse login começou antes do ajuste');
  await pc.login();
  assert.equal(pc.ab.publico().logins, 1);
  const { medido } = pc.estado;
  await pc.ab.sessao({ inicio: medido, valor: null, apps: { a: 1, b: 1 } });
  assert.equal(pc.ab.publico().logins, 1);
  const antes = pc.gravacoes.length;
  await pc.ab.sessao({ inicio: pc.agora + H, valor: 7, apps: { a: 1, b: 1 } });
  assert.deepEqual([pc.ab.publico().veredito, pc.gravacoes.length], ['mudou', antes], 'sai sem tocar no valor');
  const vazio = abrirTeste({ demora: () => ({ a: 100 }) });
  await vazio.ab.comecar(null);
  await vazio.ate();
  assert.deepEqual([vazio.ab.publico().veredito, vazio.valor], ['sem-dados', null]);
  const parado = abrirTeste({ demora: jeito(1, 1) });
  await parado.ab.comecar(null);
  await parado.ab.parar();
  assert.deepEqual([parado.ab.publico().veredito, parado.valor], ['parado', null]);
});

test('o teste só é oferecido em Windows 24H2 ou mais novo, com NVMe e folga', () => {
  const bom = { build: 26100, disco: 'NVMe', nucleos: 12, memoria: 16 * 1024 ** 3 };
  assert.equal(cabeNoPc(bom), null);
  assert.equal(cabeNoPc({ ...bom, build: 22631 }), 'windows');
  assert.equal(cabeNoPc({ ...bom, disco: 'SATA' }), 'disco');
  assert.equal(cabeNoPc({ ...bom, nucleos: 4 }), 'folga');
  assert.equal(cabeNoPc({ ...bom, memoria: 8 * 1024 ** 3 }), 'folga');
});

test('o plano do otimizador marca o que está parado e diz por quê; o que a regra manda manter continua', () => {
  const report = { profile: {}, findings: [], plan: [], observation: null };
  const passos = (startup) => Optimizer.buildPlan({ report, startup }).steps.filter((s) => s.kind === 'startup');
  const [normal] = passos([{ ...EPIC }]);
  const [parado] = passos([{ ...EPIC, parado: 23 }]);
  assert.match(parado.why, /23/);
  assert.equal(parado.selected, true);
  assert.doesNotMatch(normal.why, /23/);
});

/** O app inteiro desta parte, num Windows de mentira. */
function abrir(t, { itens, usos = [], recusa = false }) {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-inicio-'));
  const persist = createStatePersist({ file: path.join(pasta, 'state.db'), now: () => Date.now() });
  const canais = new Map();
  const pc = { itens, usos, serialize: null, disco: 'NVMe', sessao: T0 - H, processos: [], runs: [], ligou: [], leituras: 0 };
  const nada = () => {};
  const nx = {
    abrirEstado: () => persist, crumb: nada, labState: { running: false }, optState: { running: false }, sendToWindow: nada, registerIpcHandler: (canal, f) => canais.set(canal, f),
    leituras: { inicioDoWindows: async () => [{ id: 101, at: T0, d: { Name: 'EpicGamesLauncher.exe', TotalTime: '4200' } }, ...pc.ligou.map(([at, ms]) => ({ id: 100, at, d: { BootTime: String(ms) } }))] },
    runPowerShellCode: async () => { pc.leituras += 1; return { code: 0, stdout: JSON.stringify({ conta: true, uso: pc.usos, explorer: pc.sessao, processos: pc.processos, serialize: pc.serialize, disco: pc.disco, eventos: null }) }; },
    optimizerSystem: {
      readStartup: async () => pc.itens,
      execute: async (mudancas) => {
        const records = mudancas.map((m) => ({ stepId: m.stepId, kind: m.kind, target: { source: m.source, name: m.name }, before: null, after: '03', ok: !recusa, error: null }));
        if (!recusa) pc.itens = pc.itens.filter((i) => !mudancas.some((m) => m.name === i.name));
        return { records, declined: recusa };
      },
      saveRun: async (run) => { pc.runs.push(run); }, loadStore: async () => ({ runs: pc.runs })
    },
    systemScan: { apply: async ([m]) => { [pc.serialize] = m.values; return { failed: [] }; } }
  };
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform');
  const original = Module._load;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Module._load = (pedido, ...resto) => (pedido === 'electron' ? { app: { whenReady: () => new Promise(nada) } } : original(pedido, ...resto));
  try { delete require.cache[require.resolve('../electron/ipc/inicio-rapido.cjs')]; require('../electron/ipc/inicio-rapido.cjs')(nx); } finally { Module._load = original; Object.defineProperty(process, 'platform', plataforma); }
  t.mock.method(os, 'release', () => '10.0.26100');
  t.mock.method(os, 'cpus', () => Array(16).fill({}));
  t.mock.method(os, 'totalmem', () => 32 * 1024 ** 3);
  t.after(() => { persist.close(); fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); });
  pc.chamar = (canal, dado) => canais.get(canal)({}, dado);
  pc.dias = async (n) => { for (let i = 0; i < n; i += 1) { t.mock.timers.tick(DIA); pc.usos = [uso('Navegador.Outro', (Date.now() - T0) / 24, 1), ...usos]; await pc.chamar('inicio:ver'); } };
  return Object.assign(pc, { nx });
}

test('no app: observa, mostra o parado primeiro com o atraso, tira com um clique e guarda o que volta', async (t) => {
  const pc = abrir(t, { itens: [ONEDRIVE, EPIC, SPOTIFY], usos: [uso(EPIC.arquivo, 9000, 3), uso('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify', 100, 1)] });
  let visto = await pc.chamar('inicio:ver');
  assert.deepEqual([visto.dias, visto.itens.filter((i) => i.dias !== null).length], [0, 0]);
  await pc.dias(16);
  visto = await pc.chamar('inicio:ver');
  assert.deepEqual(visto.itens.map((i) => [i.nome, i.dias]), [['EpicGamesLauncher', 16], ['Spotify', 16], ['OneDrive', null]], 'a nuvem trabalha sem janela: nunca é sugerida');
  assert.equal(visto.itens[0].atrasoMs, 4200);
  assert.deepEqual([...await pc.nx.inicioRapido.parados()].map(([, dias]) => dias), [16, 16]);
  const r = await pc.chamar('inicio:tirar', { ids: [visto.itens[0].id, 'run-hkcu:Inexistente'] });
  assert.deepEqual([r.titulos.length, r.falhou, r.recusou], [1, 0, false]);
  assert.match(r.titulos[0], /EpicGamesLauncher/);
  assert.deepEqual([pc.runs[0].id, pc.runs[0].records[0].title], [r.id, r.titulos[0]]);
  visto = await pc.chamar('inicio:ver');
  assert.deepEqual([visto.itens.length, visto.valeu], [2, null]);
  // Uns inícios depois, o próprio Windows diz se o PC passou a ligar mais rápido.
  const saiu = Date.now();
  pc.ligou = [30000, 31000, 30500].map((ms, i) => [saiu - DIA * (i + 1), ms]).concat([24000, 25000, 24500].map((ms, i) => [saiu + DIA * (i + 1), ms]));
  await pc.dias(4);
  assert.deepEqual((await pc.chamar('inicio:ver')).valeu, { id: r.id, at: saiu, nomes: ['EpicGamesLauncher'], antes: 30500, depois: 24500, ajudou: true });
  pc.runs[0].records[0].undone = true;
  assert.equal((await pc.chamar('inicio:ver')).valeu, null, 'voltou pelo Diário: a conta não vale mais');
  await assert.rejects(pc.chamar('inicio:tirar', { ids: ['run-hkcu:Inexistente'] }));
});

test('no app: sem permissão nada entra no Diário, e nada roda durante uma medição', async (t) => {
  const pc = abrir(t, { itens: [EPIC], recusa: true });
  const [item] = (await pc.chamar('inicio:ver')).itens;
  const r = await pc.chamar('inicio:tirar', { ids: [item.id] });
  assert.deepEqual([r.titulos, r.falhou, r.recusou, pc.runs.length], [[], 1, true, 0]);
  pc.nx.labState.running = true;
  await assert.rejects(pc.chamar('inicio:tirar', { ids: [item.id] }));
  await assert.rejects(pc.chamar('inicio:testar', { acao: 'comecar' }));
});

test('no app: o teste usa os logins da pessoa, e parar devolve o valor', async (t) => {
  t.mock.method(Math, 'random', () => 0.1);
  const pc = abrir(t, { itens: [EPIC, DISCORD] });
  assert.equal((await pc.chamar('inicio:ver')).teste.naoCabe, null);
  assert.equal((await pc.chamar('inicio:testar', { acao: 'comecar' })).teste.fase, 'testando');
  assert.equal(pc.serialize, 0);
  t.mock.timers.tick(H);
  pc.sessao = Date.now() - 5 * 60000;
  pc.processos = [{ p: EPIC.arquivo, t: pc.sessao + 4000 }, { p: 'C:\\Users\\ana\\AppData\\Local\\Discord\\app-1\\Discord.exe', t: pc.sessao + 9000 }];
  const [visto] = await Promise.all([pc.chamar('inicio:ver'), pc.chamar('inicio:ver')]);
  assert.deepEqual([visto.teste.logins, pc.serialize, visto.teste.ligado], [1, null, false], 'o próximo login é o outro lado');
  await assert.rejects(pc.chamar('inicio:testar', { acao: 'outra' }));
  pc.serialize = null;
  assert.equal((await pc.chamar('inicio:testar', { acao: 'parar' })).teste.veredito, 'parado');
  assert.equal(pc.serialize, null);
  pc.disco = 'SATA';
  t.mock.timers.tick(H);
  await assert.rejects(pc.chamar('inicio:testar', { acao: 'comecar' }), 'num disco lento o teste não começa');
});
