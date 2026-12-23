/*
 * A leitura de memória num Windows de verdade (.github/workflows/sensor-host.yml): os números batem com os do próprio
 * Windows, e um programa que abre muitos objetos de desenho aparece com eles.
 */
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile, spawn } = require('node:child_process');
const { doColetor } = require('../../electron/memoria/leitura.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const GB = 1024 ** 3;
const coletor = async (...extra) => {
  const inicio = Date.now();
  const { stdout } = await rodar(path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe'), ['--memory-map', ...extra], { windowsHide: true, timeout: 20000 });
  const r = doColetor(stdout);
  assert.ok(r, stdout);
  return { ...r, ms: Date.now() - inicio, stdout };
};
const powershell = async (codigo) => (await rodar(systemTool('powershell.exe'), ['-NoProfile', '-Command', codigo], { windowsHide: true })).stdout.trim();

/** Guarda 300 MB, 2.500 pincéis de desenho e 3.000 eventos abertos até alguém encerrar. */
const GASTADOR = `Add-Type -Namespace N -Name G -MemberDefinition '[DllImport("gdi32.dll")] public static extern IntPtr CreateSolidBrush(uint c);'
$m = New-Object byte[] 314572800; for ($i = 0; $i -lt $m.Length; $i += 4096) { $m[$i] = 1 }
for ($i = 0; $i -lt 2500; $i++) { [void][N.G]::CreateSolidBrush($i) }
$e = for ($i = 0; $i -lt 3000; $i++) { New-Object System.Threading.EventWaitHandle($false, 'ManualReset') }
[Console]::WriteLine('pronto'); Start-Sleep 120; $m.Length; $e.Count`;

async function principal() {
  const gastador = spawn(systemTool('powershell.exe'), ['-NoProfile', '-Command', GASTADOR], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((resolve, reject) => { gastador.stdout.once('data', resolve); gastador.once('exit', () => reject(new Error('o gastador saiu antes'))); });
    const r = await coletor();
    console.log(`em ${r.ms} ms:`, r.memoria, `${r.programas.length} programas,`, `${r.stdout.length} letras`);
    const { total, livre, espera, prometida, limite } = r.memoria;
    assert.ok(Math.abs(total - os.totalmem()) < 1024 * 1024);
    for (const [nome, valor] of Object.entries(r.memoria)) assert.ok(valor !== null, `${nome} veio vazio`);
    assert.ok(Math.abs(livre + espera - os.freemem()) < 0.5 * GB, `livre + espera (${livre + espera}) é o que o Windows chama de disponível (${os.freemem()})`);
    assert.ok(prometida > 0 && prometida < limite);

    const dele = r.programas.find((p) => p.pid === gastador.pid);
    const [itens, propria] = (await powershell(`$p = Get-Process -Id ${gastador.pid}; "$($p.HandleCount) $($p.PrivateMemorySize64)"`)).split(' ').map(Number);
    console.log('gastador:', dele, 'pelo Windows:', { itens, propria });
    assert.ok(Math.abs(dele.itens - itens) < 100 && dele.itens > 3000);
    assert.ok(Math.abs(dele.propria - propria) < 50 * 1024 * 1024 && dele.propria > 300 * 1024 * 1024);
    assert.ok(dele.desenho >= 2500 && dele.desenho < 3500, `desenho: ${dele.desenho}`);
    assert.ok(Number.isInteger(dele.janelas));

    const quieto = await coletor('sem-janelas');
    assert.ok(quieto.programas.every((p) => p.desenho === null && p.janelas === null), 'com um jogo na frente, nenhum programa é aberto');
    assert.ok(quieto.programas.some((p) => p.pid === gastador.pid));
    assert.ok(r.ms < 5000);
    console.log('ok');
  } finally { gastador.kill(); }
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
