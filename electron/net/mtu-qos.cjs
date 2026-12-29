/*
 * Pacotes que somem no caminho (v0.11.21, A11). Todo caminho tem um tamanho máximo de pacote. Quando um trecho aceita menos e
 * avisa, o sistema se ajusta sozinho. Quando joga fora calado, página e download travam no meio: é o "buraco negro".
 *
 *   createMtu({ sondar, enviar }) → { medir(mtuDaPlaca, destinos) }
 *     sondar(ip, tamanhos) → Promise<['ok' | 'grande' | 'sumiu']>   um pacote inteiro (sem poder ser dividido) por tamanho
 *     enviar(bytes)        → Promise<{ ok, ms }>                    um envio de verdade, por TCP
 *   → { estado: 'certo' | 'avisa' | 'buraco' | 'so-ping' | 'incerto', mtu, cabe }
 *
 * Cada destino é procurado por divisão, 16 tamanhos por vez. Só é "buraco" com os dois destinos concordando no tamanho exato
 * e o envio de verdade travando: muita rede joga fora só o ping grande, e aí não há nada a consertar ("so-ping").
 */
'use strict';

const MENOR = 1280; // o menor MTU que o IPv6 aceita; abaixo disso o Nexo não mexe
const MAIOR = 1500; // na internet, ninguém passa disso
const POR_VEZ = 16;
const REPETIR = 2;
const POUCO = 200;
const BASTANTE = 48 * 1024;
const TRAVOU_MS = 800;

function createMtu({ sondar, enviar }) {
  /** Um pacote perdido à toa não conta: o que sumiu é mandado de novo. */
  async function tentar(ip, tamanhos) {
    const vistos = new Map();
    let faltam = tamanhos;
    for (let vez = 0; vez <= REPETIR && faltam.length; vez += 1) {
      const respostas = await sondar(ip, faltam);
      faltam.forEach((tamanho, i) => vistos.set(tamanho, respostas?.[i] || 'sumiu'));
      faltam = faltam.filter((tamanho) => vistos.get(tamanho) === 'sumiu');
    }
    return vistos;
  }

  /** Só entre o que passa e o que some. Se aparecer um aviso no meio, o caminho avisa: não é buraco. */
  async function procurar(ip, passa, some) {
    let [de, ate] = [passa, some];
    while (ate - de > 1) {
      const passo = (ate - de) / (POR_VEZ + 1);
      const tamanhos = [...new Set(Array.from({ length: POR_VEZ }, (_, i) => Math.round(de + passo * (i + 1))))].filter((n) => n > de && n < ate);
      const vistos = await tentar(ip, tamanhos);
      if ([...vistos.values()].includes('grande')) return { estado: 'avisa' };
      de = Math.max(de, ...tamanhos.filter((n) => vistos.get(n) === 'ok'));
      ate = Math.min(ate, ...tamanhos.filter((n) => n > de && vistos.get(n) !== 'ok'));
    }
    return { estado: 'buraco', cabe: de };
  }

  async function umDestino(ip, topo) {
    const pontas = await tentar(ip, [MENOR, topo]);
    if (pontas.get(topo) === 'ok') return { estado: 'certo' };
    if (pontas.get(topo) === 'grande') return { estado: 'avisa' };
    return pontas.get(MENOR) === 'ok' ? procurar(ip, MENOR, topo) : { estado: 'incerto' }; // não responde a ping
  }

  async function trava() {
    const pouco = await enviar(POUCO);
    if (!pouco.ok) return false;
    const bastante = await enviar(BASTANTE);
    return !bastante.ok || bastante.ms > pouco.ms * 3 + TRAVOU_MS;
  }

  async function medir(mtuDaPlaca, destinos) {
    const mtu = Number(mtuDaPlaca);
    if (!Number.isInteger(mtu) || mtu <= MENOR) return { estado: 'incerto', mtu: Number.isInteger(mtu) ? mtu : null };
    const topo = Math.min(mtu, MAIOR);
    const lidos = await Promise.all(destinos.map((ip) => umDestino(ip, topo).catch(() => ({ estado: 'incerto' }))));
    for (const estado of ['certo', 'avisa']) if (lidos.some((l) => l.estado === estado)) return { estado, mtu };
    const cabe = lidos[0]?.cabe;
    if (lidos.length < 2 || !cabe || lidos.some((l) => l.cabe !== cabe)) return { estado: 'incerto', mtu };
    return { estado: await trava() ? 'buraco' : 'so-ping', mtu, cabe };
  }

  return { medir };
}

const CABECALHOS = 28; // IP (20) + ICMP (8): o que o ping põe em volta dos dados

/** Windows: o coletor manda (--ping-df); o ping.exe responde no idioma do Windows. */
const sondarPeloColetor = (coletor) => async (ip, tamanhos) => {
  const lido = JSON.parse(await coletor(['--ping-df', ip, ...tamanhos.map(String)]));
  return Array.isArray(lido) ? lido : [];
};

/** Linux: o ping do sistema (iputils), com "-M do" (o pacote não pode ser dividido). */
const sondarPeloPing = (run, achar) => async (ip, tamanhos) => {
  const ping = achar('ping');
  if (!ping) return tamanhos.map(() => 'sumiu');
  return Promise.all(tamanhos.map(async (n) => {
    const r = await run(ping, ['-n', '-M', 'do', '-c', '1', '-W', '1', '-s', String(n - CABECALHOS), ip], 4000);
    if (r.code === 0) return 'ok';
    return /too long|frag needed/i.test(`${r.stdout || ''}${r.stderr || ''}`) ? 'grande' : 'sumiu';
  }));
};

/** Um envio de verdade: `bytes` por TCP, até o servidor responder que recebeu tudo. */
const criarEnvio = ({ https, url, now = () => performance.now(), limiteMs = 5000 }) => (bytes) => new Promise((resolve) => {
  const inicio = now();
  const fim = (ok) => resolve({ ok, ms: Math.round(now() - inicio) });
  const pedido = https.request(url, { method: 'POST', agent: false, headers: { 'content-type': 'application/octet-stream', 'content-length': bytes } }, (resposta) => {
    resposta.resume();
    resposta.on('end', () => fim(resposta.statusCode < 500));
  });
  pedido.setTimeout(limiteMs, () => pedido.destroy(new Error('timeout')));
  pedido.on('error', () => fim(false));
  pedido.end(Buffer.alloc(bytes));
});

module.exports = { createMtu, criarEnvio, MENOR, sondarPeloColetor, sondarPeloPing };
