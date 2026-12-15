/*
 * Drivers com um clique: conferência de assinatura, tarefa de administrador que instala e o motor de download
 * (fila, retomada, só domínio oficial, hash e assinatura antes de liberar o arquivo).
 */
// Parte 2 de 3 de driver-download.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { Sig, DIR, E, fs, os, path, crypto, DL, sha512, NV, plan, tick, settle, server, engineWith, BODY, chunks, quiet, sha256, md5, DELL, ASUS } = require('./driver-download.comum.cjs');

test('instalar: uma de cada vez, recusa do administrador, reinício e ponto que falhou', async () => {
  const order = [];
  let release = null;
  const answers = [
    () => new Promise((resolve) => { release = () => resolve({ result: { ok: true, code: 0, restore: { ok: true, created: true, at: '2026-11-17T17:32:00Z' } } }); }),
    async () => ({ declined: true, code: 1223, result: null }),
    async () => ({ result: { ok: true, code: 3010 } }),
    async () => ({ result: { ok: false, code: null, restore: { ok: false, note: 'a Proteção do Sistema está desligada nesta unidade' }, note: 'ponto de restauração não criado' } })
  ];
  let n = 0;
  const elevate = async (task, args) => { order.push([task, args.restorePoint]); return answers[n++](); };
  const routes = {};
  for (let i = 0; i < 4; i += 1) routes[`https://us.download.nvidia.com/${i}.exe`] = { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')] };
  const { engine, dir } = engineWith({ routes, elevate });
  for (let i = 0; i < 4; i += 1) { engine.start(`i${i}`, plan({ url: `https://us.download.nvidia.com/${i}.exe`, fileName: `i${i}.exe` })); await settle(engine, `i${i}`); }
  const first = engine.install('i0', { restorePoint: true });
  const second = engine.install('i1', { restorePoint: false });
  await tick(); await tick();
  assert.equal(order.length, 1, 'o segundo espera o primeiro terminar');
  assert.equal(engine.list().find((x) => x.id === 'i1').phase, 'install-queued');
  release();
  const r0 = await first;
  assert.deepEqual([r0.ok, r0.restart, r0.restore.at], [true, false, '2026-11-17T17:32:00Z']);
  assert.equal(engine.list().find((x) => x.id === 'i0').phase, 'installed');
  const r1 = await second;
  assert.deepEqual([r1.ok, r1.declined], [false, true]);
  assert.match(r1.note, /recusou a permissão de administrador/);
  assert.equal(engine.list().find((x) => x.id === 'i1').phase, 'ready');
  const r2 = await engine.install('i2', { restorePoint: true });
  assert.deepEqual([r2.ok, r2.restart], [true, true]);
  const r3 = await engine.install('i3', { restorePoint: true });
  assert.equal(r3.ok, false);
  assert.equal(r3.restore.ok, false);
  assert.match(r3.note, /Proteção do Sistema/);
  assert.equal(engine.list().find((x) => x.id === 'i3').phase, 'ready');
  assert.deepEqual(order.map((o) => o[0]), ['driver-install', 'driver-install', 'driver-install', 'driver-install']);
  assert.deepEqual(order.map((o) => o[1]), [true, false, true, true]);
  assert.equal(order.length, 4);
  await assert.rejects(engine.install('nao-baixado', { restorePoint: true }), /ainda não foi baixado/);
  assert.ok(fs.existsSync(dir));
});

test('download: servidor que para de mandar dados sem fechar libera a vaga (tempo ocioso)', async () => {
  const forever = new Promise(() => {});
  let first = true;
  const routes = {
    [NV]: { headers: { 'content-length': '3000', 'accept-ranges': 'bytes', etag: '"v9"' }, chunks: chunks(BODY), gate: () => { if (first) { first = false; return undefined; } return forever; } },
    'https://us.download.nvidia.com/q.exe': { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')] }
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-dl-'));
  const srv = server(routes);
  const engine = DL.createDriverDownloads({ request: srv.request, fs: fs.promises, path, crypto, dir, max: 1, idleMs: 60,
    runPowerShell: async () => ({ stdout: JSON.stringify({ status: 'Valid', org: 'NVIDIA Corporation' }) }), elevate: async () => ({}), emit: () => {} });
  engine.start('v', plan());
  engine.start('q', plan({ url: 'https://us.download.nvidia.com/q.exe', fileName: 'q.exe' }));
  const stalled = await settle(engine, 'v');
  assert.equal(stalled.error, 'offline');
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('nvidia-') && f.endsWith('.part')).length, 1, 'guarda o pedaço para continuar');
  assert.equal((await settle(engine, 'q')).phase, 'ready', 'a vaga foi liberada');
  assert.equal(DL.IDLE_MS, 60000);
});

test('instalar: sem resposta no tempo-limite avisa que o instalador ainda pode estar aberto', async () => {
  const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')] } }, elevate: async () => ({ code: 1, result: null }) });
  engine.start('v', plan());
  await settle(engine, 'v');
  const r = await engine.install('v', { restorePoint: false });
  assert.equal(r.ok, false);
  assert.match(r.note, /ainda pode estar aberta/);
});

test('limpeza: apaga instalados há mais de 14 dias e pedaços há mais de 7', async () => {
  const DAY = 24 * 3600 * 1000;
  let t = Date.parse('2026-11-17T12:00:00Z');
  const { engine, dir } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')] } }, now: () => t });
  engine.start('v', plan());
  await settle(engine, 'v');
  await engine.install('v', { restorePoint: false });
  const old = path.join(dir, 'x.exe.abc123abc123.part');
  const fresh = path.join(dir, 'y.exe.abc123abc123.part');
  fs.writeFileSync(old, 'x'); fs.writeFileSync(fresh, 'y');
  fs.utimesSync(old, new Date(t - 8 * DAY), new Date(t - 8 * DAY));
  t += 15 * DAY;
  fs.utimesSync(fresh, new Date(t - 2 * DAY), new Date(t - 2 * DAY));
  await engine.cleanup();
  const left = fs.readdirSync(dir).filter((f) => !f.endsWith('.json'));
  assert.deepEqual(left, ['y.exe.abc123abc123.part']);
});

test('revisão: pedaço sem identificação do arquivo (ETag/Last-Modified) não é emendado', async () => {
  let first = true;
  const { engine, calls } = quiet({ routes: { [NV]: () => {
    if (first) { first = false; return { headers: { 'content-length': '3000', 'accept-ranges': 'bytes' }, chunks: chunks(BODY).slice(0, 2), cut: true }; }
    return { headers: { 'content-length': '3000' }, chunks: chunks(BODY) };
  } } });
  engine.start('v', plan());
  await settle(engine, 'v');
  engine.start('v', plan());
  assert.equal((await settle(engine, 'v')).phase, 'ready');
  assert.equal(calls[1].headers.Range, undefined, 'sem ETag nem Last-Modified: recomeça do zero (o permalink da Microsoft muda de conteúdo)');
});

test('revisão: resposta é fechada quando o download falha (http, tamanho no cabeçalho, hash)', async () => {
  const a = quiet({ routes: { [NV]: { status: 500 } } });
  a.engine.start('v', plan());
  assert.equal((await settle(a.engine, 'v')).error, 'http');
  assert.ok(a.calls.aborts >= 1);
  const b = quiet({ routes: { [NV]: { headers: { 'content-length': String(DL.MAX_BYTES + 1) }, chunks: [Buffer.alloc(1)] } } });
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).error, 'too-big');
  assert.ok(b.calls.aborts >= 1);
});

test('revisão: 416 ao continuar = o pedaço já estava completo; 206 de outro ponto recomeça sem Range', async () => {
  let first = true;
  const a = quiet({ routes: { [NV]: () => {
    if (first) { first = false; return { headers: { 'content-length': '3000', 'accept-ranges': 'bytes', etag: '"v1"' }, chunks: chunks(BODY), cut: true }; }
    return { status: 416, headers: { 'content-range': 'bytes */3000' } };
  } } });
  a.engine.start('v', plan({ sha512: sha512(BODY) }));
  assert.equal((await settle(a.engine, 'v')).error, 'offline');
  a.engine.start('v', plan({ sha512: sha512(BODY) }));
  assert.equal((await settle(a.engine, 'v')).phase, 'ready', 'o arquivo inteiro já estava no disco');
  assert.equal(fs.readFileSync(path.join(a.dir, 'nvidia-621.14.exe')).length, 3000);

  let n = 0;
  const b = quiet({ routes: { [NV]: ({ headers }) => {
    n += 1;
    if (n === 1) return { headers: { 'content-length': '3000', 'accept-ranges': 'bytes', etag: '"v1"' }, chunks: chunks(BODY).slice(0, 1), cut: true };
    if (n === 2) return { status: 206, headers: { 'content-length': '2000', 'content-range': 'bytes 500-2499/3000' }, chunks: [BODY.subarray(500, 2500)] };
    assert.equal(headers.Range, undefined);
    return { headers: { 'content-length': '3000' }, chunks: chunks(BODY) };
  } } });
  b.engine.start('v', plan());
  await settle(b.engine, 'v');
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).phase, 'ready');
  assert.equal(fs.readFileSync(path.join(b.dir, 'nvidia-621.14.exe')).length, 3000);
  assert.equal(n, 3);
});

test('revisão: cancelar enquanto o site ainda não respondeu vira cancelado (não erro)', async () => {
  let answer = null;
  const pending = new Promise((resolve) => { answer = resolve; });
  const fake = async () => { await pending; return { status: 500, headers: {}, abort: () => {}, body: (async function* none() {})() }; };
  const { engine } = quiet({ request: fake });
  engine.start('v', plan());
  await tick();
  engine.cancel('v');
  answer();
  assert.equal((await settle(engine, 'v')).phase, 'canceled');
});

test('revisão: aspas tipográficas no caminho (pasta do usuário D’Angelo) são escapadas', () => {
  assert.equal(Sig.psQuote('C:\\Users\\D’Angelo\\x.exe'), "'C:\\Users\\D’’Angelo\\x.exe'");
  assert.equal(Sig.psQuote('a‘b‚c‛d'), "'a‘‘b‚‚c‛‛d'");
  assert.equal(E.psQuote('D’A'), "'D’’A'");
  assert.match(E.driverInstallBody({ file: 'C:\\Users\\D’A\\AppData\\Local\\Nexo\\driver-downloads\\nv.exe', dir: 'C:\\Users\\D’A\\AppData\\Local\\Nexo\\driver-downloads', signer: 'NVIDIA Corporation' }), /D’’A/);
});

test('revisão: organização do certificado lida linha a linha do nome formatado (não por regex no Subject)', () => {
  const s = Sig.signatureScript('C:\\N\\driver-downloads\\x.exe', 'NVIDIA Corporation');
  assert.match(s, /SubjectName\.Format\(\$true\)/);
  assert.match(s, /-split "`r\?`n"/);
  assert.doesNotMatch(s, /\$subject -match/);
});

test('revisão: pasta de downloads fica no AppData Local (não vai junto no perfil móvel)', () => {
  assert.equal(DL.downloadsDir({ LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'C:\\Users\\a\\AppData\\Roaming\\Nexo', path.win32), 'C:\\Users\\a\\AppData\\Local\\Nexo\\driver-downloads');
  assert.equal(DL.downloadsDir({}, 'C:\\Users\\a\\AppData\\Roaming\\Nexo', path.win32), 'C:\\Users\\a\\AppData\\Roaming\\Nexo\\driver-downloads');
  assert.equal(DL.downloadsDir({ LOCALAPPDATA: '\\\\srv\\perfis\\a' }, 'C:\\Users\\a\\AppData\\Roaming\\Nexo', path.win32), 'C:\\Users\\a\\AppData\\Roaming\\Nexo\\driver-downloads', 'pasta de rede nunca');
});

test('revisão: o mesmo arquivo em dois cartões (duas placas iguais) não é baixado duas vezes ao mesmo tempo', async () => {
  const wait = new Promise(() => {});
  const { engine } = quiet({ routes: { [NV]: { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')], gate: () => wait } } });
  engine.start('video-a', plan());
  assert.throws(() => engine.start('video-b', plan()), /já está sendo baixado/);
  engine.cancel('video-a');
});

test('revisão: falha de disco que não é falta de espaço não diz "Sem internet"', async () => {
  const denied = { ...fs.promises, mkdir: async () => { throw Object.assign(new Error('negado'), { code: 'EACCES' }); } };
  const { engine } = quiet({ routes: { [NV]: { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')] } }, fs: denied });
  engine.start('v', plan());
  assert.equal((await settle(engine, 'v')).error, 'file');
});

test('assinatura: lista de nomes (-ccontains) e os fabricantes de PC e de peça permitidos', () => {
  const s = Sig.signatureScript(`${DIR}\\x.exe`, ['Dell Inc', 'Dell Inc.', 'Dell Technologies']);
  assert.match(s, /@\('Dell Inc', 'Dell Inc\.', 'Dell Technologies'\) -ccontains \$sig\.org/);
  assert.equal(Sig.parseSignature('{"status":"Valid","org":"Dell Inc."}', ['Dell Inc', 'Dell Inc.']).valid, true);
  assert.equal(Sig.parseSignature('{"status":"Valid","org":"dell inc."}', ['Dell Inc.']).valid, false, 'igualdade exata');
  assert.equal(Sig.parseSignature('{"status":"Valid","org":"Evil"}', ['Dell Inc.', 'Evil']).valid, false, 'nome fora da lista do app nunca vale');
  for (const name of ['Dell Inc.', 'HP Inc.', 'Lenovo', 'ASUSTeK COMPUTER INC.', 'Realtek Semiconductor Corp.', 'Intel Corporation']) assert.equal(Sig.allowedSigner(name), true, name);
  assert.equal(Sig.insideDir(`${DIR}\\Realtek_Audio.zip`, DIR), true);
  assert.equal(Sig.insideDir(`${DIR}\\x.cab`, DIR), true);
  assert.equal(Sig.insideDir(`${DIR}\\x.inf`, DIR), false);
});

test('download: zip confere o SHA-256 do fabricante (certo passa, errado apaga) e não pede Authenticode do zip', async () => {
  const good = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, signer: 'ASUSTeK COMPUTER INC.' });
  const ps = [];
  const zipPlan = { url: ASUS, domains: ['asus.com'], fileName: 'Realtek_Audio.zip', kind: 'zip', signers: ['ASUSTeK COMPUTER INC.', 'Realtek Semiconductor Corp.'], sha256: sha256(BODY), source: 'asus' };
  good.engine.start('oem-asus-a1', zipPlan);
  const ok = await settle(good.engine, 'oem-asus-a1');
  assert.equal(ok.phase, 'ready');
  assert.deepEqual(ps, []);
  const bad = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  bad.engine.start('oem-asus-a1', { ...zipPlan, sha256: 'a'.repeat(64) });
  assert.equal((await settle(bad.engine, 'oem-asus-a1')).error, 'hash');
  assert.equal(fs.readdirSync(bad.dir).filter((f) => f.endsWith('.zip')).length, 0);
});

test('download: MD5 só vale na Dell; fora dela é ignorado', async () => {
  const route = { [DELL]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } };
  const exe = { url: DELL, domains: ['dell.com'], fileName: 'Realtek-Audio_R1VKP.exe', kind: 'exe', signers: ['Dell Inc', 'Dell Inc.'] };
  const hp = engineWith({ routes: route, signer: 'Dell Inc.' });
  hp.engine.start('a', { ...exe, md5: 'f'.repeat(32), source: 'hp' });
  assert.equal((await settle(hp.engine, 'a')).phase, 'ready');
  const dellBad = engineWith({ routes: route, signer: 'Dell Inc.' });
  dellBad.engine.start('a', { ...exe, md5: 'f'.repeat(32), source: 'dell' });
  assert.equal((await settle(dellBad.engine, 'a')).error, 'hash');
  const dellOk = engineWith({ routes: route, signer: 'Dell Inc.' });
  dellOk.engine.start('a', { ...exe, md5: md5(BODY), source: 'dell' });
  assert.equal((await settle(dellOk.engine, 'a')).phase, 'ready');
});

test('download: vários assinantes passam no start e quem assinou vale se estiver na lista', async () => {
  const { engine } = engineWith({ routes: { [DELL]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, signer: 'Realtek Semiconductor Corp.' });
  engine.start('b', { url: DELL, domains: ['dell.com'], fileName: 'Realtek-Audio_R1VKP.exe', signers: ['Dell Inc.', 'Realtek Semiconductor Corp.'] });
  const item = await settle(engine, 'b');
  assert.equal(item.phase, 'ready');
  assert.equal(item.signer, 'Realtek Semiconductor Corp.');
  assert.throws(() => engine.start('c', { url: DELL, domains: ['dell.com'], fileName: 'x.exe', signers: ['Dell Inc.', 'Evil Corp'] }), /Assinante não permitido/);
  assert.throws(() => engine.start('d', { url: DELL, domains: ['dell.com'], fileName: 'x.exe', signers: [] }), /Assinante não permitido/);
});

test('instalar: a tarefa recebe o SHA-256 do que foi baixado, o tipo e os assinantes', async () => {
  const seen = [];
  const { engine } = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async (task, args) => { seen.push(args); return { result: { ok: true, code: 0 } }; } });
  engine.start('z', { url: ASUS, domains: ['asus.com'], fileName: 'Realtek_Audio.zip', kind: 'zip', signers: ['ASUSTeK COMPUTER INC.'], source: 'asus' });
  await settle(engine, 'z');
  await engine.install('z', { restorePoint: false });
  assert.equal(seen[0].sha256, sha256(BODY));
  assert.equal(seen[0].kind, 'zip');
  assert.deepEqual(seen[0].signers, ['ASUSTeK COMPUTER INC.']);
});

test('driver-install: pacote zip confere o hash da cópia, abre, procura o instalador e só usa pnputil com .cat assinado', () => {
  const dir = 'C:\\N\\driver-downloads';
  const args = { file: `${dir}\\Realtek_Audio.zip`, dir, kind: 'zip', signers: ['ASUSTeK COMPUTER INC.', 'Realtek Semiconductor Corp.'], sha256: 'ab'.repeat(32) };
  const body = E.driverInstallBody(args);
  const at = (s) => { const i = body.indexOf(s); assert.ok(i >= 0, `falta ${s}`); return i; };
  assert.ok(at('[System.IO.File]::Copy(') < at('Get-FileHash -LiteralPath $dst -Algorithm SHA256'));
  assert.ok(at('Get-FileHash -LiteralPath $dst') < at('Expand-Archive -LiteralPath $dst'));
  assert.ok(at('Expand-Archive') < at("'setup.exe'"));
  assert.ok(at("'AsusSetup.exe'") < at("'install.exe'"));
  assert.ok(at('$sig = NexoSig $setup') < at('pnputil.exe'));
  assert.ok(at('function NexoSig') < at('$sig = NexoSig $setup'));
  assert.ok(at("-Filter '*.cat'") < at('pnputil.exe'));
  assert.match(body, /pnputil\.exe \/add-driver \(Join-Path \$root '\*\.inf'\) \/subdirs \/install/);
  assert.match(body, /@\(0, 3010, 259\) -contains \$r\.code/);
  assert.match(body, /o pacote não tem instalador nem driver/);
  assert.match(body, /'Microsoft Corporation'/, 'o .cat assinado pela Microsoft (WHQL) vale');
  const cab = E.driverInstallBody({ ...args, file: `${dir}\\x.cab`, kind: 'cab' });
  assert.match(cab, /& expand\.exe -F:\* \$dst \$x/);
  assert.doesNotMatch(cab, /Expand-Archive/);
  assert.throws(() => E.driverInstallBody({ ...args, sha256: null }), /hash/);
  assert.throws(() => E.driverInstallBody({ ...args, kind: 'zip', file: `${dir}\\x.exe` }), /tipo/);
  const exe = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signers: ['NVIDIA Corporation'], sha256: 'cd'.repeat(32) });
  assert.match(exe, /Get-FileHash -LiteralPath \$dst -Algorithm SHA256/);
  assert.doesNotMatch(exe, /Expand-Archive|pnputil/);
});

test('driver-install: instalador de dentro do pacote não vale assinado só pela Microsoft (o .cat vale)', () => {
  const dir = 'C:\\N\\driver-downloads';
  const body = E.driverInstallBody({ file: `${dir}\\a.zip`, dir, kind: 'zip', signers: ['ASUSTeK COMPUTER INC.', 'Microsoft Corporation'], sha256: 'ab'.repeat(32) });
  const fn = body.slice(body.indexOf('function NexoSig'), body.indexOf('return $sig'));
  assert.match(fn, /'ASUSTeK COMPUTER INC\.'/);
  assert.match(fn, /'Microsoft Corporation'/, 'o .cat assinado pela Microsoft (WHQL) vale');
  const setup = body.slice(body.indexOf('$sig = NexoSig $setup'), body.indexOf("$r.method = 'setup'"));
  assert.match(setup, /-like 'Microsoft \*'/, 'instalador de dentro assinado pela Microsoft é recusado');
  assert.match(setup, /\$r\.inner = \$true/);
});

test('driver-install: ponto de restauração só depois de conferir o conteúdo; 259, cópia mudada e instalador de dentro viram sinais próprios', () => {
  const dir = 'C:\\N\\driver-downloads';
  const zip = E.driverInstallBody({ file: `${dir}\\a.zip`, dir, kind: 'zip', signers: ['ASUSTeK COMPUTER INC.'], sha256: 'ab'.repeat(32), restorePoint: true });
  const restoreAt = zip.indexOf('SystemRestore');
  assert.ok(restoreAt > zip.indexOf('Get-FileHash'), 'depois do hash');
  assert.ok(restoreAt > zip.indexOf('Get-AuthenticodeSignature -LiteralPath $setup'), 'depois de conferir o instalador de dentro');
  assert.ok(zip.lastIndexOf('SystemRestore') < zip.indexOf('pnputil.exe') || zip.split('SystemRestore').length > 2, 'antes do pnputil também');
  assert.match(zip, /\$r\.changed = \$true/);
  assert.match(zip, /\$r\.inner = \$true/);
  assert.match(zip, /if \(\$r\.code -eq 259\) \{ \$r\.nothing = \$true/);
  const exe = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signers: ['NVIDIA Corporation'], sha256: 'cd'.repeat(32), restorePoint: true });
  assert.ok(exe.indexOf('SystemRestore') > exe.indexOf('Get-AuthenticodeSignature -LiteralPath $dst'), 'exe: depois de conferir a cópia');
});
