/*
 * O vigia de travadas do Linux (v0.11.20, fatia 20.1): com um jogo na frente, anota nas marcas da Caixa-Preta o instante
 * em que algo segurou o PC. Sem jogo, fica só o aviso armado no próprio sistema, que parado custa zero: é ele que conta o
 * que houve quando o PC inteiro engasga na área de trabalho.
 *
 *  - 4 vezes por segundo: quanto se esperou processador, disco e memória (psi.cjs). Passou do limite, olha uma vez quem
 *    do jogo está parado e onde (espera.cjs).
 *  - na mesma hora: se um núcleo do processador ficou tomado atendendo placas (nucleos.cjs).
 *  - 1 vez por segundo: se a placa AMD repetiu pacotes na conexão com o PC (o contador de anel.cjs).
 *  - o som que falhou, contado pelo PipeWire (pipewire.cjs).
 *
 * Só lê /proc e /sys; não toca no processo do jogo. createVigiaLinux({ psi, som, espera, anel, nucleos, marcas, now }) →
 *   { armar(), entrar(pid), sair(), fechar(), ligado() }
 */
'use strict';

const FATIA_MS = 250;
const POR_SEGUNDO = 4;
// % do tempo em que alguém ficou esperando, para valer uma marca. Memória pesa mais: quem espera por ela para de vez.
const LIMITE = Object.freeze({ cpu: 60, io: 30, memory: 10 });
const NUCLEO_TOMADO = 50; // % da fatia que um núcleo passou atendendo placas
const OLHAR_CADA_MS = 1000;

function createVigiaLinux({ psi, som, espera, anel, nucleos, marcas, now = Date.now, setTimer = setInterval, clearTimer = clearInterval }) {
  let relogio = null;
  let jogo = null;
  let volta = 0;
  let olhouEm = -Infinity;
  let repeticoes = null;

  async function olhar() {
    const t = now();
    if (jogo === null || t - olhouEm < OLHAR_CADA_MS) return;
    olhouEm = t;
    const parados = (await espera.quem(jogo)).filter((p) => p.onde);
    for (const onde of new Set(parados.map((p) => p.onde))) {
      const destes = parados.filter((p) => p.onde === onde);
      marcas.marcar({ tipo: `espera-${onde}`, at: t, valor: destes.length, quem: destes[0].nome });
    }
  }
  async function placa() {
    const lido = (await anel.ler())?.repeticoes ?? null;
    if (lido !== null && repeticoes !== null && lido > repeticoes) marcas.marcar({ tipo: 'pcie', de: now() - 1000, valor: lido - repeticoes });
    repeticoes = lido;
  }
  async function placas(ms) {
    const pior = await nucleos.fatia();
    if (pior?.parte >= NUCLEO_TOMADO) marcas.marcar({ tipo: 'irq-nucleo', de: now() - ms, valor: pior.parte, quem: pior.nucleo });
  }
  function tique() {
    volta += 1;
    void placas(FATIA_MS).catch(() => {});
    if (volta % POR_SEGUNDO === 0) void placa().catch(() => {});
    const fatia = psi.fatia();
    if (!fatia) return;
    const t = now();
    let segurou = false;
    for (const [recurso, limite] of Object.entries(LIMITE)) {
      if (!(fatia[recurso] >= limite)) continue;
      marcas.marcar({ tipo: `psi-${recurso}`, de: t - fatia.ms, at: t, valor: fatia[recurso] });
      segurou ||= recurso !== 'cpu'; // esperar processador é estar na fila: ninguém está preso em lugar nenhum
    }
    if (segurou) void olhar().catch(() => {});
  }

  /** O sistema avisou. Em jogo, a leitura de 4 vezes por segundo já marca a hora certa: aqui só se olha quem parou. */
  function avisou({ recurso, ms, parte }) {
    if (relogio) { if (recurso !== 'cpu') void olhar().catch(() => {}); return; }
    marcas.marcar({ tipo: `psi-${recurso}`, de: now() - ms, valor: parte });
  }

  return {
    armar: () => psi.armar(avisou),
    entrar(pid) {
      jogo = Number.isInteger(pid) && pid > 1 ? pid : null;
      if (relogio) return;
      marcas.comecar();
      psi.zerar();
      nucleos.zerar();
      repeticoes = null;
      som.comecar();
      relogio = setTimer(tique, FATIA_MS);
      relogio?.unref?.();
    },
    sair() {
      jogo = null;
      if (!relogio) return;
      clearTimer(relogio);
      relogio = null;
      som.parar();
    },
    fechar() { this.sair(); psi.fechar(); },
    ligado: () => relogio !== null
  };
}

module.exports = { createVigiaLinux, LIMITE, FATIA_MS };
