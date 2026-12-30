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

/** Versão da Microsoft Store (conferir-msix.ps1): o Nexo sabe de onde veio e não procura instalador no GitHub. */
async function conferirLoja(tela) {
  const visto = await tela.evaluate(async () => {
    const ponte = window.nexoDesktop;
    await ponte.cloudSet({ telemetry: false, count: false }); // grava no Registro: o script confere por fora se chegou lá
    await ponte.setSettings({ tray: false }); // e este, em AppData
    window.Nexo.go('updates');
    await window.Nexo.checkForUpdates();
    await new Promise((ok) => { setTimeout(ok, 2000); });
    return {
      info: await ponte.getAppInfo(), atualizacao: (await ponte.checkForUpdates()).state, sensores: (await ponte.getSensorService()).supported,
      titulo: document.getElementById('update-state-heading').textContent, esperado: window.NexoI18n.t('settings.update.store')
    };
  });
  console.log('Loja:', JSON.stringify(visto));
  const erros = [];
  if (visto.info.loja !== true) erros.push('O Nexo não percebeu que veio da Store.');
  if (visto.atualizacao !== 'store' || visto.titulo !== visto.esperado) erros.push('A tela de atualização não é a da Store.');
  if (visto.sensores !== false) erros.push('A versão da Store ofereceu o serviço de sensores.');
  return erros;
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

  const { menu, paineis } = await tela.evaluate(() => ({
    menu: [...document.querySelectorAll('.rail-item[data-view]')].map((e) => e.dataset.view),
    paineis: [...document.querySelectorAll('[data-view-panel]')].map((e) => e.dataset.viewPanel)
  }));
  if (!paineis.length) throw new Error('Nenhuma tela no Nexo.');
  const foraDoMenu = paineis.filter((nome) => !menu.includes(nome));
  if (foraDoMenu.length) throw new Error(`Telas que sumiram do menu: ${foraDoMenu.join(', ')}`);
  for (const nome of menu) {
    await tela.evaluate((v) => { window.Nexo.go(v); }, nome);
    await tela.waitForTimeout(1200);
    // Tela desconhecida cai no Início sem erro nenhum: confere qual ficou aberta.
    const aberta = await tela.evaluate(() => document.querySelector('.view.active')?.dataset.viewPanel);
    if (aberta !== nome) erros.push(`A tela "${nome}" não abriu (ficou em "${aberta}").`);
  }
  console.log('Telas abertas:', menu.join(', '));

  // O que o Atlas confere neste Windows (SSDs, TRIM, sobreposições de tela): o PowerShell tem que responder inteiro.
  const fatos = await tela.evaluate(() => window.nexoDesktop.getSystemFacts());
  console.log('Atlas:', JSON.stringify(fatos));
  if (!Number.isFinite(fatos.build)) erros.push('As leituras do Atlas não chegaram.');

  if (process.env.NEXO_CONFERIR_LOJA) erros.push(...await conferirLoja(tela));

  // Os erros de antes de o Playwright entrar (a abertura do app) só estão no registro do próprio Nexo.
  const registrados = await tela.evaluate(async () => {
    const { groups } = await window.nexoDesktop.listErrors({ limit: 200 });
    return groups.filter((g) => g.source === 'interface' && g.level === 'erro' && g.lastAt >= performance.timeOrigin).map((g) => g.stack || g.message);
  });
  erros.push(...registrados);
  await navegador.close();
  if (erros.length) throw new Error(`Erros na tela:\n${erros.join('\n')}`);
}

conferir().catch((erro) => { console.error(erro); process.exit(1); });
