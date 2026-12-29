/*
 * Consertos · a tela presa em 60 Hz (0.11.21, A8). Muita gente compra um monitor de 144 Hz e usa a 60 sem saber: um cabo
 * trocado, um driver novo ou uma atualização do Windows bastam para isso. Só a pedido da pessoa.
 *  - Windows: o coletor (sensor-host/Telas.cs) troca e fica esperando a resposta. Sem ela em 15 s, ou se o Nexo fechar, ele
 *    mesmo devolve a taxa de antes: uma tela que ficou preta volta sozinha.
 *  - Linux: só a leitura, e só no X11 (no Wayland o xrandr não diz a verdade). Quem muda é a tela de Ajustes do sistema.
 *
 * createTelasWindows({ coletor, abrir }), createTelasLinux({ run, ferramenta }) → {
 *   ler()             → { telas: [{ id, nome, interna, largura, altura, hz, hzMax, hdr }], servico: true | false | null, troca }, ou null
 *   trocar(id, hz)    → true quando a taxa nova está valendo, à espera da resposta
 *   responder(ficar)  → true quando a taxa nova foi gravada
 * }
 */
'use strict';

const { createInterface } = require('node:readline');
const Monitor = require('../detect/monitor-vrr.cjs');

function createTelasWindows({ coletor, abrir }) {
  let pendente = null; // { filho, linhas } de uma troca à espera da resposta

  /** A próxima linha do coletor; null se ele saiu sem dizer nada. */
  const proxima = async (linhas) => { const { value, done } = await linhas.next(); return done ? null : JSON.parse(value); };

  return {
    async ler() { try { return { ...JSON.parse(await coletor(['--screens'])), troca: true }; } catch { return null; } },
    async trocar(id, hz) {
      if (pendente) return false;
      const filho = abrir(['--screen', id, String(hz)]);
      filho.once('error', () => {}); // sem o coletor, a leitura abaixo acaba vazia
      filho.stdin.on('error', () => {}); // ele já saiu: o prazo passou
      const esta = { filho, linhas: createInterface({ input: filho.stdout })[Symbol.asyncIterator]() };
      pendente = esta;
      filho.once('close', () => { if (pendente === esta) pendente = null; });
      return (await proxima(esta.linhas))?.mudou === true;
    },
    async responder(ficar) {
      if (!pendente) return false;
      const { filho, linhas } = pendente;
      filho.stdin.end(ficar ? 'ficar\n' : 'voltar\n');
      return (await proxima(linhas))?.ficou === true;
    }
  };
}

function createTelasLinux({ run, ferramenta, sessao = process.env.XDG_SESSION_TYPE }) {
  return {
    async ler() {
      const xrandr = sessao === 'x11' ? ferramenta('xrandr') : null;
      if (!xrandr) return null;
      const { code, stdout } = await run(xrandr, ['--props'], 8000);
      if (code !== 0) return null;
      const telas = Monitor.lerXrandr(stdout).filter((m) => m.hz).map((m) => ({ id: m.saida, nome: m.saida, interna: /^(eDP|LVDS)/.test(m.saida), largura: m.largura, altura: m.altura, hz: Math.round(m.hz), hzMax: Math.round(m.hzMax), hdr: null }));
      return { telas, servico: null, troca: false };
    },
    trocar: async () => false,
    responder: async () => false
  };
}

module.exports = { createTelasLinux, createTelasWindows };
