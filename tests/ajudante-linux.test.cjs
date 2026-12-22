/*
 * Ajudante do Linux (0.11.18, fatia 18.3c): a regra do polkit, o pacote, o cliente do app e o próprio ajudante.
 * O caminho inteiro (systemd, polkit e um TRIM de verdade) roda no CI, em .github/workflows/linux-helper.yml.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { CAMINHO, createAjudante } = require('../electron/broker/ajudante-linux.cjs');

const RAIZ = path.join(__dirname, '..');
const PASTA = path.join(RAIZ, 'installer', 'linux');
const ler = (...partes) => fs.readFileSync(path.join(...partes), 'utf8').replace(/\r\n/g, '\n');
const helper = ler(PASTA, 'nexo-helper.py');
const ACAO = 'com.samuklvm.nexo.trim';

test('regra do polkit: só quem administra o PC, sentado nele, e só o TRIM do Nexo', () => {
  let regra = null;
  const polkit = { Result: { YES: 'yes', NOT_HANDLED: null }, addRule: (fn) => { regra = fn; } };
  vm.runInNewContext(ler(PASTA, '50-nexo-care.rules'), { polkit });
  const pessoa = (extra = {}, grupos = ['sudo']) => ({ local: true, active: true, isInGroup: (g) => grupos.includes(g), ...extra });
  const pedir = (sujeito, id = ACAO) => regra({ id }, sujeito);
  assert.equal(pedir(pessoa()), 'yes');
  assert.equal(pedir(pessoa({}, ['wheel'])), 'yes');
  assert.equal(pedir(pessoa({}, ['users'])), null);
  assert.equal(pedir(pessoa({ local: false })), null, 'por SSH pede a senha');
  assert.equal(pedir(pessoa({ active: false })), null, 'com outra pessoa na tela pede a senha');
  assert.equal(pedir(pessoa(), 'org.freedesktop.policykit.exec'), null);
  // O polkit antigo (antes do 106) lê o .pkla, com a mesma decisão.
  const pkla = ler(PASTA, '50-nexo-care.pkla');
  for (const linha of ['Identity=unix-group:sudo;unix-group:wheel', `Action=${ACAO}`, 'ResultAny=auth_admin', 'ResultInactive=auth_admin', 'ResultActive=yes']) assert.ok(pkla.includes(`\n${linha}\n`), linha);
});

test('pacote .deb: tudo no lugar, e os nomes batem entre o ajudante, o systemd, o polkit e o app', () => {
  const { build } = JSON.parse(ler(RAIZ, 'package.json'));
  const destinos = Object.fromEntries(build.deb.fpm.map((par) => par.split('=')).map(([de, para]) => [path.basename(de), para]));
  for (const par of build.deb.fpm) assert.ok(fs.existsSync(path.join(RAIZ, par.split('=')[0])), par);
  assert.ok(build.deb.depends.includes('python3'));
  assert.ok(helper.includes(`APP = '/opt/${build.productName}/${build.linux.executableName}'`));
  assert.ok(helper.includes(`ACAO = '${ACAO}'`));
  assert.ok(ler(PASTA, 'com.samuklvm.nexo.policy').includes(`<action id="${ACAO}">`));
  assert.ok(ler(PASTA, 'nexo-helper.socket').includes(`ListenStream=${CAMINHO}\n`));
  assert.ok(ler(PASTA, 'nexo-helper@.service').includes(`ExecStart=/usr/bin/python3 -I ${destinos['nexo-helper.py']}\n`));
  assert.match(destinos['50-nexo-care.rules'], /^\/usr\/share\/polkit-1\/rules\.d\//);
});

test('scripts do pacote: começam iguais aos do electron-builder (uma versão nova dele aparece aqui)', () => {
  const modelos = path.join(RAIZ, 'node_modules', 'app-builder-lib', 'templates', 'linux');
  for (const nome of ['after-install.tpl', 'after-remove.tpl']) {
    const [deles, nosso] = ler(PASTA, nome).split('# ---- Nexo ----');
    assert.equal(deles.trim(), ler(modelos, nome).trim(), nome);
    assert.doesNotMatch(nosso, /\$\{/, 'o electron-builder trocaria ${...}');
  }
});

/** Servidor falso no lugar do ajudante; `responder(pedido, conexao)`. */
async function comServidor(responder, usar) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ajudante-'));
  const caminho = process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(dir)}` : path.join(dir, 's.sock');
  const servidor = net.createServer((c) => { c.on('error', () => {}); c.once('data', (d) => responder(JSON.parse(d.toString()), c)); });
  await new Promise((pronto) => { servidor.listen(caminho, pronto); });
  try { await usar(caminho); } finally { servidor.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('cliente: status vale por 5 minutos, o TRIM traz o tamanho e a recusa diz se cabe a senha', async () => {
  let pedidos = 0; let agora = 0; let resposta = { ok: true, autorizado: true };
  await comServidor((pedido, c) => { pedidos += 1; assert.equal(pedido.v, 1); c.end(`${JSON.stringify(resposta)}\n`); }, async (caminho) => {
    const ajudante = createAjudante({ caminho, now: () => agora });
    assert.equal(await ajudante.podeSozinho(), true);
    assert.equal(await ajudante.podeSozinho(), true);
    assert.equal(pedidos, 1);
    agora = 6 * 60 * 1000; resposta = { ok: true, autorizado: false };
    assert.equal(await ajudante.podeSozinho(), false);
    resposta = { ok: true, bytes: 3 * 1024 ** 3 };
    assert.deepEqual(await ajudante.trim('/'), { ok: true, resumo: '/: 3.0 GiB' });
    assert.deepEqual(await ajudante.rodar('otimizar-unidade', '/'), { ok: true, code: 0, resumo: '/: 3.0 GiB' });
    assert.equal((await ajudante.rodar('sfc', null)).ok, false);
    resposta = { ok: false, motivo: 'autorizacao' };
    assert.deepEqual(await ajudante.trim('/'), { ok: false, motivo: 'autorizacao', usarSenha: true });
    resposta = { ok: false, motivo: 'sem-trim' };
    assert.equal((await ajudante.trim('/')).usarSenha, false, 'o disco não aceita: a senha não mudaria nada');
    resposta = 'qualquer coisa';
    assert.deepEqual(await ajudante.trim('/'), { ok: false, motivo: 'resposta', usarSenha: false });
  });
});

test('cliente: sem o ajudante (AppImage) vai para a senha, e parar fecha a conexão', async () => {
  const semNada = createAjudante({ caminho: path.join(os.tmpdir(), 'nexo-nao-existe.sock') });
  assert.equal(await semNada.podeSozinho(), false);
  assert.deepEqual(await semNada.trim('/'), { ok: false, motivo: 'ausente', usarSenha: true });
  assert.equal(await semNada.parar(), false);
  let fechou; const fechada = new Promise((r) => { fechou = r; });
  let chegou; const chegada = new Promise((r) => { chegou = r; });
  await comServidor((_pedido, c) => { c.once('close', fechou); chegou(); }, async (caminho) => {
    const ajudante = createAjudante({ caminho });
    const trabalho = ajudante.trim('/');
    await chegada;
    assert.equal(await ajudante.parar(), true);
    assert.deepEqual(await trabalho, { ok: false, cortada: true });
    await fechada;
  });
});

/** O ajudante de verdade, com a conexão, o programa esperado e o pkcheck trocados. */
const ROTEIRO = String.raw`
import importlib.util, json, os, socket, sys
spec = importlib.util.spec_from_file_location('helper', sys.argv[1])
h = importlib.util.module_from_spec(spec); spec.loader.exec_module(h)
h.parar_se_fechar = lambda conexao: None
eu = os.readlink('/proc/self/exe')
def caso(pedido, app=eu, pkcheck='/bin/true'):
    h.APP, h.PKCHECK = app, pkcheck
    a, b = socket.socketpair()
    a.sendall(pedido if isinstance(pedido, bytes) else json.dumps(pedido).encode() + b'\n'); a.shutdown(socket.SHUT_WR)
    return h.atender(b)
status, trim = {'v': 1, 'verbo': 'status'}, {'v': 1, 'verbo': 'trim', 'montagem': '/proc'}
real = h.montagens
saida = {
  'status': caso(status), 'negado': caso(status, pkcheck='/bin/false'), 'semPolkit': caso(status, pkcheck='/nao/existe'),
  'outroPrograma': caso(status, app='/opt/outro'), 'semSenha': caso(trim, pkcheck='/bin/false'), 'proc': caso(trim),
  'naoMontagem': caso({**trim, 'montagem': '/proc/sys/../..'}), 'numero': caso({**trim, 'montagem': 7}),
  'lixo': caso(b'{nada\n'), 'semFim': caso(b'{}'), 'grande': caso(b'x' * 5000), 'verbo': caso({'v': 1, 'verbo': 'sh'}), 'versao': caso({'v': 2, 'verbo': 'status'}), 'lista': caso([1]),
}
h.montagens = lambda: {k: (p, 'ext4') for k, (p, t) in real().items()}
saida['semTrim'] = caso(trim)
h.montagens = lambda: {1: ('/usr', 'ext4')}
saida['trocada'] = caso({**trim, 'montagem': '/usr'})
print(json.dumps(saida))
`;
const semPython = process.platform !== 'linux' || spawnSync('python3', ['--version']).status !== 0;

test('ajudante: confere o programa, pergunta ao polkit e só aceita montagem de verdade', { skip: semPython && 'só no Linux com python3' }, () => {
  const { status, stdout, stderr } = spawnSync('python3', ['-I', '-B', '-c', ROTEIRO, path.join(PASTA, 'nexo-helper.py')], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  const visto = JSON.parse(stdout);
  assert.deepEqual(visto.status, { ok: true, autorizado: true });
  assert.deepEqual(visto.negado, { ok: true, autorizado: false });
  assert.deepEqual(visto.semPolkit, { ok: true, autorizado: false });
  const recusa = (motivo) => ({ ok: false, motivo });
  assert.deepEqual(visto.outroPrograma, recusa('programa'));
  assert.deepEqual(visto.semSenha, recusa('autorizacao'));
  for (const nome of ['proc', 'naoMontagem', 'numero', 'trocada']) assert.deepEqual(visto[nome], recusa('montagem'), nome);
  for (const nome of ['lixo', 'semFim', 'grande', 'verbo', 'versao', 'lista']) assert.deepEqual(visto[nome], recusa('pedido'), nome);
  assert.deepEqual(visto.semTrim, recusa('sem-trim'));
});

test('ajudante: nada de abrir programa a pedido, só o pkcheck de caminho fixo', () => {
  assert.equal([...helper.matchAll(/subprocess\.(?:run|Popen|call|check_\w+)\(|os\.(?:system|exec\w*|spawn\w*|popen)\(/g)].length, 1);
  assert.match(helper, /comando = \[PKCHECK, /);
  assert.doesNotMatch(helper, /shell\s*=/);
});
