/*
 * Processo principal · as duas peças do Linux que só a pessoa liga (v0.11.20, itens 13 e 14): o olhar profundo, que diz
 * qual driver atrasou o jogo, e o agendador de jogo. As duas pedem a senha do sistema uma vez, no clique, e saem junto
 * com o Nexo (electron/linux/com-senha.cjs). A IA conhece os canais, mas não os liga.
 *
 *   nx.pecasLinux.jogo()   um jogo está na frente (electron/ipc/vigia.cjs avisa)
 */
const { app } = require('electron');
const fs = require('fs');
const { createAgendador } = require('../linux/agendador.cjs');
const { createComSenha } = require('../linux/com-senha.cjs');
const { createProfundo } = require('../linux/profundo.cjs');
const { defaultAlive } = require('../watcher.cjs');

module.exports = function instalar(nx) {
  const { IS_LINUX, crumb, linux, registerIpcHandler, sendToWindow } = nx;

  function doLinux() {
    const senha = createComSenha({ fs });
    const avisar = (peca) => { crumb('peca-linux', peca); sendToWindow('pecas-linux:mudou'); };
    const profundo = createProfundo({
      senha, aoMudar: () => avisar('profundo'),
      aoAtrasar: ({ tipo, ms, quem }) => { const at = Date.now(); nx.travadas.marcar({ tipo, de: at - ms, at, valor: ms, quem }); }
    });
    const agendador = createAgendador({ senha, ler: (arquivo) => fs.promises.readFile(arquivo, 'utf8'), vivo: defaultAlive, aoMudar: () => avisar('agendador') });
    app.on('will-quit', () => { profundo.desligar(); agendador.desligar(); });
    return { profundo, agendador };
  }
  const pecas = IS_LINUX ? doLinux() : null;
  const estado = async () => (pecas ? { profundo: pecas.profundo.estado(), agendador: await pecas.agendador.estado() } : null);

  registerIpcHandler('pecas-linux:estado', estado);
  registerIpcHandler('pecas-linux:ligar', async (_event, { peca, ligar } = {}) => {
    const qual = pecas && Object.hasOwn(pecas, peca) ? pecas[peca] : null;
    if (qual && ligar === true) await qual.ligar();
    else if (qual) qual.desligar();
    return estado();
  });

  nx.pecasLinux = {
    jogo() {
      const agendador = pecas?.agendador;
      if (!agendador?.ligado()) return;
      agendador.jogo();
      if (!agendador.temJogo()) void linux.foreground().then((fg) => agendador.jogo(fg?.pid ?? null)).catch(() => {});
    }
  };
};
