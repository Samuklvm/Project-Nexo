/*
 * Desde a 0.11.18, com o serviço de ajustes respondendo, o Nexo fica sem administrador (broker/sem-admin.cjs) e nada
 * daqui roda. O que segue é a reserva, para quando o serviço falta.
 *
 * O Nexo sempre como administrador (0.11.15, pedido do Samuel): aberto sem admin numa conta que É administradora (o
 * token filtrado do UAC), o Nexo pede o UAC uma vez e passa a rodar como admin. Conta padrão (não administradora):
 * nunca pede, porque o UAC pediria a senha de outra conta e o Nexo passaria a rodar como ela (outra pasta de dados,
 * outra biblioteca).
 *
 * Correção da 0.11.15 ("o app não abre mais"): a primeira versão fechava o app ANTES de abrir a janela e deixava um
 * PowerShell escondido pedindo o UAC. Pedido por um processo sem janela na frente, o Windows mostra o UAC piscando na
 * barra de tarefas, atrás de tudo: para a pessoa, o Nexo simplesmente não abria. Agora a janela abre sempre primeiro,
 * sem admin; com ela na frente, o Nexo pede o UAC. Aceitou: a cópia elevada avisa a janela aberta (o "second-instance"
 * com --admin-relaunch), que entrega o lugar e fecha. Recusou ou não viu: o Nexo continua aberto, sem admin.
 *
 * Aberto escondido (início com o Windows, na bandeja): não pede, porque não há janela para o UAC aparecer na frente.
 * Os testes que atravessam o reinício (--reboot-test) e a recuperação do laboratório (--lab-recover) pedem antes de
 * tudo, como antes, e se o UAC for recusado reabrem sem admin para fazer o trabalho do mesmo jeito.
 *
 * Por que não o manifesto "requireAdministrator": o Windows não abre um app marcado assim pelo início automático (Run)
 * nem pelo RunOnce. E uma tarefa agendada com privilégio máximo apontando para a instalação por usuário (pasta
 * gravável) deixaria qualquer programa virar admin trocando o arquivo.
 */

const path = require('path');
const { userSid } = require('./admin-task.cjs');
const ADMINS_SID = 'S-1-5-32-544';
/** Só estes argumentos passam para a cópia reaberta (nada vindo de fora vira linha de comando). */
const PASS_ARGS = ['--hidden', '--reboot-test', '--lab-recover'];
const RELAUNCHED = '--admin-relaunch';
const NO_ADMIN = '--no-admin';
/** Quanto a cópia elevada espera a janela sem admin fechar e soltar o "só uma cópia do Nexo". */
const HANDOFF_MS = 30000;

const psQuote = (value) => `'${String(value).replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`;

/** Membro do grupo Administradores (aparece no token mesmo filtrado, como "só para negar"). Independe do idioma. */
const isAdminMember = (groupsText) => String(groupsText || '').toUpperCase().includes(ADMINS_SID);
/**
 * Já elevado: o token tem o rótulo de integridade alto (ou de sistema). Pelo whoami, não pelo "net session", que
 * falha mesmo elevado quando o serviço Servidor (LanmanServer) está parado e faria o Nexo pedir o UAC toda vez.
 */
const ELEVATED_LABELS = ['S-1-16-12288', 'S-1-16-16384'];
const isElevated = (groupsText) => { const text = String(groupsText || '').toUpperCase(); return ELEVATED_LABELS.some((sid) => text.includes(sid)); };

/**
 * Quando pedir o UAC nesta abertura:
 *  - 'antes': reboot-test/lab-recover (abertos pelo RunOnce, com trabalho a fazer antes da janela);
 *  - 'nunca': aberto escondido na bandeja (sem janela para o UAC aparecer na frente);
 *  - 'depois': o normal, com a janela já aberta e na frente.
 */
function relaunchTiming(argv = []) {
  if (argv.includes('--reboot-test') || argv.includes('--lab-recover')) return 'antes';
  if (argv.includes('--hidden')) return 'nunca';
  return 'depois';
}

/**
 * Script do pedido de UAC. Sai com 0 quando a cópia elevada começou e 1 quando o UAC foi recusado ou falhou.
 * fallback: recusado, abre de novo sem admin (só no pedido 'antes', em que esta cópia já fechou).
 */
function relaunchScript(exePath, argv = [], { fallback = false } = {}) {
  const args = argv.filter((arg) => PASS_ARGS.includes(arg));
  const list = (extra) => `@(${[...args, extra].map(psQuote).join(',')})`;
  const onFail = fallback ? `Start-Process -FilePath ${psQuote(exePath)} -ArgumentList ${list(NO_ADMIN)}; exit 1` : 'exit 1';
  return `$ErrorActionPreference = 'Stop'; try { Start-Process -FilePath ${psQuote(exePath)} -Verb RunAs -ArgumentList ${list(RELAUNCHED)}; exit 0 } catch { ${onFail} }`;
}

/**
 * Decide se esta abertura deve pedir para virar administrador.
 * deps: platform, isPackaged, argv, run(file, args) -> { code, stdout } (whoami pelo caminho do System32) e
 * servicoBasta({ grupos, timing }) -> true quando o serviço de ajustes dispensa o administrador.
 * -> { relaunch: boolean, admin: boolean|null, reason, timing }
 */
async function shouldRelaunch({ platform = process.platform, isPackaged, argv = [], run, servicoBasta = async () => false }) {
  const timing = relaunchTiming(argv);
  if (platform !== 'win32') return { relaunch: false, admin: null, reason: 'plataforma', timing };
  if (!isPackaged) return { relaunch: false, admin: null, reason: 'desenvolvimento', timing };
  // Um whoami só responde tudo: quem é a conta (o SID, para a tarefa dela), já está elevado? é administradora?
  const who = await run('whoami', ['/user', '/groups']).catch(() => ({ code: 1, stdout: '' }));
  if (who.code !== 0) return { relaunch: false, admin: null, reason: 'sem-resposta', timing, sid: null };
  const sid = userSid(who.stdout);
  if (isElevated(who.stdout)) return { relaunch: false, admin: true, reason: 'ja-admin', timing, sid };
  if (argv.includes(RELAUNCHED) || argv.includes(NO_ADMIN)) return { relaunch: false, admin: false, reason: 'ja-tentou', timing, sid };
  if (!isAdminMember(who.stdout)) return { relaunch: false, admin: false, reason: 'conta-padrao', timing, sid };
  if (await servicoBasta({ grupos: who.stdout, timing })) return { relaunch: false, admin: false, reason: 'servico', timing, sid };
  // Escondido não pede o UAC (ficaria atrás de tudo), mas pode usar a tarefa da bandeja, que não pede nada.
  if (timing === 'nunca') return { relaunch: false, admin: false, reason: 'escondido', timing, sid };
  return { relaunch: true, admin: false, reason: 'pedir-uac', timing, sid };
}

/**
 * A cópia elevada pega o lugar da janela sem admin: tenta o "só uma cópia" até a outra fechar (cada tentativa avisa a
 * outra pelo second-instance). requestLock() -> boolean. -> true quando conseguiu, false no fim do prazo.
 */
async function waitForLock({ requestLock, sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }), now = Date.now, timeoutMs = HANDOFF_MS, stepMs = 250 }) {
  const end = now() + timeoutMs;
  while (now() < end) {
    await sleep(stepMs); // eslint-disable-line no-await-in-loop
    if (requestLock()) return true;
  }
  return false;
}

/*
 * Sinal de "abrir a janela" por arquivo. Com um Nexo elevado na bandeja, um clique no atalho abre uma cópia SEM admin:
 * o aviso normal do Electron (WM_COPYDATA para a janela da outra cópia) é barrado pelo Windows (UIPI: um processo de
 * nível médio não manda mensagem para um de nível alto), a cópia nova perde o lugar e fecha, e nada aparece. Para isso
 * não virar outro "o app não abre", a cópia que perdeu o lugar também deixa um arquivo na pasta de dados, e a cópia
 * aberta observa a pasta e mostra a janela. Se o aviso normal passou, a janela só é mostrada duas vezes (não faz mal).
 */
const SHOW_SIGNAL = 'abrir-janela.sinal';
const SIGNAL_FRESH_MS = 15000;
const NO_SIGNAL_ARGS = ['--hidden', '--lab-recover', '--reboot-test', RELAUNCHED];

/** Só uma abertura que espera ver a janela deixa o sinal (escondida, recuperação e a cópia elevada não). */
function wantsShowSignal(argv = []) {
  return !argv.some((arg) => NO_SIGNAL_ARGS.includes(arg));
}

/** Deixa o sinal; nunca lança (a cópia está fechando de qualquer jeito). */
function writeShowSignal({ dir, argv = [], now = Date.now(), write }) {
  if (!dir || !wantsShowSignal(argv)) return false;
  try { write(path.join(dir, SHOW_SIGNAL), JSON.stringify({ at: now })); return true; } catch { return false; }
}

/** O sinal é recente? Um arquivo velho (de outra abertura) não abre a janela sozinho. */
function freshShowSignal(text, now = Date.now()) {
  try {
    const at = Number(JSON.parse(String(text)).at);
    return Number.isFinite(at) && Math.abs(now - at) <= SIGNAL_FRESH_MS;
  } catch { return false; }
}

/** Observa a pasta de dados e chama onShow a cada sinal recente. Devolve a função que para de observar. */
function watchShowSignal({ dir, onShow, watch, read, now = Date.now }) {
  let lastAt = 0;
  let watcher = null;
  try {
    watcher = watch(dir, (_event, name) => {
      if (name && String(name) !== SHOW_SIGNAL) return;
      let text = '';
      try { text = read(path.join(dir, SHOW_SIGNAL)); } catch { return; }
      const at = now();
      if (!freshShowSignal(text, at) || at - lastAt < 800) return;
      lastAt = at;
      onShow();
    });
  } catch { return () => {}; }
  return () => { try { watcher?.close(); } catch { /* já fechado */ } };
}

module.exports = { shouldRelaunch, relaunchScript, relaunchTiming, waitForLock, isAdminMember, isElevated, wantsShowSignal, writeShowSignal, freshShowSignal, watchShowSignal, PASS_ARGS, RELAUNCHED, NO_ADMIN, ADMINS_SID, HANDOFF_MS, SHOW_SIGNAL, SIGNAL_FRESH_MS };
