/*
 * E2E visual sem janela (0.11.18, itens 42 e 47): abre a prévia de desenvolvimento num Chromium headless, passa por todas
 * as telas e tira uma foto de cada. O sorteio tem semente e o relógio é falso, então a mesma versão dá sempre a mesma foto.
 *
 *   node scripts/visual-e2e.cjs [--idiomas pt-BR,de,ru] [--telas home,settings] [--contra origin/main] [--saida pasta]
 *
 * Reprova (saída 1) se:
 *   - a mesma versão der três fotos diferentes (alguma coisa saiu da semente);
 *   - uma tela escrever erro no console;
 *   - um texto passar da janela ou sair cortado (o alemão e o russo chegam a 30% a mais que o português).
 * Com --contra, compara pixel a pixel com outra versão do repositório e guarda antes, depois e a diferença: serve para ver
 * o que uma mudança mexeu de verdade, não reprova. Não há foto guardada no repositório: ela envelheceria a cada tela nova.
 *
 * Precisa do Playwright (npm i --no-save playwright-core) e de um Chromium ou Chrome.
 */
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const SEMENTE = 1118;
const AGORA = new Date('2026-12-01T15:00:00Z');
const RUIDO = 20; // pixels: o arredondamento de uma borda pode mudar 1 ou 2 entre duas aberturas iguais
const TELA = { width: 1280, height: 1600 }; // alta: cada tela mostra mais do que só o começo
const JANELA_MINIMA = { width: 1100, height: 1600 }; // a menor largura da janela (electron/window-bounds.cjs)
const GITS = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git', String.raw`C:\Program Files\Git\cmd\git.exe`]; // lugares fixos, sem procurar no PATH
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

function opcoes(argv) {
  const valor = (nome, padrao) => { const i = argv.indexOf(`--${nome}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : padrao; };
  const lista = (texto) => String(texto).split(',').map((x) => x.trim()).filter(Boolean);
  return { idiomas: lista(valor('idiomas', 'pt-BR,de,ru')), telas: lista(valor('telas', '')), contra: valor('contra', null), saida: path.resolve(valor('saida', path.join(os.tmpdir(), 'nexo-visual'))) };
}

function carregarPlaywright() {
  for (const nome of ['playwright', 'playwright-core']) { try { return require(nome); } catch { /* tenta o próximo */ } }
  throw new Error('Falta o Playwright: npm i --no-save playwright-core');
}

/** Só arquivos de dentro da pasta, só GET, só neste computador. */
function servir(pasta) {
  const server = http.createServer((req, res) => {
    if (req.url === '/favicon.ico') { res.writeHead(204).end(); return; } // o Chrome comum pede sozinho; o app não tem
    const alvo = path.join(pasta, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!alvo.startsWith(pasta + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(alvo, (erro, dados) => {
      if (erro) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TIPOS[path.extname(alvo)] || 'application/octet-stream' }).end(dados);
    });
  });
  return new Promise((ok) => { server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}`, fechar: () => server.close() })); });
}

/** Roda dentro da página, antes de qualquer script: o sorteio com semente. */
function semear(semente) {
  let s = semente;
  Math.random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Roda dentro da página: o que estoura a largura da janela e o texto cortado sem reticências (ou em botão e aba, com). */
function estouros() {
  const out = [];
  const raiz = document.documentElement;
  if (raiz.scrollWidth > raiz.clientWidth + 1) out.push(`a página tem ${raiz.scrollWidth - raiz.clientWidth}px a mais de largura`);
  if (document.getElementById('modal-root')?.childElementCount) out.push('uma janela ficou aberta por cima da tela');
  const trecho = document.createRange();
  const temTexto = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  const rola = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false; };
  for (const el of document.body.querySelectorAll('*')) {
    if (!temTexto(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest('.sr-only, .rail')) continue;
    const estilo = getComputedStyle(el);
    const caixa = el.getBoundingClientRect();
    trecho.selectNodeContents(el);
    const letras = trecho.getBoundingClientRect(); // só o texto: o brilho dos botões é um ::before que sai de propósito
    const cortado = Math.round(Math.max(letras.right - caixa.right, caixa.left - letras.left));
    const esconde = /hidden|clip/.test(estilo.overflowX) && (estilo.textOverflow !== 'ellipsis' || el.closest('button, [role="tab"]'));
    const nome = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
    const texto = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 50);
    if (caixa.width > 1 && esconde && estilo.display !== 'inline' && cortado > 1) out.push(`${nome} corta "${texto}" (${cortado}px)`);
    else if (caixa.width > 1 && caixa.left < innerWidth && caixa.right > innerWidth + 1 && !rola(el)) out.push(`${nome} passa da janela: "${texto}" (${Math.round(caixa.right - innerWidth)}px)`);
  }
  return out;
}

/** As perguntas da primeira abertura (perfil, telemetria, Cortex) vêm uma depois da outra: fecha até não vir mais. */
async function fecharJanelas(page, calma) {
  let quietas = 0;
  for (let i = 0; i < 40 && quietas < calma; i += 1) {
    /* eslint-disable no-await-in-loop -- cada janela só vem depois que a anterior fecha */
    await page.clock.runFor(2000);
    const aberta = await page.evaluate(() => Boolean(document.getElementById('modal-root')?.childElementCount));
    quietas = aberta ? 0 : quietas + 1;
    if (!aberta) continue;
    await page.keyboard.press('Escape');
    await page.clock.runFor(500);
    // A que não aceita Esc (boas-vindas) é respondida com o que já vem marcado: o último botão é o principal.
    await page.evaluate(() => [...document.querySelectorAll('#modal-root button')].filter((b) => b.checkVisibility()).at(-1)?.click());
    /* eslint-enable no-await-in-loop */
  }
}

async function fotografar(browser, url, idioma, telas) {
  const contexto = await browser.newContext({ viewport: TELA, locale: idioma, timezoneId: 'America/Sao_Paulo', reducedMotion: 'reduce', deviceScaleFactor: 1 });
  const page = await contexto.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(`${m.text()} ${m.location().url || ''}`.trim()); });
  await page.clock.install({ time: AGORA });
  await page.clock.pauseAt(new Date(AGORA.getTime() + 1000)); // parado: só anda quando este teste manda
  await page.addInitScript(semear, SEMENTE);
  await page.addInitScript(() => { window.__leiturasParadas = true; }); // dev/mock-bridge.js
  await page.addInitScript((codigo) => { localStorage.setItem('nexo.ui.language', codigo); localStorage.setItem('nexo-profile', '"geral"'); localStorage.setItem('nexo-novidades-seen', '0.5.0'); }, idioma);
  await page.goto(`${url}/dev/preview.html`, { waitUntil: 'networkidle' });
  // O vídeo e as telas desenhadas quadro a quadro dependem da placa de vídeo, não da versão: ficam fora da foto. As
  // transições de CSS andam no relógio de verdade, então também saem.
  await page.addStyleTag({ content: 'video, canvas { visibility: hidden !important; } *, *::before, *::after { transition: none !important; }' });
  await fecharJanelas(page, 4);
  const fotos = new Map();
  let daAbertura = erros.splice(0); // contam na primeira tela
  for (const tela of telas) {
    /* eslint-disable no-await-in-loop -- uma tela por vez, na mesma página */
    await page.evaluate((id) => document.querySelector(`.rail-item[data-view="${id}"]`).click(), tela);
    await fecharJanelas(page, 2);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    const cortes = await page.evaluate(estouros);
    await page.setViewportSize(JANELA_MINIMA);
    await page.clock.runFor(500);
    cortes.push(...(await page.evaluate(estouros)).map((c) => `na janela mínima, ${c}`));
    await page.setViewportSize(TELA);
    fotos.set(tela, { png, estouros: cortes, erros: [...daAbertura, ...erros.splice(0)] });
    daAbertura = [];
    /* eslint-enable no-await-in-loop */
  }
  await contexto.close();
  return fotos;
}

/** Compara duas fotos dentro do navegador (sem biblioteca de imagem): quantos pixels mudaram e a foto da diferença. */
async function comparar(page, a, b) {
  return page.evaluate(async ([x, y]) => {
    const ler = async (dados) => {
      const img = new Image();
      img.src = `data:image/png;base64,${dados}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height);
    };
    const [p, q] = await Promise.all([ler(x), ler(y)]);
    if (p.width !== q.width || p.height !== q.height) return { mudou: Infinity, fracao: 1 };
    let mudou = 0;
    for (let i = 0; i < p.data.length; i += 4) {
      const d = Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2]));
      if (d <= 2) { q.data[i + 3] = 60; continue; }
      mudou += 1;
      q.data.set([255, 0, 90, 255], i);
    }
    const tela = document.createElement('canvas');
    tela.width = q.width; tela.height = q.height;
    tela.getContext('2d').putImageData(q, 0, 0);
    return { mudou, fracao: mudou / (p.width * p.height), png: tela.toDataURL('image/png').split(',')[1] };
  }, [a.toString('base64'), b.toString('base64')]);
}

const montarPrevia = (pasta) => execFileSync(process.execPath, [path.join(pasta, 'dev', 'build-preview.cjs')], { stdio: 'ignore' });
const telasDe = (pasta) => [...new Set([...fs.readFileSync(path.join(pasta, 'index.html'), 'utf8').matchAll(/class="rail-item[^"]*"[^>]*data-view="([a-z-]+)"/g)].map((m) => m[1]))];

/** A outra versão numa cópia de trabalho à parte, com a mesma ponte falsa desta (dev/), para comparar só o app. */
async function comOutraVersao(ref, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-visual-ref-'));
  const programa = GITS.find((x) => fs.existsSync(x));
  if (!programa) throw new Error('Falta o Git para comparar com outra versão');
  const git = (...args) => execFileSync(programa, args, { cwd: RAIZ, stdio: 'ignore' });
  git('worktree', 'add', '--detach', dir, ref);
  try {
    fs.cpSync(path.join(RAIZ, 'dev'), path.join(dir, 'dev'), { recursive: true, force: true });
    montarPrevia(dir);
    return await fn(dir);
  } finally { git('worktree', 'remove', '--force', dir); }
}

async function correr({ idiomas, telas, contra, saida }) {
  const { chromium } = carregarPlaywright();
  const browser = await chromium.launch(process.env.NEXO_CHROME ? { executablePath: process.env.NEXO_CHROME } : {});
  const problemas = [];
  const guardar = (nome, dados) => { const arquivo = path.join(saida, nome); fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo, dados); };
  montarPrevia(RAIZ);
  const aqui = await servir(RAIZ);
  try {
    const comparador = await browser.newPage();
    const lista = telas.length ? telas : telasDe(RAIZ);
    const minhas = new Map();
    /* eslint-disable no-await-in-loop -- um idioma por vez: a memória e a ordem ficam previsíveis */
    for (const idioma of idiomas) {
      const fotos = await fotografar(browser, aqui.url, idioma, lista);
      const outraVez = await fotografar(browser, aqui.url, idioma, lista);
      const instaveis = new Map();
      minhas.set(idioma, fotos);
      for (const [tela, foto] of fotos) {
        guardar(`${idioma}/${tela}.png`, foto.png);
        for (const e of [...foto.erros.map((x) => `erro no console: ${x}`), ...foto.estouros]) problemas.push(`${idioma} ${tela}: ${e}`);
        const dif = await comparar(comparador, foto.png, outraVez.get(tela).png);
        if (dif.mudou > RUIDO) instaveis.set(tela, dif);
      }
      // Num computador lento, um aviso pode chegar antes ou depois da foto. O que é sorteio de verdade muda sempre: só
      // reprova a tela em que nem a terceira foto bate com uma das duas.
      const terceira = instaveis.size ? await fotografar(browser, aqui.url, idioma, lista) : null;
      for (const [tela, dif] of instaveis) {
        const png = terceira.get(tela).png;
        const [a, b] = [await comparar(comparador, fotos.get(tela).png, png), await comparar(comparador, outraVez.get(tela).png, png)];
        if (Math.min(a.mudou, b.mudou) <= RUIDO) { console.log(`${idioma} ${tela}: a foto variou uma vez e voltou (${dif.mudou} pixels)`); continue; }
        problemas.push(`${idioma} ${tela}: três fotos diferentes da mesma versão (${dif.mudou} pixels)`);
        guardar(`${idioma}/${tela}.instavel.png`, Buffer.from(dif.png || '', 'base64'));
      }
    }
    if (contra) {
      await comOutraVersao(contra, async (dir) => {
        const la = await servir(dir);
        const deLa = new Set(telasDe(dir));
        try {
          for (const idioma of idiomas) {
            const antes = await fotografar(browser, la.url, idioma, lista.filter((t) => deLa.has(t)));
            for (const [tela, foto] of antes) {
              const dif = await comparar(comparador, foto.png, minhas.get(idioma).get(tela).png);
              console.log(`${idioma} ${tela}: ${(dif.fracao * 100).toFixed(2)}% mudou desde ${contra}`);
              if (dif.mudou > RUIDO) { guardar(`${idioma}/${tela}.antes.png`, foto.png); guardar(`${idioma}/${tela}.diferenca.png`, Buffer.from(dif.png || '', 'base64')); }
            }
          }
        } finally { la.fechar(); }
      });
    }
    /* eslint-enable no-await-in-loop */
    return { telas: lista.length, idiomas: idiomas.length, problemas };
  } finally { aqui.fechar(); await browser.close(); }
}

module.exports = { opcoes, telasDe };

if (require.main === module) {
  const o = opcoes(process.argv.slice(2));
  correr(o).then(({ telas, idiomas, problemas }) => {
    for (const p of problemas) console.error(`✗ ${p}`);
    console.log(`${telas} telas em ${idiomas} idiomas, ${problemas.length} problemas. Fotos em ${o.saida}`);
    process.exit(problemas.length ? 1 : 0);
  }, (e) => { console.error(e); process.exit(2); });
}
