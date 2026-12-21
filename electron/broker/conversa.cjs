/*
 * O lado do app na conversa com o serviço do Nexo (v0.11.18, item 59). O outro lado é privilege-host/Protocolo.cs.
 *
 *  - abrir(publica) → { ola, receber(linha) → { host } , pedir(corpo) → linha, ler(linha) → corpo }
 *
 * `publica` é a chave do serviço instalado, lida de HKLM (onde só administrador grava): sem a assinatura certa, quem
 * respondeu no pipe não é o serviço, e nada é pedido a ele. Depois, cada mensagem leva um contador e um HMAC.
 */
'use strict';

const crypto = require('node:crypto');

const VERSAO = 1;
const CONTEXTO = Buffer.from('nexo-broker-v1', 'utf8');
const CURVA = 'prime256v1';

const bytes = (texto, tamanho) => {
  const lido = Buffer.from(String(texto || ''), 'base64');
  if (lido.length !== tamanho) throw new Error('resposta do serviço em formato desconhecido');
  return lido;
};

/** Ponto P-256 sem compressão (65 bytes) → chave que o verify aceita. */
function chavePublica(ponto) {
  const jwk = { kty: 'EC', crv: 'P-256', x: ponto.subarray(1, 33).toString('base64url'), y: ponto.subarray(33, 65).toString('base64url') };
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

function abrir(publica) {
  const servico = chavePublica(bytes(publica, 65));
  const minha = crypto.createECDH(CURVA);
  const pub = minha.generateKeys();
  const nonce = crypto.randomBytes(32);
  let chave = null;
  let enviadas = 0;
  let recebidas = 0;
  const mac = (lado, n, corpo) => crypto.createHmac('sha256', chave).update(`${lado}|${n}|${corpo}`, 'utf8').digest();

  return {
    ola: JSON.stringify({ v: VERSAO, pub: pub.toString('base64'), nonce: nonce.toString('base64') }),
    receber(linha) {
      const r = JSON.parse(linha);
      if (r.v !== VERSAO) throw new Error('o serviço do Nexo é de outra versão');
      const pubDele = bytes(r.pub, 65);
      const nonceDele = bytes(r.nonce, 32);
      const assinado = Buffer.concat([CONTEXTO, pub, nonce, pubDele, nonceDele]);
      if (!crypto.verify('sha256', assinado, { key: servico, dsaEncoding: 'ieee-p1363' }, bytes(r.sig, 64))) throw new Error('quem respondeu no pipe não é o serviço do Nexo');
      chave = Buffer.from(crypto.hkdfSync('sha256', minha.computeSecret(pubDele), Buffer.concat([nonce, nonceDele]), CONTEXTO, 32));
      return { host: String(r.host || '').slice(0, 20) };
    },
    pedir(corpo) {
      if (!chave) throw new Error('conversa sem aperto de mão');
      enviadas += 1;
      return JSON.stringify({ n: enviadas, body: corpo, mac: mac('c', enviadas, corpo).toString('base64') });
    },
    ler(linha) {
      const r = JSON.parse(linha);
      if (!chave || r.n !== recebidas + 1 || typeof r.body !== 'string') throw new Error('resposta do serviço fora de ordem');
      if (!crypto.timingSafeEqual(mac('s', r.n, r.body), bytes(r.mac, 32))) throw new Error('resposta do serviço alterada');
      recebidas = r.n;
      return r.body;
    }
  };
}

module.exports = { VERSAO, abrir };
