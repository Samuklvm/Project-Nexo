/*
 * O PC arrumado para o jogo aberto, no Linux (v0.11.21, item 3): a mesma conversa de perf/jogo-aberto.cjs, só com os
 * programas de fundo (linux/cgroups-v2.cjs). A energia e os núcleos ficam com o GameMode e o agendador, que são da pessoa.
 *
 *   createJogoAbertoLinux({ cgroups, ligado, ocupado, aoMudar }) → { comecou(jogo), terminou(), aoSair(), ultimo() }
 */
const RONDA_MS = 2 * 60000;
const SAIDA_MS = 1500;

function createJogoAbertoLinux({ cgroups, ligado = () => true, ocupado = () => false, aoMudar = () => {}, agora = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let resumo = null;
  let aberto = null; // o número do processo do jogo
  let relogio = null;
  let fila = Promise.resolve();
  const emFila = (tarefa) => { const feita = fila.then(tarefa); fila = feita.catch(() => {}); return feita; };
  const contar = () => ({ ...resumo });

  function rondar() {
    relogio = setTimer(() => {
      void emFila(async () => {
        if (aberto === null) return;
        const total = await cgroups.aliviar({ pid: aberto });
        if (total !== resumo.fundo) { resumo.fundo = total; aoMudar(contar()); }
        rondar();
      });
    }, RONDA_MS);
    relogio?.unref?.();
  }
  async function desfazer() {
    if (aberto === null) return;
    clearTimer(relogio);
    aberto = null;
    await cgroups.devolver();
    resumo.aberto = false;
    aoMudar(contar());
  }
  async function arrumar(jogo) {
    await desfazer();
    if (!ligado() || ocupado()) return null;
    aberto = jogo.pid;
    const fundo = await cgroups.aliviar({ pid: jogo.pid });
    resumo = { nome: String(jogo.name || '').slice(0, 80), em: agora(), aberto: true, nucleos: null, fundo, abas: 0, energia: null, memoria: 0 };
    rondar();
    aoMudar(contar());
    return contar();
  }
  return {
    comecou: (jogo) => emFila(() => arrumar(jogo)),
    terminou: () => emFila(desfazer),
    /** As peças do Nexo já estão no grupo dele. */
    pecas: () => Promise.resolve(),
    aoSair() {
      if (aberto === null) return null;
      aoMudar = () => {};
      let prazo;
      return Promise.race([emFila(desfazer), new Promise((resolve) => { prazo = setTimer(resolve, SAIDA_MS); })]).finally(() => clearTimer(prazo));
    },
    ultimo: () => (resumo ? contar() : null)
  };
}

module.exports = { createJogoAbertoLinux };
