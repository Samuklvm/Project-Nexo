/*
 * O Nexo sempre como administrador (0.11.15, pedido do Samuel): aberto sem admin numa conta que É administradora (o
 * token filtrado do UAC), o Nexo se reabre pedindo o UAC uma vez. Quem abriu o app (ou acabou de entrar no Windows, no
 * início automático e no RunOnce) está na frente do PC, então o UAC aparece para alguém. Recusou: abre normal, sem
 * pedir de novo nesta abertura. Conta padrão (não administradora): nunca pede, porque o UAC pediria a senha de outra
 * conta e o Nexo passaria a rodar como ela (outra pasta de dados, outra biblioteca).
 *
 * Por que não o manifesto "requireAdministrator": o Windows não abre um app marcado assim pelo início automático (Run)
 * nem pelo RunOnce (recuperação do laboratório e teste com reinício). E uma tarefa agendada com privilégio máximo
 * apontando para a instalação por usuário (pasta gravável) deixaria qualquer programa virar admin trocando o arquivo.
 */
const ADMINS_SID = 'S-1-5-32-544';
/** Só estes argumentos passam para a cópia reaberta (nada vindo de fora vira linha de comando). */
const PASS_ARGS = ['--hidden', '--reboot-test', '--lab-recover'];
const RELAUNCHED = '--admin-relaunch';
const NO_ADMIN = '--no-admin';

const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** Membro do grupo Administradores (aparece no token mesmo filtrado, como "só para negar"). Independe do idioma. */
const isAdminMember = (groupsText) => String(groupsText || '').toUpperCase().includes(ADMINS_SID);

/** Script do relançamento: pede o UAC; recusado (ou falhou), abre de novo sem admin para o Nexo não sumir. */
function relaunchScript(exePath, argv = []) {
  const args = argv.filter((arg) => PASS_ARGS.includes(arg));
  const list = (extra) => `@(${[...args, extra].map(psQuote).join(',')})`;
  return `$ErrorActionPreference = 'Stop'; try { Start-Process -FilePath ${psQuote(exePath)} -Verb RunAs -ArgumentList ${list(RELAUNCHED)} } catch { Start-Process -FilePath ${psQuote(exePath)} -ArgumentList ${list(NO_ADMIN)} }`;
}

/**
 * Decide se esta abertura deve se reabrir como administrador.
 * deps: platform, isPackaged, argv, run(file, args) -> { code, stdout } (whoami e net pelo caminho do System32).
 * -> { relaunch: boolean, admin: boolean|null, reason }
 */
async function shouldRelaunch({ platform = process.platform, isPackaged, argv = [], run }) {
  if (platform !== 'win32') return { relaunch: false, admin: null, reason: 'plataforma' };
  if (!isPackaged) return { relaunch: false, admin: null, reason: 'desenvolvimento' };
  // "net session" só funciona com o token elevado: código 0 = já é admin.
  const session = await run('net', ['session']).catch(() => ({ code: 1 }));
  if (session.code === 0) return { relaunch: false, admin: true, reason: 'ja-admin' };
  if (argv.includes(RELAUNCHED) || argv.includes(NO_ADMIN)) return { relaunch: false, admin: false, reason: 'ja-tentou' };
  const groups = await run('whoami', ['/groups']).catch(() => ({ code: 1, stdout: '' }));
  if (groups.code !== 0 || !isAdminMember(groups.stdout)) return { relaunch: false, admin: false, reason: 'conta-padrao' };
  return { relaunch: true, admin: false, reason: 'pedir-uac' };
}

module.exports = { shouldRelaunch, relaunchScript, isAdminMember, PASS_ARGS, RELAUNCHED, NO_ADMIN, ADMINS_SID };
