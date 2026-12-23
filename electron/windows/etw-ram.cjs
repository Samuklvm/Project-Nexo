/*
 * O vigia de travadas do Windows (v0.11.20, fatia 20.1, itens 1 a 7): com um jogo na frente, traz para as marcas da
 * Caixa-Preta o que o Windows contou naquele instante. Nada passa pelo disco.
 *
 *  - O serviço do Nexo ouve os eventos do Windows na memória dele e devolve só as marcas prontas
 *    (privilege-host/VigiaDeTravadas.cs). O pedido se repete a cada 10 s para ele saber que ainda precisamos: 30 s sem
 *    pedido e ele para sozinho. Na hora de uma travada, colher() espera o que o Windows ainda não entregou (até 2,5 s) antes de a resposta ser montada.
 *  - Quando o programa da frente para de responder, ou os quadros dele param de chegar, o coletor do Nexo pergunta ao
 *    Windows por quem ele espera (sensor-host/WctProbe.cs).
 *  - O pulso do PC diz se a pausa foi do PC inteiro (pulso-100hz.cjs).
 *
 * Santuário (item 16): nenhum processo é aberto e nada é preso a outro programa. O serviço mede o próprio gasto e larga a
 * parte mais cara; o coletor é medido pela sonda, e gasto(cpu) desliga o pulso até o fim do jogo se passar do teto.
 *
 * Sem o serviço instalado, a primeira parte não existe e o resto segue. createEtwRam({ pedir, eventos, marcas, pulso, now }) →
 *   { entrar(pid), sair(), fechar(), armar(), colher(), quadros(total), gasto(cpu), ligado(), estado() }
 *   pedir: (args) => o verbo "stutter-watch"; eventos: () => electron/win-events-s1.cjs, ou null
 */
'use strict';

const PEDIR_CADA_MS = 10000;
const COLHER_MS = 4000; // a pessoa clicou em "Travou agora!": a resposta não espera mais que isso
const DESISTE_MS = 10 * 60000;
const TETO_CPU = 0.5; // % do processador inteiro, o mesmo teto do serviço
const SEGUIDAS = 3;
const MUDO = 2; // segundos seguidos sem quadro novo
const PAROU_HA_MS = 3000; // o coletor só percebe depois de a janela ficar um tempo sem responder
/** O que o próprio Nexo abre para medir não é "um programa abriu na hora da travada". */
const DO_NEXO = /^(?:nexo[ .]|presentmon|nvidia-smi\.exe$|reg\.exe$|conhost\.exe$)/i;

function createEtwRam({ pedir, eventos = () => null, marcas, pulso = null, now = Date.now, setTimer = setInterval, clearTimer = clearInterval }) {
  let relogio = null;
  let jogo = 0;
  let desde = 0;
  let desistiuEm = -Infinity;
  let andando = null;
  let ouvinte = null;
  let ultimo = null;
  let conta = { total: 0, paradas: 0 };
  let caras = 0;

  function lerPulso() { for (const p of pulso?.colher() ?? []) marcas.marcar({ tipo: 'pc-parou', ...p }); }

  function guardar(r) {
    // O serviço recomeçou (ele caiu, ou parou por falta de pedido): a contagem dele volta ao zero.
    desde = Number(r.n) || 0;
    ultimo = { eventos: Number(r.eventos) || 0, perdidos: Number(r.perdidos) || 0, cpu: Number(r.cpu) || 0, leve: r.leve === true, entrega: Number(r.entrega) || 0, pior: r.pior || null };
    for (const m of Array.isArray(r.marcas) ? r.marcas : []) {
      if (m?.tipo === 'programa' && DO_NEXO.test(String(m.quem))) continue;
      marcas.marcar({ tipo: String(m?.tipo), de: Number(m?.de), at: Number(m?.at), valor: Number(m?.valor), quem: m?.quem ?? null });
    }
  }
  async function umPedido(agora) {
    if (now() - desistiuEm < DESISTE_MS) return;
    try {
      const r = await pedir({ on: true, pid: jogo, since: desde, ...(agora ? { now: true } : {}) });
      // Saiu do jogo com o pedido no caminho: o "pare" pode ter chegado antes dele.
      if (relogio) guardar(r); else void parar();
    } catch { desistiuEm = now(); }
  }
  /** Um pedido por vez: quem chega no meio espera a vez, porque o que está andando pode ter lido antes da travada. */
  function trazer(agora = false) {
    const antes = andando;
    const este = (async () => { await antes; if (relogio) await umPedido(agora); })();
    andando = este;
    void este.then(() => { if (andando === este) andando = null; });
    return este;
  }
  const parar = () => pedir({ on: false }).catch(() => {});

  function ouvir() {
    const fonte = eventos();
    if (ouvinte || !fonte?.disponivel()) return;
    ouvinte = fonte.abrir({
      espera: true,
      aoLer: ({ pid, quem, ciclo }) => {
        if (pid !== jogo || !(quem || ciclo)) return;
        marcas.marcar({ tipo: quem ? 'travado-por' : 'impasse', de: now() - PAROU_HA_MS, at: now(), valor: null, quem: quem || null });
      },
      aoSair: () => { ouvinte = null; }
    });
  }

  return {
    armar() {},
    entrar(pid) {
      if (Number.isInteger(pid) && pid > 4) jogo = pid;
      ouvir();
      if (relogio) return;
      marcas.comecar();
      desde = 0;
      conta = { total: 0, paradas: 0 };
      caras = 0;
      pulso?.abrir();
      relogio = setTimer(() => { lerPulso(); void trazer(); }, PEDIR_CADA_MS);
      relogio?.unref?.();
      void trazer();
    },
    sair() {
      if (!relogio) return;
      clearTimer(relogio);
      relogio = null;
      jogo = 0;
      pulso?.fechar();
      ouvinte?.fechar();
      ouvinte = null;
      if (!andando && now() - desistiuEm >= DESISTE_MS) void parar();
    },
    fechar() { this.sair(); },
    /** As marcas até agora. Nunca lança e nunca segura mais que COLHER_MS. */
    async colher() {
      if (!relogio) return;
      lerPulso();
      let prazo;
      await Promise.race([trazer(true), new Promise((resolve) => { prazo = setTimeout(resolve, COLHER_MS); })]);
      clearTimeout(prazo);
    },
    /** O medidor de FPS conta os quadros a cada segundo: parados, o jogo travou agora, e ainda dá para ver por quem ele espera. */
    quadros(total) {
      conta = total > 0 && total === conta.total ? { total, paradas: conta.paradas + 1 } : { total, paradas: 0 };
      if (conta.paradas === MUDO && jogo) ouvinte?.perguntar(jogo);
    },
    gasto(cpu) {
      caras = Number(cpu) > TETO_CPU ? caras + 1 : 0;
      if (relogio && caras === SEGUIDAS) pulso?.fechar();
    },
    ligado: () => relogio !== null,
    estado: () => ultimo
  };
}

module.exports = { createEtwRam, PEDIR_CADA_MS, COLHER_MS };
