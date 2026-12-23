/* v0.11.19, item 65: as horas em que o Windows não reinicia, pelo uso deste PC. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Scan = require('../electron/system-scan.cjs');
const { HORAS, janela, recomendar } = require('../electron/system/active-hours.cjs');

/** `hora(h)` → [minutos ligado, média do processador] ou null, repetido por `dias`. */
function semanas(hora, dias = 14) {
  const baldes = [];
  for (let d = 1; d <= dias; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      const lido = hora(h);
      if (lido) baldes.push({ t: new Date(2026, 10, d, h).getTime(), n: { cpu: lido[0] }, s: { cpu: lido[0] * lido[1] } });
    }
  }
  return baldes;
}
const dentro = (j, h) => (h - j.inicio + 24) % 24 < HORAS;

test('quem joga à noite: as 18 horas atravessam a meia-noite com folga dos dois lados', () => {
  const j = janela(semanas((h) => (h >= 18 || h < 3 ? [60, 20] : null)));
  assert.deepEqual([j.inicio, j.fim, j.dias], [13, 7, 14]);
  assert.ok([18, 23, 0, 2].every((h) => dentro(j, h)));
});

test('PC sempre ligado: vale a hora em que ele trabalha, não a hora em que está ligado', () => {
  const j = janela(semanas((h) => [60, h >= 14 || h < 1 ? 25 : 4]));
  assert.ok([14, 20, 0].every((h) => dentro(j, h)));
  assert.ok(!dentro(j, 7));
});

test('sem base não há sugestão: pouco histórico, uso igual o dia todo ou nada lido', () => {
  assert.equal(janela(semanas((h) => (h > 12 ? [60, 20] : null), 5)), null);
  assert.equal(janela(semanas(() => [60, 10])), null);
  assert.equal(janela(semanas((h) => [60, h % 2 ? 40 : 2])), null, 'uso espalhado não cabe em 18 horas');
  assert.equal(janela([]), null);
  assert.equal(janela(null), null);
});

const lidas = (dados) => Scan.interpret(dados).items.find((item) => item.id === 'activehours');

test('Raio-X: 24 janelas de 18 horas, o automático reconhecido pelo primeiro valor e a recomendada pelo uso', () => {
  const item = lidas({ 'activehours#0': 1, 'activehours#1': 13, 'activehours#2': 7 });
  assert.equal(item.options.length, 25);
  assert.ok(item.options.slice(1).every(({ values: [manual, de, ate] }) => manual === 0 && (ate - de + 24) % 24 === 18));
  assert.equal(item.currentKind, 'padrao', 'no automático as horas são as que o Windows achou');
  assert.equal(lidas({}).currentKind, 'padrao');
  assert.equal(lidas({ 'activehours#0': 0, 'activehours#1': 10, 'activehours#2': 4 }).current, '10:00 – 04:00');
  assert.equal(lidas({ 'activehours#0': 0, 'activehours#1': 8, 'activehours#2': 17 }).currentKind, 'personalizado');

  const scan = Scan.interpret({});
  const marcado = recomendar(scan, { inicio: 13, fim: 7 }).items.find((i) => i.id === 'activehours');
  assert.deepEqual(marcado.options.filter((o) => o.kind === 'recomendado').map((o) => o.values), [[0, 13, 7]]);
  assert.equal(recomendar(scan, null), scan);
  assert.equal(recomendar(undefined, { inicio: 1, fim: 19 }), undefined);
  assert.ok(Scan.TWEAKS.find((tweak) => tweak.id === 'activehours').options.every((o) => o.kind !== 'recomendado'), 'o catálogo não muda');
});

test('política da empresa: o Nexo não oferece horas por cima dela', () => {
  assert.match(Scan.readScript(), /__politica:activehours'\] = Read-Value 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate' 'SetActiveHours'/);
  assert.equal(lidas({ '__politica:activehours': 1 }).available, false);
  assert.equal(lidas({ '__politica:activehours': 0 }).available, false, 'desligado pela empresa também é escolha dela');
});
