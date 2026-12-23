'use strict';
const http2 = require('node:http2'); const tls = require('node:tls');
const B = 'https://speed.cloudflare.com'; const J = 16 * 1024 * 1024;
const soquete = () => new Promise((ok, no) => { const s = tls.connect({ host: 'speed.cloudflare.com', port: 443, servername: 'speed.cloudflare.com', ALPNProtocols: ['h2'] }, () => { console.log('  alpn', s.alpnProtocol, s.getProtocol()); ok(s); }); s.once('error', no); });
const variantes = {
  nosso: async () => { const k = await soquete(); const s = http2.connect(B, { createConnection: () => k, settings: { initialWindowSize: J, enablePush: false } }); s.once('connect', () => s.setLocalWindowSize(J)); return s; },
  semJanela: async () => { const k = await soquete(); return http2.connect(B, { createConnection: () => k, settings: { initialWindowSize: J, enablePush: false } }); },
  semPush: async () => { const k = await soquete(); return http2.connect(B, { createConnection: () => k, settings: { initialWindowSize: J } }); },
  simples: async () => http2.connect(B)
};
const pedir = (s, method, path, corpo) => new Promise((ok) => {
  const p = s.request({ ':method': method, ':path': path, 'accept-encoding': 'identity', ...(corpo && { 'content-type': 'application/octet-stream', 'content-length': corpo.length }) }, { endStream: !corpo });
  let n = 0; let h = null; let e = null;
  p.on('response', (x) => { h = x; }); p.on('data', (d) => { n += d.length; }); p.on('error', (x) => { e = x; });
  p.on('close', () => ok(`${method} ${path} status ${h?.[':status']} bytes ${n} rst ${p.rstCode} erro ${e && `${e.code} ${e.message}`} timing ${h?.['server-timing']}`)); if (corpo) p.end(corpo);
  setTimeout(() => p.close(), 8000).unref();
});
void (async () => {
  for (const [nome, abrir] of Object.entries(variantes)) {
    console.log(nome);
    const s = await abrir();
    for (const ev of ['error', 'goaway', 'frameError', 'close', 'remoteSettings']) s.on(ev, (...a) => console.log('  ', ev, ...a.map((x) => (x instanceof Error ? `${x.code} ${x.errno} ${x.message}` : JSON.stringify(x)))));
    for (const q of [['GET', '/__down?bytes=0'], ['GET', '/__down?bytes=1000000'], ['GET', '/__down?bytes=25000000'], ['POST', '/__up?bytes=65536', Buffer.alloc(65536)], ['POST', '/__up', Buffer.alloc(65536)]]) {
      if (s.destroyed) { console.log('  sessão morta'); break; }
      console.log('  ', await pedir(s, ...q));
    }
    s.destroy();
  }
  process.exit(0);
})();
