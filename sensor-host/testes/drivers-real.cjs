/*
 * Os aparelhos e os drivers deles num Windows de verdade (.github/workflows/sensor-host.yml): a leitura do coletor tem de dizer
 * o mesmo que a do PowerShell que ela substitui, em muito menos tempo e sem deixar sair o código de nenhum aparelho. Duas
 * diferenças são de propósito: o nome de verdade do disco, da porta e da tela, e o fabricante que o INF escreve.
 * E a conta de electron/drivers/pnp-rank.cjs tem de dar a mesma posição que o Windows gravou para cada driver em uso.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const Drivers = require('../../electron/drivers.cjs');
const { createPnp } = require('../../electron/drivers/pnp.cjs');
const Rank = require('../../electron/drivers/pnp-rank.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const MAIOR = { windowsHide: true, timeout: 240000, maxBuffer: 64 * 1024 * 1024 };

let numero = 0;
async function powershell(script) {
  numero += 1; // a página pede dois scripts ao mesmo tempo
  const arquivo = path.join(os.tmpdir(), `nexo-drivers-${process.pid}-${numero}.ps1`);
  fs.writeFileSync(arquivo, `\uFEFF${script}`);
  try { return { stdout: (await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', arquivo], MAIOR)).stdout }; } finally { fs.rmSync(arquivo, { force: true }); }
}
const coletor = async () => (await rodar(EXE, ['--drivers'], MAIOR)).stdout;
const semInternet = async () => { throw new Error('offline'); };
const ler = async (pnp) => {
  const inicio = Date.now();
  const lido = await Drivers.createDrivers({ platform: 'win32', pnp, runPowerShellCode: powershell, fetchJson: semInternet }).scan({ online: false });
  return { ...lido, levou: Date.now() - inicio };
};
const COM_APELIDO = new Set(['DISKDRIVE', 'PORTS', 'MONITOR']);
const CAMPOS = ['nome', 'cls', 'provider', 'version', 'date', 'ids', 'signed', 'inf', 'hwids'];
const comNome = (l) => l.map((d) => ({ ...d, nome: COM_APELIDO.has(d.cls) ? '' : d.name }));
const chaves = (lista, campos) => lista.map((d) => campos.map((c) => String(d[c] ?? '')).join(' | ')).sort((a, b) => a.localeCompare(b));
const aMais = (a, b) => { const resto = [...b]; return a.filter((x) => { const i = resto.indexOf(x); if (i >= 0) resto.splice(i, 1); return i < 0; }); };

/** O código do pacote que o Windows usou em cada aparelho, a nota que ele deu e as duas listas da peça. */
const NOTAS = `$fim = foreach ($p in Get-PnpDevice -PresentOnly) {
  $v = @{}; Get-PnpDeviceProperty -InstanceId $p.InstanceId -KeyName DEVPKEY_Device_MatchingDeviceId, DEVPKEY_Device_DriverRank, DEVPKEY_Device_HardwareIds, DEVPKEY_Device_CompatibleIds -ErrorAction SilentlyContinue | ForEach-Object { $v[$_.KeyName] = $_.Data }
  if ($v['DEVPKEY_Device_MatchingDeviceId'] -and $v['DEVPKEY_Device_DriverRank'] -ne $null) { [pscustomobject]@{ usado = [string]$v['DEVPKEY_Device_MatchingDeviceId']; nota = [long]$v['DEVPKEY_Device_DriverRank']; hwids = @($v['DEVPKEY_Device_HardwareIds']); compat = @($v['DEVPKEY_Device_CompatibleIds']) } }
}
ConvertTo-Json -InputObject @($fim) -Compress -Depth 4`;
async function notas() {
  const lista = JSON.parse((await powershell(NOTAS)).stdout);
  const erradas = lista.map((a) => ({ usado: a.usado, windows: a.nota % 0x10000, nexo: Rank.posicao([a.usado], a) }))
    // 0x1000 a mais: o código está na lista de parecidos do pacote, e o Catálogo não separa as duas listas.
    .filter((a) => a.nexo === null || (a.windows !== a.nexo && a.windows !== a.nexo + 0x1000));
  const parecidos = lista.filter((a) => a.nota % 0x10000 >= 0x2000).length;
  console.log(`nota do Windows: ${lista.length} drivers, ${parecidos} por código parecido, ${erradas.length} diferentes ${JSON.stringify(erradas.slice(0, 10))}`);
  assert.ok(lista.length > 20 && parecidos > 0);
  assert.deepEqual(erradas, []);
}

async function principal() {
  const comeco = Date.now();
  const cru = await coletor();
  console.log(`só o coletor: ${JSON.parse(cru).length} aparelhos em ${Date.now() - comeco} ms`);
  const nova = await ler(createPnp({ coletor }));
  const antiga = await ler(null);
  const quantos = (l) => `${l.devices.length} principais, ${l.others.length} de fabricante, ${l.generic} do Windows, ${l.runtimes?.missing.length} sem driver`;
  console.log(`coletor: ${quantos(nova)}, ${nova.levou} ms\nPowerShell: ${quantos(antiga)}, ${antiga.levou} ms`);
  let diferentes = 0;
  for (const [grupo, campos] of [['devices', null], ['others', null], ['genericDevices', null], ['missing', ['name', 'code', 'cls', 'ids', 'hwids']]]) {
    const de = (l) => chaves(grupo === 'missing' ? l.runtimes.missing : comNome(l[grupo]), campos ?? CAMPOS);
    const [so, falta] = [aMais(de(nova), de(antiga)), aMais(de(antiga), de(nova))];
    diferentes += so.length + falta.length;
    if (so.length + falta.length) console.log(`${grupo}\n  só no coletor:\n    ${so.slice(0, 12).join('\n    ')}\n  só no PowerShell:\n    ${falta.slice(0, 12).join('\n    ')}`);
  }
  const { stdout: codigos } = await powershell('@(Get-CimInstance Win32_PnPEntity | ForEach-Object { [string]$_.PNPDeviceID }) -join "`n"');
  const vazou = codigos.split(/\r?\n/).filter((c) => c.split('\\').length > 2).filter((c) => cru.toUpperCase().includes(JSON.stringify(c.toUpperCase()).slice(1, -1)));
  assert.deepEqual(vazou, [], 'o código de um aparelho (onde fica o número de série) nunca sai do coletor');
  assert.ok(nova.devices.length + nova.genericDevices.length > 5);
  assert.equal(diferentes, 0, 'o coletor e o PowerShell dizem o mesmo');
  await notas();
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
