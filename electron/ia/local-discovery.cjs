/*
 * IA local sem configurar nada (A2-p1, fatia 18.5; mais programas na 19.3): acha o programa de IA que a pessoa já roda.
 *
 *  - Sonda só este PC (127.0.0.1), nas portas de fábrica do Ollama, LM Studio, llama.cpp, Jan, KoboldCpp e GPT4All, com
 *    250 ms de limite. Não instala nem abre nada.
 *  - O que achar entra no fim da fila, como o endereço digitado à mão, mas só enquanto estiver no ar: nada é gravado.
 *  - Do que achou, pergunta o tamanho dos modelos e qual já está na memória (local-capacidades.cjs). Quando ela pode
 *    trabalhar é decisão de local-quando.cjs: nunca atrapalha um jogo, e no fundo só com o PC livre.
 *  - "Local" é local mesmo: o Ollama também lista modelos que rodam na nuvem dele (remote_host, ou nome com ":cloud");
 *    esses ficam de fora (discovery-api.cjs e src/ia/providers).
 *  - Quem desconecta a IA local não a vê voltar sozinha: vale até conectar de novo.
 */
const { PLATAFORMAS } = require('./discovery-api.cjs');
const { sondarCapacidades, tamanhoDe } = require('./local-capacidades.cjs');
const Quando = require('./local-quando.cjs');

const SERVIDORES = ['ollama', 'lmstudio', 'llamacpp', 'jan', 'koboldcpp', 'gpt4all'].map((id) => PLATAFORMAS.find((p) => p.id === id));
const VALE_MS = 10 * 60000; // sonda de novo depois disso
const NADA = Object.freeze({ programa: null, precisaChave: false, modelos: new Map() });

/** O primeiro servidor deste PC com algum modelo. -> { id, nome, url, modelos } | null */
async function sondar(discovery) {
  const lidos = await Promise.all(SERVIDORES.map((p) => discovery.ler(p)));
  const i = lidos.findIndex((r) => r.estado === 'ok' && r.modelos.length > 0);
  if (i < 0) return null;
  return { id: SERVIDORES[i].id, nome: SERVIDORES[i].nome, url: new URL(SERVIDORES[i].modelos).origin, modelos: lidos[i].modelos };
}

/** Parte de electron/ia.cjs: ctx.acharLocal() liga e desliga a IA local achada. */
function instalar(ctx) {
  const { QUEUE, discovery, estadoPC, fetch, keys, log, now, provPub } = ctx;
  const LOCAL = QUEUE.find((p) => p.local);
  let ultima = -Infinity;
  let andando = null;
  let sabido = { ...NADA, url: null, em: -Infinity }; // o que se sabe do programa que atende agora
  const minha = () => keys[LOCAL.id] || null;

  async function procurar() {
    const achado = await sondar(discovery).catch(() => null);
    ultima = now();
    const atual = minha();
    if ((atual && !atual.auto) || ctx.pub.localAuto === false) return; // a pessoa mudou algo enquanto sondava
    if (!achado) { if (atual) delete keys[LOCAL.id]; return; }
    keys[LOCAL.id] = { key: achado.url, auto: true, nome: achado.nome, connectedAt: atual && atual.key === achado.url ? atual.connectedAt : now() };
    Object.assign(provPub(LOCAL.id), { models: { at: now(), list: achado.modelos.map((id) => ({ id })) }, limited: {}, pausedUntil: 0 });
  }
  /** O programa, os tamanhos e o que está na memória. Vale 10 min, como a sonda. */
  async function conhecer() {
    const url = minha()?.key;
    if (!url || (sabido.url === url && now() - sabido.em < VALE_MS)) return;
    sabido = { ...((await sondarCapacidades(fetch, url)) || NADA), url, em: now() };
  }
  async function acharLocal() {
    const atual = minha();
    const procura = ctx.pub.localAuto !== false && !(atual && !atual.auto) && now() - ultima >= VALE_MS;
    if (!procura && !atual) return;
    andando ||= (procura ? procurar() : Promise.resolve()).then(conhecer).finally(() => { andando = null; });
    await andando;
  }
  /** O servidor achado parou de responder: sai da fila, e a próxima pergunta procura de novo. */
  function perderLocal() {
    if (minha()?.auto) delete keys[LOCAL.id];
    ultima = -Infinity;
    sabido = { ...NADA, url: null, em: -Infinity };
  }

  /** O que se sabe do programa conectado agora (null antes da primeira sonda). */
  const localAgora = () => (minha() && sabido.url === minha().key ? sabido : null);
  const daquele = (id) => localAgora()?.modelos.get(id) || { id, b: tamanhoDe(id), carregado: false };
  const pc = () => { try { return estadoPC(); } catch (e) { log('ia', e); return null; } };
  /** A IA deste PC pode trabalhar agora? -> { pode, motivo } */
  const localPode = (fundo = false) => Quando.quando(pc(), { auto: minha()?.auto === true, fundo, semCota: fundo && ctx.semCotaNaNuvem() });
  const localCabe = (id) => Quando.cabe(daquele(id), pc(), { auto: minha()?.auto === true });
  /** Há uma IA neste PC, mas agora não é hora dela. */
  const localEspera = (fundo) => Boolean(minha()) && !localPode(fundo).pode;
  /** Para o Raio-X: o programa deste PC e o que ele tem na memória. null: nenhum conectado, ou ainda não perguntei a ele. */
  function localResumo() {
    const s = localAgora();
    if (!s) return null;
    const lista = ctx.freeOf(LOCAL);
    const cabem = lista.map((m) => ({ modelo: m.name, plano: ctx.planoLocal(m.id) })).find((x) => x.plano && !x.plano.folgada);
    return {
      nome: PLATAFORMAS.find((p) => p.id === s.programa)?.nome || LOCAL.name, modelos: lista.length, carregados: lista.filter((m) => daquele(m.id).carregado).map((m) => m.name).slice(0, 3),
      placa: cabem ? { modelo: cabem.modelo, conversa: cabem.plano.opcoes.num_ctx, ...cabem.plano } : null, devolvida: ctx.placaDevolvida()
    };
  }
  /** A ordem dos modelos daqui: sem nada lido do programa, fica a que ele mandou. */
  function ordemLocal(lista) {
    if (!localAgora()?.modelos.size) return lista;
    return Quando.emOrdem(lista.map((m) => ({ ...m, ...daquele(m.id) }))).map(({ b: _b, carregado: _c, ...m }) => m);
  }
  Object.assign(ctx, { acharLocal, localAgora, localCabe, localEspera, localPode, localResumo, ordemLocal, perderLocal });
}

module.exports = { instalar, sondar, VALE_MS };
