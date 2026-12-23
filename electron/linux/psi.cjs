/*
 * A pressão do Linux (v0.11.20, item 11): quanto tempo os programas ficaram PARADOS esperando processador, disco ou
 * memória (/proc/pressure). Uso alto não trava ninguém; espera, sim. Dois jeitos juntos, um descritor para cada recurso:
 *
 *  - armar(): o próprio sistema avisa quando a espera passa do limite (native/psi, por epoll). Parado, custa zero.
 *  - fatia(): quanto se esperou desde a última pergunta. Em jogo ela é feita 4 vezes por segundo e diz a hora certa: para
 *    quem não é root, o aviso do sistema pode chegar até 2 s depois.
 *
 * createPsi({ fs, carregar }) → { armar(avisar), fatia(), zerar(), fechar() }
 *   avisar({ recurso, ms, parte }): nos últimos `ms`, `parte`% do tempo ou mais foi de espera
 */
'use strict';

const RECURSOS = Object.freeze(['cpu', 'io', 'memory']);
// Janela de 2 s: a única que o Linux deixa quem não é root pedir. Em µs de espera dentro dela.
const JANELA_US = 2000000;
const AVISA_EM = Object.freeze({ cpu: 600000, io: 300000, memory: 100000 });
const LEITURA = 256;

/** O total acumulado de espera, em µs, da linha "some" (pelo menos um programa parado). */
function totalDe(texto) {
  const total = Number(/^some .*\btotal=(\d+)/m.exec(texto)?.[1]);
  return Number.isFinite(total) ? total : null;
}

function createPsi({ fs, carregar, agoraUs = () => Number(process.hrtime.bigint() / 1000n) }) {
  const buffer = Buffer.alloc(LEITURA);
  const abertos = new Map(); // recurso → descritor
  let peca; // undefined = ainda não carregada; null = não abre neste PC
  let alcas = [];
  let antes = null;

  function descritor(recurso) {
    if (!abertos.has(recurso)) {
      let fd = null;
      try { fd = fs.openSync(`/proc/pressure/${recurso}`, 'r'); } catch { /* Linux sem PSI ligado */ }
      abertos.set(recurso, fd);
    }
    return abertos.get(recurso);
  }
  function total(recurso) {
    const fd = descritor(recurso);
    if (fd === null) return null;
    try { return totalDe(buffer.toString('latin1', 0, fs.readSync(fd, buffer, 0, LEITURA, 0))); } catch { return null; }
  }

  function armar(avisar) {
    if (alcas.length) return alcas.length;
    if (peca === undefined) { try { peca = carregar(); } catch { peca = null; } }
    if (!peca) return 0;
    for (const recurso of RECURSOS) {
      try { alcas.push(peca.vigiar(`/proc/pressure/${recurso}`, `some ${AVISA_EM[recurso]} ${JANELA_US}`, (vale) => { if (vale) avisar({ recurso, ms: JANELA_US / 1000, parte: (AVISA_EM[recurso] / JANELA_US) * 100 }); })); } catch { /* este recurso fica só com a leitura */ }
    }
    return alcas.length;
  }
  return {
    armar,
    /** { cpu, io, memory } em % do tempo desde a última chamada, e { ms }: o tamanho da fatia. null = a primeira, ou sem PSI. */
    fatia() {
      const lido = { t: agoraUs() };
      for (const recurso of RECURSOS) lido[recurso] = total(recurso);
      const de = antes;
      antes = lido;
      const us = de ? lido.t - de.t : 0;
      if (us <= 0 || RECURSOS.every((r) => lido[r] === null)) return null;
      const parte = (r) => (lido[r] === null || de[r] === null ? null : Math.min(100, Math.max(0, ((lido[r] - de[r]) / us) * 100)));
      return { ms: us / 1000, ...Object.fromEntries(RECURSOS.map((r) => [r, parte(r)])) };
    },
    /** A próxima fatia começa do zero (o jogo acabou de entrar). */
    zerar() { antes = null; },
    fechar() {
      for (const alca of alcas) peca.parar(alca);
      alcas = [];
      for (const fd of abertos.values()) if (fd !== null) fs.closeSync(fd);
      abertos.clear();
      antes = null;
    }
  };
}

module.exports = { createPsi, totalDe, RECURSOS };
