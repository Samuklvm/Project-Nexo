/*
 * Os Dev Drives num Windows de verdade (.github/workflows/sensor-host.yml): cria um num disco virtual e confere que o coletor e o
 * fsutil dizem a mesma coisa, antes e depois de o Windows deixar de confiar nele.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { createDevDrive } = require('../../electron/criacao/dev-drive.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const powershell = async (script) => (await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 120000 })).stdout;
const coletor = async () => (await rodar(EXE, ['--dev-drives'], { windowsHide: true, timeout: 15000 })).stdout;
const fsutil = (...args) => rodar(systemTool('fsutil.exe'), ['devdrv', ...args], { windowsHide: true }).then((r) => r.stdout, (erro) => `${erro.stdout}${erro.message}`);

async function principal() {
  const devDrive = createDevDrive({ coletor, powershell, ram: os.totalmem(), build: Number(os.release().split('.')[2]) });
  console.log(await coletor());
  const antes = await devDrive.ver();
  assert.deepEqual(antes.drives, [], 'a máquina do CI não nasce com Dev Drive');

  const pasta = fs.realpathSync.native(os.tmpdir()); // o diskpart só reconhece o disco virtual pelo nome comprido
  const vhd = path.join(pasta, 'nexo-dev.vhdx');
  const roteiro = path.join(pasta, 'nexo-dev.txt');
  const diskpart = async (...linhas) => { fs.writeFileSync(roteiro, linhas.join('\r\n')); return (await rodar(systemTool('diskpart'), ['/s', roteiro], { windowsHide: true, timeout: 120000 })).stdout; };
  await diskpart(`create vdisk file="${vhd}" maximum=61440 type=expandable`, 'attach vdisk', 'convert gpt', 'create partition primary', 'assign letter=V');
  try {
    console.log(await powershell("Format-Volume -DriveLetter V -DevDrive -Confirm:$false -Force | Format-List DriveLetter, FileSystemType, Size"));
    for (const confiavel of [true, false]) {
      if (!confiavel) { await fsutil('untrust', 'V:'); await diskpart(`select vdisk file="${vhd}"`, 'detach vdisk'); await diskpart(`select vdisk file="${vhd}"`, 'attach vdisk'); }
      const dito = await fsutil('query', 'V:');
      const lido = await devDrive.ver();
      console.log(dito, lido);
      const [v] = lido.drives;
      assert.equal(v?.letra, 'V');
      assert.ok(v.tamanho > 50e9);
      assert.equal(v.confiavel, confiavel);
      assert.equal(/is a trusted developer volume/i.test(dito), confiavel, 'o fsutil diz o mesmo');
    }
  } finally {
    await diskpart(`select vdisk file="${vhd}"`, 'detach vdisk').catch((erro) => console.log(erro.message, erro.stdout));
    fs.rmSync(vhd, { force: true, maxRetries: 5 });
  }
  console.log('Dev Drive: tudo certo');
}

principal().catch((error) => { console.error(error, error.stdout); process.exitCode = 1; });
