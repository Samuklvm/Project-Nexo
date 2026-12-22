/*
 * Confere o Nexo montado por dentro da tela: as leituras do PC chegaram e as telas abrem sem erro.
 * A segunda 0.11.17 abria a janela, mas sem nenhuma leitura; olhar só a janela não pega isso.
 * Uso: abrir o Nexo com --remote-debugging-port=9333 e rodar `node scripts/conferir-leituras.mjs`.
 * Precisa do Node 22 ou mais novo (WebSocket nativo).
 */
const NEXO = '127.0.0.1:9333';
const espera = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const fim = Date.now() + 90_000;

async function pagina() {
  while (Date.now() < fim) {
    const lista = await fetch(`http://${NEXO}/json`).then((r) => r.json()).catch(() => []);
    const alvo = lista.find((p) => p.type === 'page' && p.url.includes('index.html') && /^[0-9A-F]{8,64}$/i.test(p.id));
    if (alvo) return `ws://${NEXO}/devtools/page/${alvo.id}`;
    await espera(1000);
  }
  throw new Error('A tela do Nexo não apareceu em 90 s.');
}

const ws = new WebSocket(await pagina());
await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = () => falha(new Error('Sem conexão com a tela.')); });
let id = 0;
const pedidos = new Map();
const erros = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  const responde = pedidos.get(m.id);
  if (typeof responde === 'function') { pedidos.delete(m.id); responde(m); }
  if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
const cdp = (method, params = {}) => new Promise((ok) => { id += 1; pedidos.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
async function naTela(expression) {
  const { result } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
await cdp('Runtime.enable');

let leituras = null;
while (!leituras && Date.now() < fim) {
  leituras = await naTela('(() => { const s = window.Nexo?.state?.snapshot; return s?.memoryTotalBytes > 0 && s.cpuModel ? { cpu: s.cpuModel, uso: s.cpuUsage, memoria: s.memoryPercent } : null; })()');
  if (!leituras) await espera(1000);
}
if (!leituras) throw new Error('O Nexo abriu, mas nenhuma leitura chegou à tela.');
console.log('Leituras:', leituras);

const telas = await naTela("[...new Set([...document.querySelectorAll('[data-view]')].map((e) => e.dataset.view))]");
if (!telas.length) throw new Error('Nenhuma tela no menu.');
for (const tela of telas) { await naTela(`void Nexo.go(${JSON.stringify(tela)})`); await espera(1200); }
console.log('Telas abertas:', telas.join(', '));
ws.close();
if (erros.length) throw new Error(`Erros na tela:\n${erros.join('\n')}`);
