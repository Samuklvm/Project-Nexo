/* Limite de energia e ventoinhas da placa, só leitura (v0.11.21, item 33). */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Deep = require('../src/deep-analysis.js');
const { lerLimites } = require('../electron/deep-scan.cjs');
const { createGpuSysfs } = require('../electron/linux/gpu-sysfs.cjs');

const achar = (limites, { kind = 'desktop', virtual = false, tempPeak = 70, powerHits = 0 } = {}) => Deep.buildFindings({ profile: { kind, virtual, gpus: [{ vendor: 'NVIDIA', discrete: true }] }, gpuStress: { tempPeak, powerHits, thermalHits: 0, limites } })
  .filter((f) => /^gpu-(limite|ventoinha)/.test(f.id));

test('nvidia-smi: a placa que responde, e o que ela não informa fica sem número', () => {
  assert.deepEqual(lerLimites('140.00, 170.00, 200.00, 62\r\n'), { limite: 140, padrao: 170, maximo: 200, ventoinha: 62, fixa: null });
  assert.deepEqual(lerLimites('[N/A], [N/A], [N/A], [N/A]\n165.5, 170, [N/A], [Not Supported]'), { limite: 165.5, padrao: 170, maximo: null, ventoinha: null, fixa: null });
  for (const nada of ['', null, '[N/A], [N/A], [N/A], [N/A]']) assert.equal(lerLimites(nada), null);
});

test('AMD no Linux: microwatts viram watts, e o giro travado aparece; placa dormindo não é acordada', async () => {
  const placa = '/sys/class/drm/card1/device';
  const arquivos = { vendor: '0x1002', 'power/runtime_status': 'active', 'hwmon/hwmon3/power1_cap': '203000000', 'hwmon/hwmon3/power1_cap_default': '263000000', 'hwmon/hwmon3/power1_cap_max': '303000000', 'hwmon/hwmon3/pwm1': '51', 'hwmon/hwmon3/pwm1_enable': '1' };
  const fs = {
    readFile: async (arquivo) => { const nome = path.posix.relative(placa, arquivo); if (!Object.hasOwn(arquivos, nome)) throw new Error('ENOENT'); return `${arquivos[nome]}\n`; },
    readdir: async (pasta) => (pasta.endsWith('hwmon') ? ['hwmon3'] : ['card1', 'card1-DP-1'])
  };
  const ler = () => createGpuSysfs({ fs, path: path.posix }).limites();
  assert.deepEqual(await ler(), { limite: 203, padrao: 263, maximo: 303, ventoinha: 20, fixa: true });
  delete arquivos['hwmon/hwmon3/power1_cap_default'];
  assert.equal((await ler()).padrao, null, 'driver antigo não diz o de fábrica: fica sem saber');
  arquivos['power/runtime_status'] = 'suspended';
  assert.equal(await ler(), null);
});

test('limite abaixo do de fábrica pesa mais quando a placa bateu nele; acima é só um aviso', () => {
  const baixo = { limite: 140, padrao: 170, maximo: 200, ventoinha: 60, fixa: null };
  assert.deepEqual(achar(baixo).map((f) => [f.id, f.severity]), [['gpu-limite-baixo', 'baixa']]);
  const [bateu] = achar(baixo, { powerHits: 4 });
  assert.equal(bateu.severity, 'media');
  assert.match(bateu.title, /140 W.*170 W/);
  assert.match(bateu.action.how, /só lê/);
  assert.deepEqual(achar({ ...baixo, limite: 200 }).map((f) => [f.id, f.severity]), [['gpu-limite-alto', 'info']]);
  assert.deepEqual(achar({ ...baixo, limite: 168 }), [], 'arredondamento do driver não é ajuste');
  assert.deepEqual(achar({ ...baixo, padrao: null }), []);
});

test('ventoinha só vira achado com a placa quente', () => {
  const lenta = { limite: 170, padrao: 170, maximo: 200, ventoinha: 12, fixa: null };
  assert.deepEqual(achar(lenta), []);
  assert.deepEqual(achar(lenta, { tempPeak: 86 }).map((f) => f.id), ['gpu-ventoinha']);
  assert.match(achar({ ...lenta, ventoinha: 50, fixa: true }, { tempPeak: 86 })[0].title, /giro fixo/);
  assert.deepEqual(achar({ ...lenta, ventoinha: null }, { tempPeak: 86 }), []);
});

test('notebook e máquina virtual ficam de fora, e sem leitura nada aparece', () => {
  const baixo = { limite: 60, padrao: 170, maximo: 200, ventoinha: 5, fixa: true };
  assert.deepEqual([achar(baixo, { kind: 'laptop', tempPeak: 90 }), achar(baixo, { virtual: true, tempPeak: 90 }), achar(null, { tempPeak: 90 })], [[], [], []]);
});
