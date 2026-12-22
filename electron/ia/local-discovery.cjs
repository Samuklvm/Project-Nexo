/*
 * IA local sem configurar nada (A2-p1, fatia 18.5): acha o Ollama, o LM Studio ou o llama.cpp que a pessoa já roda.
 *
 *  - Sonda só este PC (127.0.0.1), nas portas 11434, 1234 e 8080, com 250 ms de limite. Não instala nem abre nada.
 *  - O que achar entra no fim da fila, como o endereço digitado à mão, mas só enquanto estiver no ar: nada é gravado.
 *  - Só responde ao que a pessoa pergunta. O trabalho de fundo do Cortex não usa a IA achada sozinha: ela ocuparia a placa
 *    de vídeo sem ninguém ter pedido (ligar o endereço em Ajustes, Conexões libera).
 *  - "Local" é local mesmo: o Ollama também lista modelos que rodam na nuvem dele (remote_host, ou nome com ":cloud");
 *    esses ficam de fora (discovery-api.cjs e src/ia/providers).
 *  - Quem desconecta a IA local não a vê voltar sozinha: vale até conectar de novo.
 */
const { PLATAFORMAS } = require('./discovery-api.cjs');

const SERVIDORES = ['ollama', 'lmstudio', 'llamacpp'].map((id) => PLATAFORMAS.find((p) => p.id === id));
const VALE_MS = 10 * 60000; // sonda de novo depois disso

/** O primeiro servidor deste PC com algum modelo. -> { id, nome, url, modelos } | null */
async function sondar(discovery) {
  const lidos = await Promise.all(SERVIDORES.map((p) => discovery.ler(p)));
  const i = lidos.findIndex((r) => r.estado === 'ok' && r.modelos.length > 0);
  if (i < 0) return null;
  return { id: SERVIDORES[i].id, nome: SERVIDORES[i].nome, url: new URL(SERVIDORES[i].modelos).origin, modelos: lidos[i].modelos };
}

/** Parte de electron/ia.cjs: ctx.acharLocal() liga e desliga a IA local achada. */
function instalar(ctx) {
  const { QUEUE, discovery, keys, now, provPub } = ctx;
  const LOCAL = QUEUE.find((p) => p.local);
  let ultima = -Infinity;
  let andando = null;

  async function procurar() {
    const achado = await sondar(discovery).catch(() => null);
    ultima = now();
    const atual = keys[LOCAL.id];
    if ((atual && !atual.auto) || ctx.pub.localAuto === false) return; // a pessoa mudou algo enquanto sondava
    if (!achado) { if (atual) delete keys[LOCAL.id]; return; }
    keys[LOCAL.id] = { key: achado.url, auto: true, nome: achado.nome, connectedAt: atual && atual.key === achado.url ? atual.connectedAt : now() };
    Object.assign(provPub(LOCAL.id), { models: { at: now(), list: achado.modelos.map((id) => ({ id })) }, limited: {}, pausedUntil: 0 });
  }
  async function acharLocal() {
    const atual = keys[LOCAL.id];
    if (ctx.pub.localAuto === false || (atual && !atual.auto) || now() - ultima < VALE_MS) return;
    andando ||= procurar().finally(() => { andando = null; });
    await andando;
  }
  /** O servidor achado parou de responder: sai da fila, e a próxima pergunta procura de novo. */
  function perderLocal() {
    if (keys[LOCAL.id] && keys[LOCAL.id].auto) delete keys[LOCAL.id];
    ultima = -Infinity;
  }
  Object.assign(ctx, { acharLocal, perderLocal });
}

module.exports = { instalar, sondar, VALE_MS };
