/* v0.11.18, item 59: a tela sem administrador quando o serviço de ajustes basta (electron/broker/sem-admin.cjs). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const AdminRelaunch = require('../electron/admin-relaunch.cjs');
const { MEDIR_FPS, VERBOS_DA_TELA, createSemAdmin, criarAviso, marcaEmArquivo } = require('../electron/broker/sem-admin.cjs');
const { VERBOS } = require('../electron/broker/verbos.cjs');

const SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
const ADMIN = `PC\\samuel ${SID}\nBUILTIN\\Administradores S-1-5-32-544\nMandatory Label\\Medium S-1-16-8192`;
const COM_FPS = `${ADMIN}\nBUILTIN\\Performance Log Users ${MEDIR_FPS} Group`;
const LIGADO = { ligado: true, ausente: false, verbos: ['status', ...VERBOS_DA_TELA] };
const DESLIGADO = { ligado: false, ausente: false, verbos: [], motivo: 'ENOENT' };

function pc({ respostas = [LIGADO], jaDeu = '' } = {}) {
  const estado = { t: 0, perguntas: 0, pedidos: [], jaDeu, notas: [] };
  const broker = {
    status: async () => { const r = respostas[Math.min(estado.perguntas, respostas.length - 1)]; estado.perguntas += 1; return r; },
    pedir: async (verb, args) => { estado.pedidos.push([verb, args]); return { ok: true, changed: true }; }
  };
  const servicoBasta = createSemAdmin({
    broker, now: () => estado.t, esperar: async (ms) => { estado.t += ms; }, registrar: (nota) => estado.notas.push(nota),
    marca: { ler: async () => estado.jaDeu, gravar: async (texto) => { estado.jaDeu = texto; } }
  });
  const abrir = (argv = [], grupos = COM_FPS) => AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv, run: async () => ({ code: 0, stdout: grupos }), servicoBasta });
  return { estado, abrir };
}

test('com o serviço e a medição de FPS liberada, nenhuma abertura pede administrador', async () => {
  for (const argv of [[], ['--hidden'], ['--reboot-test', '--hidden'], ['--lab-recover']]) {
    const { abrir } = pc();
    const { relaunch, admin, reason } = await abrir(argv);
    assert.deepEqual({ relaunch, admin, reason }, { relaunch: false, admin: false, reason: 'servico' }, argv.join(' '));
  }
});

test('no início do Windows, espera o serviço subir; sem ele no prazo, volta ao modo de antes', async () => {
  const demorou = pc({ respostas: [DESLIGADO, DESLIGADO, DESLIGADO, LIGADO] });
  assert.equal((await demorou.abrir(['--hidden'])).reason, 'servico');
  assert.equal(demorou.estado.t, 3000);
  const nunca = pc({ respostas: [DESLIGADO] });
  assert.equal((await nunca.abrir(['--hidden'])).reason, 'escondido');
  assert.equal(nunca.estado.t, 20000);
  const comJanela = pc({ respostas: [DESLIGADO] });
  assert.equal((await comJanela.abrir()).reason, 'pedir-uac');
  assert.equal(comJanela.estado.t, 6000, 'com a pessoa olhando, espera menos');
  const ausente = pc({ respostas: [{ ...DESLIGADO, ausente: true }] });
  assert.equal((await ausente.abrir()).reason, 'pedir-uac');
  assert.equal(ausente.estado.t, 0, 'não instalado: não há o que esperar');
});

test('serviço antigo, que não conhece tudo o que a tela pede, mantém o modo de antes', async () => {
  const { estado, abrir } = pc({ respostas: [{ ...LIGADO, verbos: LIGADO.verbos.filter((verbo) => verbo !== 'optimizer-set') }] });
  assert.equal((await abrir()).reason, 'pedir-uac');
  assert.match(estado.notas[0], /serviço antigo, sem optimizer-set/);
  assert.equal(estado.pedidos.length, 0);
});

test('sem a medição de FPS, o serviço libera uma vez só; vale no próximo login', async () => {
  const { estado, abrir } = pc();
  assert.equal((await abrir([], ADMIN)).reason, 'pedir-uac');
  assert.deepEqual(estado.pedidos, [['fps-access', { action: 'add' }]]);
  assert.equal((await abrir()).reason, 'servico', 'depois do login, o grupo está na conta');
  assert.equal((await abrir([], ADMIN)).reason, 'pedir-uac');
  assert.equal(estado.pedidos.length, 1, 'quem tirou o acesso não o recebe de volta');
  assert.equal((await pc().abrir([], `${ADMIN} S-1-5-32-5599`)).reason, 'pedir-uac', 'só o SID inteiro conta');
});

test('conta comum, já elevado, UAC recusado ou serviço com erro: o serviço nem entra ou não atrapalha', async () => {
  for (const [argv, grupos, reason] of [[[], `${SID} S-1-5-32-545`, 'conta-padrao'], [[], `${COM_FPS} S-1-16-12288`, 'ja-admin'], [['--no-admin'], COM_FPS, 'ja-tentou']]) {
    const { estado, abrir } = pc();
    assert.equal((await abrir(argv, grupos)).reason, reason);
    assert.equal(estado.perguntas, 0);
  }
  const quebrado = createSemAdmin({ broker: { status: async () => { throw new Error('x'); } }, marca: {} });
  assert.equal(await quebrado({ grupos: COM_FPS, timing: 'depois' }), false);
  assert.equal(await createSemAdmin({ broker: null, marca: {} })({ grupos: COM_FPS, timing: 'depois' }), false);
});

test('a marca fica num arquivo, e a lista de verbos cobre toda tarefa que o app manda ao serviço', async (t) => {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-marca-'));
  t.after(() => fs.rm(pasta, { recursive: true, force: true }));
  const marca = marcaEmArquivo({ fs, file: path.join(pasta, 'marca') });
  const aviso = criarAviso(marca);
  assert.equal(await marca.ler(), '');
  assert.equal(await aviso(), false);
  await marca.gravar('novo');
  assert.equal(await aviso(), true);
  assert.equal(await aviso(true), true);
  assert.equal(await aviso(), false, 'anotado no Diário uma vez só');
  assert.equal(await marca.ler(), 'anotado');
  await marcaEmArquivo({ fs, file: path.join(pasta, 'nao', 'existe') }).gravar('novo');
  for (const tarefa of Object.values(VERBOS)) assert.ok(VERBOS_DA_TELA.includes(tarefa.montar({ changes: [], servers: [] }).verb));
  const csharp = await fs.readFile(path.join(__dirname, '..', 'privilege-host', 'Verbos.cs'), 'utf8');
  for (const verbo of VERBOS_DA_TELA) assert.ok(csharp.includes(`"${verbo}"`), verbo);
});

test('na bandeja e sem administrador, a instalação do serviço de sensores espera a janela abrir', () => {
  const fonte = require('node:fs').readFileSync(path.join(__dirname, '..', 'electron', 'ipc', 'preferencias.cjs'), 'utf8');
  const auto = fonte.slice(fonte.indexOf('async function autoSensorSetup()'));
  assert.ok(auto.indexOf('isVisible()') > 0 && auto.indexOf('isVisible()') < auto.indexOf("runSensorSetup('auto')"));
});

test('o acesso que o serviço deu entra no Diário uma vez, com a volta', async () => {
  const { createContext, runInContext } = require('node:vm');
  const { readFileSync } = require('node:fs');
  const anotados = [];
  const passos = [];
  let abrir = null;
  runInContext(readFileSync(path.join(__dirname, '..', 'src', 'acesso-fps.js'), 'utf8'), createContext({
    desktopBridge: { fpsServiceGrant: async (anotado) => { passos.push(anotado === true ? 'anotado' : 'pergunta'); return anotados.length === 0; } },
    window: { addEventListener: (_nome, fn) => { abrir = fn; } }, NexoI18n: { locale: 'pt-BR', loadLocale: async () => {}, t: (chave) => chave },
    Nexo: { journal: { record: (entrada) => { passos.push('diario'); anotados.push(entrada); } }, emit: () => {} }
  }));
  for (let vez = 0; vez < 2; vez += 1) { abrir(); await new Promise((resolve) => { setImmediate(resolve); }); }
  assert.deepEqual(passos, ['pergunta', 'diario', 'anotado', 'pergunta']);
  assert.equal(anotados[0].reversible && anotados[0].after.member, true);
});
