/*
 * Abrir o Nexo como administrador sem a tela do UAC (decisão do Samuel, 09/12/2026: "Instalar em Arquivos de
 * Programas"). O instalador, que já é admin, cria duas tarefas do Agendador para a conta (installer/admin-task.ps1):
 * "Abrir-<SID>" e "Bandeja-<SID>", com privilégio máximo e o caminho fixo do Nexo em Arquivos de Programas. O Nexo aberto
 * sem admin pede para a tarefa rodar (schtasks /Run, sem UAC) e entrega o lugar para a cópia elevada, como já fazia
 * com o UAC. Sem a tarefa (instalação antiga por usuário, outra conta do PC, erro), volta ao UAC de sempre.
 */

const path = require('path');

const TASK_FOLDER = '\\NexoDeviceCare\\';
const SID_PATTERN = /^S-1-5-21-\d+-\d+-\d+-\d+$/i;

/** O SID da conta na saída do "whoami /user /groups" (o primeiro S-1-5-21-... é o da própria conta). */
function userSid(whoamiText) {
  const match = String(whoamiText || '').match(/S-1-5-21-\d+-\d+-\d+-\d+/i);
  return match ? match[0].toUpperCase() : null;
}

/** Nome completo da tarefa. 'abrir' (com a janela) ou 'bandeja' (escondido). null sem um SID de conta válido. */
function taskName(sid, kind) {
  if (!SID_PATTERN.test(String(sid || ''))) return null;
  const prefix = kind === 'bandeja' ? 'Bandeja' : 'Abrir';
  return `${TASK_FOLDER}${prefix}-${String(sid).toUpperCase()}`;
}

function trimSlashes(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\\') end -= 1;
  return text.slice(0, end);
}

/** O Nexo está numa pasta que só administrador grava (Arquivos de Programas)? Só então as tarefas fazem sentido. */
function isProtectedInstall(exePath, env = process.env) {
  if (!exePath) return false;
  const full = path.win32.resolve(String(exePath)).toLowerCase();
  return [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)']]
    .filter(Boolean)
    .map((root) => `${trimSlashes(path.win32.resolve(String(root)).toLowerCase())}\\`)
    .some((root) => full.startsWith(root));
}

/**
 * Pede para a tarefa rodar. run(file, args) -> { code }. -> true quando o Agendador aceitou (a cópia elevada está
 * nascendo), false quando a tarefa não existe ou o pedido falhou (aí o Nexo volta ao UAC).
 */
async function runTask({ sid, kind, run }) {
  const name = taskName(sid, kind);
  if (!name) return false;
  const result = await run('schtasks', ['/Run', '/TN', name]).catch(() => ({ code: 1 }));
  return result?.code === 0;
}

/**
 * As DUAS tarefas da conta existem? "Abrir" e "Bandeja" nascem juntas, mas uma pode sumir sozinha (limpeza, antivírus):
 * sem a da bandeja, o início com o Windows cairia sem admin. Faltando qualquer uma, ensureTasks recria as duas.
 */
async function hasTask({ sid, run }) {
  for (const kind of ['abrir', 'bandeja']) {
    const name = taskName(sid, kind);
    if (!name) return false;
    // eslint-disable-next-line no-await-in-loop -- duas consultas curtas, na ordem
    const result = await run('schtasks', ['/Query', '/TN', name]).catch(() => ({ code: 1 }));
    if (result?.code !== 0) return false;
  }
  return true;
}

/** Argumentos do PowerShell para o admin-task.ps1 (o mesmo que o instalador usa). */
function registerArgs({ scriptPath, exePath, action = 'register' }) {
  return ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath, '-Action', action, '-Exe', exePath];
}

/**
 * Já admin numa instalação protegida e a tarefa da conta falta (outra conta do PC, ou o instalador não conseguiu):
 * cria. Nunca pede nada à pessoa (só roda quando o Nexo já é admin). -> 'criou' | 'ja-existe' | 'nao-protegido' | 'falhou'.
 */
async function ensureTasks({ sid, exePath, scriptPath, env, run, runPowerShell }) {
  if (!isProtectedInstall(exePath, env)) return 'nao-protegido';
  if (await hasTask({ sid, run })) return 'ja-existe';
  const result = await runPowerShell(registerArgs({ scriptPath, exePath })).catch(() => ({ code: 1 }));
  return result?.code === 0 ? 'criou' : 'falhou';
}

module.exports = { userSid, taskName, isProtectedInstall, runTask, hasTask, registerArgs, ensureTasks, TASK_FOLDER };
