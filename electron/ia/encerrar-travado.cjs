/*
 * O modelo do Ollama que travou ao sair da placa (v0.11.20, fatia 20.4, item 61): encerra só o processo que segura o
 * modelo, nunca o Ollama. Ele é um filho do "ollama serve" (o próprio ollama com "runner", ou o llama-server).
 * Com mais de um modelo aberto não dá para saber qual travou, então o Nexo não encerra nenhum.
 */
'use strict';

const NOMES = /^(?:ollama|llama-server|ollama_llama_server)(?:\.exe)?$/i;
const SCRIPT = `Get-CimInstance Win32_Process -Filter "Name='ollama.exe' OR Name='llama-server.exe' OR Name='ollama_llama_server.exe'" -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; pai = $_.ParentProcessId; nome = $_.Name; linha = $_.CommandLine } } | ConvertTo-Json -Compress`;

/** processos: [{ pid, pai, nome, linha }] -> o número do único filho que segura um modelo, ou null. */
function escolher(processos) {
  const deModelo = (p) => !/^ollama(?:\.exe)?$/i.test(p.nome) || /\srunner(?:\s|$)/.test(String(p.linha || ''));
  const meus = processos.filter((p) => NOMES.test(p.nome));
  const servindo = new Set(meus.filter((p) => !deModelo(p)).map((p) => p.pid));
  const filhos = meus.filter((p) => deModelo(p) && servindo.has(p.pai));
  return filhos.length === 1 ? filhos[0].pid : null;
}

async function noLinux(fs) {
  const pastas = (await fs.readdir('/proc')).filter((n) => /^\d+$/.test(n));
  const lidos = await Promise.all(pastas.map(async (pid) => {
    const estado = await fs.readFile(`/proc/${pid}/status`, 'utf8').catch(() => '');
    const nome = /^Name:\t(\S.*)$/m.exec(estado)?.[1] || '';
    if (!NOMES.test(nome)) return null;
    const linha = await fs.readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '');
    return { pid: Number(pid), pai: Number(/^PPid:\t(\d+)$/m.exec(estado)?.[1]), nome, linha: linha.replaceAll('\0', ' ') };
  }));
  return lidos.filter(Boolean);
}
async function noWindows(powershell) {
  const { code, stdout } = await powershell(SCRIPT, 8000);
  if (code !== 0 || !String(stdout).trim()) return [];
  return [JSON.parse(stdout)].flat();
}

/** -> true se encerrou. Sem permissão (no Linux o Ollama costuma ser de outro usuário), fica como está. */
async function encerrarTravado({ platform = process.platform, fs, powershell, matar = process.kill }) {
  const pid = escolher(platform === 'win32' ? await noWindows(powershell) : await noLinux(fs));
  if (!pid) return false;
  try { matar(pid, 'SIGKILL'); return true; } catch { return false; }
}

module.exports = { encerrarTravado, escolher };
