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
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: run(2, adminGroups) }), { relaunch: true, admin: false, reason: 'pedir-uac', timing: 'depois' });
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
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: ['--hidden'], run }), { relaunch: false, admin: false, reason: 'escondido', timing: 'nunca' }, 'na bandeja não pede: o UAC ficaria atrás de tudo');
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
  assert.ok(ready.indexOf('createWindow();') < ready.indexOf("setTimeout(askForAdmin"), 'pede o UAC só depois da janela');
  assert.match(ready, /if \(AdminRelaunch\.relaunchTiming\(process\.argv\) === 'antes'\) \{\n      const adminCheck = await checkAdmin\(\);/);
  assert.match(ready, /adminCheck\.relaunch && await startDetached\(/, 'sem o PowerShell, não fecha sem ninguém para fazer o trabalho');
  assert.ok(ready.indexOf('createWindow();') < ready.indexOf('checkAdmin().then('), 'no normal, a conferência roda com a janela já aberta');
  assert.match(main, /argv\.includes\(AdminRelaunch\.RELAUNCHED\)\) \{ handOffToAdmin\(\); return; \}/);
  assert.match(main, /!gotSingleLock && !ADMIN_HANDOFF/);
});

test('já elevado pelo rótulo de integridade, não pelo net session (que falha com o serviço Servidor parado)', async () => {
  const elevated = async () => ({ code: 0, stdout: 'BUILTIN\\Administradores S-1-5-32-544 Rótulo Obrigatório\\Nível Obrigatório Alto S-1-16-12288' });
  assert.deepEqual(await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: elevated }), { relaunch: false, admin: true, reason: 'ja-admin', timing: 'depois' });
  assert.equal(AdminRelaunch.isElevated('S-1-16-8192'), false);
  assert.equal(AdminRelaunch.isElevated('s-1-16-16384'), true, 'sistema também conta');
  const failed = await AdminRelaunch.shouldRelaunch({ platform: 'win32', isPackaged: true, argv: [], run: async () => ({ code: 1, stdout: '' }) });
  assert.deepEqual(failed, { relaunch: false, admin: null, reason: 'sem-resposta', timing: 'depois' }, 'sem resposta: não pede o UAC no escuro');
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
