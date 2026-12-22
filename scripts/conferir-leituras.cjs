/*
 * Confere o Nexo montado por dentro da tela: as leituras do PC chegaram e as telas abrem sem erro.
 * A segunda 0.11.17 abria a janela, mas sem nenhuma leitura; olhar só a janela não pega isso.
 * Uso: abrir o Nexo com --remote-debugging-port=9333 e rodar `node scripts/conferir-leituras.cjs`.
 * Precisa do Playwright (npm i --no-save playwright-core).
 */
const { chromium } = require('playwright-core');

const PRAZO_MS = 90_000;
const espera = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

async function conectar(fim) {
  for (;;) {
    try { return await chromium.connectOverCDP('http://127.0.0.1:9333'); } catch (erro) {
      if (Date.now() > fim) throw erro;
      await espera(1000);
    }
  }
}

async function telaDoNexo(navegador, fim) {
  while (Date.now() < fim) {
    const tela = navegador.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('index.html'));
    if (tela) return tela;
    await espera(1000);
  }
  throw new Error('A tela do Nexo não apareceu em 90 s.');
}

async function conferir() {
  const fim = Date.now() + PRAZO_MS;
  const navegador = await conectar(fim);
  const tela = await telaDoNexo(navegador, fim);
  const erros = [];
  tela.on('pageerror', (erro) => erros.push(erro.stack || erro.message));

  const leituras = await tela.waitForFunction(() => {
    const s = window.Nexo?.state?.snapshot;
    return s?.memoryTotalBytes > 0 && s.cpuModel ? { cpu: s.cpuModel, uso: s.cpuUsage, memoria: s.memoryPercent } : null;
  }, null, { timeout: Math.max(1, fim - Date.now()), polling: 1000 }).catch(() => { throw new Error('O Nexo abriu, mas nenhuma leitura chegou à tela.'); });
  console.log('Leituras:', await leituras.jsonValue());

  const telas = await tela.evaluate(() => [...new Set([...document.querySelectorAll('[data-view]')].map((e) => e.dataset.view))]);
  if (!telas.length) throw new Error('Nenhuma tela no menu.');
  for (const nome of telas) {
    await tela.evaluate((v) => { window.Nexo.go(v); }, nome);
    await tela.waitForTimeout(1200);
  }
  console.log('Telas abertas:', telas.join(', '));
  await navegador.close();
  if (erros.length) throw new Error(`Erros na tela:\n${erros.join('\n')}`);
}

conferir().catch((erro) => { console.error(erro); process.exit(1); });
