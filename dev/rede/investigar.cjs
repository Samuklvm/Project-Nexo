'use strict';
const https = require('node:https'); const tls = require('node:tls');
const alpn = (host, lista) => new Promise((ok) => { const s = tls.connect({ host, port: 443, servername: host, ALPNProtocols: lista }, () => { ok(`${s.alpnProtocol} ${s.getProtocol()} ${s.remoteAddress}`); s.destroy(); }); s.once('error', (e) => ok(e.message)); setTimeout(() => ok('prazo'), 5000).unref(); });
const pedir = (agent, host, path, corpo) => new Promise((ok) => {
  const t = performance.now(); let n = 0;
  const p = https.request({ agent, host, path, method: corpo ? 'POST' : 'GET', headers: corpo ? { 'content-type': 'application/octet-stream', 'content-length': corpo.length } : {} }, (r) => { r.on('data', (d) => { n += d.length; }); r.on('end', () => ok(`${host}${path} ${r.statusCode} ${n} bytes ${Math.round(performance.now() - t)} ms http/${r.httpVersion} reusou ${p.reusedSocket} conn ${r.headers.connection} st ${r.headers['server-timing']} ${r.statusCode === 200 ? '' : JSON.stringify(r.headers).slice(0, 600)}`)); });
  p.on('error', (e) => ok(`${host}${path} ${e.message}`)); p.end(corpo);
});
void (async () => {
  for (const h of ['speed.cloudflare.com', 't0.speed.cloudflare.com', 't3.speed.cloudflare.com', 'h3.speed.cloudflare.com', 'aim.cloudflare.com', 'www.cloudflare.com']) for (const l of [['h2', 'http/1.1'], ['h2'], ['http/1.1']]) console.log(h, l.join(), await alpn(h, l));
  for (const h of ['speed.cloudflare.com', 't0.speed.cloudflare.com']) {
    const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    for (const q of [['/__down?bytes=0'], ['/__down?bytes=0'], ['/__down?bytes=25000000'], ['/__down?bytes=100000000'], ['/__up?bytes=65536', Buffer.alloc(65536)], ['/__up?bytes=4194304', Buffer.alloc(4194304)], ['/__down?bytes=0']]) console.log(await pedir(agent, h, ...q));
    agent.destroy();
  }
  process.exit(0);
})();
