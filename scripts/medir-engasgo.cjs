/*
 * Mede se a faxina de memória da abertura (electron/lifecycle/faxina.cjs, 45 s depois de a tela carregar) engasga a tela:
 * compara a maior pausa entre dois quadros antes e depois dela. Só informa.
 * Uso: abrir o Nexo com --remote-debugging-port=9333 e rodar `node scripts/medir-engasgo.cjs` logo em seguida.
 * Fala direto com o Chromium: o Playwright finge que a janela tem foco e mudaria o que o app faz.
 */
const espera = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const FAXINA_MS = 45_000;

async function telaDoNexo() {
  for (let i = 0; i < 90; i += 1) {
    try {
      const telas = await (await fetch('http://127.0.0.1:9333/json')).json();
      const tela = telas.find((t) => t.url.includes('index.html'));
      if (tela) return tela.webSocketDebuggerUrl;
    } catch { /* ainda abrindo */ }
    await espera(1000);
  }
  throw new Error('A tela do Nexo não apareceu em 90 s.');
}

async function medir() {
  const canal = new WebSocket(await telaDoNexo());
  await new Promise((ok, falhou) => { canal.onopen = ok; canal.onerror = falhou; });
  const esperando = new Map();
  canal.onmessage = ({ data }) => { const m = JSON.parse(data); esperando.get(m.id)?.(m.result?.result?.value); };
  const naTela = (expression) => new Promise((ok) => {
    const id = esperando.size + 1;
    esperando.set(id, ok);
    canal.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
  await naTela(`(() => { const q = window.__quadros = []; const f = (t) => { q.push(t); requestAnimationFrame(f); }; requestAnimationFrame(f); })()`);
  while (await naTela('performance.now()') < FAXINA_MS + 20_000) await espera(1000);
  const quadros = await naTela('window.__quadros');
  const pausas = quadros.slice(1).map((t, i) => ({ t, ms: t - quadros[i] }));
  const maiores = (de, ate) => {
    const parte = pausas.filter((p) => p.t >= de && p.t < ate).map((p) => p.ms).sort((a, b) => b - a);
    return `${parte.length} quadros, maiores pausas ${parte.slice(0, 5).map((ms) => Math.round(ms)).join(', ')} ms`;
  };
  console.log(`Antes da faxina (30 a 44 s): ${maiores(30_000, FAXINA_MS - 1000)}`);
  console.log(`Na faxina e depois (44 a 65 s): ${maiores(FAXINA_MS - 1000, FAXINA_MS + 20_000)}`);
  canal.close();
}

medir().catch((erro) => { console.error(erro); process.exitCode = 1; });
