/*
 * As telas num Windows de verdade (.github/workflows/sensor-host.yml): a mesma resolução e taxa que o Windows diz, e o caminho
 * inteiro da troca pela taxa que já está em uso, com o "ficar" e com o Nexo fechando no meio.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile, spawn } = require('node:child_process');
const { createTelasWindows } = require('../../electron/heal/display-guard.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const DO_WINDOWS = `@(Get-CimInstance Win32_VideoController | Where-Object CurrentHorizontalResolution | ForEach-Object { @{ largura = $_.CurrentHorizontalResolution; altura = $_.CurrentVerticalResolution; hz = $_.CurrentRefreshRate } }) | ConvertTo-Json -Compress`;

async function principal() {
  const filhos = [];
  const telas = createTelasWindows({
    coletor: async (args) => (await rodar(EXE, args, { windowsHide: true, timeout: 15000 })).stdout,
    abrir: (args) => { const filho = spawn(EXE, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] }); filhos.push(filho); return filho; }
  });
  const lido = await telas.ler();
  console.log('coletor', JSON.stringify(lido));
  const { stdout } = await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', DO_WINDOWS], { windowsHide: true, timeout: 60000 });
  console.log('windows', stdout.trim());
  assert.ok(Array.isArray(lido.telas));
  assert.equal(await telas.trocar('tela-que-nao-existe', 60), false);
  const [tela] = lido.telas;
  if (!tela) { console.log('sem tela ligada neste PC: a troca não foi testada'); return; }
  const certas = [].concat(JSON.parse(stdout || '[]'));
  assert.ok(certas.some((c) => c.largura === tela.largura && c.altura === tela.altura), 'a mesma resolução do Windows');
  await new Promise((resolve) => { setTimeout(resolve, 1500); });
  const mudou = await telas.trocar(tela.id, tela.hz);
  console.log('troca pela mesma taxa', mudou);
  if (!mudou) return; // a placa de vídeo da máquina virtual pode não dar nome às taxas dela
  assert.equal(await telas.responder(true), true);
  await new Promise((resolve) => { setTimeout(resolve, 1500); });
  assert.equal(await telas.trocar(tela.id, tela.hz), true);
  const saiu = new Promise((resolve) => { filhos.at(-1).once('exit', resolve); });
  const comecou = Date.now();
  filhos.at(-1).stdin.destroy(); // é o que acontece quando o Nexo fecha no meio
  assert.equal(await saiu, 0);
  assert.ok(Date.now() - comecou < 10000, 'não espera os 15 s à toa');
  assert.deepEqual((await telas.ler()).telas[0], tela);
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
