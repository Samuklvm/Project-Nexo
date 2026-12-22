/*
 * O coletor de verdade num Windows de verdade, com o cliente de verdade do app (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/sessao-real.cjs
 * Confere a troca de janela (e o tempo do aviso), a leitura completa contra um programa que ocupa um núcleo, o custo do
 * coletor, a consulta avulsa e o fim do processo quando o app some.
 */
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const { createProbe } = require('../../electron/probe.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exe = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function ate(condicao, ms, oQue) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    const valor = condicao();
    if (valor) return valor;
    await espera(20);
  }
  throw new Error(`não aconteceu em ${ms} ms: ${oQue}`);
}

// Uma janela que cobre a tela e, a cada linha recebida, se minimiza e volta. Ela diz a hora em que voltou.
const JANELA = String.raw`
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{ FormBorderStyle = 'None'; WindowState = 'Maximized'; TopMost = $true; Text = 'Nexo teste' }
$f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$f.Show(); $f.Activate()
[Windows.Forms.Application]::DoEvents()
[Console]::WriteLine('aberta')
$linha = [Console]::In.ReadLineAsync()
while ($true) {
  [Windows.Forms.Application]::DoEvents()
  if ($linha.IsCompleted) {
    if ($null -eq $linha.Result) { break }
    $f.WindowState = 'Minimized'; [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 500
    $f.WindowState = 'Maximized'; $f.Activate(); [Windows.Forms.Application]::DoEvents()
    [Console]::WriteLine([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $linha = [Console]::In.ReadLineAsync()
  }
  Start-Sleep -Milliseconds 20
}`;

async function principal() {
  const eventos = createWinEvents({ exe });
  assert.equal(eventos.disponivel(), true, `não achei o coletor em ${exe}`);

  const avisos = [];
  const quedas = [];
  const observador = eventos.abrir({ aoLer: (l) => avisos.push({ em: Date.now(), fg: l.fg }), aoSair: (m) => quedas.push(m) });
  await ate(() => avisos.length, 15000, 'a primeira linha do coletor');
  console.log('primeira linha:', JSON.stringify(avisos[0].fg && { ...avisos[0].fg, path: Boolean(avisos[0].fg.path) }));

  const janela = spawn(systemTool('powershell.exe'), ['-NoProfile', '-Sta', '-Command', JANELA], { stdio: ['pipe', 'pipe', 'inherit'] });
  let dito = '';
  janela.stdout.on('data', (d) => { dito += d; });
  await ate(() => /aberta/.test(dito), 30000, 'a janela de teste abrir');
  const daJanela = () => avisos.filter((a) => a.fg?.pid === janela.pid);
  await ate(() => daJanela().length, 5000, 'o aviso da janela de teste');
  assert.equal(daJanela()[0].fg.name.toLowerCase(), 'powershell');
  assert.match(daJanela()[0].fg.path, /\\powershell\.exe$/i);
  await ate(() => daJanela().length > 1, 5000, 'a confirmação da janela de teste');
  const confirmou = daJanela()[1].em - daJanela()[0].em;
  assert.ok(confirmou >= 2500, `a confirmação veio cedo demais: ${confirmou} ms`);
  assert.equal(daJanela()[1].fg.fullscreen, true, 'a janela cobre a tela');

  const antes = avisos.length;
  dito = '';
  janela.stdin.write('\n');
  const voltou = Number(await ate(() => /(\d{13})/.exec(dito)?.[1], 10000, 'a janela de teste voltar'));
  await ate(() => avisos.slice(antes).some((a) => a.fg?.pid === janela.pid), 5000, 'o aviso da volta');
  const aviso = avisos.slice(antes).find((a) => a.fg?.pid === janela.pid);
  console.log(`troca avisada ${aviso.em - voltou} ms depois da janela dizer que voltou; confirmação ${confirmou} ms depois`);

  const ocupado = spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' });
  const amostras = [];
  const sonda = createProbe({ eventos, emit: (a) => amostras.push(a), spawnFn: () => { throw new Error('a sonda foi para o PowerShell'); } });
  try {
    sonda.start();
    await ate(() => amostras.length >= 3, 30000, 'três leituras completas');
    const ultima = amostras.at(-1);
    console.log('leitura completa:', JSON.stringify(ultima));
    const linha = ultima.cpu.find((p) => p.pid === ocupado.pid);
    const umNucleo = 100 / os.cpus().length;
    assert.ok(linha, 'o programa que ocupa um núcleo não apareceu');
    assert.ok(linha.cpu > umNucleo * 0.6 && linha.cpu < umNucleo * 1.2, `esperava perto de ${umNucleo}%, veio ${linha.cpu}%`);
    assert.ok(Number.isFinite(ultima.sys.dpc) && Number.isFinite(ultima.sys.intr), 'os contadores de interrupção não responderam');
    assert.ok(ultima.gpu === null || Array.isArray(ultima.gpu));
    assert.equal(ultima.self.wmi, 0);
    assert.ok(ultima.self.cpu < 2, `o coletor gastou ${ultima.self.cpu}% do processador`);
    assert.doesNotMatch(JSON.stringify(ultima), /\\/, 'nenhum caminho sai da sonda');
  } finally { ocupado.kill(); sonda.stop(); }

  const avulsa = await eventos.primeiroPlano();
  assert.equal(avulsa.fg?.pid, janela.pid, 'a consulta avulsa vê a mesma janela');
  janela.stdin.end();
  assert.deepEqual(quedas, []);
  observador.fechar();

  // Se o app cair, o coletor não pode ficar para trás.
  const orfao = spawn(exe, ['--session'], { stdio: ['pipe', 'ignore', 'ignore'] });
  let saiu = null;
  orfao.on('exit', (code) => { saiu = { code }; });
  await espera(1500);
  assert.equal(saiu, null, 'o coletor saiu sozinho');
  orfao.stdin.end();
  await ate(() => saiu, 5000, 'o coletor terminar quando o app some');
  assert.equal(saiu.code, 0);
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
