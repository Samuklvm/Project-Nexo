/*
 * Drivers com um clique: conferência de assinatura, tarefa de administrador que instala e o motor de download
 * (fila, retomada, só domínio oficial, hash e assinatura antes de liberar o arquivo).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { Sig, DIR, E, fakeFs, fs, path, DL, sha512, NV, plan, tick, settle, engineWith, BODY, chunks } = require('./driver-download.comum.cjs');

test('assinatura: script cita o caminho com psQuote e confere organização exata', () => {
  const s = Sig.signatureScript("C:\\Users\\a'b\\driver-downloads\\x.exe", 'NVIDIA Corporation');
  assert.match(s, /Get-AuthenticodeSignature -LiteralPath 'C:\\Users\\a''b\\driver-downloads\\x\.exe'/);
  assert.match(s, /Status -eq 'Valid'/);
  assert.match(s, /'NVIDIA Corporation'/);
  assert.doesNotMatch(s, /Invoke-Expression|\biex\b/);
});

test('assinatura: parse só aceita Valid e o assinante esperado', () => {
  assert.deepEqual(Sig.parseSignature('{"status":"Valid","org":"NVIDIA Corporation"}', 'NVIDIA Corporation'), { valid: true, signer: 'NVIDIA Corporation', status: 'Valid' });
  assert.equal(Sig.parseSignature('{"status":"Valid","org":"NVIDIA Corp Fake"}', 'NVIDIA Corporation').valid, false);
  assert.equal(Sig.parseSignature('{"status":"HashMismatch","org":"NVIDIA Corporation"}', 'NVIDIA Corporation').valid, false);
  assert.equal(Sig.parseSignature('lixo', 'NVIDIA Corporation').valid, false);
  assert.equal(Sig.parseSignature('{"status":"Valid","org":"NVIDIA Corporation"}', 'Microsoft Corporation').valid, false);
});

test('assinatura: insideDir recusa fora da pasta, .. e extensão errada', () => {
  assert.equal(Sig.insideDir(`${DIR}\\nvidia-572.16.exe`, DIR), true);
  assert.equal(Sig.insideDir(`${DIR.toUpperCase()}\\x.msi`, DIR), true);
  assert.equal(Sig.insideDir(`${DIR}\\..\\evil.exe`, DIR), false);
  assert.equal(Sig.insideDir('C:\\Windows\\System32\\cmd.exe', DIR), false);
  assert.equal(Sig.insideDir(`${DIR}\\x.ps1`, DIR), false);
  assert.equal(Sig.insideDir('\\\\servidor\\share\\x.exe', DIR), false);
  assert.equal(Sig.insideDir(`${DIR}-irmao\\x.exe`, DIR), false);
  assert.equal(Sig.insideDir(`${DIR}\\sub\\x.exe`, DIR), false, 'só arquivo direto na pasta');
});

test('assinatura: lista de assinantes permitidos', () => {
  assert.equal(Sig.SIGNERS.nvidia, 'NVIDIA Corporation');
  assert.equal(Sig.SIGNERS.microsoft, 'Microsoft Corporation');
  assert.equal(Sig.allowedSigner('NVIDIA Corporation'), true);
  assert.equal(Sig.allowedSigner('Evil Corp'), false);
});

test('driver-install: recusa arquivo fora da pasta e assinante fora da lista', () => {
  const dir = 'C:\\N\\driver-downloads';
  assert.throws(() => E.driverInstallBody({ file: 'C:\\Windows\\x.exe', dir, signer: 'NVIDIA Corporation' }), /Arquivo não permitido/);
  assert.throws(() => E.driverInstallBody({ file: `${dir}\\x.exe`, dir, signer: 'Evil Corp' }), /Assinante não permitido/);
  assert.throws(() => E.TASKS['driver-install']({ file: `${dir}\\..\\x.exe`, dir, signer: 'NVIDIA Corporation' }), /Arquivo não permitido/);
});

test('driver-install: confere assinatura antes, ponto opcional e não instala se o ponto falhar', () => {
  const dir = 'C:\\N\\driver-downloads';
  const on = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signer: 'NVIDIA Corporation', restorePoint: true, description: 'Nexo - antes de instalar o driver de vídeo' });
  assert.ok(on.indexOf('Get-AuthenticodeSignature') < on.indexOf('Process]::Start('));
  assert.ok(on.indexOf('Checkpoint-Computer') < on.indexOf('Process]::Start('));
  assert.match(on, /if \(-not \$r\.restore\.ok\)/);
  assert.match(on, /Set-Content -LiteralPath \$NexoOut/);
  const off = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signer: 'NVIDIA Corporation', restorePoint: false });
  assert.doesNotMatch(off, /Checkpoint-Computer/);
  assert.ok(E.TASKS['driver-install']);
  const long = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signer: 'NVIDIA Corporation', restorePoint: true, description: `x'${'a'.repeat(200)}` });
  assert.doesNotMatch(long, /a{70}/, 'descrição cortada em 64');
});

test('driver-install: roda uma CÓPIA conferida numa pasta só de administrador (sem janela para trocar o arquivo)', () => {
  const dir = 'C:\\N\\driver-downloads';
  const body = E.driverInstallBody({ file: `${dir}\\nv.exe`, dir, signer: 'NVIDIA Corporation', restorePoint: true });
  assert.match(body, /SetAccessRuleProtection\(\$true, \$false\)/, 'sem herdar permissões da pasta Temp');
  assert.match(body, /S-1-5-18/);
  assert.match(body, /S-1-5-32-544/);
  assert.match(body, /\[System\.IO\.Directory\]::CreateDirectory\(\$work, \$acl\)/, 'a pasta já nasce protegida');
  assert.match(body, /Join-Path \$env:SystemRoot 'Temp'/);
  const point = body.indexOf('Checkpoint-Computer');
  const copy = body.indexOf('[System.IO.File]::Copy(');
  const verifyCopy = body.indexOf('Get-AuthenticodeSignature -LiteralPath $dst');
  const run = body.indexOf('[System.Diagnostics.Process]::Start(');
  assert.ok(copy > 0 && copy < verifyCopy && verifyCopy < point && point < run, 'copia → confere a cópia → ponto de restauração → roda a cópia (sem ponto à toa quando a cópia não confere)');
  assert.doesNotMatch(body, /Start-Process/, 'Start-Process espera a árvore toda e interpreta [ ] no caminho');
  assert.match(body, /\$p\.WaitForExit\(\)/);
  assert.match(body, /finally \{[^}]*Remove-Item -LiteralPath \$work -Recurse -Force/);
});

test('elevate: driver-install usa o tempo-limite longo; as outras o de sempre', async () => {
  const used = [];
  const elevate = E.createElevator({ runPowerShell: async (_s, t) => { used.push(t); return { code: 0 }; }, fs: fakeFs(), path: require('node:path').win32, dir: 'C:\\N\\elevate' });
  await elevate('driver-install', { file: 'C:\\N\\driver-downloads\\nv.exe', dir: 'C:\\N\\driver-downloads', signer: 'NVIDIA Corporation' });
  await elevate('net-flush', {});
  assert.deepEqual(used, [3 * 60 * 60 * 1000, 240000]);
});

test('download: baixa, confere e fica ready', async () => {
  const { engine, dir, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  engine.start('video-rtx', plan());
  const item = await settle(engine, 'video-rtx');
  assert.equal(item.phase, 'ready');
  assert.equal(item.signer, 'NVIDIA Corporation');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => !f.endsWith('.json')), ['nvidia-621.14.exe']);
  assert.equal(fs.readFileSync(path.join(dir, 'nvidia-621.14.exe')).length, 3000);
  assert.equal(engine.fileOf('video-rtx'), path.join(dir, 'nvidia-621.14.exe'));
  assert.ok(events.every((e) => e.channel === 'drivers:download'));
  assert.deepEqual([...new Set(events.map((e) => e.phase))], ['queued', 'downloading', 'verifying', 'ready']);
});

test('download: recusa cartão sem plano', () => {
  const { engine } = engineWith({ routes: {} });
  assert.throws(() => engine.start('video-intel', null), /não tem download direto/);
  assert.throws(() => engine.start('x', plan({ fileName: '..\\evil.exe' })), /Arquivo inválido/);
  assert.throws(() => engine.start('x', plan({ url: 'http://us.download.nvidia.com/x.exe' })), /fora do site oficial/);
});

test('download: fila com 6 pedidos, 4 baixando e 2 esperando com a posição', async () => {
  let open = null;
  const wait = new Promise((resolve) => { open = resolve; });
  const routes = {};
  for (let i = 0; i < 6; i += 1) routes[`https://us.download.nvidia.com/${i}.exe`] = { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')], gate: () => wait };
  const { engine } = engineWith({ routes });
  for (let i = 0; i < 6; i += 1) engine.start(`id${i}`, plan({ url: `https://us.download.nvidia.com/${i}.exe`, fileName: `f${i}.exe` }));
  await tick();
  const list = engine.list();
  assert.equal(list.filter((x) => x.phase === 'downloading').length, 4);
  assert.deepEqual(list.filter((x) => x.phase === 'queued').map((x) => [x.id, x.position]), [['id4', 1], ['id5', 2]]);
  open();
  for (let i = 0; i < 6; i += 1) assert.equal((await settle(engine, `id${i}`)).phase, 'ready');
});

test('download: redirecionamento para fora do domínio aborta; mais de 5 viram redirects', async () => {
  const a = engineWith({ routes: { [NV]: { status: 302, location: 'https://evil.example/x.exe' } } });
  a.engine.start('v', plan());
  assert.equal((await settle(a.engine, 'v')).error, 'domain');
  assert.equal(a.calls.some((c) => c.url.includes('evil')), false, 'nem chega a pedir o domínio de fora');
  const routes = { [NV]: { status: 302, location: 'https://us.download.nvidia.com/r1' } };
  for (let i = 1; i <= 6; i += 1) routes[`https://us.download.nvidia.com/r${i}`] = { status: 301, location: `/r${i + 1}` };
  const b = engineWith({ routes });
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).error, 'redirects');
  const ok = engineWith({ routes: { [NV]: { status: 302, location: '/final.exe' }, 'https://us.download.nvidia.com/final.exe': { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  ok.engine.start('v', plan());
  assert.equal((await settle(ok.engine, 'v')).phase, 'ready', 'redirecionamento dentro do domínio oficial segue');
});

test('download: mais bytes que o Content-Length ou acima de 1,5 GB viram too-big', async () => {
  const a = engineWith({ routes: { [NV]: { headers: { 'content-length': '1000' }, chunks: chunks(BODY) } } });
  a.engine.start('v', plan());
  assert.equal((await settle(a.engine, 'v')).error, 'too-big');
  assert.deepEqual(fs.readdirSync(a.dir).filter((f) => f.endsWith('.part')), [], 'apaga o pedaço');
  const b = engineWith({ routes: { [NV]: { headers: { 'content-length': String(DL.MAX_BYTES + 1) }, chunks: [] } } });
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).error, 'too-big');
  assert.equal(DL.MAX_BYTES, 1536 * 1024 * 1024);
});

test('download: continua com Range quando há Accept-Ranges e recomeça sem', async () => {
  let first = true;
  const routes = { [NV]: ({ headers }) => {
    if (first) { first = false; return { headers: { 'content-length': '3000', 'accept-ranges': 'bytes', etag: '"v1"' }, chunks: chunks(BODY).slice(0, 2), cut: true }; }
    assert.equal(headers.Range, 'bytes=2000-');
    assert.equal(headers['If-Range'], '"v1"', 'só continua se o arquivo do servidor ainda for o mesmo');
    return { status: 206, headers: { 'content-length': '1000', 'content-range': 'bytes 2000-2999/3000' }, chunks: [BODY.subarray(2000)] };
  } };
  const a = engineWith({ routes });
  a.engine.start('v', plan({ sha512: sha512(BODY) }));
  assert.equal((await settle(a.engine, 'v')).error, 'offline', 'a internet caiu: guarda o pedaço');
  assert.equal(fs.readdirSync(a.dir).filter((f) => f.endsWith('.part')).length, 1);
  a.engine.start('v', plan({ sha512: sha512(BODY) }));
  const done = await settle(a.engine, 'v');
  assert.equal(done.phase, 'ready', 'hash confere com o arquivo inteiro (pedaço antigo + resto)');
  assert.equal(fs.readFileSync(path.join(a.dir, 'nvidia-621.14.exe')).length, 3000);

  let again = true;
  const noRange = { [NV]: () => {
    if (again) { again = false; return { headers: { 'content-length': '3000' }, chunks: chunks(BODY).slice(0, 1), cut: true }; }
    return { status: 200, headers: { 'content-length': '3000' }, chunks: chunks(BODY) };
  } };
  const b = engineWith({ routes: noRange });
  b.engine.start('v', plan());
  await settle(b.engine, 'v');
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).phase, 'ready');
  assert.equal(fs.readFileSync(path.join(b.dir, 'nvidia-621.14.exe')).length, 3000, 'servidor ignorou o Range: recomeçou do zero');
});

test('download: pedaço de outra versão não é retomado', async () => {
  const { engine, dir, calls } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  fs.writeFileSync(path.join(dir, 'nvidia-621.14.exe.velhaversao0.part'), Buffer.alloc(500));
  engine.start('v', plan());
  assert.equal((await settle(engine, 'v')).phase, 'ready');
  assert.equal(calls[0].headers.Range, undefined);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.part')), []);
});

test('download: hash errado e assinatura inválida apagam o arquivo', async () => {
  const a = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  a.engine.start('v', plan({ sha512: 'f'.repeat(128) }));
  assert.equal((await settle(a.engine, 'v')).error, 'hash');
  assert.deepEqual(fs.readdirSync(a.dir).filter((f) => f.endsWith('.exe') || f.endsWith('.part')), []);
  const b = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, signer: 'Outra Empresa' });
  b.engine.start('v', plan());
  assert.equal((await settle(b.engine, 'v')).error, 'signature');
  assert.deepEqual(fs.readdirSync(b.dir).filter((f) => f.endsWith('.exe') || f.endsWith('.part')), []);
});

test('download: ENOSPC vira erro disk e limpa', async () => {
  const full = { ...fs.promises, open: async (file, flags) => {
    const fh = await fs.promises.open(file, flags);
    let writes = 0;
    return { write: async (buf) => { writes += 1; if (writes > 1) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fh.write(buf); }, read: (...a) => fh.read(...a), close: () => fh.close() };
  } };
  const { engine, dir } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, fsApi: full });
  engine.start('v', plan());
  assert.equal((await settle(engine, 'v')).error, 'disk');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.part')), []);
});

test('download: cancelar apaga o pedaço e libera a vaga', async () => {
  let open = null;
  const wait = new Promise((resolve) => { open = resolve; });
  const routes = { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY), gate: () => wait } };
  for (let i = 0; i < 4; i += 1) routes[`https://us.download.nvidia.com/${i}.exe`] = { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')], gate: () => wait };
  const { engine, dir } = engineWith({ routes });
  engine.start('v', plan());
  for (let i = 0; i < 4; i += 1) engine.start(`o${i}`, plan({ url: `https://us.download.nvidia.com/${i}.exe`, fileName: `o${i}.exe` }));
  await tick();
  assert.equal(engine.list().find((x) => x.id === 'o3').phase, 'queued');
  engine.cancel('v');
  open();
  assert.equal((await settle(engine, 'v')).phase, 'canceled');
  assert.equal((await settle(engine, 'o3')).phase, 'ready', 'a vaga liberada vai para o próximo da fila');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('nvidia')), []);
});

test('download: cancelar quem está na fila tira da fila', async () => {
  const wait = new Promise(() => {});
  const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3' }, chunks: [Buffer.from('abc')], gate: () => wait } }, max: 1 });
  engine.start('a', plan());
  engine.start('q', plan({ url: 'https://us.download.nvidia.com/q.exe', fileName: 'q.exe' }));
  assert.equal(engine.list().find((x) => x.id === 'q').phase, 'queued');
  engine.cancel('q');
  assert.equal(engine.list().find((x) => x.id === 'q').phase, 'canceled');
  engine.cancel('a');
});

test('download: o motor não depende da leitura depois de começar', async () => {
  const p = plan();
  const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  engine.start('v', p);
  p.url = 'https://evil.example/x.exe';
  p.signer = 'Evil';
  assert.equal((await settle(engine, 'v')).phase, 'ready');
  assert.deepEqual(engine.start('v', plan()).phase, 'ready', 'pedir de novo algo pronto não baixa de novo');
});

test('download: progresso limitado a 10 por segundo, mas a mudança de fase sempre sai', async () => {
  let t = 1000;
  const many = Array.from({ length: 50 }, () => Buffer.alloc(10, 1));
  const { engine, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '500' }, chunks: many } }, now: () => t });
  engine.start('v', plan());
  await settle(engine, 'v');
  const progress = events.filter((e) => e.phase === 'downloading');
  assert.ok(progress.length <= 2, `relógio parado: no máximo a entrada e 1 atualização (veio ${progress.length})`);
  assert.equal(events.at(-1).phase, 'ready');
  t += 0;
});

test('download: texto de velocidade e tempo restante', async () => {
  let t = 0;
  const gateTimes = [0, 500, 1000, 1500];
  let i = 0;
  const { engine, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '4000' }, chunks: chunks(Buffer.alloc(4000), 1000), gate: async () => { t = gateTimes[i++] ?? t; } } }, now: () => t });
  engine.start('v', plan());
  await settle(engine, 'v');
  const last = events.filter((e) => e.phase === 'downloading').at(-1);
  assert.ok(last.speed > 0);
  assert.equal(last.total, 4000);
});
