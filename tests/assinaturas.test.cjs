/* Publicação na Microsoft Store e assinatura GPG (0.11.21, fatia 21.6): o envio à Store contra um servidor de mentira
 * montado com os formatos da documentação, o manifesto do pacote, as diferenças da versão da Store e a assinatura das
 * somas com uma chave criada na hora. O pacote instalado de verdade é conferido no Windows do CI (assinaturas.yml). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { APAGAVEIS, credenciais, criarLoja, pacotesDoEnvio } = require('../scripts/loja.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');
const SEGREDO = ['segredo', 'de', 'mentira'].join('-');
const ENV = { STORE_TENANT_ID: 'tenant-1', STORE_CLIENT_ID: 'cliente-1', STORE_CLIENT_SECRET: SEGREDO, STORE_APP_ID: '9NBLGGH4R315' };

/** O Partner Center de mentira: guarda os pedidos e segue o roteiro de situações de cada envio. */
async function partnerCenter(t, { pendente = null, situacoes = {}, pacotes = [], aoApagar = 204, falhasDeLeitura = 0 } = {}) {
  const pedidos = [];
  let quebras = falhasDeLeitura;
  const filas = structuredClone(situacoes);
  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on('data', (p) => partes.push(p));
    req.on('end', () => {
      const corpo = Buffer.concat(partes).toString();
      pedidos.push({ rota: `${req.method} ${req.url.replace('/v1.0/my/applications/9NBLGGH4R315', '')}`, corpo, headers: req.headers });
      const responder = (codigo, dados) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(dados === undefined ? '' : JSON.stringify(dados)); };
      if (req.url === '/tenant-1/oauth2/token') { responder(corpo.includes(SEGREDO) ? 200 : 401, corpo.includes(SEGREDO) ? { access_token: 'abc' } : { error: 'invalid_client' }); return; }
      if (req.url.startsWith('/sas')) { responder(201); return; }
      if (req.headers.authorization !== 'Bearer abc') { responder(401); return; }
      if (req.method === 'GET' && quebras > 0) { quebras -= 1; responder(503); return; }
      if (req.url.endsWith('/status')) {
        const id = req.url.split('/').at(-2);
        const fila = filas[id];
        const proxima = fila.length > 1 ? fila.shift() : fila[0];
        responder(200, typeof proxima === 'string' ? { status: proxima, statusDetails: { errors: [] } } : proxima);
        return;
      }
      if (req.method === 'DELETE') { responder(aoApagar); return; }
      if (req.method === 'POST' && req.url.endsWith('/submissions')) { responder(201, { id: '1152921504621243487', fileUploadUrl: `${base}/sas?sig=chave-do-envio`, visibility: 'Public', applicationPackages: pacotes }); return; }
      if (req.method === 'POST') { responder(202, { status: 'CommitStarted' }); return; }
      if (req.method === 'PUT') { responder(200, JSON.parse(corpo)); return; }
      responder(200, { id: '9NBLGGH4R315', ...(pendente ? { pendingApplicationSubmission: { id: pendente } } : {}) });
    });
  });
  await new Promise((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  t.after(() => servidor.close());
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-loja-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const zip = path.join(pasta, 'envio.zip');
  fs.writeFileSync(zip, 'conteudo do pacote');
  const dito = [];
  const loja = criarLoja({ env: ENV, login: base, api: base, espera: async () => {}, registrar: (linha) => dito.push(linha), conferirSas: false });
  return { pedidos, dito, rotas: () => pedidos.map((p) => p.rota), enviar: () => loja.enviar({ pacote: path.join('release', 'Nexo-0.11.21.appx'), zip }) };
}

test('Store: envio completo, na ordem da documentação, e sai assim que a Microsoft aceita', async (t) => {
  const pc = await partnerCenter(t, { situacoes: { '1152921504621243487': ['CommitStarted', 'CommitStarted', 'PreProcessing'] }, pacotes: [{ fileName: 'Nexo-0.11.20.appx', fileStatus: 'Uploaded', version: '0.11.20.0' }] });
  assert.deepEqual(await pc.enviar(), { enviado: true, status: 'PreProcessing' });
  assert.deepEqual(pc.rotas(), ['POST /tenant-1/oauth2/token', 'GET ', 'POST /submissions', 'PUT /submissions/1152921504621243487', 'PUT /sas?sig=chave-do-envio', 'POST /submissions/1152921504621243487/commit',
    'GET /submissions/1152921504621243487/status', 'GET /submissions/1152921504621243487/status', 'GET /submissions/1152921504621243487/status']);
  const mudanca = JSON.parse(pc.pedidos[3].corpo);
  assert.deepEqual(mudanca.applicationPackages.map((p) => [p.fileName, p.fileStatus]), [['Nexo-0.11.20.appx', 'PendingDelete'], ['Nexo-0.11.21.appx', 'PendingUpload']]);
  assert.equal(mudanca.visibility, 'Public', 'o resto do envio segue como estava');
  assert.equal(mudanca.fileUploadUrl, undefined, 'o endereço com a chave não volta no pedido');
  assert.equal(pc.pedidos[4].headers['x-ms-blob-type'], 'BlockBlob');
  assert.equal(pc.pedidos[4].headers.authorization, undefined, 'a credencial do Partner Center não vai ao armazenamento');
  assert.equal(pc.pedidos[4].corpo, 'conteudo do pacote');
  assert.doesNotMatch(pc.dito.join('\n'), /segredo-de-mentira|chave-do-envio|abc/);
});

test('Store: rascunho esquecido sai do caminho; envio em avaliação nunca é tocado', async (t) => {
  for (const status of ['PendingCommit', 'CommitFailed', 'CertificationFailed']) {
    const pc = await partnerCenter(t, { pendente: '1152921504621243610', situacoes: { '1152921504621243610': [status], '1152921504621243487': ['PreProcessing'] } });
    assert.equal((await pc.enviar()).enviado, true, status);
    assert.ok(pc.rotas().indexOf('DELETE /submissions/1152921504621243610') < pc.rotas().indexOf('POST /submissions'));
  }
  for (const status of ['CommitStarted', 'PreProcessing', 'Certification', 'PendingPublication', 'Publishing', 'Release', 'SituacaoNova']) {
    const pc = await partnerCenter(t, { pendente: '1152921504621243610', situacoes: { '1152921504621243610': [status] } });
    assert.deepEqual(await pc.enviar(), { enviado: false, motivo: 'em-andamento' }, status);
    assert.ok(pc.rotas().every((rota) => !/^(DELETE|PUT|POST \/submissions)/.test(rota)), status);
    assert.equal(APAGAVEIS.has(status), false);
  }
});

test('Store: a avaliação começou entre a leitura e o pedido (409): não insiste', async (t) => {
  const pc = await partnerCenter(t, { pendente: '1152921504621243610', situacoes: { '1152921504621243610': ['PendingCommit'] }, aoApagar: 409 });
  assert.deepEqual(await pc.enviar(), { enviado: false, motivo: 'em-andamento' });
  assert.equal(pc.rotas().filter((r) => r.startsWith('DELETE')).length, 1);
});

test('Store: versão já publicada não vira envio novo, e o rascunho criado para olhar é apagado', async (t) => {
  const pc = await partnerCenter(t, { pacotes: [{ fileName: 'Nexo-0.11.21.appx', fileStatus: 'Uploaded' }] });
  assert.deepEqual(await pc.enviar(), { enviado: false, motivo: 'ja-publicada' });
  assert.equal(pc.rotas().at(-1), 'DELETE /submissions/1152921504621243487');
  assert.equal(pacotesDoEnvio([{ fileName: 'a', fileStatus: 'Uploaded' }], 'a'), null);
});

test('Store: recusa vira erro com o motivo dela; leitura repete em erro passageiro, mudança não', async (t) => {
  const recusado = await partnerCenter(t, { situacoes: { '1152921504621243487': ['CommitStarted', { status: 'CommitFailed', statusDetails: { errors: [{ code: 'InvalidPackage', details: 'versão repetida' }] } }] } });
  await assert.rejects(recusado.enviar(), /CommitFailed.*InvalidPackage: versão repetida/);
  const instavel = await partnerCenter(t, { situacoes: { '1152921504621243487': ['PreProcessing'] }, falhasDeLeitura: 2 });
  assert.equal((await instavel.enviar()).enviado, true);
  assert.equal(instavel.rotas().filter((r) => r === 'POST /submissions').length, 1);
});

test('Store: credencial que falta é dita pelo nome, nunca pelo valor; endereço de envio só do Azure', async () => {
  assert.throws(() => credenciais({ ...ENV, STORE_CLIENT_ID: ' ', STORE_APP_ID: '' }), /STORE_CLIENT_ID, STORE_APP_ID/);
  assert.throws(() => credenciais({ ...ENV, STORE_APP_ID: '../outro' }), /STORE_APP_ID inválido/);
  const respostas = [{ access_token: 'x' }, {}, { id: '7', fileUploadUrl: 'https://exemplo.com/?sig=1', applicationPackages: [] }, {}];
  const loja = criarLoja({ env: ENV, registrar() {}, fetchImpl: async () => new Response(JSON.stringify(respostas.shift())) });
  await assert.rejects(loja.enviar({ pacote: 'a.appx', zip: __filename }), /fora do Azure/);
});

test('pacote da Store: manifesto sem Registro e AppData de mentira, ícones do Nexo e nada do instalador', () => {
  const { msixConfig } = require('../scripts/msix-config.cjs');
  const c = msixConfig({ MSIX_IDENTITY_NAME: 'NexoTeste.NexoDeviceCare', MSIX_PUBLISHER: 'CN=Nexo Teste' });
  const pasta = path.join(root, c.directories.buildResources);
  const manifesto = fs.readFileSync(path.join(pasta, c.appx.customManifestPath), 'utf8');
  assert.match(manifesto, /<desktop6:RegistryWriteVirtualization>disabled</);
  assert.match(manifesto, /<desktop6:FileSystemWriteVirtualization>disabled</);
  assert.match(manifesto, /rescap:Capability Name="unvirtualizedResources"/);
  assert.match(manifesto, /StartupTask TaskId="NexoInicio" Enabled="false"/, 'iniciar com o Windows só quando a pessoa ligar');
  assert.doesNotMatch(manifesto, /allowElevation|requireAdministrator/);
  const modelo = fs.readFileSync(path.join(root, 'node_modules/app-builder-lib/templates/appx/appxmanifest.xml'), 'utf8');
  const conhecidas = new Set([...modelo.matchAll(/\$\{(\w+)\}/g)].map((m) => m[1]));
  for (const [, macro] of manifesto.matchAll(/\$\{(\w+)\}/g)) assert.ok(conhecidas.has(macro), `macro ${macro}`);
  const icones = fs.readdirSync(path.join(pasta, 'appx'));
  // O electron-builder completa o que faltar com ícones de exemplo, e a Store reprova pacote com ícone de exemplo.
  for (const nome of ['StoreLogo', 'Square150x150Logo', 'Square44x44Logo', 'Wide310x150Logo']) assert.ok(icones.some((i) => i.startsWith(nome)), nome);
  assert.deepEqual(c.win.extraResources.map((i) => i.to).sort((a, b) => a.localeCompare(b)), ['sensor-host', 'shm']);
});

test('versão da Store: não procura instalador no GitHub, não pede administrador e não entra na inicialização', () => {
  const ver = (naLoja) => JSON.parse(execFileSync(process.execPath, ['-e', `${naLoja ? 'process.windowsStore = true;' : ''}
    const L = require('./electron/loja-microsoft.cjs');
    console.log(JSON.stringify([L.NA_LOJA, L.peloInstalador({ isPackaged: true }), L.peloInstalador({ isPackaged: false }), L.estadoDaLoja('1.2.3').state]));`], { cwd: root, encoding: 'utf8' }));
  assert.deepEqual(ver(false), [false, true, false, 'store']);
  assert.deepEqual(ver(true), [true, false, false, 'store']);
  // Todo uso de "instalado" que mexe no sistema passa pelo peloInstalador: um novo com app.isPackaged voltaria a valer na Store.
  const main = read('main.cjs');
  assert.doesNotMatch(main, /'win32' && app\.isPackaged/);
  const manutencao = read('electron/ipc/manutencao.cjs');
  for (const canal of ['updates:check', 'updates:download']) assert.ok(manutencao.includes(`'${canal}', async (${canal === 'updates:check' ? '' : '_event, mesmoAssim'}) => {\n    if (NA_LOJA) return estadoDaLoja`), canal);
  const { REGRAS, conferir } = require('../electron/external-whitelist.cjs');
  assert.ok(conferir('ms-windows-store://downloadsandupdates', REGRAS.configuracoes));
  assert.equal(conferir('ms-windows-store://pdp/?productid=9NBLGGH4R315', REGRAS.configuracoes), null);
});

test('release.yml: Store e GPG só com a chave deles, e nunca seguram a release', () => {
  const yml = read('.github/workflows/release.yml');
  const loja = yml.slice(yml.indexOf('\n  microsoft-store:\n'));
  assert.match(loja, /needs: release\n {4}if: \$\{\{ !cancelled\(\) && needs\.release\.result == 'success' && vars\.STORE_APP_ID != '' \}\}\n/, 'sem a variável o job nem começa');
  assert.match(loja, /environment: microsoft-store\n {4}permissions:\n {6}contents: read\n/);
  assert.match(loja, /exit \$LASTEXITCODE/);
  assert.match(yml, /needs: \[release, release-linux\]/, 'o aviso não espera a Store');
  assert.match(yml, /if: env\.GPG_PRIVATE_KEY != ''\n {8}run: \|\n {10}scripts\/assinar-somas\.sh SHA256SUMS\.txt/);
  assert.match(yml, /Sem GPG_PRIVATE_KEY/);
});

const comGpg = process.platform !== 'win32' && spawnSync('gpg', ['--version']).status === 0;
test('GPG: assina as somas com senha, qualquer um confere, e arquivo mexido reprova', { skip: comGpg ? false : 'só com o gpg, no Linux' }, (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-gpg-'));
  t.after(() => { spawnSync('gpgconf', ['--homedir', path.join(pasta, 'dono'), '--kill', 'all']); fs.rmSync(pasta, { recursive: true, force: true }); });
  const casa = (nome) => { const p = path.join(pasta, nome); fs.mkdirSync(p, { mode: 0o700 }); return p; };
  const dono = casa('dono');
  const senha = ['senha', 'de', 'teste'].join(' ');
  const gpg = (home, ...args) => execFileSync('gpg', ['--homedir', home, '--batch', '--yes', '--quiet', '--no-tty', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  gpg(dono, '--pinentry-mode', 'loopback', '--passphrase', senha, '--quick-gen-key', 'Nexo Teste <teste@exemplo.invalid>', 'ed25519', 'sign', '1d');
  const privada = gpg(dono, '--pinentry-mode', 'loopback', '--passphrase', senha, '--armor', '--export-secret-keys');
  const somas = path.join(pasta, 'SHA256SUMS.txt');
  fs.writeFileSync(somas, `${'a'.repeat(64)}  Nexo-Setup-0.11.21.exe\n`);
  const assinar = (env) => spawnSync('bash', [path.join(root, 'scripts/assinar-somas.sh'), somas], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: pasta, ...env } });

  const semSenha = assinar({ GPG_PRIVATE_KEY: privada, GPG_PASSPHRASE: 'errada' });
  assert.notEqual(semSenha.status, 0, 'senha errada não assina');
  const r = assinar({ GPG_PRIVATE_KEY: privada, GPG_PASSPHRASE: senha });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!`${r.stdout}${r.stderr}`.includes(senha));
  assert.deepEqual(fs.readdirSync(pasta).sort((a, b) => a.localeCompare(b)), ['dono', 'nexo-release-key.asc', 'SHA256SUMS.txt', 'SHA256SUMS.txt.asc']);
  assert.doesNotMatch(fs.readFileSync(path.join(pasta, 'nexo-release-key.asc'), 'utf8'), /PRIVATE/);

  const visitante = casa('visitante');
  t.after(() => spawnSync('gpgconf', ['--homedir', visitante, '--kill', 'all']));
  gpg(visitante, '--import', path.join(pasta, 'nexo-release-key.asc'));
  const conferir = () => gpg(visitante, '--verify', `${somas}.asc`, somas);
  conferir();
  fs.appendFileSync(somas, 'x');
  assert.throws(conferir, 'arquivo mexido reprova');
});
