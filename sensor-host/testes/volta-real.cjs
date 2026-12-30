/*
 * Voltar ao driver anterior num Windows de verdade (.github/workflows/sensor-host.yml): guarda os pacotes de uma peça do próprio
 * PC do GitHub, do mesmo jeito que a instalação guarda, e reinstala o driver dela à força, com os mesmos scripts do app. O
 * Windows recusa a restauração comum desse mesmo pacote (código 259), e é por isso que a volta precisa da instalação forçada.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { pacotesDas } = require('../../electron/drivers/anterior.cjs');
const { guardarAnterior, stampName } = require('../../electron/driver-backup.cjs');
const { TASKS } = require('../../electron/elevate/servicos-e-ajustes.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const rodar = promisify(execFile);
const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const MAIOR = { windowsHide: true, timeout: 300000, maxBuffer: 64 * 1024 * 1024 };
// O PowerShell 7 do workflow deixa o caminho de módulos dele no ambiente, e o PowerShell 5.1 do app não acharia os próprios.
const { PSModulePath: _doPwsh, ...ambiente } = process.env;
const ler = async () => JSON.parse((await rodar(EXE, ['--drivers'], MAIOR)).stdout);

async function comoAdministrador(corpo) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-volta-'));
  const resposta = path.join(pasta, 'resposta.json');
  const arquivo = path.join(pasta, 'tarefa.ps1');
  await fs.writeFile(arquivo, `\uFEFF$ErrorActionPreference = 'Stop'\n$NexoOut = '${resposta}'\n${corpo}`);
  const saida = await rodar(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', arquivo], { ...MAIOR, env: ambiente });
  if (saida.stderr) console.log(saida.stderr.slice(0, 2000));
  return JSON.parse((await fs.readFile(resposta, 'utf8').catch(() => 'null')).replace(/^\uFEFF/, ''));
}

/** Compila o pedaço de C# da volta várias vezes, cada uma num processo e numa pasta nova só de administrador. */
async function compilar() {
  const corpo = TASKS['driver-rollback']({ dir: 'C:\\x\\2026-01-01 00h00', root: 'C:\\x' });
  const acl = corpo.slice(corpo.indexOf('  $acl ='), corpo.indexOf('  $src ='));
  const tipo = corpo.slice(corpo.indexOf('  $env:TEMP ='), corpo.indexOf('  $infs ='));
  for (let i = 0; i < 25; i += 1) {
    const r = await comoAdministrador(`$r = @{ ok = $false }\n$work = Join-Path (Join-Path $env:SystemRoot 'Temp') ('Nexo-restore-' + [guid]::NewGuid().ToString('N'))\ntry {\n${acl}\n${tipo}\n$r.ok = $true } catch { $r.erro = $_.Exception.ToString(); $r.sobrou = @(Get-ChildItem -LiteralPath $work -Recurse -Force | % FullName); $r.existe = [bool]('Nexo.Volta' -as [type]) } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }\n$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`);
    console.log(i, JSON.stringify(r));
  }
}

async function principal() {
  await compilar();
  const lista = await ler();
  const deFora = lista.filter((a) => /^oem\d+\.inf$/i.test(String(a.inf)));
  console.log(deFora.map((a) => `${a.classe} | ${a.nome} | ${a.inf} | ${a.versao}`).join('\n') || 'nenhum driver de fora neste PC');
  // Rede e disco ficam de fora: trocar o driver deles derrubaria a própria máquina do teste.
  const peca = deFora.find((a) => !/^(net|scsiadapter|hdc|diskdrive|volume)$/i.test(a.classe));
  if (!peca) { console.log('Sem peça para testar aqui.'); return; }
  const infs = pacotesDas(lista, [peca.nome]);
  const root = path.join(await fs.realpath(os.tmpdir()), 'Nexo', 'Drivers anteriores');
  const dest = path.join(root, stampName(new Date()));
  await fs.mkdir(root, { recursive: true });
  await comoAdministrador(`${guardarAnterior({ dest, root, infs })}\n'{}' | Set-Content -LiteralPath $NexoOut -Encoding UTF8`);
  const guardados = (await fs.readdir(dest, { recursive: true })).filter((nome) => /\.inf$/i.test(nome));
  console.log(`${peca.nome}: ${infs.join(', ')} → ${guardados.join(', ')}`);
  assert.ok(guardados.length >= 1);
  const comum = await comoAdministrador(TASKS['driver-restore']({ dir: dest, root }));
  console.log('restauração comum:', JSON.stringify(comum));
  const inicio = Date.now();
  const volta = await comoAdministrador(TASKS['driver-rollback']({ dir: dest, root }));
  console.log(`volta (${Date.now() - inicio} ms):`, JSON.stringify(volta));
  assert.equal(volta.ok, true, volta.note);
  const depois = (await ler()).find((a) => a.nome === peca.nome);
  assert.deepEqual([depois.versao, depois.problema], [peca.versao, 0], 'a peça segue funcionando com o driver guardado');
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
