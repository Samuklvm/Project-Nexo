/*
 * Eventos do Windows sem PowerShell (0.11.18, itens 51 e 52): a conversa com o coletor, a volta ao PowerShell e o que o
 * coletor pode e não pode fazer. O coletor de verdade roda no CI (.github/workflows/sensor-host.yml).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createWinEvents } = require('../electron/win-events-s1.cjs');
const { createProbe } = require('../electron/probe.cjs');
const { createWatcher } = require('../electron/watcher.cjs');

const RAIZ = path.join(__dirname, '..');
const espera = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms); });

function falso() {
  const filhos = [];
  const spawnFn = (exe, args) => {
    const filho = Object.assign(new EventEmitter(), { exe, args, pid: 100 + filhos.length, stdin: new PassThrough(), stdout: new PassThrough(), morto: false, escrito: '' });
    filho.stdin.on('data', (d) => { filho.escrito += d; });
    filho.kill = () => { filho.morto = true; };
    filho.dizer = (linha) => filho.stdout.write(`${typeof linha === 'string' ? linha : JSON.stringify(linha)}\n`);
    filhos.push(filho);
    return filho;
  };
  return { filhos, spawnFn, eventos: createWinEvents({ exe: 'C:\\Nexo\\Nexo.SensorHost.exe', exists: () => true, spawnFn }) };
}

test('um processo só para o observador e a sonda, e ele fecha com o último', async () => {
  const { eventos, filhos } = falso();
  const janelas = []; const sondas = [];
  const janela = eventos.abrir({ aoLer: (l) => janelas.push(l.fg) });
  const sonda = eventos.abrir({ sonda: true, aoLer: (l) => sondas.push(l.t) });
  assert.equal(filhos.length, 1);
  assert.deepEqual(filhos[0].args, ['--session']);
  filhos[0].dizer('lixo'); filhos[0].dizer({ k: 'fg', fg: { pid: 7 } }); filhos[0].dizer({ k: 'sonda', t: 9 });
  await espera();
  assert.deepEqual(janelas, [{ pid: 7 }]);
  assert.deepEqual(sondas, [9]);
  sonda.fechar(); sonda.fechar();
  await espera();
  assert.equal(filhos[0].escrito, 'sonda 1\nsonda 0\n');
  assert.equal(filhos[0].morto, false, 'o observador ainda usa');
  eventos.abrir({ aoLer: () => {} }).fechar();
  await espera();
  assert.match(filhos[0].escrito, /fg\n$/, 'quem chega depois pede a janela de agora');
  janela.fechar();
  assert.equal(filhos[0].morto, true);
  assert.equal(janela.pid(), null);
});

test('os avisos do Windows Update passam pelo mesmo processo, e só para quem pediu', async () => {
  const { eventos, filhos } = falso();
  const janelas = []; const atualizacoes = [];
  const janela = eventos.abrir({ aoLer: (l) => janelas.push(l) });
  const guarda = eventos.abrir({ atual: true, aoLer: (l) => atualizacoes.push(l.id) });
  assert.equal(filhos.length, 1);
  filhos[0].dizer({ k: 'atual', id: 19, at: 1, titulo: 'KB1' });
  await espera();
  assert.deepEqual([janelas.length, atualizacoes], [0, [19]]);
  guarda.fechar();
  await espera();
  assert.equal(filhos[0].escrito, 'atual 1\natual 0\n');
  janela.fechar();
  assert.equal(filhos[0].morto, true);
});

test('coletor que cai duas vezes sem ler nada: o observador e a sonda voltam ao PowerShell', () => {
  const { eventos, filhos, spawnFn } = falso();
  const timers = [];
  const observador = createWatcher({ platform: 'win32', eventos, spawnFn, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
  observador.start();
  filhos[0].emit('error', Object.assign(new Error('barrado'), { code: 'EACCES' })); filhos[0].emit('exit', 1);
  assert.equal(observador.isRunning(), false);
  timers.at(-1)();
  assert.match(filhos[1].exe, /SensorHost/, 'uma queda só: tenta o coletor de novo');
  filhos[1].emit('exit', 1);
  assert.equal(eventos.disponivel(), false);
  timers.at(-1)();
  assert.match(filhos[2].exe, /powershell\.exe$/i);
  observador.stop();
  const sonda = createProbe({ platform: 'win32', eventos, spawnFn });
  sonda.start();
  assert.match(filhos[3].exe, /powershell\.exe$/i);
  sonda.stop();
});

test('observador e sonda pelo coletor: o jogo vem na confirmação e o caminho não sai', async () => {
  const { eventos, filhos, spawnFn } = falso();
  const jogos = []; const amostras = [];
  const observador = createWatcher({ platform: 'win32', eventos, spawnFn, alive: () => true, match: () => ({ id: 'g', name: 'Jogo' }), onStart: (g) => jogos.push(g.name) });
  const sonda = createProbe({ platform: 'win32', eventos, spawnFn, emit: (a) => amostras.push(a) });
  observador.start(); sonda.start();
  assert.equal(filhos.length, 1);
  const fg = { pid: 42, name: 'jogo', path: 'C:\\Jogos\\jogo.exe', fullscreen: true };
  filhos[0].dizer({ k: 'fg', fg: null }); filhos[0].dizer({ k: 'fg', fg });
  await espera();
  assert.deepEqual(jogos, []);
  filhos[0].dizer({ k: 'fg', fg });
  filhos[0].dizer({ k: 'sonda', error: 'probe' });
  filhos[0].dizer({ k: 'sonda', t: 5, fg, cpu: [{ pid: 42, name: 'jogo', cpu: 12.5 }], gpu: null, self: { cpu: 0.1, wmi: 0, memMB: 40 }, sys: { dpc: 0.2, intr: null, staleSince: 3 }, dwm: { cpu: 1, gpu: null } });
  await espera();
  assert.deepEqual(jogos, ['Jogo']);
  assert.equal(amostras.length, 1);
  assert.equal(amostras[0].gpu, null, 'contador da placa sem resposta continua "não sei"');
  assert.equal(amostras[0].sys.staleSince, 3);
  assert.doesNotMatch(JSON.stringify(amostras), /Jogos/);
  assert.equal(sonda.pid(), 100);
  observador.stop(); sonda.stop();
});

test('consulta avulsa do primeiro plano: responde, falha e desiste no prazo', async () => {
  const { eventos, filhos } = falso();
  const certa = eventos.primeiroPlano();
  assert.deepEqual(filhos[0].args, ['--foreground']);
  filhos[0].dizer({ fg: { pid: 1, name: 'x' } });
  await espera();
  filhos[0].emit('close', 0);
  assert.deepEqual(await certa, { fg: { pid: 1, name: 'x' } });
  const errada = eventos.primeiroPlano();
  filhos[1].emit('close', 3);
  await assert.rejects(errada, /código 3/);
  let prazo;
  const mudo = createWinEvents({ exe: 'x', exists: () => true, spawnFn: falso().spawnFn, setTimer: (fn) => { prazo = fn; }, clearTimer: () => {} }).primeiroPlano();
  prazo();
  await assert.rejects(mudo, /não respondeu/);
  assert.equal(createWinEvents({ exe: null }).disponivel(), false);
});

test('coletor: nada injetado em outro programa, contadores em inglês e NaN quando falham', () => {
  const ler = (nome) => fs.readFileSync(path.join(RAIZ, 'sensor-host', nome), 'utf8');
  const sessao = ler('SessaoAoVivo.cs');
  assert.match(sessao, /OutOfContext = 0x0000/);
  assert.match(sessao, /SetWinEventHook\(type, type, 0, callback, 0, 0, OutOfContext \| SkipOwnProcess\)/);
  assert.doesNotMatch(sessao, /SetWindowsHookEx|EventMin\b/);
  const gpu = ler('GpuPdhProbe.cs');
  assert.match(gpu, /PdhAddEnglishCounterW/);
  assert.match(gpu, /: double\.NaN;/);
  assert.match(ler('PrimeiroPlano.cs'), /CaminhoDoPrograma\.Ler\(pid\)/, 'o caminho do jogo vem sem abrir o processo dele');
  assert.match(ler('Program.cs'), /if \(args\.Contains\("--service"\)\)/);
});
