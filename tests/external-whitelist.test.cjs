const test = require('node:test');
const assert = require('node:assert/strict');
const Externos = require('../electron/external-whitelist.cjs');

const { REGRAS, conferir, comHosts, criarAbridor, hostDe } = Externos;

test('conferir: só https comum, sem usuário, senha nem porta, e o host da regra', () => {
  assert.equal(conferir('https://learn.microsoft.com/windows/x', REGRAS.docs), 'https://learn.microsoft.com/windows/x');
  for (const ruim of ['http://learn.microsoft.com/x', 'https://user:pw@learn.microsoft.com/', 'https://learn.microsoft.com:8443/',
    'https://learn.microsoft.com.mal.example/', 'javascript:alert(1)', 'file:///C:/Windows/notepad.exe', 'https://evil.example/learn.microsoft.com',
    '', null, 42, `https://learn.microsoft.com/${'a'.repeat(2100)}`]) {
    assert.equal(conferir(ruim, REGRAS.docs), null, String(ruim).slice(0, 60));
  }
  // O host vem normalizado pela API de URL (maiúsculas e IDN não enganam a comparação).
  assert.equal(conferir('https://LEARN.Microsoft.com/a', REGRAS.docs), 'https://learn.microsoft.com/a');
  assert.equal(conferir('https://superuser.com/q/123', REGRAS.docs), null);
});

test('dominios aceitam subdomínios; hosts só o nome exato', () => {
  const fabricante = comHosts({}, { dominios: ['amd.com'] });
  assert.ok(conferir('https://www.amd.com/drivers', fabricante));
  assert.ok(conferir('https://amd.com/', fabricante));
  assert.equal(conferir('https://notamd.com/', fabricante), null);
  assert.equal(conferir('https://www.learn.microsoft.com/', REGRAS.docs), null);
});

test('link comum aceita qualquer https, mas nunca outro esquema', () => {
  assert.ok(conferir('https://exemplo.org/a?b=1', REGRAS.link));
  assert.equal(conferir('http://exemplo.org/', REGRAS.link), null);
  assert.equal(conferir('ms-settings:privacy', REGRAS.link), null);
});

test('esquemas que não são web só passam pela expressão exata da regra', () => {
  assert.equal(conferir('ms-settings:startupapps', REGRAS.configuracoes), 'ms-settings:startupapps');
  assert.equal(conferir('windowsdefender://coreisolation', REGRAS.configuracoes), 'windowsdefender://coreisolation');
  assert.equal(conferir('ms-settings:startupapps&x', REGRAS.configuracoes), null);
  assert.equal(conferir('https://learn.microsoft.com/', REGRAS.configuracoes), null);
  assert.equal(conferir('steam://rungameid/730', REGRAS.lancador), 'steam://rungameid/730');
  assert.equal(conferir('steam://run/730//-exec', REGRAS.lancador), null);
  assert.equal(conferir('com.epicgames.launcher://apps/Fortnite?action=launch&silent=true', REGRAS.lancador), 'com.epicgames.launcher://apps/Fortnite?action=launch&silent=true');
});

test('logins: os provedores fixos e o servidor do Nexo entram por comHosts', () => {
  const regra = comHosts(REGRAS.oauth, { hosts: [hostDe('https://servidor.exemplo/v1')] });
  assert.ok(conferir('https://accounts.google.com/o/oauth2/v2/auth?x=1', regra));
  assert.ok(conferir('https://servidor.exemplo/v1/steam/start?port=1', regra));
  assert.equal(conferir('https://outro.exemplo/', regra), null);
  assert.equal(hostDe('http://inseguro.exemplo'), null);
  assert.equal(hostDe('não é url'), null);
});

test('apoio ao projeto: só o Patreon, pelo endereço exato', () => {
  assert.ok(conferir('https://www.patreon.com/c/samuklvm/membership', REGRAS.apoio));
  for (const ruim of ['http://www.patreon.com/c/samuklvm', 'https://patreon.com.mal.example/', 'https://github.com/Samuklvm']) assert.equal(conferir(ruim, REGRAS.apoio), null, ruim);
});

test('criarAbridor: entrega ao sistema só o endereço conferido e registra a recusa sem o endereço inteiro', async () => {
  const abertos = []; const avisos = [];
  const abrir = criarAbridor({ shell: { openExternal: async (url) => { abertos.push(url); } }, log: (motivo, host) => avisos.push([motivo, host]) });
  assert.equal(await abrir('https://superuser.com/q/42', REGRAS.descobertas), 'https://superuser.com/q/42');
  await assert.rejects(() => abrir('https://mal.example/segredo?token=abc', REGRAS.descobertas), (e) => e.code === 'LINK_RECUSADO' && /não permitido/.test(e.message));
  assert.deepEqual(abertos, ['https://superuser.com/q/42']);
  assert.deepEqual(avisos, [['recusado', 'mal.example']]);
  assert.throws(() => criarAbridor({}), TypeError);
});
