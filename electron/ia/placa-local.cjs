/*
 * A IA deste PC e a placa de vídeo (v0.11.20, fatia 20.4, item 61): junta a conta do que cabe (vram-planner.cjs) com o
 * Ollama (ollama-nativo.cjs) e devolve a placa quando um jogo abre.
 *
 *  - Jogo na frente: cada modelo que o Ollama tem na placa recebe o pedido de sair (keep_alive: 0). Se alguém está no meio
 *    de uma resposta, ele termina antes. Quem precisar do modelo depois só espera ele abrir de novo.
 *  - Um modelo que a pessoa mandou ficar para sempre não sai: há jogos que conversam com uma IA local. E o mesmo modelo só
 *    é tirado uma vez a cada meia hora: se voltou, é porque alguém está usando.
 *  - Travou saindo por 8 s? O Nexo só encerra se foi ele que abriu o modelo, e só o processo do modelo, nunca o Ollama.
 *  - Quem desligou a IA local no Nexo não tem nada mexido.
 */
'use strict';

const { criarOllama } = require('./ollama-nativo.cjs');

const FABRICA = 'http://127.0.0.1:11434';
const TRAVOU_MS = 8000;
const CONFERE_MS = 1000;
const DE_NOVO_MS = 30 * 60000;
const PARA_SEMPRE_MS = 24 * 3600000; // sair só daqui a mais de um dia: foi a pessoa que pediu para ficar

function instalar(ctx) {
  const { encerrarTravado, fetch, keys, load, log, memoriaDaPlaca, now, streamChat } = ctx;
  const ollama = criarOllama({ fetch, placa: memoriaDaPlaca });
  const tirados = new Map(); // modelo -> quando
  let ultima = null; // { em, bytes, modelos }: o que a tela conta
  let andando = null;
  const esperar = ctx.esperar || ((ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); }));
  const LOCAL = ctx.QUEUE.find((p) => p.local);
  const minha = () => keys[LOCAL.id] || null;

  ctx.streamChat = (pedido, opcoes) => {
    if (!opcoes?.to?.local || ctx.localAgora()?.programa !== 'ollama') return streamChat(pedido, opcoes);
    const base = keys[opcoes.to.id].key;
    return streamChat(pedido, { ...opcoes, enviar: (corpo, sinal) => ollama.enviar(base, corpo, sinal) });
  };

  const naPlaca = async (base) => ((await ollama.json(base, '/api/ps'))?.models || []).filter((m) => m?.size_vram > 0).map((m) => ({ id: m.name || m.model, bytes: m.size_vram, sai: Date.parse(m.expires_at) }));

  async function tirar(base) {
    const t = now();
    const alvo = (await naPlaca(base)).filter((m) => !(m.sai - t > PARA_SEMPRE_MS) && !(t - tirados.get(m.id) < DE_NOVO_MS));
    if (!alvo.length) return null;
    await Promise.all(alvo.map((m) => { tirados.set(m.id, t); return ollama.json(base, '/api/generate', { model: m.id, keep_alive: 0 }).catch(() => null); }));
    let ficou = alvo;
    for (let passou = 0; ficou.length && passou < TRAVOU_MS; passou += CONFERE_MS) {
      await esperar(CONFERE_MS); // eslint-disable-line no-await-in-loop -- confere de segundo em segundo
      const vivos = new Set((await naPlaca(base).catch(() => [])).map((m) => m.id)); // eslint-disable-line no-await-in-loop
      ficou = ficou.filter((m) => vivos.has(m.id));
    }
    if (ficou.length === 1 && ollama.abriu(ficou[0].id) && ctx.governo.estado().naFrente === 0) {
      const encerrou = await encerrarTravado().catch((e) => { log('ia', e); return false; });
      log('ia', `placa-local: modelo travado, ${encerrou ? 'encerrado' : 'mantido'}`, 'aviso');
      if (encerrou) ficou = [];
    }
    const sairam = alvo.filter((m) => !ficou.includes(m));
    for (const m of sairam) ollama.esquecer(m.id);
    if (sairam.length) ultima = { em: now(), bytes: sairam.reduce((n, m) => n + m.bytes, 0), modelos: sairam.map((m) => m.id).slice(0, 3) };
    return ultima;
  }
  /** Um jogo chegou à frente. Nunca lança: sem Ollama neste PC, não há o que fazer. */
  function jogoAbriu() {
    andando ||= (async () => {
      await load();
      ctx.governo.soltarLocal();
      const programa = ctx.localAgora()?.programa;
      if (ctx.pub.localAuto === false || (minha() && programa && programa !== 'ollama')) return null;
      return tirar(programa === 'ollama' ? minha().key : FABRICA);
    })().catch(() => null).finally(() => { andando = null; });
    return andando;
  }
  Object.assign(ctx, { jogoAbriu, planoLocal: ollama.plano, placaDevolvida: () => ultima });
}

module.exports = { instalar };
