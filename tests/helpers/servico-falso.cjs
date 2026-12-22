/* O lado do serviço (privilege-host/Protocolo.cs) em JavaScript, para testar o cliente sem Windows e sem .NET. */
const crypto = require('node:crypto');
const net = require('node:net');

const CONTEXTO = Buffer.from('nexo-broker-v1');
const ponto = (chave) => { const { x, y } = chave.export({ format: 'jwk' }); return Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]); };

/** `atender(pedido)` devolve o resultado, lança para recusar, ou devolve null para sumir sem responder. */
async function servicoFalso({ caminho, atender, estragar = (linha) => linha }) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pedidos = [];
  const servidor = net.createServer((socket) => {
    let guardado = '';
    let chave = null;
    let n = 0;
    const mac = (lado, i, corpo) => crypto.createHmac('sha256', chave).update(`${lado}|${i}|${corpo}`).digest('base64');
    socket.on('error', () => {});
    socket.on('data', (pedaco) => {
      guardado += pedaco;
      const i = guardado.indexOf('\n');
      if (i < 0) return;
      const m = JSON.parse(guardado.slice(0, i));
      guardado = guardado.slice(i + 1);
      if (!chave) {
        const dh = crypto.createECDH('prime256v1');
        const pub = dh.generateKeys();
        const nonce = crypto.randomBytes(32);
        const [pubApp, nonceApp] = [Buffer.from(m.pub, 'base64'), Buffer.from(m.nonce, 'base64')];
        chave = Buffer.from(crypto.hkdfSync('sha256', dh.computeSecret(pubApp), Buffer.concat([nonceApp, nonce]), CONTEXTO, 32));
        const sig = crypto.sign('sha256', Buffer.concat([CONTEXTO, pubApp, nonceApp, pub, nonce]), { key: privateKey, dsaEncoding: 'ieee-p1363' });
        socket.write(`${JSON.stringify({ v: 1, pub: pub.toString('base64'), nonce: nonce.toString('base64'), sig: sig.toString('base64'), host: '1.0.0' })}\n`);
        return;
      }
      if (m.mac !== mac('c', m.n, m.body)) { socket.destroy(); return; }
      const pedido = JSON.parse(m.body);
      pedidos.push(pedido);
      let saida;
      try { const r = atender(pedido); if (r === null) { socket.destroy(); return; } saida = { ok: true, result: r }; } catch (erro) { saida = { ok: false, error: erro.message }; }
      n += 1;
      const body = JSON.stringify(saida);
      socket.write(`${estragar(JSON.stringify({ n, body, mac: mac('s', n, body) }))}\n`);
    });
  });
  await new Promise((resolve) => { servidor.listen(caminho, resolve); });
  const publica = ponto(publicKey).toString('base64');
  return { publica, pedidos, caminho, run: async () => ({ code: 0, stdout: `\r\n    Publica    REG_SZ    ${publica}\r\n` }), fechar: () => new Promise((resolve) => { servidor.close(resolve); }) };
}

module.exports = { servicoFalso };
