/*
 * O que os testes de driver num Windows de verdade dividem: rodar um script como o app roda na janela de administrador (a máquina
 * do GitHub já é administradora), ler os aparelhos pelo coletor e escolher a peça que dá para testar.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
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

/** Um driver de fora do Windows. Rede (e o barramento dela) e disco ficam de fora: trocar o driver deles derrubaria a própria máquina do teste. */
const escolherPeca = (deFora) => deFora.find((a) => !/^(net|multifunction|scsiadapter|hdc|diskdrive|volume)$/i.test(a.classe));

module.exports = { MAIOR, ambiente, comoAdministrador, escolherPeca, ler, rodar };
