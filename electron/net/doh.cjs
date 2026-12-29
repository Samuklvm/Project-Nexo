/*
 * Quanto cada DNS público demora pelo caminho criptografado (DoH, RFC 8484), que é o que o Windows 11 vai usar. A primeira
 * pergunta abre a conexão e não conta: depois dela, o Windows também a deixa aberta. Só leitura; vale em qualquer sistema.
 */
'use strict';

const PRAZO_MS = 2500;

/** A pergunta "qual é o IPv4 deste nome?", no formato do DNS, com o número 0 que a RFC pede. */
function pergunta(nome) {
  const partes = nome.split('.').map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p, 'ascii')]));
  return Buffer.concat([Buffer.from([0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]), ...partes, Buffer.from([0, 0, 1, 0, 1])]);
}
/** Resposta de verdade: é uma resposta, e o nome existe (0) ou não existe (3). */
const valida = (corpo) => corpo.length >= 12 && (corpo[2] & 0x80) !== 0 && [0, 3].includes(corpo[3] & 0x0f);

function createDoh({ https, randomBytes, now = () => performance.now() }) {
  const perguntar = (agent, url, nome) => new Promise((pronto) => {
    const inicio = now();
    const pedido = https.get(`${url}?dns=${pergunta(nome).toString('base64url')}`, { agent, timeout: PRAZO_MS, headers: { accept: 'application/dns-message' } }, (resposta) => {
      const partes = [];
      resposta.on('data', (parte) => { if (partes.length < 64) partes.push(parte); });
      resposta.on('error', () => pronto(null));
      resposta.on('end', () => pronto(resposta.statusCode === 200 && valida(Buffer.concat(partes)) ? now() - inicio : null));
    });
    pedido.on('timeout', () => pedido.destroy(new Error('timeout')));
    pedido.on('error', () => pronto(null));
  });

  /** → { medianMs, failures }; medianMs null quando ele não atende por aqui. */
  return async function medir(url, nomes) {
    const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      if (await perguntar(agent, url, nomes[0]) === null) return { medianMs: null, failures: nomes.length };
      const tempos = [];
      for (const nome of [...nomes, `nexo-${randomBytes(6).toString('hex')}.wikipedia.org`]) tempos.push(await perguntar(agent, url, nome)); // uma de cada vez, para medir
      const bons = tempos.filter((ms) => ms !== null).sort((a, b) => a - b);
      return { medianMs: bons.length > nomes.length / 2 ? Math.round(bons[Math.floor(bons.length / 2)]) : null, failures: tempos.length - bons.length };
    } finally { agent.destroy(); }
  };
}

module.exports = { createDoh, pergunta, valida };
