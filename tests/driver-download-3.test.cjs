/*
 * Drivers com um clique: conferência de assinatura, tarefa de administrador que instala e o motor de download
 * (fila, retomada, só domínio oficial, hash e assinatura antes de liberar o arquivo).
 */
// Parte 3 de 3 de driver-download.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { Sig, E, fs, path, crypto, NV, plan, tick, settle, engineWith, BODY, chunks, ASUS, SDIR } = require('./driver-download.comum.cjs');

test('instalar: cópia mudada apaga e pede para baixar de novo; instalador de dentro sem assinatura apaga; 259 explica', async () => {
  for (const [result, error, re] of [[{ ok: false, changed: true, note: 'x' }, 'changed', /mudou depois do download/], [{ ok: false, inner: true, signature: { valid: false }, note: 'x' }, 'inner', /instalador de dentro do pacote/]]) {
    const { engine, dir } = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result }) });
    engine.start('z', { url: ASUS, domains: ['asus.com'], fileName: 'Realtek_Audio.zip', kind: 'zip', signers: ['ASUSTeK COMPUTER INC.'], source: 'asus' });
    await settle(engine, 'z');
    const out = await engine.install('z', { restorePoint: false });
    assert.equal(out.ok, false);
    assert.match(out.note, re);
    assert.equal(engine.list().find((i) => i.id === 'z').error, error);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).length, 0, 'apagou');
  }
  const { engine } = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result: { ok: true, nothing: true, code: 259 } }) });
  engine.start('n', { url: ASUS, domains: ['asus.com'], fileName: 'Realtek_Audio.zip', kind: 'zip', signers: ['ASUSTeK COMPUTER INC.'], source: 'asus' });
  await settle(engine, 'n');
  const out = await engine.install('n', { restorePoint: false });
  assert.equal(out.ok, false);
  assert.match(out.note, /já usa um driver igual ou mais novo/);
  assert.equal(engine.list().find((i) => i.id === 'n').phase, 'ready');
});

test('assinatura: os programas oficiais dos periféricos entram na lista do app', () => {
  for (const name of ['Logitech Inc', 'Logitech Inc.', 'Logitech', 'SteelSeries ApS']) assert.equal(Sig.allowedSigner(name), true, name);
  assert.equal(Sig.allowedSigner('Logitech Evil'), false);
});

test('driver-install: .cab do Catálogo da Microsoft (só Microsoft) instala pelo .inf, sem procurar instalador', () => {
  const dir = 'C:\\N\\driver-downloads';
  const body = E.driverInstallBody({ file: `${dir}\\catalogo-1b21-1242.cab`, dir, kind: 'cab', signers: ['Microsoft Corporation'], sha256: 'ab'.repeat(32) });
  assert.doesNotMatch(body, /'setup\.exe'/);
  assert.match(body, /pnputil\.exe \/add-driver/);
});

test('driver do Catálogo que o Windows não usou: diz que não serve nesta peça', async () => {
  const { engine } = engineWith({ routes: { [ASUS]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result: { ok: true, nothing: true, code: 259 } }) });
  engine.start('c', { url: ASUS, domains: ['asus.com'], fileName: 'catalogo-abcd-1234.cab', kind: 'cab', signers: ['Microsoft Corporation'], source: 'catalog' });
  await settle(engine, 'c');
  const out = await engine.install('c', { restorePoint: false });
  assert.equal(out.ok, false);
  assert.match(out.note, /não serve nesta peça/);
});
test('silencioso: só nome de perfil da tabela; parâmetro solto é recusado', () => {
  assert.throws(() => E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: '-s; calc' }), /Modo silencioso desconhecido/);
  assert.throws(() => E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: 'toString' }), /Modo silencioso desconhecido/);
  assert.throws(() => E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: 'msi' }), /não confere/, 'perfil msi só para .msi');
});
test('silencioso: roda escondido com os parâmetros do perfil, espera com tempo-limite e encerra a árvore se travar', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: 'nvidia' });
  assert.match(b, /Display\.Driver HDAudio\.Driver PhysX -s -noreboot -noeula -nofinish -nosplash/);
  assert.match(b, /WindowStyle = 'Hidden'|CreateNoWindow = \$true/);
  assert.match(b, /'nvidia' \{ 3600000 \}/, 'NVIDIA: 60 min');
  assert.match(b, /WaitForExit\(\$waitMs\)/);
  assert.match(b, /taskkill\.exe.*\/T \/F/);
  assert.match(b, /\$r\.hung = \$true/);
  assert.match(b, /\$nexoKind = 'nvidia'/);
  assert.match(b, /\$r\.profile = \$nexoKind/);
  assert.ok(b.indexOf('Get-AuthenticodeSignature') < b.indexOf('Process]::Start('), 'assinatura antes de rodar');
});
test('silencioso: sem modo, abre a janela como antes', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: false });
  assert.doesNotMatch(b, /-noeula|WaitForExit\(\d/);
  assert.match(b, /UseShellExecute = \$true/);
});
test('silencioso: detect escolhe pelo conteúdo e, sem tipo conhecido, abre a janela (windowed)', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\gg.exe`, dir: SDIR, signer: 'SteelSeries ApS', silent: 'detect' });
  assert.match(b, /Nullsoft/);
  assert.match(b, /'nsis' \{ '\/S' \}/);
  assert.match(b, /\$r\.windowed = \$true/);
  assert.ok(b.indexOf("Contains('Nullsoft')") < b.indexOf('Process]::Start('));
});
test('silencioso: .msi vai pelo msiexec /i … /qn /norestart', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\x.msi`, dir: SDIR, signer: 'Microsoft Corporation', silent: 'detect' });
  assert.match(b, /msiexec\.exe/);
  assert.match(b, /'\/i "' \+ \$dst \+ '" '/);
  assert.match(b, /\/qn \/norestart/);
});
test('silencioso: pacote .zip roda o instalador de dentro pelo detect', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\asus.zip`, dir: SDIR, signers: ['ASUSTeK COMPUTER INC.'], kind: 'zip', sha256: 'a'.repeat(64), silent: 'detect' });
  assert.match(b, /Contains\('Inno Setup'\)/);
  assert.match(b, /\$r\.windowed = \$true/);
});

/* ---------------- Motor: sem janela, instala sozinho, página da AMD ---------------- */
test('motor: manda o perfil sem janela para o administrador; "com janela" manda false', async () => {
  const asked = [];
  const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async (task, args) => { asked.push(args.silent); return { result: { ok: true, code: 0, profile: 'nvidia' } }; } });
  engine.start('video-rtx', plan({ silent: 'nvidia' }));
  await settle(engine, 'video-rtx');
  await engine.install('video-rtx', { restorePoint: false });
  await engine.install('video-rtx', { restorePoint: false, window: true });
  assert.deepEqual(asked, ['nvidia', false]);
  assert.throws(() => engine.start('x', plan({ silent: '-s; calc', fileName: 'outro.exe' })), /Modo silencioso desconhecido/);
});
test('motor: baixou com "instalar depois" → instala sozinho e avisa o resultado', async () => {
  const { engine, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result: { ok: true, code: 0, profile: 'nvidia' } }) });
  engine.start('video-rtx', plan({ silent: 'nvidia' }), { auto: { restorePoint: true } });
  await settle(engine, 'video-rtx', ['installed', 'error']);
  for (let i = 0; i < 50 && !events.some((e) => e.channel === 'drivers:auto-installed'); i += 1) await tick();
  const done = events.find((e) => e.channel === 'drivers:auto-installed');
  assert.equal(done.id, 'video-rtx');
  assert.equal(done.result.ok, true);
});
test('motor: resultado pelo código do perfil (Dell 3 = já tinha, Dell 5 = não serve, burn 3010 = reiniciar)', async () => {
  const run = async (result) => {
    const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result }) });
    engine.start('a', plan({ silent: 'detect' }));
    await settle(engine, 'a');
    return engine.install('a', { restorePoint: false });
  };
  const same = await run({ ok: false, code: 3, profile: 'dell' });
  assert.equal(same.ok, false); assert.equal(same.nothing, true); assert.match(same.note, /nada mudou/i);
  const no = await run({ ok: false, code: 5, profile: 'dell' });
  assert.equal(no.ok, false); assert.match(no.note, /não serve neste PC/);
  const reboot = await run({ ok: true, code: 3010, profile: 'burn' });
  assert.equal(reboot.ok, true); assert.equal(reboot.restart, true);
  const dellReboot = await run({ ok: false, code: 2, profile: 'dell' });
  assert.equal(dellReboot.ok, true); assert.equal(dellReboot.restart, true);
});
test('motor: travou sem janela → oferece "com janela"; tipo desconhecido → avisa que abriu a janela', async () => {
  const run = async (result) => {
    const { engine } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async () => ({ result }) });
    engine.start('a', plan({ silent: 'detect' }));
    await settle(engine, 'a');
    return engine.install('a', { restorePoint: false });
  };
  const hung = await run({ ok: false, hung: true, profile: 'inno' });
  assert.equal(hung.ok, false); assert.equal(hung.hung, true); assert.match(hung.note, /com janela/);
  const win = await run({ ok: true, code: 0, windowed: true });
  assert.equal(win.ok, true); assert.equal(win.windowed, true);
});
test('motor: arquivo da página da AMD (site → baixando → confere → pronto → instala sozinho)', async () => {
  const asked = [];
  const { engine, dir, events } = engineWith({ routes: {}, signer: 'Advanced Micro Devices, Inc.', elevate: async (task, args) => { asked.push(args); return { result: { ok: true, code: 0, profile: 'amd' } }; } });
  const site = engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { auto: { restorePoint: false } });
  assert.equal(site.phase, 'site');
  engine.progress('video-amd', 1000, 3000);
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'downloading');
  const file = path.join(dir, 'amd-software-adrenalin-edition-25.11.1-win10-win11-nov-rdna.exe');
  fs.writeFileSync(file, BODY);
  await engine.arrived('video-amd', { file, url: 'https://drivers.amd.com/drivers/amd-software-adrenalin-edition-25.11.1-win10-win11-nov-rdna.exe' });
  await settle(engine, 'video-amd', ['installed', 'error']);
  assert.equal(asked[0].silent, 'amd');
  assert.equal(asked[0].sha256, crypto.createHash('sha256').update(BODY).digest('hex'));
  for (let i = 0; i < 50 && !events.some((e) => e.channel === 'drivers:auto-installed'); i += 1) await tick();
  assert.ok(events.some((e) => e.channel === 'drivers:auto-installed' && e.id === 'video-amd'));
});
test('motor: página da AMD — arquivo fora da pasta, nome estranho ou fechar no meio', async () => {
  const { engine, dir } = engineWith({ routes: {}, signer: 'Advanced Micro Devices, Inc.' });
  let closed = 0;
  engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { cancel: () => { closed += 1; } });
  await assert.rejects(engine.arrived('video-amd', { file: 'C:\\Windows\\evil.exe', url: 'https://drivers.amd.com/x.exe' }), /fora da pasta|não permitido/i);
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'error');
  engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { cancel: () => { closed += 1; } });
  engine.cancel('video-amd');
  assert.equal(closed, 1);
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'canceled');
  engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' });
  engine.failed('video-amd', 'canceled');
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'canceled');
  assert.throws(() => engine.external('video-x', { signers: ['Evil Corp'], silent: 'amd' }), /Assinante não permitido/);
  void dir;
});
test('motor: "instalar sozinho" respeita a chave "sem janelas" e a barra diz que instala sem janela', async () => {
  const asked = [];
  const { engine, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } }, elevate: async (t, args) => { asked.push(args.silent); return { result: { ok: true, code: 0 } }; } });
  engine.start('video-rtx', plan({ silent: 'nvidia' }), { auto: { restorePoint: false, window: true } });
  await settle(engine, 'video-rtx', ['installed', 'error']);
  assert.deepEqual(asked, [false]);
  assert.ok(events.some((e) => e.phase === 'installing' && e.quiet === false));
  const two = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  two.engine.start('video-rtx', plan({ silent: 'nvidia' }), { auto: { restorePoint: false } });
  await settle(two.engine, 'video-rtx', ['installed', 'error']);
  assert.ok(two.events.some((e) => e.phase === 'installing' && e.quiet === true));
});

/* ---------------- Correções da revisão (instalação silenciosa) ---------------- */
test('driver-install: pior caso cabe na linha de comando do Windows (32767) com folga', () => {
  const Oem = require('../src/oem.js');
  const user = 'Maria Fernanda Oliveira Santos';
  const dir = `C:\\Users\\${user}\\AppData\\Local\\Nexo\\driver-downloads`;
  const name = `${'a'.repeat(116)}.cab`;
  for (const kind of ['cab', 'zip', 'exe']) {
    const file = `${dir}\\${name.replace(/cab$/, kind)}`;
    const body = E.driverInstallBody({ file, dir, signers: Oem.signersFor('dell'), kind, sha256: 'a'.repeat(64), restorePoint: true, silent: 'detect', description: 'Nexo - antes de instalar um driver' });
    const full = `$ErrorActionPreference = 'Stop'\n$NexoOut = 'C:\\Users\\${user}\\AppData\\Roaming\\Nexo\\elevate\\driver-install-1763500000000.json'\n${body}`;
    const launcher = `try { $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${E.encode(full)}'); exit $p.ExitCode } catch { exit 1223 }`;
    assert.ok(launcher.length < 28000, `${kind}: ${launcher.length}`);
    assert.equal((body.match(/Checkpoint-Computer/g) || []).length, 1, `${kind}: um ponto de restauração só no texto`);
  }
});
test('driver-install: travou → marca hung antes de encerrar e o taskkill não derruba o script', () => {
  const b = E.driverInstallBody({ file: `${SDIR}\\nv.exe`, dir: SDIR, signer: 'NVIDIA Corporation', silent: 'nvidia' });
  assert.ok(b.indexOf('$r.hung = $true') < b.indexOf('taskkill'), 'hung antes do kill');
  assert.match(b, /try \{[^\n]*taskkill[^\n]*\} catch \{\}/);
  assert.doesNotMatch(b, /\$profile\b/, 'sem a variável automática $profile');
});
test('motor (AMD): só a janela dona do pedido entrega; cancelado não revive; arquivo recusado é apagado', async () => {
  const { engine, dir } = engineWith({ routes: {}, signer: 'Advanced Micro Devices, Inc.' });
  const first = engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { token: 'A' });
  assert.equal(first.created, true);
  const again = engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { token: 'B' });
  assert.equal(again.created, undefined, 'já tem uma página aberta para esse cartão');
  engine.cancel('video-amd');
  const file = path.join(dir, 'amd-software-adrenalin-edition-25.11.1.exe');
  fs.writeFileSync(file, BODY);
  await engine.arrived('video-amd', { file, url: 'https://drivers.amd.com/drivers/x.exe', token: 'A' }).catch(() => {});
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'canceled', 'download que chegou depois de cancelar não revive');
  engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { token: 'C' });
  engine.progress('video-amd', 10, 100, 'A');
  assert.equal(engine.list().find((x) => x.id === 'video-amd').phase, 'site', 'progresso de outra janela é ignorado');
  const bad = path.join(dir, 'amd (1).exe');
  fs.writeFileSync(bad, BODY);
  await engine.arrived('video-amd', { file: bad, url: 'https://drivers.amd.com/drivers/x.exe', token: 'C' }).catch(() => {});
  assert.equal(fs.existsSync(bad), false, 'arquivo recusado não fica no disco');
  assert.equal(engine.list().find((x) => x.id === 'video-amd').error, 'file', 'não diz "sem assinatura" quando o problema é o nome');
});
test('motor (AMD): confere o hash lendo aos pedaços (não carrega o arquivo inteiro na memória)', async () => {
  let whole = 0;
  const fsApi = { ...fs.promises, readFile: async (...a) => { whole += 1; return fs.promises.readFile(...a); } };
  const { engine, dir } = engineWith({ routes: {}, signer: 'Advanced Micro Devices, Inc.', fsApi });
  engine.external('video-amd', { signers: ['Advanced Micro Devices, Inc.'], silent: 'amd' }, { token: 'T' });
  const file = path.join(dir, 'amd-software-adrenalin-edition-25.11.1.exe');
  fs.writeFileSync(file, Buffer.alloc(3 * 1024 * 1024 + 7, 3));
  const before = whole;
  await engine.arrived('video-amd', { file, url: 'https://drivers.amd.com/drivers/x.exe', token: 'T' });
  assert.equal(whole, before, 'sem readFile do instalador');
  void dir;
});
test('motor: com detecção, a barra não promete "sem janela" (quiet null)', async () => {
  const { engine, events } = engineWith({ routes: { [NV]: { headers: { 'content-length': '3000' }, chunks: chunks(BODY) } } });
  engine.start('a', plan({ silent: 'detect' }), { auto: { restorePoint: false } });
  await settle(engine, 'a', ['installed', 'error']);
  assert.ok(events.some((e) => e.phase === 'installing' && e.quiet === null));
});
