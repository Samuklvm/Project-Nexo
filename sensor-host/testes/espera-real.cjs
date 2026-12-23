/*
 * Um programa que trava esperando outro, de verdade (.github/workflows/sensor-host.yml): o coletor percebe sozinho que a
 * janela da frente parou de responder e diz quem a segura (WctProbe.cs).
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exe = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function ate(condicao, ms, oQue) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) { const valor = condicao(); if (valor) return valor; await espera(50); }
  throw new Error(`não aconteceu em ${ms} ms: ${oQue}`);
}
/** Um PowerShell com o texto que ele já disse. */
function abrir(script) {
  const filho = spawn(systemTool('powershell.exe'), ['-NoProfile', '-Sta', '-Command', script], { stdio: ['pipe', 'pipe', 'inherit'] });
  const p = { filho, dito: '' };
  filho.stdout.on('data', (d) => { p.dito += d; });
  return p;
}
const DONO = String.raw`$m = New-Object Threading.Mutex($true, 'Local\NexoTesteDeEspera'); [Console]::WriteLine('tenho'); Start-Sleep 120`;
// A espera é a do Windows, direto: a do .NET continuaria atendendo a janela, e ela não pareceria parada. A primeira, de
// 0 ms, só deixa a chamada pronta: preparar a chamada demora, e a pergunta chegava antes de o programa parar mesmo.
const PRESO = String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace N -Name K -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr OpenMutexW(uint a, bool h, string n); [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);'
$f = New-Object Windows.Forms.Form -Property @{ FormBorderStyle = 'None'; WindowState = 'Maximized'; TopMost = $true; Text = 'Nexo teste' }
$f.Show(); $f.Activate()
for ($i = 0; $i -lt 100; $i++) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 20 }
$m = [N.K]::OpenMutexW(0x100000, $false, 'Local\NexoTesteDeEspera')
[void][N.K]::WaitForSingleObject($m, 0)
[Console]::WriteLine('parei ' + $m)
[void][N.K]::WaitForSingleObject($m, 60000)`;

async function principal() {
  const eventos = createWinEvents({ exe });
  const respostas = []; const janelas = [];
  const janela = eventos.abrir({ aoLer: (l) => janelas.push(l.fg) });
  const ouvinte = eventos.abrir({ espera: true, aoLer: (l) => { respostas.push(l); console.log('resposta:', JSON.stringify(l)); } });
  const dono = abrir(DONO);
  let preso;
  try {
    await ate(() => /tenho/.test(dono.dito), 30000, 'o dono pegar a trava');
    // Um programa que responde não espera por ninguém.
    ouvinte.perguntar(process.pid);
    const livre = await ate(() => respostas.find((r) => r.pid === process.pid), 5000, 'a resposta sobre um programa que responde');
    assert.deepEqual([livre.quem, livre.ciclo, livre.motivo], [null, false, null]);
    preso = abrir(PRESO);
    await ate(() => /parei/.test(preso.dito), 60000, 'a janela parar');
    await espera(500); // ele diz que vai parar um instante antes: parado, não diz mais nada
    const doPreso = () => respostas.filter((r) => r.pid === preso.filho.pid);
    ouvinte.perguntar(preso.filho.pid);
    await ate(() => doPreso().length === 1, 5000, 'a resposta sobre o programa parado');
    assert.equal(doPreso()[0].quem?.toLowerCase(), 'powershell', JSON.stringify(doPreso()));
    const sozinho = Date.now();
    await ate(() => doPreso().length === 2, 20000, `o aviso sozinho (janelas vistas: ${JSON.stringify(janelas.map((j) => j?.name))})`);
    console.log(`percebeu sozinho em ${Date.now() - sozinho} ms`);
    assert.equal(doPreso()[1].quem?.toLowerCase(), 'powershell');
    await espera(7000);
    assert.equal(doPreso().length, 2, 'uma vez por parada');
  } finally { dono.filho.kill(); preso?.filho.kill(); }
  ouvinte.fechar();
  janela.fechar();
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
