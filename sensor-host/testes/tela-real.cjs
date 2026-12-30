/*
 * O vigia da tela preta num Windows de verdade (.github/workflows/sensor-host.yml): os mesmos pedaços de script da instalação de
 * driver, com a placa de vídeo da própria máquina do GitHub. O defeito é de mentira (a leitura da placa responde "código 43"),
 * mas a volta ao driver guardado é de verdade. No fim, uma instalação inteira pela elevação do app, com um programa da Microsoft
 * no lugar do instalador.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pacotesDas } = require('../../electron/drivers/anterior.cjs');
const { guardarAnterior, stampName } = require('../../electron/driver-backup.cjs');
const { DEVOLVER_MSI, LIGAR_MSI } = require('../../electron/elevate/drivers-e-restauracao.cjs');
const { createElevator } = require('../../electron/elevate/servicos-e-ajustes.cjs');
const { antes, depois } = require('../../electron/elevate/vigia-da-tela.cjs');
const { systemTool } = require('../../electron/system-path.cjs');
const { MAIOR, ambiente, comoAdministrador, escolherPeca, ler, rodar } = require('./administrador.cjs');

/** Depois de `boas` leituras boas, a placa responde com defeito; com `volta`, reiniciar a placa resolve. */
const defeito = ({ volta }) => String.raw`
  $global:reiniciou = 0
  function pnputil.exe { if ($args[0] -eq '/restart-device') { $global:reiniciou++ } else { & (Join-Path $env:SystemRoot 'System32\pnputil.exe') @args } }
  function Get-PnpDevice { [pscustomobject]@{ InstanceId = 'x'; Problem = $(if (${volta ? '$global:reiniciou' : '$false'}) { 0 } else { 43 }) } }`;

const caso = (guardar, quebrar = '') => comoAdministrador(String.raw`
$r = @{ ok = $true; code = 0; note = ''; apagou = $false; voltou = $null }
$work = Join-Path (Join-Path $env:SystemRoot 'Temp') ('Nexo-driver-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {${guardar}${antes()}
  $r.telas = $telas; $r.placas = $placas.Count; $r.versoes = $versoes
${quebrar}${depois({ passo: 100 })}
  $r.reinicios = $global:reiniciou
} catch { $r.note = $_.Exception.ToString() } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`);

async function instalarDeVerdade(anterior) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-instala-')));
  await fs.copyFile(systemTool('whoami'), path.join(dir, 'instalador.exe'));
  const runPowerShell = async (script, timeout) => {
    try { await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', script], { ...MAIOR, timeout, env: ambiente }); return { code: 0 }; } catch (erro) { return { code: erro.code }; }
  };
  const elevate = createElevator({ runPowerShell, fs, path, dir: path.join(dir, 'elevation') });
  const inicio = Date.now();
  const resposta = await elevate('driver-install', { file: path.join(dir, 'instalador.exe'), dir, signers: ['Microsoft Corporation'], anterior });
  console.log(`instalação inteira (${Date.now() - inicio} ms):`, JSON.stringify(resposta));
  return resposta;
}

/** O Windows Installer desativado volta só durante a instalação, e fica de novo desativado. */
async function windowsInstaller() {
  const r = await comoAdministrador(String.raw`
$r = @{ note = '' }
function Jeito { [string](Get-Service -Name 'msiserver').StartType }
$r.eraAssim = Jeito
try {
  Set-Service -Name 'msiserver' -StartupType Disabled
  $r.antes = Jeito
${LIGAR_MSI}
  $r.durante = Jeito
 ${DEVOLVER_MSI}
  $r.depois = Jeito
} catch { $r.note = $_.Exception.Message } finally { Set-Service -Name 'msiserver' -StartupType $r.eraAssim -ErrorAction SilentlyContinue }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`);
  console.log('Windows Installer desativado:', JSON.stringify(r));
  assert.deepEqual([r.antes, r.durante, r.depois, r.note], ['Disabled', 'Manual', 'Disabled', '']);
}

async function principal() {
  await windowsInstaller();
  const lista = await ler();
  const peca = escolherPeca(lista.filter((a) => /^oem\d+\.inf$/i.test(String(a.inf))));
  const root = path.join(await fs.realpath(os.tmpdir()), 'Nexo', 'Drivers anteriores');
  const anterior = { dest: path.join(root, stampName(new Date())), root, infs: peca ? pacotesDas(lista, [peca.nome]) : [], vigiar: true };
  await fs.mkdir(root, { recursive: true });
  const guardar = guardarAnterior(anterior);

  const boa = await caso(guardar);
  console.log('placa boa:', JSON.stringify(boa));
  assert.deepEqual([boa.ok, boa.apagou, boa.note, boa.trocou], [true, false, '', false]);
  assert.ok(boa.placas >= 1 && boa.versoes, 'a placa da máquina aparece');

  const salva = await caso(guardar, defeito({ volta: true }));
  console.log('reiniciar a placa resolve:', JSON.stringify(salva));
  assert.deepEqual([salva.ok, salva.apagou, salva.note, salva.reinicios], [true, false, '', salva.placas]);

  if (!peca) { console.log('Sem peça para voltar aqui.'); return; }
  const ruim = await caso(guardar, defeito({ volta: false }));
  console.log(`placa ruim, volta o driver de ${peca.nome}:`, JSON.stringify(ruim));
  assert.deepEqual([ruim.ok, ruim.apagou, ruim.voltou, ruim.note], [false, true, true, '']);
  assert.ok((await fs.readdir(anterior.dest, { recursive: true })).some((nome) => /\.inf$/i.test(nome)), 'a cópia da pessoa também foi feita');

  const { declined, result } = await instalarDeVerdade({ ...anterior, dest: `${anterior.dest} (2)` });
  assert.deepEqual([declined, result?.ok, result?.code, result?.note, result?.trocou], [false, true, 0, '', false]);
  const agora = (await ler()).find((a) => a.nome === peca.nome);
  assert.deepEqual([agora.versao, agora.problema], [peca.versao, 0]);
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
