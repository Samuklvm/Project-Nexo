const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const Lab = require('../src/lab.js');
const DeepLab = require('../electron/deep-lab.cjs');
const Scan = require('../electron/system-scan.cjs');
const AdminRelaunch = require('../electron/admin-relaunch.cjs');

Lab.registerKnobs(DeepLab.deepKnobs(), DeepLab.GROUPS);

/** Sistema de arquivos em memória (a trava do laboratório profundo). */
function memFs() {
  const files = new Map();
  return { files, readFile: async (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); }, writeFile: async (p, d) => { files.set(p, d); }, rm: async (p) => { files.delete(p); }, mkdir: async () => {} };
}

/** Raio-X simulado: guarda os valores e registra cada gravação. */
function fakeScan({ failIds = [] } = {}) {
  const values = Object.fromEntries(Scan.TWEAKS.map((tweak) => [tweak.id, tweak.entries.map((entry) => entry.def)]));
  const calls = [];
  return {
    values, calls,
    scan: async () => ({ items: Scan.TWEAKS.map((tweak) => {
      const option = tweak.options.find((o) => o.values.every((v, i) => v === values[tweak.id][i]));
      return { id: tweak.id, available: true, values: [...values[tweak.id]], current: option ? option.label : 'Personalizado', currentKind: option ? option.kind : 'personalizado', admin: tweak.entries.some((e) => e.hive === 'HKLM') };
    }) }),
    apply: async (list) => {
      calls.push(list.map((c) => ({ ...c })));
      const failed = list.filter((c) => failIds.includes(c.id)).map((c) => c.id);
      for (const c of list) if (!failIds.includes(c.id)) { Scan.validateChange(c); values[c.id] = [...c.values]; }
      return { ok: !failed.length, failed };
    }
  };
}

/** Laboratório de energia simulado (só o que o embrulho usa). */
function fakeBase() {
  const state = { restored: 0, adopted: null, applied: [] };
  return { state, system: {
    now: () => 0, sleep: async () => {},
    preflight: async () => ({ platform: 'win32', tempC: 50, cpuLoad: 5, onBattery: false, pending: false, knobs: { perfepp: { available: true, current: 33 } } }),
    readConfig: async () => ({ perfepp: 33 }),
    apply: async (changes) => { state.applied.push(...changes); },
    restore: async () => { state.restored += 1; return { ok: true }; },
    adopt: async (config) => { state.adopted = config; return { guid: 'g-1', name: 'Nexo — Ajustado', before: { guid: 'g-0' } }; },
    hasPendingLock: async () => false,
    recover: async () => ({ recovered: false })
  } };
}

test('braços do laboratório profundo: só o Raio-X que vale na hora, sem plano de energia, cada valor uma opção do catálogo', () => {
  const knobs = DeepLab.deepKnobs();
  assert.ok(knobs.length >= 12, `só ${knobs.length}`);
  for (const knob of knobs) {
    const tweak = Scan.TWEAKS.find((t) => t.id === knob.tweak);
    assert.equal(tweak.reboot, 'nao', knob.id);
    assert.ok(!tweak.entries.some((e) => e.kind === 'power'), knob.id);
    assert.deepEqual(knob.values, tweak.options.map((_, i) => i));
    assert.ok(Lab.benchesOf(Lab.knob(knob.id)).length >= 1, knob.id);
    assert.equal(knob.admin, tweak.entries.some((e) => e.hive === 'HKLM'));
  }
  assert.ok(Lab.spaceFor('win32', { deep: true }).some((k) => k.id === 'rx-gamedvr'));
  assert.ok(!Lab.spaceFor('win32').some((k) => k.id === 'rx-gamedvr'), 'a tela do laboratório da pessoa continua só com o plano');
  assert.ok(Lab.sanitizeMemory({ 'rx-gamedvr=0': { n: 1, mean: 1 } }, []).evidence['rx-gamedvr=0']);
});

test('HKLM só com o Nexo como administrador ou com a pessoa presente; HKCU sempre', async () => {
  const fs = memFs();
  const user = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan: fakeScan(), canElevateSilently: async () => false, fs, path, dir: '/lab' });
  const pre = await user.preflight();
  assert.equal(pre.knobs['rx-gamedvr'].available, true, 'HKCU');
  assert.equal(pre.knobs['rx-priosep'].available, false, 'HKLM sem admin e sem ninguém');
  const config = await user.readConfig();
  assert.ok(Number.isInteger(config['rx-gamedvr']));
  assert.equal(config['rx-priosep'], undefined);
  const admin = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan: fakeScan(), canElevateSilently: async () => true, fs, path, dir: '/lab' });
  assert.equal((await admin.preflight()).knobs['rx-priosep'].available, true);
  const present = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan: fakeScan(), present: true, fs, path, dir: '/lab' });
  assert.equal((await present.preflight()).knobs['rx-priosep'].available, true);
});

test('grava a opção do catálogo, guarda o valor de antes na trava e volta tudo no fim', async () => {
  const fs = memFs();
  const scan = fakeScan();
  const base = fakeBase();
  const before = [...scan.values.gamedvr];
  const deep = DeepLab.createDeepLabSystem({ base: base.system, scan, fs, path, dir: '/lab' });
  await deep.preflight();
  const config = await deep.readConfig();
  const other = config['rx-gamedvr'] === 0 ? 1 : 0;
  await deep.apply([{ id: 'rx-gamedvr', value: other }, { id: 'perfepp', value: 0 }]);
  assert.deepEqual(scan.values.gamedvr, Scan.TWEAKS.find((t) => t.id === 'gamedvr').options[other].values);
  assert.equal(base.state.applied.length, 1, 'o ajuste do plano vai para o laboratório de energia');
  assert.ok(fs.files.has(path.join('/lab', 'deep-lock.json')), 'trava gravada antes de mexer');
  assert.equal(await deep.hasPendingLock(), true);
  await deep.apply([{ id: 'rx-gamedvr', value: config['rx-gamedvr'] }]);
  assert.deepEqual(scan.values.gamedvr, before, 'o lado A volta o valor bruto de antes');
  await deep.apply([{ id: 'rx-gamedvr', value: other }]);
  const restored = await deep.restore();
  assert.equal(restored.ok, true);
  assert.deepEqual(scan.values.gamedvr, before);
  assert.equal(fs.files.has(path.join('/lab', 'deep-lock.json')), false);
  assert.equal(base.state.restored, 1);
  await assert.rejects(() => deep.apply([{ id: 'rx-gamedvr', value: 77 }]), /fora do catálogo/);
});

test('volta que falha: a trava fica e a recuperação na próxima abertura devolve o valor de antes', async () => {
  const fs = memFs();
  const scan = fakeScan();
  const before = [...scan.values.gamedvr];
  const deep = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan, fs, path, dir: '/lab' });
  await deep.preflight();
  const config = await deep.readConfig();
  await deep.apply([{ id: 'rx-gamedvr', value: config['rx-gamedvr'] === 0 ? 1 : 0 }]);
  const broken = { ...scan, apply: async () => ({ ok: false, failed: ['gamedvr'] }) };
  const failing = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan: broken, fs, path, dir: '/lab' });
  assert.equal((await failing.recover()).registry, false);
  assert.ok(fs.files.has(path.join('/lab', 'deep-lock.json')));
  const later = DeepLab.createDeepLabSystem({ base: fakeBase().system, scan, fs, path, dir: '/lab' });
  const result = await later.recover();
  assert.equal(result.recovered, true);
  assert.deepEqual(scan.values.gamedvr, before);
});

test('modo extremo: o laboratório inteiro com braço do registro mede, volta e mantém o que ganhou (com o valor de antes para o Diário)', async () => {
  const fs = memFs();
  const scan = fakeScan();
  const base = fakeBase();
  let t = 0;
  const benchOf = () => (scan.values.gamedvr[0] === 0 ? 112 : 100);
  Object.assign(base.system, { now: () => t, sleep: async (ms) => { t += ms; }, bench: async () => { t += 1000; return benchOf(); }, sample: async () => ({ tempC: 50, onBattery: false }), errorEventsSince: async () => 0,
    createRestorePoint: async () => ({ ok: true }), begin: async () => {}, finish: async () => {} });
  const deep = DeepLab.createDeepLabSystem({ base: base.system, scan, fs, path, dir: '/lab' });
  const result = await Lab.run(deep, { consent: { acknowledged: true, phrase: Lab.CONSENT_PHRASE }, onlyKnobs: ['rx-gamedvr'], maxArms: 1, combos: 0, autonomy: 'autonomo', allowRisk: 'baixo' });
  assert.equal(result.status, 'completed', result.reason);
  assert.equal(result.arms[0].verdict, 'melhorou');
  assert.ok(result.adopted, 'adotou');
  assert.equal(result.adopted.registry.length, 1);
  assert.equal(result.adopted.registry[0].id, 'gamedvr');
  assert.equal(result.adopted.registry[0].after.values[0], 0);
  assert.equal(base.state.adopted, null, 'sem ajuste do plano, o plano de energia não muda');
  assert.equal(scan.values.gamedvr[0], 0, 'o vencedor ficou');
});

test('sempre como administrador: reabre pedindo o UAC só numa conta administradora, sem admin, instalado e uma vez', async () => {
  // whoami /groups: o rótulo de integridade diz se já está elevado (S-1-16-12288 alto, S-1-16-8192 médio).
  const run = (session, groups) => async () => ({ code: 0, stdout: `${groups} ${session === 0 ? 'S-1-16-12288' : 'S-1-16-8192'}` });
  const adminGroups = 'BUILTIN\\Administradores Alias S-1-5-32-544 Grupo usado somente para negação';
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: run(2, adminGroups) }), { relaunch: true, admin: false, reason: 'pedir-uac', timing: 'depois', sid: null });
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: run(0, adminGroups) })).admin, true);
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: run(2, 'Usuários S-1-5-32-545') })).relaunch, false, 'conta padrão nunca');
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: ['--no-admin'], run: run(2, adminGroups) })).relaunch, false, 'recusou: não pede de novo');
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: false, argv: [], run: run(2, adminGroups) })).relaunch, false);
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'linux', isPackaged: true, argv: [], run: run(2, adminGroups) })).relaunch, false);
  const script = AdminRelaunch.relaunchScript("C:\\Users\\a'b\\Nexo.exe", ['--hidden', '--evil', '--reboot-test'], { fallback: true });
  assert.match(script, /-Verb RunAs -ArgumentList @\('--hidden','--reboot-test','--admin-relaunch'\); exit 0/);
  assert.match(script, /catch \{ Start-Process .* @\('--hidden','--reboot-test','--no-admin'\); exit 1 \}/);
  assert.ok(script.includes("a''b"), 'aspas escapadas');
  assert.ok(!script.includes('--evil'));
  // Sem reserva (o normal, com a janela já aberta): recusou, só avisa com o código 1 e o Nexo segue aberto sem admin.
  const plain = AdminRelaunch.relaunchScript('C:\\Nexo.exe', []);
  assert.match(plain, /catch \{ exit 1 \}$/);
  assert.ok(!plain.includes('--no-admin'));
});

test('correção da 0.11.15 (o app não abria): a janela abre antes do UAC e a cópia elevada pega o lugar dela', async () => {
  const run = async () => ({ code: 0, stdout: 'S-1-5-32-544 S-1-16-8192' });
  assert.equal(AdminRelaunch.relaunchTiming([]), 'depois');
  assert.equal(AdminRelaunch.relaunchTiming(['--hidden']), 'nunca');
  assert.equal(AdminRelaunch.relaunchTiming(['--hidden', '--reboot-test']), 'antes');
  assert.equal(AdminRelaunch.relaunchTiming(['--lab-recover']), 'antes');
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: ['--hidden'], run }), { relaunch: false, admin: false, reason: 'escondido', timing: 'nunca', sid: null }, 'na bandeja não pede: o UAC ficaria atrás de tudo');
  assert.equal((await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run })).timing, 'depois');
  // A cópia elevada tenta o "só uma cópia" até a janela sem admin fechar; no fim do prazo, desiste (a outra fica aberta).
  let t = 0; let tries = 0;
  const clock = { now: () => t, sleep: async (ms) => { t += ms; } };
  assert.equal(await AdminRelaunch.waitForLock({ ...clock, requestLock: () => (tries += 1) >= 4 }), true);
  assert.equal(tries, 4);
  t = 0;
  assert.equal(await AdminRelaunch.waitForLock({ ...clock, requestLock: () => false, timeoutMs: 2000 }), false);
  // No main: a janela é criada antes de pedir o UAC, e o pedido normal não fecha o app (nada de app.exit antes da janela).
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const ready = main.slice(main.indexOf('app.whenReady().then(async () => {'));
  assert.ok(ready.indexOf('createWindow();') < ready.indexOf('askForAdmin(adminCheck.sid)'), 'pede o UAC só depois da janela');
  assert.match(ready, /if \(AdminRelaunch\.relaunchTiming\(process\.argv\) === 'antes'\) \{\n      const adminCheck = await checkAdmin\(\);/);
  assert.match(ready, /adminCheck\.relaunch && await startDetached\(/, 'sem o PowerShell, não fecha sem ninguém para fazer o trabalho');
  assert.ok(ready.indexOf('createWindow();') < ready.indexOf('checkAdmin().then('), 'no normal, a conferência roda com a janela já aberta');
  assert.match(main, /argv\.includes\(AdminRelaunch\.RELAUNCHED\)\) \{ handOffToAdmin\(\); return; \}/);
  assert.match(main, /!gotSingleLock && !ADMIN_HANDOFF/);
});

test('já elevado pelo rótulo de integridade, não pelo net session (que falha com o serviço Servidor parado)', async () => {
  const elevated = async () => ({ code: 0, stdout: 'BUILTIN\\Administradores S-1-5-32-544 Rótulo Obrigatório\\Nível Obrigatório Alto S-1-16-12288' });
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: elevated }), { relaunch: false, admin: true, reason: 'ja-admin', timing: 'depois', sid: null });
  assert.equal(AdminRelaunch.isElevated('S-1-16-8192'), false);
  assert.equal(AdminRelaunch.isElevated('s-1-16-16384'), true, 'sistema também conta');
  const failed = await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: async () => ({ code: 1, stdout: '' }) });
  assert.deepEqual(failed, { relaunch: false, admin: null, reason: 'sem-resposta', timing: 'depois', sid: null }, 'sem resposta: não pede o UAC no escuro');
  let calls = 0;
  await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: async () => { calls += 1; return { code: 0, stdout: 'S-1-5-32-544 S-1-16-8192' }; } });
  assert.equal(calls, 1, 'um whoami só');
});

test('com um Nexo elevado na bandeja, clicar no atalho sem admin ainda mostra a janela (sinal por arquivo, o UIPI barra o aviso normal)', () => {
  const files = new Map();
  const write = (file, text) => files.set(file, text);
  const dir = path.join('dados', 'Nexo');
  assert.equal(AdminRelaunch.writeShowSignal({ dir, argv: ['nexo.exe'], now: 1000, write }), true);
  assert.equal(AdminRelaunch.writeShowSignal({ dir, argv: ['nexo.exe', '--hidden'], now: 1000, write }), false, 'aberto escondido não puxa a janela');
  assert.equal(AdminRelaunch.writeShowSignal({ dir, argv: ['nexo.exe', AdminRelaunch.RELAUNCHED], now: 1000, write }), false);
  assert.equal(AdminRelaunch.writeShowSignal({ dir, argv: [], write: () => { throw new Error('sem permissão'); } }), false, 'nunca lança');
  const signal = files.get(path.join(dir, AdminRelaunch.SHOW_SIGNAL));
  assert.equal(AdminRelaunch.freshShowSignal(signal, 1000 + 2000), true);
  assert.equal(AdminRelaunch.freshShowSignal(signal, 1000 + AdminRelaunch.SIGNAL_FRESH_MS + 1), false, 'sinal velho não abre a janela');
  assert.equal(AdminRelaunch.freshShowSignal('lixo', 1000), false);
  // A cópia aberta observa a pasta: sinal recente mostra a janela; outros arquivos e repetições coladas não.
  let listener = null; let shown = 0; let clock = 1500; let closed = false;
  const stop = AdminRelaunch.watchShowSignal({ dir, onShow: () => { shown += 1; }, now: () => clock, read: (file) => files.get(file), watch: (_dir, fn) => { listener = fn; return { close: () => { closed = true; } }; } });
  listener('change', 'settings.json');
  assert.equal(shown, 0);
  listener('change', AdminRelaunch.SHOW_SIGNAL);
  listener('change', AdminRelaunch.SHOW_SIGNAL);
  assert.equal(shown, 1, 'o Windows avisa a mesma gravação duas vezes: mostra uma');
  clock = 1000 + AdminRelaunch.SIGNAL_FRESH_MS + 5000;
  listener('change', AdminRelaunch.SHOW_SIGNAL);
  assert.equal(shown, 1);
  stop();
  assert.equal(closed, true);
  assert.doesNotThrow(() => AdminRelaunch.watchShowSignal({ dir, onShow: () => {}, read: () => '', watch: () => { throw new Error('sem pasta'); } })());
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const lost = main.slice(main.indexOf('if (!gotSingleLock && !ADMIN_HANDOFF) {'), main.indexOf("app.on('second-instance'"));
  assert.ok(lost.indexOf('writeShowSignal') > -1 && lost.indexOf('writeShowSignal') < lost.indexOf('app.quit()'), 'deixa o sinal antes de fechar');
  assert.match(main, /AdminRelaunch\.watchShowSignal\(\{ dir: app\.getPath\('userData'\), onShow: showWindow/);
});

test('admin sem UAC (Arquivos de Programas): tarefa por conta, só em pasta protegida, e o Nexo tenta ela antes do UAC', async () => {
  const AdminTask = require('../electron/admin-task.cjs');
  const sid = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
  const whoami = `USER INFORMATION\nPC\\samuel ${sid}\nGROUP INFORMATION\nBUILTIN\\Administradores S-1-5-32-544\nDOMINIO\\Grupo S-1-5-21-9-9-9-513\nMandatory Label\\Medium S-1-16-8192`;
  assert.equal(AdminTask.userSid(whoami), sid, 'o primeiro SID de conta é o da própria pessoa');
  assert.equal(AdminTask.userSid('nada'), null);
  assert.equal(AdminTask.taskName(sid, 'abrir'), `\\NexoDeviceCare\\Abrir-${sid}`);
  assert.equal(AdminTask.taskName(sid, 'bandeja'), `\\NexoDeviceCare\\Bandeja-${sid}`);
  assert.equal(AdminTask.taskName('S-1-5-32-544', 'abrir'), null, 'só SID de conta');
  assert.equal(AdminTask.taskName(`${sid}" /XML x`, 'abrir'), null, 'nada de fora vira argumento');
  // Pasta protegida: só dentro de Arquivos de Programas (e não numa pasta com nome parecido).
  const env = { ProgramW6432: 'C:\\Program Files', ProgramFiles: 'C:\\Program Files (x86)' };
  assert.equal(AdminTask.isProtectedInstall('C:\\Program Files\\Nexo Device Care\\App\\Nexo Device Care.exe', env), true);
  assert.equal(AdminTask.isProtectedInstall('c:\\program files\\nexo device care\\app\\nexo device care.exe', env), true);
  assert.equal(AdminTask.isProtectedInstall('C:\\Program Files Evil\\Nexo.exe', env), false);
  assert.equal(AdminTask.isProtectedInstall('C:\\Users\\a\\AppData\\Local\\Programs\\Nexo Device Care\\Nexo Device Care.exe', env), false);
  assert.equal(AdminTask.isProtectedInstall('C:\\Program Files\\..\\Users\\x.exe', env), false);
  // schtasks pelo nome da conta; sem SID não chama nada.
  const calls = [];
  const run = async (file, args) => { calls.push([file, ...args]); return { code: 0 }; };
  assert.equal(await AdminTask.runTask({ sid, kind: 'bandeja', run }), true);
  assert.deepEqual(calls[0], ['schtasks', '/Run', '/TN', `\\NexoDeviceCare\\Bandeja-${sid}`]);
  assert.equal(await AdminTask.runTask({ sid: null, kind: 'abrir', run }), false);
  assert.equal(calls.length, 1);
  assert.equal(await AdminTask.runTask({ sid, kind: 'abrir', run: async () => ({ code: 1 }) }), false, 'sem a tarefa: volta ao UAC');
  // Já admin: cria só se faltar, só em pasta protegida.
  const exePath = 'C:\\Program Files\\Nexo Device Care\\App\\Nexo Device Care.exe';
  let ps = null;
  const base = { sid, exePath, scriptPath: 'C:\\Program Files\\Nexo Device Care\\App\\resources\\admin-task.ps1', env, runPowerShell: async (args) => { ps = args; return { code: 0 }; } };
  assert.equal(await AdminTask.ensureTasks({ ...base, run: async () => ({ code: 1 }) }), 'criou');
  assert.deepEqual(ps.slice(-6), ['-File', base.scriptPath, '-Action', 'register', '-Exe', exePath]);
  assert.equal(await AdminTask.ensureTasks({ ...base, run: async () => ({ code: 0 }) }), 'ja-existe');
  assert.equal(await AdminTask.ensureTasks({ ...base, exePath: 'C:\\Users\\a\\Nexo.exe', run: async () => ({ code: 1 }) }), 'nao-protegido');
  // A conferência devolve o SID; escondido numa conta padrão não tenta a tarefa.
  const check = await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: ['--hidden'], run: async () => ({ code: 0, stdout: whoami }) });
  assert.deepEqual(check, { relaunch: false, admin: false, reason: 'escondido', timing: 'nunca', sid });
  const standard = await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: ['--hidden'], run: async () => ({ code: 0, stdout: `${sid} S-1-5-32-545 S-1-16-8192` }) });
  assert.equal(standard.reason, 'conta-padrao');
  // No main: a tarefa vem antes do UAC; escondido usa a da bandeja antes da janela; o caminho do início com o Windows é regravado.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const ask = main.slice(main.indexOf('async function askForAdmin('), main.indexOf('/** A cópia elevada chegou'));
  assert.ok(ask.indexOf("kind: 'abrir'") > -1 && ask.indexOf("kind: 'abrir'") < ask.indexOf('relaunchScript'), 'tenta a tarefa antes do UAC');
  const ready = main.slice(main.indexOf('app.whenReady().then(async () => {'));
  assert.ok(ready.indexOf("kind: 'bandeja'") > -1 && ready.indexOf("kind: 'bandeja'") < ready.indexOf('createWindow();'));
  assert.ok(ready.indexOf("setLoginItemSettings({ openAtLogin: true") < ready.indexOf('createWindow();'));
  assert.match(ready, /if \(adminCheck\.admin === true\) \{ ensureAdminTasks\(adminCheck\.sid\); return; \}/);
});

test('instalador por máquina: pasta App (fora do serviço de sensores), tarefas criadas e removidas, fusíveis do Electron', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.build.nsis.perMachine, true);
  assert.ok(pkg.build.extraResources.some((item) => item.from === 'installer/admin-task.ps1' && item.to === 'admin-task.ps1'));
  // Com admin sem UAC, variáveis de ambiente da conta não podem virar código como admin.
  assert.deepEqual(pkg.build.electronFuses, { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false });
  const nsh = fs.readFileSync(path.join(__dirname, '..', 'installer', 'installer.nsh'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(nsh, /\$\{If\} \$INSTDIR == "\$PROGRAMFILES64\\\$\{APP_FILENAME\}"[\s\S]*?StrCpy \$INSTDIR "\$INSTDIR\\App"/);
  const install = nsh.slice(nsh.indexOf('!macro customInstall'), nsh.indexOf('!macroend', nsh.indexOf('!macro customInstall')));
  assert.match(install, /admin-task\.ps1" -Action register -Exe "\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}"/);
  const uninstall = nsh.slice(nsh.indexOf('!macro customUnInstall'));
  assert.match(uninstall, /admin-task\.ps1" -Action remove-all/);
  assert.ok(uninstall.indexOf('SetShellVarContext current') < uninstall.indexOf('RMDir /r "$APPDATA\\nexo-device-care"'), 'dados da conta, não de Todos os Usuários');
  assert.ok(uninstall.indexOf('ReadEnvStr $R0 "NEXO_KEEP"') < uninstall.indexOf('-Action remove-all'));
  const ps = fs.readFileSync(path.join(__dirname, '..', 'installer', 'admin-task.ps1'), 'utf8');
  assert.match(ps, /-RunLevel Highest/);
  assert.match(ps, /-ExecutionTimeLimit \(\[TimeSpan\]::Zero\)/, 'sem o prazo de 72 h');
  assert.match(ps, /-Priority 4/);
  assert.match(ps, /exit 2/, 'recusa fora de Arquivos de Programas');
  assert.match(ps, /Name = "Abrir-\$sid"; Args = '--admin-relaunch'/);
  assert.match(ps, /Name = "Bandeja-\$sid"; Args = '--hidden --admin-relaunch'/);
  // PowerShell não diferencia maiúsculas: um $action local herdaria o ValidateSet do parâmetro -Action.
  const params = [...ps.matchAll(/\]\[string\]\$(\w+)/g)].map((m) => m[1].toLowerCase());
  const assigned = [...ps.matchAll(/^\s*\$(\w+)\s*=/gm)].map((m) => m[1].toLowerCase());
  assert.deepEqual(assigned.filter((name) => params.includes(name)), [], 'variável local com o nome de um parâmetro validado');
});

test('instalador de novo com o Nexo instalado = reparo: arquivos gravados de novo, serviço de sensores conferido, dados mantidos', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.extraResources.some((item) => item.from === 'installer/repair.ps1' && item.to === 'repair.ps1'));
  const nsh = fs.readFileSync(path.join(root, 'installer', 'installer.nsh'), 'utf8').replace(/\r\n/g, '\n');
  const init = nsh.slice(nsh.indexOf('!macro customInit'), nsh.indexOf('!macroend', nsh.indexOf('!macro customInit')));
  // Reparo = já havia um Nexo e não é a atualização automática; lido antes do desinstalador antigo rodar.
  assert.ok(init.indexOf('StrCpy $NexoRepair $NexoWasInstalled') > init.lastIndexOf('StrCpy $NexoWasInstalled 1'));
  assert.match(init.slice(init.indexOf('StrCpy $NexoRepair $NexoWasInstalled')), /\$\{If\} \$\{isUpdated\}\n\s+StrCpy \$NexoRepair 0/);
  assert.match(init, /NEXO_KEEP", t "1"/, 'o desinstalador antigo não apaga os dados no reparo');
  // A tela avisa que é um reparo (português e inglês).
  assert.match(nsh, /LangString REPAIR_SUBTITLE 1046 "O Nexo já está instalado aqui/);
  assert.match(nsh, /LangString REPAIR_SUBTITLE 1033 "Nexo is already installed here/);
  assert.match(nsh, /\$\{If\} \$NexoRepair == 1\n\s+\$\{NSD_CreateLabel\} 0 15u 100% 13u "\$\(REPAIR_SUBTITLE\)"/);
  // O serviço de sensores só é mexido no reparo.
  const install = nsh.slice(nsh.indexOf('!macro customInstall'), nsh.indexOf('!macroend', nsh.indexOf('!macro customInstall')));
  const repairCall = install.indexOf('resources\\repair.ps1" -Source "$INSTDIR\\resources\\sensor-host"');
  assert.ok(repairCall > install.indexOf('${If} $NexoRepair == 1'));
  // Desinstalador antigo estragado não para mais a instalação com "Falha ao desinstalar".
  const check = nsh.slice(nsh.indexOf('!macro customUnInstallCheck\n'), nsh.indexOf('!macroend', nsh.indexOf('!macro customUnInstallCheck\n')));
  assert.match(check, /\$\{If\} \$\{Errors\}\n\s+\$\{OrIf\} \$R0 != 0/);
  assert.doesNotMatch(check, /Quit|Abort|SetErrorLevel/);
  assert.ok(check.indexOf('${If} ${FileExists} "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"') < check.indexOf('RMDir /r "$INSTDIR\\resources"'), 'só limpa uma pasta que é do Nexo');
  // Variáveis do electron-builder declaradas depois (como $installationDir) viram aviso, e aviso quebra o build.
  assert.doesNotMatch(check, /\$installationDir|\$uninstallerFileName/);
  assert.match(nsh, /!macro customUnInstallCheckCurrentUser/);
  // Um Nexo preso da 0.11.15 por usuário (escondido, admin, com a trava de instância) também é fechado: o padrão só
  // olhava a pasta nova e o Nexo reparado não abriria.
  const running = nsh.slice(nsh.indexOf('!macro customCheckAppRunning'), nsh.indexOf('!macroend', nsh.indexOf('!macro customCheckAppRunning')));
  assert.ok(running.indexOf('!insertmacro _CHECK_APP_RUNNING') > running.indexOf('!insertmacro IS_POWERSHELL_AVAILABLE'), 'mantém o padrão');
  assert.match(running, /\$\{AndIf\} \$NexoUserLocation != \$INSTDIR/);
  assert.match(running, /StartsWith\('\$NexoUserLocation', 'CurrentCultureIgnoreCase'\)\} \| % \{ Stop-Process -Id \$\$_\.ProcessId -Force \}/);
  assert.match(init, /ReadRegStr \$NexoUserLocation HKCU "\$\{INSTALL_REGISTRY_KEY\}" InstallLocation/);
  assert.ok(nsh.indexOf('!macro customCheckAppRunning') < nsh.indexOf('!ifdef BUILD_UNINSTALLER'), 'só no instalador');
  // Com o macro próprio, o electron-builder não inclui o getProcessInfo.nsh nem declara $pid: o _CHECK_APP_RUNNING precisa dos dois.
  const own = nsh.slice(0, nsh.indexOf('!macro customCheckAppRunning'));
  assert.match(own, /!include "getProcessInfo\.nsh"/, 'inclui o getProcessInfo.nsh antes do macro');
  assert.match(own, /^Var pid$/m, 'declara $pid');
  assert.ok(nsh.indexOf('!macro customUnInstallCheck\n') < nsh.indexOf('!ifdef BUILD_UNINSTALLER'), 'só no instalador');

  const ps = fs.readFileSync(path.join(root, 'installer', 'repair.ps1'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(ps.indexOf("Get-Service -Name $serviceName") < ps.indexOf('exit 2'), 'sem serviço, nada a reparar');
  assert.match(ps, /if \(-not \$service\) \{ exit 0 \}/);
  assert.match(ps, /\$roots = @\(\$env:ProgramW6432, \$env:ProgramFiles, \$\{env:ProgramFiles\(x86\)\}\)/);
  assert.match(ps, /\{ exit 2 \}/, 'origem fora de Arquivos de Programas é recusada');
  assert.ok(ps.indexOf('Get-FileHash') < ps.indexOf('Stop-Service'), 'só para o serviço se algum arquivo mudou');
  assert.ok(ps.indexOf('Stop-Service') < ps.indexOf('Copy-Item'));
  assert.match(ps, /if \(-not \(Test-Path -LiteralPath \$regKey\)\) \{ New-Item -Path \$regKey -Force \| Out-Null \}/, 'não recria a chave (apagaria o PawnIOByNexo)');
  assert.doesNotMatch(ps, /PawnIO_setup|-install/, 'o driver não é mexido');
  // Strings das linhas de código só em ASCII (o Windows PowerShell 5.1 lê o arquivo sem BOM como ANSI).
  const code = ps.split('\n').filter((line) => !line.trim().startsWith('#'));
  assert.deepEqual(code.filter((line) => /[^\x00-\x7f]/.test(line.replace(/#.*$/, ''))), []);
});
