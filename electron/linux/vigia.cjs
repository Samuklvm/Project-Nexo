/*
 * O vigia de travadas do Linux (v0.11.20, fatia 20.1): com um jogo na frente, anota nas marcas da Caixa-Preta o instante
 * em que algo segurou o PC. Sem jogo, fica só o aviso armado no próprio sistema, que parado custa zero: é ele que conta o
 * que houve quando o PC inteiro engasga na área de trabalho.
 *
 *  - 4 vezes por segundo: quanto se esperou processador, disco e memória (psi.cjs). Passou do limite, olha uma vez quem
 *    do jogo está parado e onde (espera.cjs).
 *  - na mesma hora: se um núcleo do processador ficou tomado atendendo placas (nucleos.cjs).
 *  - 1 vez por segundo: se a placa AMD repetiu pacotes na conexão com o PC (o contador de anel.cjs).
 *  - 1 vez por segundo: se a conexão perdeu pacotes, ou se o jogo parou de ler a rede (rede.cjs).
 *  - o som que falhou, contado pelo PipeWire (pipewire.cjs).
 *
 * Só lê /proc e /sys; não toca no processo do jogo. createVigiaLinux({ psi, som, espera, anel, nucleos, rede, marcas, now }) →
 *   { armar(), entrar(pid), sair(), fechar(), ligado() }
 */
'use strict';

const FATIA_MS = 250;
const POR_SEGUNDO = 4;
// % do tempo em que alguém ficou esperando, para valer uma marca. Memória pesa mais: quem espera por ela para de vez.
const LIMITE = Object.freeze({ cpu: 60, io: 30, memory: 10 });
const NUCLEO_TOMADO = 50; // % da fatia que um núcleo passou atendendo placas
const OLHAR_CADA_MS = 1000;
/** A rede só vira marca longe do balanço de sempre: reenvios num segundo (e a parte do que foi mandado) e bytes parados. */
const REDE = Object.freeze({ reenvios: 5, parte: 0.05, naoLidos: 128 * 1024, presos: 64 * 1024 });

function createVigiaLinux({ psi, som, espera, anel, nucleos, rede, marcas, now = Date.now, setTimer = setInterval, clearTimer = clearInterval }) {
  let relogio = null;
  let jogo = null;
  let volta = 0;
  let olhouEm = -Infinity;
  let repeticoes = null;
  let presosAntes = 0;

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
  async function conexao() {
    const r = jogo === null ? null : await rede?.ler(jogo);
    if (!r) return;
    const marcar = (tipo, valor) => marcas.marcar({ tipo, de: now() - 1000, valor });
    if (r.reenvios >= REDE.reenvios && r.reenvios >= r.enviados * REDE.parte) marcar('rede-perdeu', r.reenvios);
    if (r.descartes > 0) marcar('rede-descarte', r.descartes);
    if (r.naoLidos >= REDE.naoLidos) marcar('rede-nao-lida', r.naoLidos / 1024);
    // Um envio grande passa por aqui e some; preso é o que continua lá no segundo seguinte.
    if (r.presos >= REDE.presos && presosAntes >= REDE.presos) marcar('rede-presa', r.presos / 1024);
    presosAntes = r.presos;
  }
  async function placas(ms) {
    const pior = await nucleos.fatia();
    if (pior?.parte >= NUCLEO_TOMADO) marcas.marcar({ tipo: 'irq-nucleo', de: now() - ms, valor: pior.parte, quem: pior.nucleo });
  }
  function tique() {
    volta += 1;
    void placas(FATIA_MS).catch(() => {});
    if (volta % POR_SEGUNDO === 0) { void placa().catch(() => {}); void conexao().catch(() => {}); }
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
      presosAntes = 0;
      rede?.zerar();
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

module.exports = { createVigiaLinux, LIMITE, FATIA_MS, REDE };
