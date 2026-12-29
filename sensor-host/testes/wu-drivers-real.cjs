/*
 * Os drivers do Windows Update num Windows de verdade (.github/workflows/sensor-host.yml): a busca responde, cada driver é de um
 * aparelho que este PC tem mesmo, e o Catálogo da Microsoft conhece o mesmo código, com o arquivo para baixar. Uma máquina do
 * GitHub quase nunca tem driver à espera: aí o código de uma atualização comum prova que os dois falam da mesma coisa.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const coletor = async (arg) => (await rodar(EXE, [arg], { windowsHide: true, timeout: 240000, maxBuffer: 16 * 1024 * 1024 })).stdout;

/** As outras atualizações que este PC espera ou já tem, só para comparar os códigos. */
const OUTRAS = `$s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
$r = $s.Search("(IsInstalled=0 and Type='Software') or (IsInstalled=1 and Type='Software') or (IsInstalled=1 and Type='Driver')")
ConvertTo-Json -Compress @($r.Updates | Select-Object -First 30 | ForEach-Object { @{ id = [string]$_.Identity.UpdateID; titulo = [string]$_.Title; tipo = [int]$_.Type } })`;
async function outras() {
  try { return [JSON.parse((await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', OUTRAS], { windowsHide: true, timeout: 240000 })).stdout)].flat(); } catch (erro) { console.log('sem outras atualizações:', String(erro.message).slice(0, 200)); return []; }
}

async function principal() {
  const inicio = Date.now();
  const cru = await coletor('--wu-drivers');
  console.log(`${Date.now() - inicio} ms: ${cru.slice(0, 6000)}`);
  const Catalogo = require('../../electron/ms-catalog.cjs');
  const lido = JSON.parse(cru);
  assert.equal(lido.resultado, 2, 'o Windows Update respondeu');
  for (const d of lido.drivers.length ? lido.drivers.slice(0, 4) : (await outras()).slice(0, 8)) {
    const r = await fetch('https://www.catalog.update.microsoft.com/DownloadDialog.aspx', { method: 'POST', body: Catalogo.dialogBody(d.id), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const texto = await r.text();
    console.log(d.id, d.titulo, r.status, Catalogo.parseDownload(texto), texto.match(/files\[0\]\.\w+ = [^;]*/g));
  }
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
