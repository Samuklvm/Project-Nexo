/*
 * Um servidor de mentira para o teste da internet cheia (electron/net/carga.cjs): responde como o da Cloudflare (/__down e
 * /__up) em HTTP/2 sem criptografia. Para os testes sem rede, imita a fila do roteador: com alguém baixando ou enviando, o
 * pedido vazio espera mais.
 *
 *   node dev/rede/servidor.cjs 8443 20  → sem fila, com 20 ms de ping (a fila de verdade fica por conta do `tc` do Linux) e com a
 *                                        criptografia de dev/rede/chave.pem e certificado.pem, feitos na hora pelo CI
 */
'use strict';

const fs = require('node:fs');
const http2 = require('node:http2');
const path = require('node:path');

/** mbps: vazão dividida entre os pedidos grandes (0 = sem limite); ping e cheio: espera do pedido vazio, em ms. */
function abrir({ porta = 0, host = '127.0.0.1', mbps = 0, ping = 0, cheio = ping, recusar = null, tls = null } = {}) {
  /** Só a resposta; quem pediu pode já ter ido embora. */
  const responder = (st, status, resto = {}) => { if (st.destroyed || st.closed) return false; st.respond({ ':status': status, ...resto }); return true; };
  const vistos = { conexoes: 0, vazios: 0, recebidos: 0, enviados: 0 };
  let grandes = 0;
  const porMs = () => mbps * 125 / Math.max(1, grandes); // bytes por ms que cabem a cada pedido grande
  const parte = () => (mbps ? Math.max(1024, Math.round(porMs() * 5)) : 64 * 1024);
  /** Quanto esperar depois de `bytes`, pelo relógio: os temporizadores do Windows andam de 15 em 15 ms, e o atraso de um é descontado no próximo. */
  const compasso = () => {
    let livre = performance.now();
    return (bytes) => { const agora = performance.now(); livre = Math.max(livre, agora - 50) + bytes / porMs(); return livre - agora; };
  };
  const mandar = (st, total) => {
    let faltam = total;
    const esperar = compasso();
    const passo = () => {
      if (st.destroyed) return;
      if (faltam <= 0) { st.end(); return; }
      const n = Math.min(faltam, parte());
      faltam -= n; vistos.enviados += n;
      const espera = mbps ? esperar(n) : 0;
      const seguir = () => (espera > 0 ? setTimeout(passo, espera) : setImmediate(passo));
      if (st.write(Buffer.alloc(n))) seguir(); else st.once('drain', seguir);
    };
    passo();
  };
  const receber = (st) => {
    const esperar = compasso();
    st.on('data', (d) => {
      vistos.recebidos += d.length;
      if (!mbps) return;
      const espera = esperar(d.length);
      if (espera > 0) { st.pause(); setTimeout(() => st.resume(), espera); }
    });
    st.on('end', () => { if (responder(st, 200)) st.end(); });
  };
  const ajustes = { settings: { initialWindowSize: 1 << 20 } };
  const servidor = tls ? http2.createSecureServer({ ...ajustes, ...tls }) : http2.createServer(ajustes);
  servidor.on('session', (s) => { vistos.conexoes += 1; s.on('error', () => {}); });
  servidor.on('stream', (st, h) => {
    const url = new URL(h[':path'], 'http://x');
    const bytes = Number(url.searchParams.get('bytes')) || 0;
    st.on('error', () => {});
    if (!bytes) {
      vistos.vazios += 1;
      setTimeout(() => { if (responder(st, 200, { 'server-timing': 'cfSpeedEdge;dur=0.2, cfSpeedWorker;dur=0.3, cfL4;desc="?rtt=9999"' })) st.end(); }, grandes ? cheio : ping);
      return;
    }
    if (recusar) { if (responder(st, recusar)) st.end(); return; }
    grandes += 1;
    st.once('close', () => { grandes -= 1; });
    if (url.pathname === '/__up') receber(st); else if (responder(st, 200)) mandar(st, bytes);
  });
  return new Promise((resolve) => {
    servidor.listen(porta, host, () => resolve({ base: `http://${host}:${servidor.address().port}`, vistos, fechar: () => new Promise((fim) => { servidor.close(fim); }) }));
  });
}

module.exports = { abrir };
const doCi = (nome) => fs.readFileSync(path.join(__dirname, nome));
if (require.main === module) void abrir({ tls: { key: doCi('chave.pem'), cert: doCi('certificado.pem') }, porta: Number(process.argv[2]) || 8080, ping: Number(process.argv[3]) || 0, host: '0.0.0.0' }).then(() => console.log('pronto'));
