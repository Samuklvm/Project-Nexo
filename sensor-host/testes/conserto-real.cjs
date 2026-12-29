/*
 * O conserto dos arquivos do Windows num Windows de verdade (.github/workflows/sensor-host.yml, só a pedido):
 *   node sensor-host/testes/conserto-real.cjs
 * O mesmo texto que o Nexo roda com permissão roda aqui (a conta do CI já é administradora), passo a passo.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createElevator } = require('../../electron/elevate.cjs');
const { createIntegridade, PASSOS } = require('../../electron/heal/os-integrity.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = (script) => new Promise((resolve) => {
  const child = spawn(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'inherit' });
  child.once('close', (code) => resolve({ code }));
});

async function principal() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-conserto-'));
  const pedir = createElevator({ runPowerShell: rodar, fs, path, dir });
  const visto = [];
  const integridade = createIntegridade({
    elevate: async (task, args, { aoPasso }) => {
      const resposta = await pedir(task, args, { aoPasso: (passo) => { if (visto.at(-1) !== passo) { visto.push(passo); console.log(new Date().toISOString(), passo); } aoPasso(passo); } });
      console.log(JSON.stringify(resposta));
      return resposta;
    }
  });
  for (const modo of ['reparar', 'espaco']) {
    const feito = await integridade.consertar(modo);
    console.log(modo, JSON.stringify(feito));
    // Com um reinício pendente no CI, o conserto não começa: é o certo.
    if (feito.resultado === 'reiniciar-antes') continue;
    assert.ok((modo === 'reparar' ? ['sadio', 'reparou', 'sobrou'] : ['limpou']).includes(feito.resultado), feito.resultado);
  }
  assert.ok(visto.every((passo) => PASSOS.includes(passo)), visto.join());
  assert.deepEqual(await fs.readdir(dir), [], 'nada fica para trás');
  await fs.rm(dir, { recursive: true, force: true });
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
