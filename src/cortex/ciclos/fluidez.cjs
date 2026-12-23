/*
 * Cortex · a fluidez de uma sessão de jogo, comparada com as anteriores (v0.11.20, itens 25, 26 e 47). Só lê a memória e
 * só quando a pessoa abre o relatório.
 *
 *  - indice: a nota de regularidade dos quadros (motores/wasserstein.js).
 *  - distancia: contra o meio das últimas sessões do mesmo jogo, e o que mais pesou (tudo por igual, a variação, a cauda).
 *  - mudanca: as sessões do jogo antes e depois do último ajuste do Diário, posição por posição (motores/deslocamento.js),
 *    em porcentagem do tempo de quadro. Se houver outro jogo com sessões dos dois lados, ele serve de controle: mudou
 *    igual nele? Então pode ser o PC inteiro, e não o ajuste neste jogo.
 * Continua não provando causa: quem prova é o laboratório.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const { createDigest } = require('../raciocinio.js');
const { fluidez, meio, quantis, w2 } = require('../motores/wasserstein.js');
const { PONTOS, deslocamento, fatorial } = require('../motores/deslocamento.js');
const { DAY } = require('./comum.cjs');

const QUADROS_MIN = 2000; // menos que isso não tem 0,1% de cauda para olhar
const ULTIMAS = 10;
const JANELA = 60 * DAY;
const POR_LADO = 20;

function instalarFluidez(cerebro) {
  const { memory, safe } = cerebro;
  const jogoDe = (e) => e.data?.resumo?.gameId || e.data?.game || null;
  const distDe = (e) => { const d = e.data?.resumo?.report?.fps?.dist; return d && d.n >= QUADROS_MIN ? d : null; };
  function leitor(dist) { const digest = createDigest(100, dist); return (p) => digest.quantile(p); }
  /** Em ln(ms): a diferença entre dois lados vira porcentagem, e jogos de ritmos diferentes ficam na mesma régua. */
  const emLog = (e) => { const ler = leitor(distDe(e)); return PONTOS.map((p) => Math.log(ler(p))); };
  const emPct = (v) => (v === null ? null : 100 * (Math.exp(v) - 1));
  const linhas = (lista) => lista && lista.map((l) => ({ p: l.p, pct: emPct(l.delta), de: emPct(l.de), ate: emPct(l.ate), certo: l.certo }));

  function distancia(q, anteriores) {
    const outras = anteriores.slice(0, ULTIMAS).map((e) => quantis(leitor(distDe(e))));
    if (!outras.length) return null;
    const centro = meio(outras);
    const d = w2(q, centro);
    const comum = centro[centro.length >> 1];
    const maior = ['local', 'dispersao', 'forma'].reduce((a, k) => (d[k] > d[a] ? k : a), 'local');
    const media = (v, de) => { let s = 0; for (let i = de; i < v.length; i += 1) s += v[i]; return s / (v.length - de); };
    // Para que lado foi: a média (tudo por igual), a distância entre o lento e o rápido (variação) ou a média do pior 1%.
    const largura = (v) => v[Math.floor(v.length * 0.95)] - v[Math.floor(v.length * 0.05)];
    const pior = maior === 'local' ? media(q, 0) - media(centro, 0) : maior === 'dispersao' ? largura(q) - largura(centro) : media(q, q.length * 0.99) - media(centro, centro.length * 0.99);
    return { sessoes: outras.length, ms: d.w, pct: (100 * d.w) / comum, parte: maior, peso: d.total > 0 ? d[maior] / d.total : 0, pior: pior > 0, pctMedia: 100 * (media(q, 0) / media(centro, 0) - 1) };
  }

  function ultimoAjuste(ate) {
    return memory.events({ kind: 'diario', from: ate - JANELA, to: ate, limit: 60, order: 'desc' }).find((e) => e.data?.status === 'applied') || null;
  }
  function mudanca(sessoes, jogo, ate) {
    const ajuste = ultimoAjuste(ate);
    if (!ajuste) return null;
    const lados = (nome) => {
      const do_ = sessoes.filter((e) => jogoDe(e) === nome);
      const comeco = (e) => e.data.from ?? e.at;
      return [do_.filter((e) => e.at < ajuste.at).slice(0, POR_LADO), do_.filter((e) => comeco(e) >= ajuste.at).slice(0, POR_LADO)];
    };
    const [a0, a1] = lados(jogo).map((l) => l.map(emLog));
    if (!a0.length || !a1.length) return null;
    // O controle é o outro jogo com mais sessões no lado mais vazio dele.
    let controle = null;
    for (const nome of new Set(sessoes.map(jogoDe))) {
      if (!nome || nome === jogo) continue;
      const l = lados(nome);
      const n = Math.min(l[0].length, l[1].length);
      if (n >= 3 && (!controle || n > controle.n)) controle = { n, l, jogo: l[0][0].data.game || nome };
    }
    const dois = controle && a0.length >= 3 && a1.length >= 3 ? fatorial(a0, a1, ...controle.l.map((l) => l.map(emLog))) : null;
    return {
      titulo: String(ajuste.data.title || '').slice(0, 160), em: ajuste.at, antes: a0.length, depois: a1.length, linhas: linhas(deslocamento(a0, a1)),
      controle: dois ? { jogo: controle.jogo, linhas: linhas(dois) } : null
    };
  }

  /** O que o relatório da sessão mostra sobre a fluidez; null se ela não tem os quadros guardados. */
  function fluidezDaSessao(ev) {
    return safe('fluidez', () => {
      const dist = distDe(ev);
      if (!dist) return null;
      const q = quantis(leitor(dist));
      const { trocas = [], engasgos = null } = ev.data.resumo.report.fps;
      const base = { indice: fluidez(q), trocas, engasgos, distancia: null, mudanca: null };
      const jogo = jogoDe(ev);
      if (!jogo) return base;
      const sessoes = memory.events({ kind: 'sessao', from: ev.at - JANELA, to: ev.at, limit: 300, order: 'desc' }).filter(distDe);
      const anteriores = sessoes.filter((e) => e.id !== ev.id && jogoDe(e) === jogo);
      return { ...base, distancia: distancia(q, anteriores), mudanca: mudanca(sessoes, jogo, ev.data.from ?? ev.at) };
    }, null);
  }
  Object.assign(cerebro, { fluidezDaSessao });
}

module.exports = { instalarFluidez };
