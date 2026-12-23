/*
 * A internet sob carga (v0.11.20, item 66): enche o download e depois o envio por alguns segundos e, enquanto isso, mede quanto
 * demora uma ida e volta. É o que acontece quando alguém baixa um jogo e outra pessoa está jogando.
 *
 *   medir({ base, aoPasso, sinal }) → { at, bytes, parada: { ping }, download: {…}, envio: {…} } (cada lado: rpm.cjs, resumir)
 *
 * Usa os servidores do teste de velocidade da Cloudflare (developers.cloudflare.com/network-quality/reference/measurement-endpoints)
 * com HTTP/2, como o rascunho do IETF pede (o endereço principal, speed.cloudflare.com, só fala HTTP/1.1; o h3. fala os dois): começa com uma conexão e abre mais uma por segundo, até 16, enquanto a vazão subir.
 * As sondas gastam no máximo 5% da vazão. Nada além dos pedidos vai para a Cloudflare: o resultado fica no PC.
 *
 * Travas: até 10 s e um teto de bytes por sentido. Só roda quando a pessoa pede, porque gasta a franquia de quem tem uma.
 */
'use strict';

const { PASSOS, estavel, mediana, resumir } = require('./rpm.cjs');

const BASE = 'https://h3.speed.cloudflare.com';
const MAX_CONEXOES = 16;
const PASSO_MS = 1000;
const MAX_PASSOS = 10;
const TETO = { download: 500e6, envio: 250e6 };
const PEDACO = 25e6; // cada pedido; ao acabar, vem outro na mesma conexão
const ENVIO_MIN = 64 * 1024;
const ENVIO_MAX = 4 * 1024 * 1024;
const CONFIRMA_MS = 400; // pedido de envio confirmado antes disso: o próximo pode ser maior
const JANELA = 16 * 1024 * 1024;
const BYTES_DO_PAR = 6000; // uma sonda nova (aperto de mão inteiro) mais uma na conexão cheia
const FATIA_DAS_SONDAS = 0.05;
const SONDA_MIN_MS = 100;
const SONDA_MAX_MS = 1000;
const SONDA_PRIMEIRA_MS = 200; // antes de saber a vazão: numa internet de vários Gbps, o teto de dados chega em 1 s
const PRAZO_SONDA_MS = 5000;
const PARADAS = 8;

function createCarga({ http2 = require('node:http2'), net = require('node:net'), tls = require('node:tls'), dns = require('node:dns').promises, agora = () => performance.now(), teto = TETO, pedaco = PEDACO, passoMs = PASSO_MS } = {}) {
  const dormir = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  /** Uma conexão nova até o servidor: quanto levou o TCP e quanto levou a criptografia. */
  function conectar(alvo) {
    return new Promise((resolve, reject) => {
      const inicio = agora();
      let tcp = null;
      const cru = net.connect({ host: alvo.ip, port: alvo.porta });
      const falhar = (erro) => { clearTimeout(prazo); cru.destroy(); reject(erro); };
      const prazo = setTimeout(() => falhar(new Error('sem-resposta')), PRAZO_SONDA_MS);
      cru.setNoDelay(true);
      cru.once('error', falhar);
      cru.once('connect', () => {
        tcp = agora() - inicio;
        if (!alvo.seguro) { clearTimeout(prazo); resolve({ soquete: cru, tcp, tls: null }); return; }
        const seguro = tls.connect({ socket: cru, servername: alvo.nome, ALPNProtocols: ['h2'] });
        seguro.once('error', falhar);
        seguro.once('secureConnect', () => { if (seguro.alpnProtocol !== 'h2') { falhar(new Error('sem-http2')); return; } clearTimeout(prazo); resolve({ soquete: seguro, tcp, tls: agora() - inicio - tcp }); });
      });
    });
  }

  async function sessao(alvo) {
    const { soquete, ...tempos } = await conectar(alvo);
    const s = http2.connect(alvo.base, { createConnection: () => soquete, settings: { initialWindowSize: JANELA, enablePush: false } });
    s.on('error', () => {});
    s.once('connect', () => { try { s.setLocalWindowSize(JANELA); } catch { /* já fechou */ } });
    return { s, tempos };
  }

  /** Quanto o servidor diz que gastou com o pedido, em ms: a documentação fala em cfReqDur, e ele manda cfSpeedEdge e cfSpeedWorker. */
  const gastoLa = (texto) => [...String(texto || '').matchAll(/\bcf(?:ReqDur|SpeedEdge|SpeedWorker);dur=([\d.]{1,12})/g)].reduce((soma, m) => soma + (Number(m[1]) || 0), 0);

  /**
   * Um pedido vazio na conexão: ms até a resposta inteira, e o ping (sem o tempo que o servidor diz que gastou). O ping sai
   * daqui, e não do TCP, porque antivírus e VPN atendem o TCP dentro do próprio PC.
   */
  function ida(s) {
    return new Promise((resolve, reject) => {
      const inicio = agora();
      const pedido = s.request({ ':path': '/__down?bytes=0', 'accept-encoding': 'identity' });
      const prazo = setTimeout(() => { pedido.close(); reject(new Error('sem-resposta')); }, PRAZO_SONDA_MS);
      let status = 0;
      let servidor = 0;
      pedido.once('response', (h) => { status = h[':status']; servidor = gastoLa(h['server-timing']); });
      pedido.once('error', (erro) => { clearTimeout(prazo); reject(erro); });
      pedido.once('close', () => { clearTimeout(prazo); const ms = agora() - inicio; if (status === 200) resolve({ http: ms, ping: Math.max(0, ms - servidor) }); else reject(new Error(status ? `resposta-${status}` : 'fechou')); });
      pedido.resume();
      pedido.end();
    });
  }

  async function sondaNova(alvo) {
    const { s, tempos } = await sessao(alvo);
    try { return { ...tempos, ...await ida(s) }; } finally { s.destroy(); }
  }

  /**
   * Uma conexão sempre cheia, no sentido pedido. contar(bytes): no download, a cada pedaço que chega; no envio, só quando o
   * servidor confirma o pedido inteiro (o que saiu daqui pode estar parado na fila do roteador). Por isso o envio vai em
   * pedidos pequenos, dois de cada vez, que crescem enquanto a internet der conta.
   */
  function encher(s, sentido, contar) {
    let falha = null;
    let tamanho = ENVIO_MIN;
    const pedir = () => {
      if (falha || s.destroyed || s.closed) return;
      const inicio = agora();
      const envio = sentido === 'envio';
      const bytes = envio ? tamanho : pedaco;
      const p = s.request({ ':method': envio ? 'POST' : 'GET', ':path': `/${envio ? '__up' : '__down'}?bytes=${bytes}`, 'accept-encoding': 'identity', ...(envio && { 'content-type': 'application/octet-stream', 'content-length': bytes }) }, { endStream: !envio });
      p.on('response', (h) => {
        if (h[':status'] !== 200) { falha = `resposta-${h[':status']}`; return; }
        if (!envio) return;
        contar(bytes);
        if (agora() - inicio < CONFIRMA_MS) tamanho = Math.min(ENVIO_MAX, tamanho * 2);
      });
      p.on('error', () => {});
      p.on('data', (dados) => { if (!envio) contar(dados.length); });
      p.once('close', pedir);
      if (envio) p.end(Buffer.alloc(bytes, 0x5a));
    };
    pedir();
    if (sentido === 'envio') pedir();
    return { falha: () => falha };
  }

  async function sentido(alvo, qual, { aoPasso, sinal }) {
    const abertas = [];
    const passos = [];
    let total = 0;
    let atual = { bytes: 0, novas: [], mesmas: [] };
    const fim = new AbortController();
    const acabou = () => fim.signal.aborted;
    const contar = (n) => {
      total += n; atual.bytes += n;
      if (total >= teto[qual]) { fim.abort(); for (const { s } of abertas) s.destroy(); } // na hora: numa internet rápida, 50 ms já são muitos MB
    };
    const abrir = async () => { const { s } = await sessao(alvo); abertas.push({ s, carga: encher(s, qual, contar) }); };
    const vazao = () => { const p = passos.at(-1); return p ? p.bytes / p.ms * 1000 : 0; };
    /** Uma sonda perdida com a internet cheia demora o prazo inteiro: conta como o prazo, não some da conta. */
    const nova = async (passo) => { const r = await sondaNova(alvo).catch(() => ({ tcp: PRAZO_SONDA_MS, tls: null, http: PRAZO_SONDA_MS, ping: PRAZO_SONDA_MS })); if (!acabou()) passo.novas.push(r); };
    const mesma = async (passo) => { const a = abertas[Math.floor(Math.random() * abertas.length)]; const r = await ida(a.s).catch(() => null); if (!acabou()) passo.mesmas.push(r?.http ?? PRAZO_SONDA_MS); };
    const soltas = new Set();
    const guardar = (p) => { soltas.add(p); void p.finally(() => soltas.delete(p)); };

    try {
      await abrir();
      const sondar = (async () => {
        while (!acabou()) {
          const intervalo = vazao() > 0 ? BYTES_DO_PAR / (vazao() * FATIA_DAS_SONDAS) * 1000 : SONDA_PRIMEIRA_MS;
          await dormir(Math.min(SONDA_MAX_MS, Math.max(SONDA_MIN_MS, intervalo)));
          if (acabou() || soltas.size > 20) continue;
          guardar(nova(atual)); guardar(mesma(atual));
        }
      })();
      let cresce = true;
      let marco = agora(); // o passo conta também a espera de abrir a conexão nova: os bytes não param nela
      while (passos.length < MAX_PASSOS && total < teto[qual] && !sinal?.aborted) {
        while (agora() - marco < passoMs && total < teto[qual] && !sinal?.aborted) await dormir(Math.min(50, passoMs / 4));
        const feito = atual;
        atual = { bytes: 0, novas: [], mesmas: [] };
        const antes = vazao();
        const feitoEm = agora();
        passos.push(Object.assign(feito, { ms: feitoEm - marco }));
        marco = feitoEm;
        aoPasso?.({ sentido: qual, passo: passos.length, de: MAX_PASSOS, mbps: vazao() * 8 / 1e6 });
        const recusa = abertas.map((a) => a.carga.falha()).find(Boolean);
        if (recusa || (passos.length === PASSOS && total === 0)) throw new Error(recusa || 'sem-dados');
        // Mais uma conexão enquanto a vazão ainda sobe; assentou, só observa.
        if (cresce && passos.length > PASSOS && vazao() < antes * 1.05 && estavel(passos.map((p) => p.bytes / p.ms))) cresce = false;
        if (cresce && abertas.length < MAX_CONEXOES) await abrir().catch(() => {});
        if (!cresce && passos.length >= PASSOS * 2 && resumir(passos).confianca === 'alta') break;
      }
      fim.abort();
      await Promise.race([Promise.allSettled([sondar, ...soltas]), dormir(PRAZO_SONDA_MS / 5)]);
      return { ...resumir(passos), bytes: total, conexoes: abertas.length };
    } finally {
      fim.abort();
      for (const { s } of abertas) s.destroy();
    }
  }

  return async function medir({ base = BASE, aoPasso, sinal } = {}) {
    const url = new URL(base);
    const seguro = url.protocol === 'https:';
    const { address } = await dns.lookup(url.hostname);
    const alvo = { base, ip: address, nome: url.hostname, porta: Number(url.port) || (seguro ? 443 : 80), seguro };
    const paradas = [];
    for (let i = 0; i < PARADAS && !sinal?.aborted; i += 1) {
      const r = await sondaNova(alvo).catch((erro) => ({ erro }));
      if (!r.erro) paradas.push(r);
      else if (i >= 2 && !paradas.length) throw r.erro;
    }
    aoPasso?.({ sentido: 'parada', passo: 1, de: 1, mbps: null });
    const download = sinal?.aborted ? null : await sentido(alvo, 'download', { aoPasso, sinal });
    if (!sinal?.aborted) await dormir(passoMs); // a fila do roteador esvazia antes de encher o outro lado
    const envio = sinal?.aborted ? null : await sentido(alvo, 'envio', { aoPasso, sinal });
    if (sinal?.aborted) throw new Error('parado');
    return { at: Date.now(), bytes: download.bytes + envio.bytes, parada: { ping: mediana(paradas.map((p) => p.ping)) }, download, envio };
  };
}

module.exports = { BASE, TETO, createCarga };
