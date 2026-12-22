/* Item 41, parte 7: catálogo, Novidades, frase de consentimento e mensagens do processo principal em qualquer idioma. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { comIdiomaFalso } = require('./idioma-falso.cjs');
const I18n = require('../src/i18n.js');

const CHAVE = /^‹[\w.-]+›$/;
const RAIZ = path.join(__dirname, '..');

test('processo principal: o erro nasce no idioma da pessoa', async () => {
  await comIdiomaFalso(async () => {
    const { parseCallback, validateIdToken } = require('../electron/account.cjs');
    assert.match(parseCallback('/?error=access_denied', 's').error, CHAVE);
    assert.match(validateIdToken(null, 'x').reason, CHAVE);
    const E2EE = require('../electron/sync/e2ee.cjs');
    assert.throws(() => E2EE.keyFromPhrase('uma duas'), (e) => CHAVE.test(e.message) && e.code === 'tamanho');
    assert.throws(() => E2EE.decrypt(E2EE.randomKey(), 'AAAA'), (e) => CHAVE.test(e.message) && e.code === 'formato');
    const Seed = require('../electron/sync/portable-seed.cjs');
    assert.throws(() => Seed.peekSeed(Buffer.from('oi')), (e) => CHAVE.test(e.message) && e.code === 'formato');
    const vault = require('../electron/vault-async.cjs').createVault({ safeStorage: {}, platform: 'linux' });
    await assert.rejects(vault.selar('x'), (e) => CHAVE.test(e.message) && e.code === 'SEM_COFRE');
  });
});

test('login: o que vem no endereço nunca vira HTML na página de retorno', async () => {
  const { loopbackAuthorize } = require('../electron/account.cjs');
  const http = require('node:http');
  let corpo = '';
  await assert.rejects(loopbackAuthorize({
    createServer: http.createServer, buildUrl: ({ redirectUri }) => redirectUri,
    openExternal: async (url) => { corpo = await (await fetch(`${url}?error=${encodeURIComponent('<img src=x>')}`)).text(); }
  }));
  await new Promise((r) => { setTimeout(r, 50); });
  assert.ok(corpo.includes('img src=x') && !corpo.includes('<img'), corpo);
});

test('registro de erros: a mensagem traduzida volta ao português, para o mesmo erro cair no mesmo grupo', () => {
  const { emPortugues } = require('../electron/texto-original.cjs');
  const pt = I18n.MESSAGES['pt-BR'];
  const ja = I18n.MESSAGES.ja;
  I18n.setLanguage('ja');
  try {
    // Chaves que já têm tradução: uma frase inteira e uma com valor no meio.
    const inteira = Object.keys(ja).find((k) => !/\{/.test(ja[k]) && ja[k].length > 12 && Object.values(ja).filter((v) => v === ja[k]).length === 1);
    const comValor = 'home.heaviest';
    assert.equal(emPortugues(ja[inteira]), pt[inteira]);
    assert.equal(emPortugues(`Telemetria não foi enviada: ${ja[inteira]}`), `Telemetria não foi enviada: ${pt[inteira]}`);
    assert.equal(emPortugues(I18n.t(comValor, { label: 'Chrome', detail: '3 GB' })), pt[comValor].replace('{label}', 'Chrome').replace('{detail}', '3 GB'));
    assert.equal(emPortugues("ENOENT: no such file or directory, open 'x'"), "ENOENT: no such file or directory, open 'x'");
  } finally { I18n.setLanguage('pt-BR'); }
  assert.equal(emPortugues('Senha errada.'), 'Senha errada.');
});

test('frase de consentimento: vale a que a tela mostra e a original, com qualquer caixa e espaço', () => {
  const core = fs.readFileSync(path.join(RAIZ, 'src/core.js'), 'utf8').replace(/\r\n/g, '\n'); // no Windows o checkout vem com CRLF
  const fonte = core.slice(core.indexOf('function fraseDoRisco'), core.indexOf('\n}\n', core.indexOf('function fraseDoRisco')) + 2);
  const com = (frase) => vm.runInNewContext(`${fonte}; fraseDoRisco`, { window: { NexoI18n: { t: () => frase }, NexoLab: { CONSENT_PHRASE: 'ENTENDO O RISCO' } } });
  assert.equal(com('I UNDERSTAND THE RISK')('  i understand  the risk '), 'ENTENDO O RISCO');
  assert.equal(com('I UNDERSTAND THE RISK')('entendo o risco'), 'ENTENDO O RISCO');
  assert.notEqual(com('I UNDERSTAND THE RISK')('i understand'), 'ENTENDO O RISCO');
  assert.notEqual(com('I UNDERSTAND THE RISK')(''), 'ENTENDO O RISCO');
  for (const arquivo of ['src/view-lab.js', 'src/view-optimizer/resultado.js', 'src/views/cortex/laboratorio.js', 'src/views/cortex/painel.js']) assert.match(fs.readFileSync(path.join(RAIZ, arquivo), 'utf8'), /fraseDoRisco\(/, arquivo);
});

test('Steam: a loja é pedida no idioma da pessoa e o cache não mistura idiomas', async () => {
  const { createSteamDetails } = require('../electron/steam-details.cjs');
  const pedidos = [];
  const criar = () => createSteamDetails({ fetchJson: async (url) => { pedidos.push(url); return {}; }, fs: { readFile: async () => { throw new Error('vazio'); }, writeFile: async () => {}, mkdir: async () => {} }, path, cacheDir: '/tmp/x' });
  const steam = criar();
  await steam.store('10').catch(() => {});
  I18n.setLanguage('ja');
  try { await steam.store('10').catch(() => {}); } finally { I18n.setLanguage('pt-BR'); }
  assert.match(pedidos[0], /l=brazilian&cc=BR/);
  assert.match(pedidos[1], /l=japanese$/);
});

test('catálogo de técnicas e Novidades: todo texto sai no idioma da tela', () => {
  comIdiomaFalso(() => {
    const Catalogo = require('../src/catalog.js');
    for (const tecnica of Catalogo.list()) for (const campo of ['titulo', 'mecanismo', 'oQueAltera', 'porQuePodeAjudar', 'quandoNaoAjuda', 'oQuePodeMudar', 'reversao', 'medicao', 'estado']) assert.match(tecnica[campo], CHAVE, `${tecnica.id}.${campo}`);
    const ctx = vm.createContext({ NexoI18n: I18n });
    for (const file of ['src/novidades/0.11.4-a-0.11.11.js', 'src/novidades/0.8.0-a-0.11.3.js', 'src/novidades.js']) vm.runInContext(fs.readFileSync(path.join(RAIZ, file), 'utf8'), ctx);
    const notas = vm.runInContext('globalThis.NexoNovidades.versions', ctx);
    assert.ok(notas.length > 20);
    for (const nota of notas) {
      const textos = [nota.title, nota.tagline, ...nota.sections.flatMap((s) => [s.title, ...s.items.flatMap((i) => [i.title, i.text])])];
      for (const texto of textos) assert.match(texto, CHAVE, nota.version);
    }
  });
});
