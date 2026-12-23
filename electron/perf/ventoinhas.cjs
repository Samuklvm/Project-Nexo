/*
 * A placa de vídeo mais fria enquanto o jogo está aberto (v0.11.20, item 64). Quem mexe nas ventoinhas é o serviço de
 * ajustes (privilege-host/Ventoinhas.cs), com a curva e as travas de lá. O app só repete o pedido: parou de pedir por 30 s,
 * o serviço devolve as ventoinhas ao controle da placa sozinho.
 *
 *   createVentoinhas({ pedir, ligado, ocupado, aoMudar }) → { comecou(jogo), terminou(), ultimo() }
 *     pedir(on) → a resposta do verbo gpu-fans: { ok, motivo, calor, giro }
 *     resumo    → { nome, em, aberto, motivo, calor, giro, pico }: calor em °C, giro em %; pico é o maior giro pedido no jogo
 *     motivo    → null cuidando; sem-nvidia, driver-antigo, sem-ventoinha, outro-programa, sem-leitura, negado, sem-servico ou
 *                 medindo (um teste do Nexo está medindo o PC)
 */
'use strict';

const PASSO_MS = 10000;
const FALHAS = 3;
/** Não muda enquanto este jogo estiver aberto: não adianta perguntar de novo. */
const DEFINITIVOS = new Set(['sem-nvidia', 'driver-antigo', 'sem-ventoinha', 'sem-servico']);

function createVentoinhas({ pedir, ligado = () => false, ocupado = () => false, aoMudar = () => {}, agora = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let vez = 0; // a cada jogo, para uma resposta atrasada não mexer no jogo seguinte
  let relogio = null;
  let resumo = null;
  let falhas = 0;

  const anotar = (novo) => { resumo = { ...resumo, ...novo }; aoMudar(resumo); };
  const parar = () => { vez += 1; clearTimer(relogio); relogio = null; };

  async function passo(minha) {
    const medindo = ocupado();
    const r = await pedir(!medindo).catch(() => null);
    if (minha !== vez) return; // o jogo fechou nesse meio-tempo, e o pedido de devolver já foi
    falhas = r ? 0 : falhas + 1;
    if (r && !medindo) anotar({ motivo: r.motivo ?? null, calor: r.calor ?? null, giro: r.giro ?? null, pico: Math.max(resumo.pico, r.giro ?? 0) });
    else if (medindo && resumo.motivo !== 'medindo') anotar({ motivo: 'medindo', calor: null, giro: null });
    if (falhas >= FALHAS) anotar({ motivo: 'sem-servico', calor: null, giro: null });
    if (DEFINITIVOS.has(resumo.motivo)) return;
    relogio = setTimer(() => { void passo(minha); }, PASSO_MS);
    relogio?.unref?.();
  }

  async function terminou() {
    if (!resumo?.aberto) return;
    const mexeu = !DEFINITIVOS.has(resumo.motivo);
    parar();
    anotar({ aberto: false });
    if (mexeu) await pedir(false).catch(() => null); // sem resposta: o prazo do serviço cuida
  }

  return {
    async comecou(jogo) {
      if (!ligado() || !jogo?.pid) return;
      if (resumo?.aberto) await terminou();
      parar();
      falhas = 0;
      resumo = { nome: jogo.name || '', em: agora(), aberto: true, motivo: null, calor: null, giro: null, pico: 0 };
      await passo(vez);
    },
    terminou,
    ultimo: () => resumo
  };
}

module.exports = { DEFINITIVOS, PASSO_MS, createVentoinhas };
