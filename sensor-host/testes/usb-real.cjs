/*
 * O mapa das portas USB num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/usb-real.cjs
 * Máquina virtual costuma ter poucos aparelhos (ou nenhum): aqui se confere que a resposta vem inteira, rápida e sem número de série.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { doColetor } = require('../../electron/usb-dissector.cjs');

async function principal() {
  const inicio = Date.now();
  const { stdout } = await promisify(execFile)(path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe'), ['--usb-map'], { windowsHide: true, timeout: 20000 });
  console.log(`em ${Date.now() - inicio} ms:`, stdout.trim());
  const mapa = doColetor(stdout);
  assert.ok(mapa, 'a resposta não tem a forma esperada');
  for (const a of mapa.aparelhos) assert.ok(a.controlador < mapa.controladores && (a.pai === null || a.pai < a.id));
  assert.doesNotMatch(stdout, /USB\\\\|VID_|\\\\\?/, 'nenhum identificador do aparelho sai do coletor');
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
