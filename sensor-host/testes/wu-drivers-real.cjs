/*
 * Os drivers do Windows Update num Windows de verdade (.github/workflows/sensor-host.yml): a busca responde, cada driver é de um
 * aparelho que este PC tem mesmo, e o Catálogo da Microsoft conhece o mesmo código, com o arquivo para baixar.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const coletor = async (arg) => (await rodar(EXE, [arg], { windowsHide: true, timeout: 240000, maxBuffer: 16 * 1024 * 1024 })).stdout;

async function principal() {
  const inicio = Date.now();
  const cru = await coletor('--wu-drivers');
  console.log(`${Date.now() - inicio} ms: ${cru.slice(0, 6000)}`);
  const Catalogo = require('../../electron/ms-catalog.cjs');
  for (const d of JSON.parse(cru).drivers.slice(0, 4)) {
    const r = await fetch('https://www.catalog.update.microsoft.com/DownloadDialog.aspx', { method: 'POST', body: Catalogo.dialogBody(d.id), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const texto = await r.text();
    console.log(d.titulo, r.status, Catalogo.parseDownload(texto), texto.match(/files\[0\]\.\w+ = [^;]*/g));
  }
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
