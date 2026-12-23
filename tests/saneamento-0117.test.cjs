/*
 * v0.11.17, saneamento dos PRs #6–#35 (itens 57 a 63, 69 e 83): cada correção com o seu teste de regressão.
 * As do Cortex e da Conversa estão em saneamento-cortex-0117.test.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createD1 } = require('../server/test/d1-sqlite.cjs');
const { normalizeProbe, PROBE_SCRIPT } = require('../electron/probe.cjs');
const AdminTask = require('../electron/admin-task.cjs');
const { createCloud } = require('../electron/cloud.cjs');

const read = (f) => require('./helpers/fontes.cjs').joined(f); // as partes juntas, quando o arquivo foi dividido
let app; let cruzar;
const clock = { t: Date.UTC(2026, 11, 15, 15, 0, 0) };
test.before(async () => {
  app = await import('../server/src/app.js');
  cruzar = await import('../server/src/cruzar.js');
});
function server() {
  const env = { DB: createD1(), SESSION_SECRET: 's'.repeat(48), DATA_KEY: 'd'.repeat(48), GOOGLE_CLIENT_IDS: 'x.apps.googleusercontent.com', ADMIN_EMAILS: 'criador@exemplo.com' };
  const worker = app.createApp({ fetchImpl: async () => { throw new Error('sem rede'); }, now: () => clock.t });
  const call = async (method, route, { body, headers = {} } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) { init.body = typeof body === 'string' ? body : JSON.stringify(body); init.headers['content-type'] ||= 'application/json'; }
    const response = await worker.fetch(new Request(`https://nexo-api.exemplo.workers.dev${route}`, init), env, { waitUntil() {} });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  return { env, call };
}

/* ---------- item 57: a sonda emite null (e staleSince), nunca 0 nem o valor velho ---------- */
test('item 57: falha no contador da GPU ou do CIM vira null com staleSince, não 0 nem a leitura anterior', () => {
  assert.match(PROBE_SCRIPT, /catch \{\n\s+# Contador da GPU falhou[^\n]*\n\s+\$gpu = \$null; \$dwmGpu = \$null/);
  assert.match(PROBE_SCRIPT, /catch \{ \$sys\.dpc = \$null; \$sys\.intr = \$null; \$sys\.intrSeg = \$null; \$failed = \$true \}/);
  assert.match(PROBE_SCRIPT, /catch \{ \$sys\.vramDedMB = \$null; \$sys\.vramShrMB = \$null; \$failed = \$true \}/);
  assert.match(PROBE_SCRIPT, /if \(\$failed\) \{ if \(-not \$sys\.staleSince\)/);
  const base = { t: 1, fg: null, cpu: [], self: null };
  assert.equal(normalizeProbe({ ...base, gpu: null }).gpu, null, 'GPU desconhecida continua null');
  assert.deepEqual(normalizeProbe({ ...base, gpu: [] }).gpu, [], 'nenhum programa na GPU continua []');
  const stale = normalizeProbe({ ...base, gpu: [], sys: { dpc: null, intr: null, intrSeg: null, vramDedMB: 512, vramShrMB: null, staleSince: 1234 } }).sys;
  assert.deepEqual(stale, { dpc: null, intr: null, intrSeg: null, vramDedMB: 512, vramShrMB: null, staleSince: 1234 });
  assert.deepEqual(normalizeProbe({ ...base, gpu: [], sys: { dpc: null, staleSince: 99 } }).sys.staleSince, 99, 'tudo falhou: ainda diz desde quando');
  assert.equal(normalizeProbe({ ...base, gpu: [], sys: { dpc: 1.5 } }).sys.staleSince, undefined);
  assert.match(require('./helpers/fontes.cjs').comTextos('src/view-sessions.js'), /sample\.gpu === null \? 'contador da GPU indisponível agora'/);
});

/* ---------- item 58: admin sem laço de UAC nem 16 s de espera, spawn com tratamento de erro ---------- */
test('item 58: o UAC é pedido no máximo uma vez, o spawn tem try/catch e error, e as consultas param em 3 s', () => {
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /const ADMIN_PROBE_MS = 3000;/);
  assert.doesNotMatch(main, /AdminRelaunch\.shouldRelaunch\([^)]*runCode\(file, args, 8000\)/);
  assert.match(main, /if \(adminElevationPending \|\| adminHandingOff \|\| adminAsked\) return;\n\s+adminElevationPending = true;\n\s+adminAsked = true;/);
  assert.match(main, /try \{\n\s+helper = spawn\(systemTool\('powershell\.exe'\)[^\n]*\n\s+\} catch \(error\) \{ failed\(/);
  assert.match(main, /helper\.once\('error', \(error\) => failed\(/);
});

test('item 83: a tarefa de admin só conta como pronta com "Abrir" E "Bandeja"; faltando uma, recria', async () => {
  const sid = 'S-1-5-21-1-2-3-1001';
  const queried = [];
  const onlyAbrir = async (_file, args) => { queried.push(args[2]); return { code: /Abrir-/.test(args[2]) ? 0 : 1 }; };
  assert.equal(await AdminTask.hasTask({ sid, run: onlyAbrir }), false, 'sem a da bandeja, o início com o Windows ficaria sem admin');
  assert.deepEqual(queried, [`\\NexoDeviceCare\\Abrir-${sid}`, `\\NexoDeviceCare\\Bandeja-${sid}`]);
  assert.equal(await AdminTask.hasTask({ sid, run: async () => ({ code: 0 }) }), true);
  const env = { ProgramFiles: 'C:\\Program Files' };
  const created = await AdminTask.ensureTasks({ sid, exePath: 'C:\\Program Files\\Nexo Device Care\\App\\Nexo.exe', scriptPath: 'x.ps1', env, run: onlyAbrir, runPowerShell: async () => ({ code: 0 }) });
  assert.equal(created, 'criou');
});

/* ---------- item 59: repair.ps1 religa o coletor mesmo se a cópia falhar ---------- */
test('item 59: repair.ps1 envolve parar + copiar num try/finally que religa o NexoSensors', () => {
  const ps = read('installer/repair.ps1');
  const tryAt = ps.indexOf('    try {\n      if ($service.Status -ne \'Stopped\')');
  const copyAt = ps.indexOf('Copy-Item -Path (Join-Path $full');
  const finallyAt = ps.indexOf('} finally {\n      if ((Get-Service -Name $serviceName -ErrorAction SilentlyContinue).Status -ne \'Running\') { Start-Service -Name $serviceName');
  assert.ok(tryAt > 0 && copyAt > tryAt && finallyAt > copyAt, 'Stop-Service e Copy-Item dentro do try, Start-Service no finally');
});

/* ---------- item 60: contagem revalidada antes do POST, instalador espera o info(), painel separa erro de zero ---------- */
test('item 60: desligar a contagem enquanto o código do PC é lido não manda o sinal de vida', async () => {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-saneamento-nuvem-'));
  try {
    const cloud = createCloud({ fs: fs.promises, path, dir, serverUrl: 'https://nexo-api.exemplo.workers.dev', version: '0.11.17', platform: 'win32', now: () => clock.t,
      fetchImpl: async (url, init = {}) => { calls.push({ url: String(url), method: init.method }); return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }); },
      machineId: async () => { await gate; return '4C4C4544-0042-3510-8051-B4C04F4E3732'; } });
    const pulse = cloud.sendPulse();
    await new Promise((resolve) => setImmediate(resolve));
    await cloud.setOptions({ count: false });
    release();
    assert.deepEqual(await pulse, { skipped: true, off: true });
    assert.equal(calls.filter((c) => c.url.endsWith('/v1/pulse')).length, 0, 'nada contado depois de desligar');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('item 60: o instalador só libera "Instalar" depois do info() (a caixinha da contagem certa); o painel diz "indisponível" em vez de zero', () => {
  const r = read('installer-launcher/renderer.js');
  assert.match(r, /b\.disabled = !agree\.checked \|\| !infoReady;/);
  assert.match(r, /if \(running \|\| !infoReady\) return;/);
  assert.match(r, /\}\)\.finally\(\(\) => \{\n\s+infoReady = true;\n\s+syncAgree\(\);/);
  assert.match(read('server/src/panel/app.js'), /if \(!contagem\) \{ dayBars\(\$\('new-days'\), \[\], 30\); \$\('new-note'\)\.textContent = 'Contagem indisponível agora/);
});

/* ---------- item 61: cruzar, contador atômico e revoke ---------- */
test('item 61: o cruzamento conta o resumo mais recente do PC (deduplica antes de filtrar) e não inventa "não"', () => {
  const rows = [
    { install_id: 'a', day: '2026-12-01', version: '0.11.15', platform: 'win32', data: JSON.stringify({ settings: { effects: 'full' } }) },
    { install_id: 'a', day: '2026-12-10', version: '0.11.16', platform: 'win32', data: JSON.stringify({ settings: { effects: 'lite' } }) },
    { install_id: 'b', day: '2026-12-10', version: '0.11.16', platform: 'win32', data: JSON.stringify({ settings: { effects: 'full' } }) }
  ];
  const out = cruzar.crossTab(rows, { linha: 'versao', filtro: { efeitos: 'full' } });
  assert.equal(out.total, 1, 'o PC "a" hoje está no lite: o resumo velho dele não conta');
  assert.deepEqual(out.grupos, [{ l: '0.11.16', n: 1 }]);
  const flags = cruzar.crossTab([{ install_id: 'c', day: '2026-12-10', version: '1', platform: 'win32', data: '{}' }], { linha: 'flag:tray' });
  assert.deepEqual(flags.grupos, [{ l: '(sem dado)', n: 1 }], 'sem o dado não vira "não"');
});

test('item 61/A16-p1: o contador do dia é atômico (pedidos ao mesmo tempo não passam do limite)', async () => {
  const { env, call } = server();
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => call('POST', '/v1/telemetry', { body: { installId: 'install-paralelo-000001', version: '0.11.17', platform: 'win32', data: { hw: { cores: i + 1 } } }, headers: { 'cf-connecting-ip': '203.0.113.9' } })));
  assert.equal(results.filter((r) => r.status === 200).length, 30, 'o limite de 30 por instalação vale mesmo com tudo junto');
  assert.equal(env.DB.raw.prepare("SELECT count FROM rate WHERE key = 'tel:install-paralelo-000001'").get().count, 40);
  assert.match(read('server/src/rate-limit.js'), /RETURNING count`\)\.bind\(key, day\)\.first\(\);/);
});

test('A16-p1 (item 69): a telemetria passa pelo limite por IP antes de gravar (installId inventado não fura)', async () => {
  const { env, call } = server();
  const ip = { 'cf-connecting-ip': '198.51.100.7' };
  let ok = 0;
  for (let i = 0; i < 305; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const r = await call('POST', '/v1/telemetry', { body: { installId: `install-inventado-${String(i).padStart(6, '0')}`, version: '0.11.17', platform: 'win32', data: { hw: { cores: 8 } } }, headers: ip });
    if (r.status === 200) ok += 1;
  }
  assert.equal(ok, 300);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM telemetry').get().n, 300, 'o que passou do limite não chegou ao D1');
});

test('item 61: /oauth/revoke com corpo grande demais responde 400 invalid_request (não um 200 de mentira)', async () => {
  const { call } = server();
  const big = await call('POST', '/oauth/revoke', { body: `token=${'a'.repeat(9000)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(big.status, 400);
  assert.equal(big.data.error, 'invalid_request');
  assert.equal((await call('POST', '/oauth/revoke', { body: 'token=qualquer', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 200, 'token desconhecido: 200 (RFC 7009)');
});

/* ---------- itens 62/63 e 83: telas, workflow e o freio por hardware ---------- */
test('item 62: "risco ativo" conta o ajuste que falhou ao voltar; a Conversa só confirma o fim do emUso com ok === true', () => {
  assert.match(read('src/feats-2.js'), /id: 'risco-ativo'[^\n]*\(e\.status === 'applied' \|\| e\.status === 'failed'\)/);
  // 0.11.17: o pedido saiu da regex da tela e virou a ferramenta cortex_modos, que só confirma com ok.
  const tools = read('electron/ia-tools/app-control.cjs');
  assert.match(tools, /const out = await cortex\.setSettings\(patch\);\n\s+if \(!out\?\.ok\) return naoAceitou\(out\);/);
  assert.match(tools, /const naoAceitou = \(out\) => \(\{ ok: false/);
  assert.doesNotMatch(read('src/view-conversa.js'), /wasInUse = out\?\.ok === true;/);
});

test('item 63: release.yml com concurrency por tag, sem cortar a publicação em andamento', () => {
  assert.match(read('.github/workflows/release.yml'), /\nconcurrency:\n {2}group: release-\$\{\{ inputs\.tag \|\| github\.ref_name \}\}\n {2}cancel-in-progress: false\n/);
});

test('item 83: o freio por hardware da GPU fica guardado no "o que limitou" (antes sempre false)', () => {
  const store = read('src/store.js');
  assert.match(store, /mid\.gpuLimits\?\.power \? 1 : 0, mid\.gpuLimits\?\.hardware \? 1 : 0\]\);/);
  assert.match(store, /\{ thermal: thermal === 1, power: power === 1, hardware: hardware === 1 \}/);
  assert.doesNotMatch(store, /hardware: false \}/);
});

test('item 83: sessão automática com "Sem interrupções" não abre o relatório sozinha', () => {
  const view = read('src/view-sessions.js');
  assert.match(view, /if \(finished\.auto\) \{ if \(!Nexo\.cortexKeep\?\.\(/);
  assert.doesNotMatch(view, /if \(finished\.auto && !Nexo\.cortexKeep[^\n]*\n\s+else openReport/);
});

test('item 83: a chave do provedor é lida uma vez no começo do pedido (desconectar no meio não quebra)', () => {
  const ia = read('electron/ia.cjs');
  assert.match(ia, /const credOf = \(to\) => \{/);
  assert.equal((ia.match(/keys\[to\.id\]\.key/g) || []).length, 1, 'só dentro do credOf, depois do keys[to.id] &&');
  assert.doesNotMatch(ia, /: secret\.key;/);
});

test('preload: só expõe o que a tela usa (os globais que a tela largou saem da ponte)', () => {
  const root = path.join(__dirname, '..');
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  const tela = [...walk('src').filter((f) => /\.(js|cjs)$/.test(f)), 'index.html', 'app.js'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const preload = fs.readFileSync(path.join(root, 'preload.cjs'), 'utf8');
  const chaves = [...preload.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
  // As chaves só do Groq saem com o roteador de provedores (fatia 17.5); a tela já usa a chave genérica de provedor.
  const depois = new Set(['iaSetGroqKey', 'iaDisconnectGroq']);
  assert.ok(chaves.length > 100);
  assert.deepEqual(chaves.filter((k) => !depois.has(k) && !new RegExp(`\\b${k}\\b`).test(tela)), []);
  // O app.js (na raiz) também é tela: sem ele aqui, o getSystemSnapshot saiu da ponte e o painel ficou sem leituras.
  assert.ok(chaves.includes('getSystemSnapshot'));
  for (const k of ['abortRestart', 'listOptimizations', 'listDrives', 'cloudSendErrors', 'setPrivacy']) assert.ok(!chaves.includes(k), k);
});
