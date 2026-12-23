/*
 * O orçamento das IAs grátis para o trabalho de fundo (v0.11.19, fatia 19.1). O Cortex pensa o dia inteiro, então a
 * pergunta deixou de ser "quantos pensamentos por dia" e virou "quanto dá para usar sem fazer falta para a pessoa".
 *
 *  - Cada resposta (da Conversa ou do fundo) conta nas janelas do modelo: pedidos por minuto e por dia, tokens por
 *    minuto e por dia. O fundo só entra se, depois dele, ainda sobrar a parte da pessoa em cada limite.
 *  - A parte dela é aprendida (fatia 19.3): o dia de maior uso dela nos últimos 14, com uma folga de 25%, sempre entre
 *    metade e 90% do limite. Quem conversa muito perde menos cota para o Cortex; quem não conversa cede a metade.
 *  - Os limites abaixo são um ponto de partida prudente: o que o provedor informa nos cabeçalhos, ou o OpenRouter no
 *    /key, vale mais. Provedor que limita a conta inteira conta junto todos os modelos dele.
 *  - Rodízio: o próximo pensamento vai para quem está com a menor fração usada, para nenhum modelo levar tudo sozinho.
 *
 * Conferidos em 22/12/2026: OpenRouter (documentação oficial: 20 por minuto; 50 por dia, ou 1.000 com 10 créditos) e
 * Groq (a tabela oficial: 10 por minuto, 100 por dia, 8 mil tokens por minuto e 200 mil por dia, por modelo). Gemini,
 * NVIDIA, Cloudflare, Mistral e Z.ai não publicam número fixo: aqui vale o menor valor achado, e o 429 deles manda parar.
 */
'use strict';

const MIN = 60000;
const DAY = 24 * 60 * MIN;
const PARTE_DELA = 0.5; // metade de cada limite é sempre da pessoa
const PARTE_MAX = 0.9;
const PARTE_DO_APOIO = 0.8; // o trabalho de apoio a um pedido dela usa até aqui (governador.cjs, P1)
const FOLGA_DELA = 1.25;
const DIAS_DELA = 14;

const LIMITES = Object.freeze({
  openrouter: Object.freeze({ por: 'conta', rpm: 20, rpd: 50 }),
  groq: Object.freeze({ por: 'modelo', rpm: 10, rpd: 100, tpm: 8000, tpd: 200000 }),
  nvidia: Object.freeze({ por: 'conta', rpm: 20, rpd: 500 }),
  cloudflare: Object.freeze({ por: 'conta', rpm: 20, rpd: 60 }),
  zai: Object.freeze({ por: 'modelo', rpm: 5, rpd: 200 }),
  gemini: Object.freeze({ por: 'modelo', rpm: 5, rpd: 20, tpm: 125000 }),
  mistral: Object.freeze({ por: 'conta', rpm: 10, rpd: 300 })
});
/** Provedor que não está na lista (ou a IA do próprio PC): sem limite conhecido. */
const SEM_LIMITE = Object.freeze({ por: 'conta' });

/** O dia do limite: meia-noite UTC; no Google, a do Pacífico (sem o horário de verão, uma hora de folga). */
const deslocamento = (provedor) => (provedor === 'gemini' ? 8 * 60 * MIN : 0);
const diaDe = (provedor, t) => Math.floor((t - deslocamento(provedor)) / DAY);
const viraEm = (provedor, t) => (diaDe(provedor, t) + 1) * DAY + deslocamento(provedor);

function criarOrcamentoFundo({ now = Date.now, estado = null, uso = null } = {}) {
  const dias = new Map(); // chave -> { dia, pedidos, tokens }
  const dela = new Map(); // chave -> { dia: pedidos que a pessoa fez naquele dia }
  const minutos = new Map(); // chave -> [{ at, tokens }] do último minuto
  const informados = new Map(); // provedor (ou provedor|modelo) -> { rpd?, tpm? } que o provedor disse

  const limitesDe = (provedor) => LIMITES[provedor] || SEM_LIMITE;
  const chaveDe = (provedor, modelo) => (limitesDe(provedor).por === 'modelo' ? `${provedor}|${modelo}` : provedor);
  function limite(provedor, modelo) {
    return { ...limitesDe(provedor), ...informados.get(chaveDe(provedor, modelo)) };
  }
  function doDia(provedor, modelo) {
    const r = dias.get(chaveDe(provedor, modelo));
    return r && r.dia === diaDe(provedor, now()) ? r : { pedidos: 0, tokens: 0 };
  }
  function doMinuto(provedor, modelo) {
    const chave = chaveDe(provedor, modelo);
    const vivos = (minutos.get(chave) || []).filter((x) => now() - x.at < MIN);
    if (vivos.length) minutos.set(chave, vivos); else minutos.delete(chave);
    return { pedidos: vivos.length, tokens: vivos.reduce((s, x) => s + x.tokens, 0) };
  }

  /** A parte da pessoa neste limite, de 0,5 a 0,9, pelo dia em que ela mais usou. */
  function parteDela(provedor, modelo) {
    const { rpd } = limite(provedor, modelo);
    const hoje = diaDe(provedor, now());
    const usos = Object.entries(dela.get(chaveDe(provedor, modelo)) || {}).filter(([d]) => hoje - Number(d) < DIAS_DELA).map(([, n]) => n);
    if (!rpd || !usos.length) return PARTE_DELA;
    return Math.min(PARTE_MAX, Math.max(PARTE_DELA, (Math.max(...usos) * FOLGA_DELA) / rpd));
  }

  /** Um pedido saiu para este modelo (deu certo ou não: os provedores contam os dois). pessoa: foi ela quem pediu. */
  function registrar(provedor, modelo, tokens = 0, { pessoa = false } = {}) {
    const chave = chaveDe(provedor, modelo);
    if (pessoa) {
      const hoje = diaDe(provedor, now());
      const vivos = Object.entries(dela.get(chave) || {}).filter(([d]) => hoje - Number(d) < DIAS_DELA);
      dela.set(chave, { ...Object.fromEntries(vivos), [hoje]: ((dela.get(chave) || {})[hoje] || 0) + 1 });
    }
    const n = Math.max(0, Math.round(Number(tokens) || 0));
    const d = doDia(provedor, modelo);
    dias.set(chave, { dia: diaDe(provedor, now()), pedidos: d.pedidos + 1, tokens: d.tokens + n });
    doMinuto(provedor, modelo);
    minutos.set(chave, [...(minutos.get(chave) || []), { at: now(), tokens: n }]);
  }
  /** O provedor disse o limite dele. OpenRouter: { rpd, usados }; os outros: { rpd, tpm } dos cabeçalhos. */
  function informar(provedor, modelo, { rpd, tpm, usados } = {}) {
    const chave = chaveDe(provedor, modelo);
    const novo = { ...informados.get(chave) };
    if (Number(rpd) > 0) novo.rpd = Number(rpd);
    if (Number(tpm) > 0) novo.tpm = Number(tpm);
    informados.set(chave, novo);
    if (Number(usados) > doDia(provedor, modelo).pedidos) dias.set(chave, { dia: diaDe(provedor, now()), pedidos: Number(usados), tokens: doDia(provedor, modelo).tokens });
  }

  /** A maior fração usada entre os limites do dia (0 = nada, 1 = acabou). */
  function usado(provedor, modelo) {
    const l = limite(provedor, modelo);
    const d = doDia(provedor, modelo);
    return Math.max(l.rpd ? d.pedidos / l.rpd : 0, l.tpd ? d.tokens / l.tpd : 0);
  }
  /** O fundo pode mandar um pedido deste tamanho agora, deixando a parte da pessoa inteira? apoio: a parte do P1. */
  function pode(provedor, modelo, tokens = 0, { apoio = false } = {}) {
    const l = limite(provedor, modelo);
    const d = doDia(provedor, modelo);
    const m = doMinuto(provedor, modelo);
    const parte = apoio ? PARTE_DO_APOIO : 1 - parteDela(provedor, modelo);
    const cabe = (teto, feito, mais) => !teto || feito + mais <= teto * parte + 1e-9;
    return cabe(l.rpd, d.pedidos, 1) && cabe(l.tpd, d.tokens, tokens) && cabe(l.rpm, m.pedidos, 1) && cabe(l.tpm, m.tokens, tokens);
  }
  /** Quantos pedidos de fundo ainda cabem hoje neste modelo (Infinity = sem limite conhecido). */
  function sobra(provedor, modelo, tokensPorPedido = 2200) {
    const l = limite(provedor, modelo);
    const d = doDia(provedor, modelo);
    const parte = 1 - parteDela(provedor, modelo) + 1e-9;
    const pedidos = l.rpd ? l.rpd * parte - d.pedidos : Infinity;
    const tokens = l.tpd ? (l.tpd * parte - d.tokens) / tokensPorPedido : Infinity;
    return Math.max(0, Math.floor(Math.min(pedidos, tokens)));
  }
  /**
   * A folga do dia somando os modelos disponíveis: [{ provedor, modelo }] -> { ciclos, viraEm }. viraEm é a hora do
   * próximo dia do primeiro limite que vira. Modelos da mesma conta contam uma vez só.
   */
  function folga(lista = []) {
    const vistas = new Set();
    let ciclos = 0;
    let vira = Infinity;
    for (const { provedor, modelo } of lista) {
      const chave = chaveDe(provedor, modelo);
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      ciclos += sobra(provedor, modelo);
      vira = Math.min(vira, viraEm(provedor, now()));
    }
    return { ciclos: Math.min(ciclos, 100000), viraEm: Number.isFinite(vira) ? vira : now() + DAY };
  }
  /** Do menos usado hoje ao mais usado; empate fica na ordem que chegou (a do roteador). */
  function rodizio(lista, de = (x) => x) {
    return lista.map((x, i) => ({ x, i, u: usado(de(x).provedor, de(x).modelo) })).sort((a, b) => a.u - b.u || a.i - b.i).map(({ x }) => x);
  }

  function snapshot() {
    return Object.fromEntries([...dias].filter(([chave, r]) => r.dia === diaDe(chave.split('|')[0], now())));
  }
  function carregar(obj) {
    for (const [chave, r] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
      if (r && r.dia === diaDe(chave.split('|')[0], now()) && r.pedidos >= 0) dias.set(chave, { dia: r.dia, pedidos: Number(r.pedidos) || 0, tokens: Number(r.tokens) || 0 });
    }
  }
  carregar(estado);
  for (const [chave, dias14] of Object.entries(uso && typeof uso === 'object' ? uso : {})) {
    const bons = Object.entries(dias14 && typeof dias14 === 'object' ? dias14 : {}).filter(([d, n]) => Number.isInteger(Number(d)) && Number(n) > 0);
    if (bons.length) dela.set(chave, Object.fromEntries(bons.map(([d, n]) => [d, Number(n)])));
  }
  return { registrar, informar, usado, pode, parteDela, sobra, folga, rodizio, snapshot, usoDela: () => Object.fromEntries(dela), carregar };
}

module.exports = { LIMITES, PARTE_DELA, PARTE_DO_APOIO, PARTE_MAX, criarOrcamentoFundo, diaDe, viraEm };
