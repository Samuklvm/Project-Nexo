/*
 * A bateria num Windows de verdade (.github/workflows/sensor-host.yml): o coletor enxerga as mesmas baterias que o Windows.
 * A máquina do CI não tem nenhuma; aí a prova é que ele responde uma lista vazia, sem erro.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { createBateria } = require('../../electron/imunidade/bateria.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');

async function principal() {
  const coletor = async () => (await rodar(EXE, ['--battery'], { windowsHide: true, timeout: 15000 })).stdout;
  console.log(await coletor());
  const lidas = await createBateria({ platform: 'win32', coletor }).ler();
  const { stdout } = await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', '@(Get-CimInstance Win32_Battery).Count'], { windowsHide: true, timeout: 60000 });
  assert.equal(lidas?.length, Number(stdout), 'o coletor e o Windows veem o mesmo número de baterias');
  console.log(`baterias neste PC: ${lidas.length}`);
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
