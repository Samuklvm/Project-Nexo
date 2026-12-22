/*
 * Confere um Nexo aberto com --remote-debugging-port: as leituras do PC chegam à tela e as telas abrem sem erro.
 * A segunda 0.11.17 abria a janela, mas sem nenhuma leitura; nenhum teste com o app desligado pegava isso.
 * Uso: node scripts/conferir-leituras.cjs [porta]. Sai com 1 se faltar leitura ou se alguma tela der erro.
 */
'use strict';

const PORTA = Number(process.argv[2]) || 9555;
const PRAZO_MS = 90 * 1000;
const espera = (ms) => new Promise((pronto) => { setTimeout(pronto, ms); });

/** Repete até a resposta servir ou o prazo acabar. */
async function insistir(oQue, tentar, prazo = Date.now() + PRAZO_MS) {
  while (Date.now() < prazo) {
    const achado = await tentar().catch(() => null);
    if (achado) return achado;
    await espera(1000);
  }
  throw new Error(`${oQue} em ${PRAZO_MS / 1000} s.`);
}

async function janela() {
  const paginas = await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json();
  return paginas.find((p) => p.type === 'page' && /index\.html/.test(p.url));
}

/** Um pedido por vez ao DevTools; os erros da tela vão para `erros`. */
async function conectar(url, erros) {
  const canal = new WebSocket(url);
  const pedidos = new Map();
  let ultimo = 0;
  canal.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { pedidos.get(m.id)?.(m); pedidos.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') erros.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await new Promise((ok, falhou) => { canal.addEventListener('open', ok); canal.addEventListener('error', falhou); });
  const pedir = (method, params = {}) => new Promise((pronto) => {
    ultimo += 1;
    pedidos.set(ultimo, pronto);
    canal.send(JSON.stringify({ id: ultimo, method, params }));
  });
  const avaliar = async (expression) => (await pedir('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  await pedir('Runtime.enable');
  return { avaliar, fechar: () => canal.close() };
}

async function main() {
  const erros = [];
  const pagina = await insistir('O Nexo não abriu a janela', janela);
  const tela = await conectar(pagina.webSocketDebuggerUrl, erros);
  const leitura = await insistir('As leituras do PC não chegaram à tela', () => tela.avaliar(`(() => {
    const s = window.Nexo?.state?.snapshot;
    return s?.cpuModel && s.memoryTotalBytes > 0 && s.drives?.length
      ? { cpu: s.cpuModel, uso: s.cpuUsage, memoria: s.memoryPercent, unidades: s.drives.length, sistema: s.operatingSystem } : null;
  })()`));
  console.log('leituras:', JSON.stringify(leitura));
  const telas = await tela.avaliar(`[...new Set([...document.querySelectorAll('[data-view]')].map((e) => e.dataset.view))]`);
  if (!telas?.length) throw new Error('Nenhuma tela no menu.');
  for (const nome of telas) {
    const abriu = await tela.avaliar(`(Nexo.go(${JSON.stringify(nome)}), true)`);
    await espera(1200);
    if (!abriu) erros.push(`a tela ${nome} não abriu`);
  }
  console.log('telas:', telas.join(', '));
  tela.fechar();
  if (erros.length) throw new Error(`Erros na tela:\n${erros.join('\n')}`);
}

main().then(() => process.exit(0), (erro) => { console.error(erro.message); process.exit(1); });
