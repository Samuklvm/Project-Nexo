/*
 * Os planos de energia num Windows de verdade (.github/workflows/sensor-host.yml): o coletor lê o mesmo que o powercfg, e o
 * Raio-X muda uma cópia, nunca o plano que já estava lá. No fim, o PC fica com o plano de antes.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createEnergia } = require('../../electron/windows/energia.cjs');
const { MELHOR_EFICIENCIA } = require('../../electron/perf/power-overlay.cjs');
const { createSystemScan, TWEAKS } = require('../../electron/system-scan.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const EXE = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
let processos = 0;
const rodar = (arquivo, args) => new Promise((resolve) => {
  processos += 1;
  execFile(arquivo, args, { windowsHide: true, timeout: 30000, maxBuffer: 1 << 24 }, (erro, stdout) => resolve({ code: erro ? Number(erro.code) || 1 : 0, stdout: String(stdout) }));
});
const run = (arquivo, args) => rodar(systemTool(arquivo), args);
const nativo = (args) => rodar(EXE, ['--power', ...args]);
const direto = async (...args) => JSON.parse((await nativo(args)).stdout);
const powercfg = async (args) => { const r = await run('powercfg', args); if (r.code) throw new Error(`powercfg ${args[0]}: ${r.code}`); return r.stdout; };
const semNada = async () => { throw new Error('não era para precisar do powercfg'); };

/** As horas de silêncio (item 7 da 0.11.21): o modo de energia troca, volta e um pedido torto não muda nada. */
async function silencio() {
  const modo = async (...args) => JSON.parse((await rodar(EXE, ['--power-mode', ...args])).stdout);
  const lido = await modo();
  if (lido.modo === null) { console.log('modo de energia: este Windows não tem', lido); assert.equal((await modo(MELHOR_EFICIENCIA)).modo, null); return; }
  assert.equal((await modo('torto')).modo, lido.modo);
  const quieto = await modo(MELHOR_EFICIENCIA);
  const volta = await modo(lido.modo);
  console.log('modo de energia:', lido, quieto.modo, volta.modo);
  assert.deepEqual([quieto.modo, volta.modo], [MELHOR_EFICIENCIA, lido.modo]);
}

async function principal() {
  const peloWindows = createEnergia({ powercfg });
  const peloColetor = createEnergia({ powercfg: semNada, nativo });
  const antes = await peloWindows.ativo();
  assert.equal(await peloColetor.ativo(), antes);
  const guids = async (energia) => new Set((await energia.planos()).map((p) => p.guid));
  assert.deepEqual(await guids(peloColetor), await guids(peloWindows));

  const cronometro = async (tarefa) => { const inicio = performance.now(); return [await tarefa(), Math.round(performance.now() - inicio)]; };
  const [a, msColetor] = await cronometro(() => peloColetor.ler(antes));
  const [cru, msPowercfg] = await cronometro(() => peloWindows.ler(antes));
  const b = Object.fromEntries(Object.entries(cru).filter(([chave]) => !chave.startsWith('alias:')));
  console.log(`leitura: coletor ${Object.keys(a).length} opções em ${msColetor} ms, powercfg ${Object.keys(b).length} em ${msPowercfg} ms`);
  const diferentes = Object.keys({ ...a, ...b }).filter((chave) => {
    const [x, y] = [a[chave], b[chave]];
    return !x || !y || x.ac !== y.ac || x.dc !== y.dc || String(x.indexes || '') !== String(y.indexes || '') || (y.min ?? null) !== (x.min ?? null) || (y.max ?? null) !== (x.max ?? null);
  });
  console.log('diferenças:', diferentes.slice(0, 12).map((chave) => [chave, a[chave], b[chave]]));
  assert.ok(Object.keys(b).length > 20 && Object.keys(b).every((chave) => a[chave]), 'o coletor lê tudo o que o powercfg lê');
  assert.equal(diferentes.filter((chave) => b[chave]).length, 0, 'e com os mesmos números');

  const daEnergia = TWEAKS.filter((tweak) => tweak.entries[0].kind === 'power');
  const chave = (tweak) => `${tweak.entries[0].sub}/${tweak.entries[0].setting}`;
  const alheio = await direto('gravar', antes, `${chave(daEnergia[0])}=0`);
  assert.equal(alheio.erro, 'alheio', 'o coletor não grava no plano da pessoa');
  assert.equal((await direto('copiar', antes, 'Outro nome', 'x')).erro, 'alheio');
  assert.equal((await direto('gravar', antes, 'torto')).erro, 'alheio');
  assert.equal((await direto('apagar', antes)).erro, 'pedido');

  let guardado = null;
  const raioX = createSystemScan({ platform: 'win32', run: async (arquivo, args) => (arquivo === 'powercfg' ? semNada() : run(arquivo, args)), nativo, runPowerShell: async () => ({ code: 0, stdout: '{}' }), elevate: semNada, guardaDoPlano: { ler: () => guardado, gravar: (v) => { guardado = v; } } });
  try {
    const mudar = (await raioX.scan()).items.filter((item) => item.available && daEnergia.some((tweak) => tweak.id === item.id))
      .map((item) => ({ id: item.id, antes: item.values, values: item.options.find((o) => o.values[0] !== item.values[0]).values }));
    assert.ok(mudar.length >= 2, `${mudar.length} ajustes de energia neste Windows`);
    processos = 0;
    const [feito, ms] = await cronometro(() => raioX.apply(mudar.map(({ id, values }) => ({ id, values }))));
    assert.deepEqual(feito.failed, []);
    const copia = await peloWindows.ativo();
    console.log(`Raio-X: ${mudar.length} ajustes em ${ms} ms, ${processos} processos; cópia`, (await peloWindows.planos()).find((p) => p.guid === copia));
    assert.notEqual(copia, antes);
    const [original, novo] = [await peloWindows.ler(antes), await peloWindows.ler(copia)];
    for (const { id, antes: valor, values } of mudar) {
      const onde = chave(daEnergia.find((tweak) => tweak.id === id));
      assert.deepEqual([original[onde].ac, novo[onde].ac], [valor[0], values[0]], id);
    }
    await raioX.apply(mudar.map(({ id, antes: values }) => ({ id, values, revert: true })));
    assert.equal(await peloWindows.ativo(), antes, 'desfez tudo: o plano de antes voltou');
    await silencio();
  } finally {
    await powercfg(['/setactive', antes]);
    for (const plano of await peloWindows.planos()) if (peloWindows.doNexo(plano)) await powercfg(['/delete', plano.guid]);
  }
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
