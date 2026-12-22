'use strict';
/*
 * Janela de Novidades repaginada (depois da 0.11.17, quando ela nem chegou a aparecer).
 * Monta a janela no Node com todas as notas reais e com notas quebradas, e confere a blindagem do fluxo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const J = require('../src/novidades-janela.js');
const ptBR = JSON.parse(read('locales/pt-BR/common.json'));

function notasReais() {
  const ctx = vm.createContext({ NexoI18n: require('../src/i18n.js') });
  for (const file of ['src/novidades/0.11.4-a-0.11.11.js', 'src/novidades/0.8.0-a-0.11.3.js', 'src/novidades.js']) vm.runInContext(read(file), ctx, { filename: file });
  return vm.runInContext('globalThis.NexoNovidades.versions', ctx);
}

test('novidades: todas as notas reais montam, com versão, título e todos os itens', () => {
  const lista = notasReais().map(J.normalizar);
  assert.ok(lista.length > 20);
  assert.ok(lista.every(Boolean), 'nenhuma nota real pode ser descartada');
  lista.forEach((nota, i) => {
    const html = J.montar(lista, i);
    assert.match(html, new RegExp(`Versão ${nota.version.replaceAll('.', '\\.')}`));
    assert.match(html, /id="nv-title"/);
    assert.match(html, new RegExp(`${i + 1} de ${lista.length}`));
    for (const parte of nota.sections) for (const item of parte.items) assert.ok(html.includes(J.escapar(item.title)), `${nota.version}: ${item.title}`);
  });
  assert.match(J.montar(lista, 0), /data-nv="older"(?! disabled)/);
  assert.match(J.montar(lista, 0), /data-nv="newer" disabled/);
  assert.match(J.montar(lista, lista.length - 1), /data-nv="older" disabled/);
});

test('novidades: nota quebrada vira nota válida (ou some), nunca derruba a janela', () => {
  assert.equal(J.normalizar(null), null);
  assert.equal(J.normalizar('0.11.17'), null);
  assert.equal(J.normalizar({ title: 'sem versão' }), null);
  const nota = J.normalizar({ version: '9.9.9', date: 'ontem', sections: [
    null, 'texto solto', { title: 'Sem itens', items: [] }, { title: 'Tom estranho', tone: 'xyz', items: [{ title: 'ok' }, null, {}, { text: 42 }] }
  ] });
  assert.equal(nota.title, '9.9.9');
  assert.equal(nota.date, '');
  assert.equal(nota.sections.length, 1);
  assert.equal(nota.sections[0].tone, 'new');
  assert.deepEqual(nota.sections[0].items.map((it) => it.title || it.text), ['ok', '42']);
  const html = J.montar([nota], 0);
  assert.doesNotMatch(html, /nv-rail/, 'uma versão só não precisa de trilho');
  assert.match(J.montar([J.normalizar({ version: '1.0.0' })], 0), /nv-empty/);
  assert.throws(() => J.montar([], 0));
});

test('novidades: nada das notas entra como HTML', () => {
  const nota = J.normalizar({ version: '1.0.0"><b>', emoji: '<img src=x onerror=alert(1)>', title: '<script>x</script>', tagline: '"aspas"', sections: [
    { emoji: '<i>', title: '<b>t</b>', tone: 'fix', items: [{ emoji: '<svg/onload=1>', title: '<a href=javascript:1>', text: "it's <em>" }] }
  ] });
  const html = J.montar([nota], 0);
  assert.doesNotMatch(html, /<script|<img|<svg|<a href|<b>|<i>/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /it&#39;s &lt;em&gt;/);
});

test('novidades: resumo por tom e plural pelo i18n', () => {
  const nota = J.normalizar({ version: '1.0.0', sections: [
    { tone: 'new', items: [{ title: 'a' }, { title: 'b' }] }, { tone: 'fix', items: [{ title: 'c' }] }
  ] });
  assert.deepEqual(J.resumo(nota), { new: 2, up: 0, fix: 1 });
  const html = J.montar([nota], 0);
  assert.match(html, /<li data-tone="new">2 novidades<\/li>/);
  assert.doesNotMatch(html, /data-tone="up">/);
  const i18n = { locale: 'pt-BR', t: (k, v, r) => r.replace('{version}', v?.version ?? '').replace('{index}', v?.index ?? '').replace('{total}', v?.total ?? ''), tp: (k, n) => `[${n}] ${k.split('.').pop()}` };
  assert.match(J.montar([nota], 0, { i18n }), /\[1\] fix/);
  const quebrado = { t: () => { throw new Error('i18n caiu'); }, tp: () => { throw new Error('i18n caiu'); } };
  assert.match(J.montar([nota], 0, { i18n: quebrado }), /Versão 1\.0\.0/, 'i18n com defeito cai no português');
});

test('novidades: com o i18n de verdade (carregado ou ainda vazio) nenhum texto vira "null" nem a chave crua', () => {
  const lista = notasReais().map(J.normalizar);
  const real = require('../src/i18n.js');
  // Mesma assinatura do src/i18n.js, mas sem nenhuma tabela carregada (a tela antes do fetch dos idiomas).
  const vazio = { locale: 'pt-BR', t: (k, a, b) => { const vars = a && typeof a === 'object' ? a : null; const r = vars ? b : a; return r === undefined ? k : r; }, tp: (k, n, v, r) => (r === undefined ? k : r) };
  for (const i18n of [real, vazio, null]) {
    const html = J.montar(lista, 0, { i18n }) + J.reserva('1.0.0', { i18n });
    assert.doesNotMatch(html, />null<|"null"|> ?null ?›|‹ null|novidades\./, i18n === real ? 'i18n real' : i18n ? 'i18n vazio' : 'sem i18n');
    assert.match(html, /Bora!/);
    assert.match(html, /\d+ novidades/);
  }
});

test('novidades: a reserva tem título, link do GitHub e botão de fechar', () => {
  const html = J.reserva('0.11.18');
  assert.match(html, /Novidades da versão 0\.11\.18/);
  assert.match(html, /data-nv="github"/);
  assert.match(html, /data-nv="close"/);
  assert.match(J.reserva('<b>'), /&lt;b&gt;/);
});

test('novidades: todo texto da janela está no pt-BR com o mesmo texto de reserva', () => {
  for (const [chave, texto] of Object.entries(J.RESERVA)) {
    if (/^novidades\.count\./.test(chave)) { assert.equal(ptBR[`${chave}_other`], texto, chave); assert.ok(ptBR[`${chave}_one`], `${chave}_one`); }
    else assert.equal(ptBR[chave], texto, chave);
  }
});

test('novidades: vista só quando a janela apareceu e a pessoa fechou', () => {
  const src = read('src/view-novidades.js');
  const fluxo = src.slice(src.indexOf('Nexo.showNovidades = '));
  const antesDeMostrar = fluxo.slice(0, fluxo.indexOf('show(version, {'));
  assert.equal((antesDeMostrar.match(/write\(SEEN_KEY/g) || []).length, 1, 'só instalação nova ou versão sem notas marcam antes');
  assert.match(fluxo, /show\(version, \{ onShown: \(\) => \{ apareceu = true; \}, onClosed: \(\) => \{ if \(apareceu\) write\(SEEN_KEY, version\); \} \}\)/);
  assert.match(src, /if \(visivel\(card\)\) onShown\?\.\(\);/);
  assert.match(src, /const close = \(\) => \{ onClosed\?\.\(\);/);
  // Instalação nova também exige não conhecer nenhuma versão anterior (histórico e perfil podem sumir numa migração).
  assert.match(fluxo, /const fresh = !seen && !conhecidas && /);
  assert.match(src, /catch \(error\) \{\s*relatar\(`a versão \$\{version\} não montou/);
});

test('novidades: estilo próprio, sem animação infinita nem branco e preto puros', () => {
  const css = read('novidades.css');
  assert.doesNotMatch(css, /infinite/);
  assert.doesNotMatch(css, /transition:\s*all/);
  assert.doesNotMatch(css, /#fff\b|#ffffff\b|#000\b|#000000\b/i);
  assert.doesNotMatch(css, /text-transform:\s*uppercase/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(read('theme.css'), /\.nv-/, 'o estilo antigo saiu do theme.css');
  const html = read('index.html');
  assert.match(html, /href="novidades\.css"/);
  assert.ok(html.indexOf('src/novidades-janela.js') < html.indexOf('src/view-novidades.js'));
  assert.ok(JSON.parse(read('package.json')).build.files.includes('novidades.css'));
});

test('novidades: cada item real mostra o emoji dele, e a versão veste o seu', () => {
  const lista = notasReais().map(J.normalizar);
  lista.forEach((nota, i) => {
    const html = J.montar(lista, i);
    assert.match(nota.emoji, /\p{Extended_Pictographic}/u, `${nota.version} sem emoji`);
    for (const parte of nota.sections) for (const item of parte.items) {
      assert.match(item.emoji, /\p{Extended_Pictographic}|\p{Regional_Indicator}/u, `${nota.version}: ${item.title} sem emoji`);
      assert.ok(html.includes(`>${item.emoji}</span>`), `${nota.version}: ${item.title}`);
    }
    assert.ok(J.emojisDe(nota).length > 0);
  });
  assert.match(J.montar(lista, 0), /data-nv="festa"/, 'o emoji grande é um botão');
});

test('novidades: emoji que não é emoji vira o do tom', () => {
  const nota = J.normalizar({ version: '1.0.0', emoji: 'abc', sections: [{ tone: 'fix', emoji: 7, items: [{ emoji: '<b>', title: 'x' }] }] });
  assert.equal(nota.emoji, '✨');
  assert.equal(nota.sections[0].items[0].emoji, '🛠️');
});

test('novidades: data recente vira "hoje" ou "há N dias"; antiga ou inválida some', () => {
  const agora = new Date('2026-12-22T15:00:00').getTime();
  assert.equal(J.faz('2026-12-22', 'pt-BR', agora), 'hoje');
  assert.equal(J.faz('2026-12-21', 'pt-BR', agora), 'ontem');
  assert.equal(J.faz('2026-12-16', 'pt-BR', agora), 'há 6 dias');
  for (const iso of ['2026-10-01', '2026-12-24', '', 'ontem']) assert.equal(J.faz(iso, 'pt-BR', agora), '', iso);
});

test('novidades: a chuva de emojis respeita modo leve e movimento reduzido, e cai uma vez', () => {
  const tela = read('src/view-novidades.js');
  const css = read('novidades.css');
  assert.match(tela, /prefers-reduced-motion/);
  assert.match(tela, /Nexo\.effectsLite/);
  assert.match(css, /body\.lite \.nv-backdrop \*/);
  assert.match(css, /\.nv-chuva \{[^}]*pointer-events: none/);
});

test('novidades: a barra de versões agrupa por mês e marca só a aberta', () => {
  const nota = (version, date) => J.normalizar({ version, date, emoji: '🌸', sections: [] });
  const html = J.montar([nota('1.0.3', '2026-12-22'), nota('1.0.2', '2026-12-16'), nota('1.0.1', '2026-11-25'), nota('1.0.0', 'sem data')], 1);
  assert.deepEqual([...html.matchAll(/class="nv-mes">([^<]+)</g)].map((m) => m[1]), ['Dezembro de 2026', 'Novembro de 2026']);
  assert.equal((html.match(/data-nv-ir=/g) || []).length, 4);
  assert.match(html, /data-nv-ir="1" aria-current="true"/);
  assert.equal((html.match(/aria-current/g) || []).length, 1);
  assert.match(html, /<time datetime="2026-12-22">22 de dez<\/time>/);
});
