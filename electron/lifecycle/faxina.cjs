/*
 * Faxina de memória (v0.11.20): a tela devolve ao sistema o que só servia para desenhar mais rápido (imagens já
 * decodificadas, código já compilado, lixo de JavaScript). Nada do que ela mostra muda: o Chromium refaz essas cópias
 * quando precisa. Uma limpeza para a tela por uns 25 ms, menos que um quadro do céu.
 *
 * createFaxina({ limpar, podeLimpar, agendar, cancelar }) → { abriu(), escondeu(), saiu(), voltou() }
 *   abriu()     a tela carregou: limpa as sobras da abertura em 45 s
 *   escondeu()  a janela foi para a bandeja ou foi minimizada: em 10 s
 *   saiu()      a janela perdeu o foco, mas continua à vista: em 20 s
 *   voltou()    a pessoa está de volta: nada até a próxima limpeza de rotina
 * Depois de cada uma, a rotina: de novo a cada 10 min.
 *
 * podeLimpar() falso (teste ou medição rodando): espera mais 1 min, para a limpeza não entrar na conta de ninguém.
 * limparTela(webContents) faz a limpeza pela porta de depuração interna do Electron, aberta só durante o comando.
 */
'use strict';

const ABRIU_MS = 45 * 1000;
const ESCONDIDA_MS = 10 * 1000;
const FORA_DE_FOCO_MS = 20 * 1000;
const REPETE_MS = 10 * 60 * 1000;
const OCUPADO_MS = 60 * 1000;

function createFaxina({ limpar, podeLimpar = () => true, agendar = setTimeout, cancelar = clearTimeout }) {
  let relogio = null;
  let escondida = false;

  function marcar(ms) {
    cancelar(relogio);
    relogio = agendar(rodar, ms);
    relogio?.unref?.();
  }
  function rodar() {
    if (!podeLimpar()) { marcar(OCUPADO_MS); return; }
    Promise.resolve().then(limpar).catch(() => { /* a faxina nunca atrapalha o app */ });
    marcar(REPETE_MS);
  }

  return {
    abriu() { if (!escondida) marcar(ABRIU_MS); },
    escondeu() { if (!escondida) { escondida = true; marcar(ESCONDIDA_MS); } },
    saiu() { if (!escondida) marcar(FORA_DE_FOCO_MS); },
    voltou() { escondida = false; marcar(REPETE_MS); }
  };
}

/** -> true se limpou; false com as ferramentas de desenvolvedor abertas (elas já ocupam a porta) ou a tela fechando. */
async function limparTela(webContents) {
  if (!webContents || webContents.isDestroyed() || webContents.debugger.isAttached()) return false;
  const porta = webContents.debugger;
  try { porta.attach('1.3'); } catch { return false; }
  try {
    await porta.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
    return true;
  } catch { return false; } finally { try { porta.detach(); } catch { /* a tela fechou no meio */ } }
}

module.exports = { ABRIU_MS, ESCONDIDA_MS, FORA_DE_FOCO_MS, REPETE_MS, OCUPADO_MS, createFaxina, limparTela };
