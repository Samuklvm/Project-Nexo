/*
 * Anel de sensores (0.11.18, item 53): o coletor do Nexo escreve o resumo do PC a cada segundo em 320 bytes de memória
 * compartilhada (sensor-host/ShmRing.cs) e o app lê quando precisa, sem abrir programa nem trocar JSON.
 * Quem lê é uma peça nativa pequena (native/shm), que entrega uma cópia: o Electron não aceita memória de fora.
 *
 * createShmReader({ eventos, carregar }) →
 *   .ler()        → Promise do resumo { t, cpu, dpc, intr, intrSeg, gpu, gpu3d, vramDedMB, vramShrMB, fgPid, fgTelaCheia,
 *                   zonas: [°C] } (null em cada número = "não sei"), ou null se o anel não funciona neste PC
 *   .fechar()     → o coletor para de escrever (também para sozinho depois de OCIOSO_MS sem ninguém ler)
 * O coletor só trabalha enquanto alguém lê: a primeira leitura liga o anel.
 */
const { randomUUID } = require('node:crypto');

const MARCA = 0x3152584E; // "NXR1"
const FORMATO = 1;
const TAMANHO = 320;
const HORA_EM = 16;
const NUMEROS_EM = 64;
const MAX_ZONAS = 8;
/** A mesma ordem do enum Slot em sensor-host/ShmRing.cs; as zonas de temperatura vêm logo depois de "zonas". */
const CAMPOS = ['cpu', 'dpc', 'intr', 'intrSeg', 'gpu', 'gpu3d', 'vramDedMB', 'vramShrMB', 'fgPid', 'fgTelaCheia'];
const VELHA_MS = 10000;
const OCIOSO_MS = 60000;
const PRIMEIRA_MS = 5000;

/** Os 320 bytes viram o resumo; null se não são deste formato. */
function decodificar(buffer) {
  if (!buffer || buffer.byteLength !== TAMANHO) return null;
  const v = new DataView(buffer);
  if (v.getUint32(0, true) !== MARCA || v.getUint32(4, true) !== FORMATO) return null;
  const numero = (i) => { const n = v.getFloat64(NUMEROS_EM + i * 8, true); return Number.isFinite(n) ? n : null; };
  const resumo = { t: v.getFloat64(HORA_EM, true) };
  CAMPOS.forEach((campo, i) => { resumo[campo] = numero(i); });
  const quantas = numero(CAMPOS.length);
  resumo.zonas = quantas === null ? null : Array.from({ length: Math.min(MAX_ZONAS, quantas) }, (_, i) => numero(CAMPOS.length + 1 + i));
  return resumo;
}

function createShmReader({ eventos, carregar, now = Date.now, esperar = (ms) => new Promise((r) => { setTimeout(r, ms); }), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let nativo; // undefined = ainda não carregado; null = a peça não abre neste PC
  let anel = null; // { alca, fonte }
  let abrindo = null;
  let ocioso = null;

  function peca() {
    if (nativo === undefined) { try { nativo = carregar(); } catch { nativo = null; } }
    return nativo;
  }

  function fechar() {
    clearTimer(ocioso);
    const antigo = anel;
    anel = null;
    if (!antigo) return;
    if (antigo.alca) nativo.fechar(antigo.alca);
    antigo.fonte.fechar();
  }

  /** Pede o anel ao coletor, com um nome sorteado, e abre a memória assim que ele confirma. */
  function abrir() {
    const nome = `Local\\NexoAnel-${randomUUID()}`;
    return new Promise((resolve) => {
      const novo = { alca: null, fonte: null };
      const prazo = setTimer(() => resolve(false), PRIMEIRA_MS);
      const responder = (ok) => { clearTimer(prazo); resolve(ok); };
      anel = novo;
      novo.fonte = eventos.abrir({
        anel: nome,
        aoLer: (lida) => {
          if (anel !== novo || novo.alca || lida.nome !== nome) return;
          novo.alca = lida.ok ? nativo.abrir(nome) : null;
          responder(Boolean(novo.alca));
        },
        aoSair: () => { if (anel === novo) fechar(); responder(false); }
      });
    });
  }

  const agora = () => {
    const resumo = anel?.alca ? decodificar(nativo.ler(anel.alca)) : null;
    return resumo && Math.abs(now() - resumo.t) < VELHA_MS ? resumo : null;
  };

  async function lerDeNovo() {
    fechar();
    if (await abrir()) {
      const limite = now() + PRIMEIRA_MS;
      do {
        const resumo = agora();
        if (resumo) return resumo;
        await esperar(100);
      } while (now() < limite);
    }
    fechar();
    return null;
  }

  async function ler() {
    if (!eventos?.disponivel() || !peca()) return null;
    clearTimer(ocioso);
    const resumo = agora() || await (abrindo ||= lerDeNovo().finally(() => { abrindo = null; }));
    clearTimer(ocioso);
    ocioso = setTimer(fechar, OCIOSO_MS);
    ocioso?.unref?.();
    return resumo;
  }

  return { ler, fechar };
}

module.exports = { createShmReader, decodificar, CAMPOS, TAMANHO };
