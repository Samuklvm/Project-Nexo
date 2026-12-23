/*
 * Os pedidos de "não desligue agora" do Linux (0.11.19, item 65), pelo systemd-logind.
 *
 *   listar()        quem está segurando o desligamento ou a suspensão neste momento (busctl, só leitura)
 *   segurar(porque) o Nexo segura enquanto muda o sistema; devolve a função que solta. Quem segura é o systemd-inhibit,
 *                   com um "cat" dentro lendo do Nexo: fechar essa ponta solta, e se o Nexo cair ela fecha sozinha
 *   reiniciar()     abre a pergunta de reiniciar da própria área de trabalho, que avisa cada programa aberto
 *
 * Tudo pelo caminho fixo, nunca pelo PATH. Sem systemd ou sem o programa, cada um devolve null e a vida segue.
 */
'use strict';

const { spawn } = require('node:child_process');
const { linuxTool } = require('../system-path.cjs');

/** A pergunta que abriu não responde logo; o programa que falhou sai na hora. */
const ESPERA_DA_PERGUNTA_MS = 1500;
const LISTAR = ['--system', '--json=short', 'call', 'org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', 'ListInhibitors'];
/** A pergunta de reiniciar de cada área de trabalho, pelo nome em XDG_CURRENT_DESKTOP. */
const PERGUNTA = [
  [/gnome|unity|ubuntu/i, 'gnome-session-quit', ['--reboot']],
  [/cinnamon/i, 'cinnamon-session-quit', ['--reboot']],
  [/mate/i, 'mate-session-save', ['--shutdown-dialog']],
  [/xfce/i, 'xfce4-session-logout', []],
  [/kde/i, 'qdbus6', ['org.kde.LogoutPrompt', '/LogoutPrompt', 'org.kde.LogoutPrompt.promptReboot']],
  [/kde/i, 'qdbus', ['org.kde.LogoutPrompt', '/LogoutPrompt', 'org.kde.LogoutPrompt.promptReboot']]
];

/** A resposta do busctl → [{ quem, segura: 'desligar' | 'dormir' }]. Só os que barram ("block"): os "delay" só atrasam. */
function interpretar(texto) {
  let bruto;
  try { bruto = JSON.parse(texto); } catch { return null; }
  const itens = bruto?.data?.[0];
  if (!Array.isArray(itens)) return null;
  return itens.filter((item) => Array.isArray(item) && item[3] === 'block')
    .map(([oQue, quem]) => ({ tipos: String(oQue).split(':'), quem: String(quem).slice(0, 60) }))
    .filter(({ tipos }) => tipos.includes('shutdown') || tipos.includes('sleep'))
    .map(({ tipos, quem }) => ({ quem, segura: tipos.includes('shutdown') ? 'desligar' : 'dormir' }));
}

function createInhibit({ run, achar = linuxTool, spawnFn = spawn, env = process.env, nome = 'Nexo Device Care' } = {}) {
  async function listar() {
    const busctl = achar('busctl');
    if (!busctl) return null;
    const { code, stdout } = await run(busctl, LISTAR, 5000);
    return code === 0 ? interpretar(stdout) : null;
  }

  function segurar(porque) {
    const [inibidor, cat] = [achar('systemd-inhibit'), achar('cat')];
    if (!inibidor || !cat) return null;
    const filho = spawnFn(inibidor, ['--what=shutdown:sleep', `--who=${nome}`, `--why=${String(porque).slice(0, 120)}`, '--mode=block', cat], { stdio: ['pipe', 'ignore', 'ignore'] });
    filho.on('error', () => {}); // sem permissão ou sem systemd: o trabalho segue sem a trava
    filho.stdin?.on('error', () => {});
    let solto = false;
    return () => {
      if (solto) return;
      solto = true;
      filho.stdin?.end();
    };
  }

  function abriu(arquivo, args) {
    return new Promise((resolve) => {
      const filho = spawnFn(arquivo, args, { stdio: 'ignore', detached: true });
      const relogio = setTimeout(() => resolve(true), ESPERA_DA_PERGUNTA_MS);
      const responder = (sim) => { clearTimeout(relogio); resolve(sim); };
      filho.on('error', () => responder(false));
      filho.on('exit', (codigo) => responder(codigo === 0));
      filho.unref?.();
    });
  }

  async function reiniciar() {
    const area = String(env.XDG_CURRENT_DESKTOP || '');
    for (const [qual, programa, args] of PERGUNTA) {
      const arquivo = qual.test(area) ? achar(programa) : null;
      if (arquivo && await abriu(arquivo, args)) return true;
    }
    return false;
  }

  return { listar, reiniciar, segurar };
}

module.exports = { createInhibit, interpretar };
