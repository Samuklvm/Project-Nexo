const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cleanContext, makeRedactor } = require('../electron/scrubber.cjs');
const { signatureOf } = require('../electron/error-log.cjs');

const redact = makeRedactor({ home: 'C:\\Users\\ana', user: 'ana' });
// Chaves de mentira, montadas em pedaços (nenhuma aparece inteira no arquivo).
const corpo = 'falsa'.repeat(6) + 'Ab';

test('chaves de todos os provedores saem, no meio da frase e coladas em aspas', () => {
  for (const prefixo of ['sk-ant-api03-', 'sk-or-v1-', 'sk-proj-', 'sk-svcacct-', 'sk-', 'AIza', 'gsk_', 'nvapi-', 'ghp_', 'github_pat_']) {
    const chave = prefixo + corpo;
    const texto = redact(`erro 401 com "${chave}", tente de novo`);
    assert.equal(texto, 'erro 401 com "<chave oculta>", tente de novo', prefixo);
  }
  // Prefixo conhecido cortado no meio (mensagem truncada do provedor) também sai; palavra comum não.
  assert.equal(redact(`Incorrect API key: ${'sk-proj-'}abcdef***`), 'Incorrect API key: <chave oculta>***');
  assert.equal(redact('risk-assessment e sk-curto'), 'risk-assessment e sk-curto');
});

test('IPs e MAC saem; loopback, versões e horas ficam', () => {
  assert.equal(redact('ECONNREFUSED 192.168.0.12:443'), 'ECONNREFUSED <ip>:443');
  assert.equal(redact('peer 2804:14c:5b80::1f e fe80::1%eth0'), 'peer <ip> e <ip>%eth0');
  assert.equal(redact('2001:db8:1:2:3:4:5:6'), '<ip>');
  assert.equal(redact('placa 00:1A:2B:3C:4D:5E'), 'placa <mac>');
  for (const fica of ['connect ECONNREFUSED 127.0.0.1:11434', 'driver 32.0.15.6094', 'Windows 10.0.26100.4061', 'às 20:16:23', 'std::string add::face', '300.1.1.1', 'kernel 6.18.44.1.2']) assert.equal(redact(fica), fica);
});

test('pasta pessoal, nome, e-mail e campos secretos continuam saindo', () => {
  assert.equal(redact('C:\\Users\\ana\\x.log de ana <ana.b@exemplo.com>'), '~\\x.log de <usuário> <<e-mail>>');
  assert.deepEqual(cleanContext({ apiKey: 1, host: '10.0.0.2', lista: ['ana'] }, redact), { apiKey: '<oculto>', host: '<ip>', lista: ['<usuário>'] });
});

test('redigir duas vezes dá o mesmo texto e não trava com texto hostil', () => {
  const sujo = `C:\\Users\\Outra Pessoa\\a sk-ant-${corpo} 8.8.8.8 a@b.co 2804:14c::1`;
  assert.equal(redact(redact(sujo)), redact(sujo));
  const inicio = Date.now();
  for (const pedaco of ['1.', 'fe80:', 'a@', '00:', 'sk-', 'C:\\Users\\', '"key":"\\']) redact(pedaco.repeat(20000));
  assert.ok(Date.now() - inicio < 3000, `levou ${Date.now() - inicio} ms`);
});

test('a assinatura de um erro com IP não muda com o IP oculto (os grupos já registrados continuam)', () => {
  const antes = { source: 'ipc', message: 'connect ETIMEDOUT 142.250.79.14:443', stack: '' };
  assert.equal(signatureOf({ ...antes, message: redact(antes.message) }), signatureOf(antes));
});

test('um redator só: ninguém mais no processo principal escreve regra de chave de provedor', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : /\.cjs$/.test(d.name) ? [path.join(dir, d.name)] : []));
  for (const file of walk(path.join(__dirname, '..', 'electron'))) {
    if (path.basename(file) === 'scrubber.cjs') continue;
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /<chave oculta>/, file);
  }
});
