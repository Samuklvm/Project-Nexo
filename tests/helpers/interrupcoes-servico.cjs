/*
 * v0.11.21, item 16: o que o serviço aceita mudar nas interrupções, em quais núcleos elas caem e quando ele devolve
 * sozinho. Roda no C# de verdade, chamado por tests/privilege-host.test.cjs.
 */
'use strict';
const assert = require('node:assert/strict');

const PLACA = 'PCI\\VEN_10DE&DEV_2684&SUBSYS_16F110DE&REV_A1\\4&2283F625&0&0019';
const MSI = { keys: 1, values: { MSISupported: null } };
const NUCLEOS = { keys: 2, values: { DevicePolicy: { type: 4, hex: '00000000' }, AssignmentSetOverride: { type: 3, hex: 'FF0F' } } };

async function conferirPassos(pedir) {
  const base = { id: 'c1', kind: 'irq', device: PLACA, what: 'msi' };
  const feito = async (passo) => (await pedir('optimizer-set', { changes: [passo] })).result?.feito;
  assert.deepEqual(await feito(base), [`Interrupcao { Id = c1, Aparelho = ${PLACA}, Parte = msi, De =  }`]);
  assert.deepEqual(await feito({ ...base, back: MSI }), [`c1 ${PLACA} msi ${JSON.stringify(MSI)}`]);
  assert.deepEqual(await feito({ ...base, what: 'nucleos', back: NUCLEOS }), [`c1 ${PLACA} nucleos ${JSON.stringify(NUCLEOS)}`]);
  const volta = (mudanca) => ({ ...base, back: { ...MSI, ...mudanca } });
  const valor = (v) => volta({ values: { MSISupported: v } });
  const ruins = [
    { ...base, device: 'USB\\VID_046D&PID_C08B\\1' }, { ...base, device: `${PLACA}\\Device Parameters` }, { ...base, device: `${PLACA}\n` }, { ...base, device: 'PCI\\VEN_10DE&DEV_2684' },
    { ...base, device: PLACA.replace('10DE', '10D\u212a') }, { ...base, what: 'prioridade' }, { ...base, what: '' }, { ...base, back: true }, { ...base, back: { keys: 1 } },
    volta({ keys: 3 }), volta({ keys: -1 }), volta({ keys: '1' }), volta({ values: {} }), volta({ values: { DevicePriority: null } }), volta({ values: { MSISupported: null, DevicePriority: null } }), volta({ outra: 1 }),
    valor({ type: 4, hex: '0' }), valor({ type: 4, hex: 'zz' }), valor({ type: 12, hex: '00' }), valor({ type: 4 }), valor({ type: 3, hex: '00'.repeat(129) }), valor(1)
  ];
  for (const ruim of ruins) assert.equal(await feito(ruim), undefined, JSON.stringify(ruim));
}

async function conferirNucleos(pedir) {
  // [lógico, físico, classe, grupo]
  const escolher = async (nucleos) => (await pedir('irq-nucleos', { nucleos })).result.feito;
  const iguais = (fisicos, fios = 2, classe = 0) => Array.from({ length: fisicos * fios }, (_, i) => [i, Math.floor(i / fios) * fios, classe, 0]);
  assert.equal(await escolher(iguais(8)), 'FCFF000000000000', 'oito núcleos: todos menos o primeiro, com os dois fios dele');
  assert.equal(await escolher(iguais(4)), 'nenhum', 'com quatro núcleos, separar tira mais do que dá');
  const hibrido = [...iguais(6, 2, 1), ...Array.from({ length: 8 }, (_, i) => [12 + i, 12 + i, 0, 0])];
  assert.equal(await escolher(hibrido), 'FC0F000000000000', 'só os rápidos, sem os econômicos');
  assert.equal(await escolher([...iguais(1, 2, 1), ...Array.from({ length: 8 }, (_, i) => [2 + i, 2 + i, 0, 0])]), 'nenhum', 'um núcleo rápido só, e ele é o primeiro');
  assert.equal(await escolher(iguais(8).map((n, i) => (i > 7 ? [n[0], n[1], 0, 1] : n))), 'nenhum', 'dois grupos de processador');
  assert.equal(await escolher([]), 'nenhum');
}

async function conferirGuarda(pedir) {
  const guarda = async (...passos) => (await pedir('irq-guarda', { passos })).result.feito;
  const anotar = ['anotar', PLACA, 'msi', MSI];
  const abriu = ['abriu', false]; const mesmo = ['abriu', true]; const fechou = ['fechou'];
  const feitos = (r) => r.map((p) => p.feito);
  const par = { device: PLACA, what: 'msi' };

  let r = await guarda(anotar, fechou, abriu, ['confirmar'], fechou, abriu, abriu);
  assert.deepEqual(feitos(r), [MSI, null, false, true, null, false, false], 'confirmado: nunca mais volta sozinho');
  assert.deepEqual(r.at(-1).estado, { boots: 0, waiting: [], returned: [] });
  r = await guarda(anotar, fechou, abriu, abriu);
  assert.deepEqual(feitos(r), [MSI, null, false, true], 'abriu com a mudança, caiu e abriu de novo: devolve');
  assert.deepEqual(r.at(-1).estado, { boots: 2, waiting: [], returned: [par] });
  assert.deepEqual(feitos(await guarda(anotar, fechou, abriu, fechou, abriu, fechou, abriu)), [MSI, null, false, null, false, null, true], 'dois inícios limpos sem ninguém confirmar: devolve no terceiro');
  assert.deepEqual(feitos(await guarda(anotar, mesmo, mesmo, fechou, mesmo)), [MSI, false, false, null, false], 'o serviço reaberto no mesmo início não conta');
  assert.deepEqual(feitos(await guarda(anotar, fechou, abriu, mesmo, fechou, abriu)), [MSI, null, false, false, null, false], 'e não vira queda do PC');
  assert.deepEqual(feitos(await guarda(anotar, ['confirmar'])), [MSI, false], 'antes do reinício não há o que confirmar');
  r = await guarda(anotar, ['anotar', PLACA.toLowerCase().replace('pci\\ven', 'PCI\\VEN').replace('&dev_', '&DEV_'), 'msi', { ...MSI, keys: 2 }], ['anotar', PLACA, 'nucleos', NUCLEOS], ['esquecer', PLACA, 'msi']);
  assert.deepEqual(r[1].feito, MSI, 'mudar de novo guarda a volta mais antiga');
  assert.deepEqual(r[2].estado.waiting, [par, { device: PLACA, what: 'nucleos' }]);
  assert.deepEqual(r[3].estado.waiting, [{ device: PLACA, what: 'nucleos' }]);
  r = await guarda(anotar, fechou, abriu, abriu, ['vistas'], anotar);
  assert.deepEqual(r[4].estado.returned, []);
  assert.deepEqual(r[5].estado, { boots: 0, waiting: [par], returned: [] }, 'uma mudança nova recomeça a conta');
}

async function conferirInterrupcoes(pedir) { await conferirPassos(pedir); await conferirNucleos(pedir); await conferirGuarda(pedir); }

module.exports = { conferirInterrupcoes, PLACA };
