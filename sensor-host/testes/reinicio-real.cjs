/*
 * "Dá para reiniciar agora?" num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/reinicio-real.cjs
 * Abre uma janela com a marca de "não salvo" e outra sem, e confere o que o coletor conta e o que o app decide.
 * Nada é reiniciado aqui.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { avaliar, lerColetor } = require('../../electron/system/safe-reboot-guard.cjs');
const { createPendingReboot } = require('../../electron/system/pending-reboot.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exec = promisify(execFile);
const exe = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const janela = (titulo) => String.raw`
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{ Text = [string][char]${titulo.codePointAt(0)} + '${titulo.slice(1)}' }
$f.Show(); [Windows.Forms.Application]::DoEvents()
[Console]::WriteLine('aberta')
$linha = [Console]::In.ReadLineAsync()
while (-not $linha.IsCompleted) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30 }`;

function abrir(titulo) {
  const filho = spawn(systemTool('powershell.exe'), ['-NoProfile', '-Sta', '-Command', janela(titulo)], { stdio: ['pipe', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    filho.once('exit', (codigo) => reject(new Error(`a janela de teste fechou (código ${codigo})`)));
    filho.stdout.on('data', (d) => { if (/aberta/.test(String(d))) resolve(filho); });
  });
}
const ler = async () => {
  const inicio = Date.now();
  const { stdout } = await exec(exe, ['--reboot-check'], { windowsHide: true, timeout: 20000 });
  return { ms: Date.now() - inicio, bruto: stdout, leitura: lerColetor(stdout) };
};
const base = { ociosoS: 0, testes: [], ignorar: [] };

async function principal() {
  const limpa = await abrir('Nexo teste');
  const antes = await ler();
  console.log(`leitura em ${antes.ms} ms:`, antes.bruto.trim().slice(0, 600));
  const daLimpa = antes.leitura.janelas.find((j) => j.pid === limpa.pid);
  assert.ok(daLimpa, 'a janela aberta aparece');
  assert.equal(daLimpa.nome.toLowerCase(), 'powershell');
  assert.equal(daLimpa.marca, false);
  assert.equal(typeof antes.leitura.estado, 'number', 'o estado de energia sai sem administrador');
  assert.ok(!antes.bruto.includes('Nexo teste'), 'o título não sai do coletor');

  for (const titulo of ['*lista.txt - Teste', '● main.js - Teste']) {
    const suja = await abrir(titulo);
    const { leitura } = await ler();
    assert.equal(leitura.janelas.find((j) => j.pid === suja.pid)?.marca, true, titulo);
    const portao = avaliar({ ...base, ...leitura }, { clique: true });
    assert.equal(portao.livre, false, 'com algo sem salvar, não é hora');
    assert.equal(portao.portoes.find((p) => p.id === 'arquivos').estado, 'bloqueado');
    suja.removeAllListeners('exit');
    suja.stdin.end('\n');
  }
  limpa.removeAllListeners('exit');
  limpa.stdin.end('\n');

  const pendente = await createPendingReboot({
    platform: 'win32',
    runPowerShell: (script) => exec(systemTool('powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true })
  }).ler();
  assert.equal(pendente.lido, true);
  console.log('reinício pendente:', JSON.stringify(pendente));
}
principal().then(() => { console.log('ok'); process.exit(0); }, (erro) => { console.error(erro); process.exit(1); });
