/* 0.11.21, itens 14 e 34: o placar do Diário e o quanto o início do PC mudou, nos dois sistemas. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Journal = require('../src/journal.js');
const Placar = require('../src/placar.js');
const Inicio = require('../electron/perf/boot-optimizer.cjs');
const { createInicioLinux, duracao, interpretarCorrente, interpretarTempo } = require('../electron/linux/inicio.cjs');

function diario() {
  const guardado = { linhas: [], arquivo: null };
  const j = Journal.create({ get: () => guardado.linhas, set: (v) => { guardado.linhas = v; }, getArquivo: () => guardado.arquivo, setArquivo: (v) => { guardado.arquivo = v; } });
  return { guardado, j, total: () => Placar.somar(j.arquivo(), Placar.contar(j.list())) };
}
const mudanca = (extra) => ({ actionId: 'registry-tweak', title: 'x', reversible: true, now: 5000, ...extra });

test('conta o que foi feito, o que tem ganho medido, o que voltou e o espaço liberado', () => {
  const { j, total } = diario();
  j.record(mudanca({ ganhos: [{ tipo: 'conjunto', pct: 4 }], now: 3000 }));
  j.record(mudanca());
  j.markReverted(j.record(mudanca({ ganhos: [{ tipo: 'conjunto', pct: 9 }] })).id);
  j.record(mudanca({ status: 'failed' }));
  j.record(mudanca({ actionId: 'opt-irq' }));
  j.record({ actionId: 'cleanup-temp', title: 'Limpeza', after: { removedCount: 3, bytesFreed: 700 } });
  j.record({ actionId: 'sfc-scan', title: 'SFC', now: 1000 });
  assert.deepEqual(total(), { feitas: 3, medidas: 1, voltaram: 1, liberado: 700, desde: 3000 });
});

test('a linha que sai do Diário continua na conta, uma vez só; apagar o Diário zera tudo', () => {
  const { guardado, j, total } = diario();
  for (let i = 0; i < 130; i += 1) j.record(i % 2 ? mudanca({ now: 1000 + i }) : { actionId: 'cleanup-temp', title: 'l', after: { bytesFreed: 10 }, now: 1000 + i });
  assert.equal(guardado.linhas.length, 100);
  assert.deepEqual(total(), { feitas: 65, medidas: 0, voltaram: 0, liberado: 650, desde: 1000 });
  j.clear();
  assert.deepEqual(total(), { feitas: 0, medidas: 0, voltaram: 0, liberado: 0, desde: 0 });
});

test('os ganhos não se somam: vale o mais novo de cada assunto, e só o que está valendo', () => {
  const { j } = diario();
  j.record(mudanca({ title: 'velho', ganhos: [{ tipo: 'conjunto', pct: 3 }], now: 1 }));
  j.record(mudanca({ title: 'novo', ganhos: [{ tipo: 'conjunto', pct: 2 }, { tipo: 'envio', antes: 170, depois: 4 }], now: 2 }));
  j.markReverted(j.record(mudanca({ title: 'voltou', ganhos: [{ tipo: 'inicio', antes: 9, depois: 1 }], now: 3 })).id);
  const plano = j.record(mudanca({ actionId: 'power-plan-switch', title: 'plano', now: 4 }));
  j.attachMeasurement(plano.id, { single: { verdict: 'melhorou', deltaPct: 5 }, multi: { verdict: 'sem-diferenca', deltaPct: 8 } });
  assert.deepEqual(Placar.valendo(j.list()).map(({ titulo, ganho }) => [titulo, ganho]), [
    ['plano', { tipo: 'single', pct: 5 }], ['novo', { tipo: 'conjunto', pct: 2 }], ['novo', { tipo: 'envio', antes: 170, depois: 4 }]]);
});

test('da otimização só entra o que melhorou além do ruído; número inválido não entra', () => {
  assert.deepEqual(Placar.daComparacao({ gatewayMs: { verdict: 'melhorou', before: 3, after: 1, deltaPct: -60 }, multi: { verdict: 'melhorou', deltaPct: 4 }, single: { verdict: 'igual', deltaPct: 9 }, burst: { verdict: 'piorou', deltaPct: -9 } }),
    [{ tipo: 'gatewayMs', antes: 3, depois: 1 }, { tipo: 'multi', pct: 4 }]);
  assert.deepEqual(Placar.daComparacao(undefined), []);
  assert.deepEqual(Placar.ganhosLimpos([null, { tipo: 'conjunto', pct: undefined }, { tipo: '<b>', pct: 1 }, { tipo: 'envio', antes: 1 }]), []);
});

test('Windows: tirar do início só "ajudou" se a diferença passar do que os inícios variam sozinhos', () => {
  const eventos = (antes, depois) => [...antes.map((total, i) => ({ id: 100, at: 100 + i, total })), ...depois.map((total, i) => ({ id: 100, at: 300 + i, total }))];
  assert.deepEqual(Inicio.valeu(eventos([30000, 31000, 30500], [24000, 25000, 24500]), 200), { antes: 30500, depois: 24500, ajudou: true });
  assert.equal(Inicio.valeu(eventos([30000, 40000, 20000], [24000, 34000, 16000]), 200).ajudou, false, 'varia mais do que mudou');
  assert.equal(Inicio.valeu(eventos([30000, 30100, 30200], [29500, 29600, 29700]), 200).ajudou, false, 'meio segundo não se sente');
  assert.equal(Inicio.valeu(eventos([30000, 31000, 30500], [24000, 25000]), 200), null, 'poucos inícios');
  assert.equal(Inicio.valeu(null, 200), null);
});

const TEMPO = 'Startup finished in 5.216s (firmware) + 1min 2.350s (loader) + 523ms (kernel) + 6.7s (userspace) = 1min 14.789s \ngraphical.target reached after 6.6s in userspace.\n';
const CORRENTE = `The time when unit became active or started is printed after the "@" character.

graphical.target @6.703s
└─multi-user.target @6.703s
  └─docker.service @4.100s +2.500s
    └─network-online.target @4.090s
      └─NetworkManager-wait-online.service @1.200s +2.887s
        └─dev-disk-by\\x2duuid-1.device @800ms +120ms
`;
test('Linux: o tempo por etapa e quem fez os outros esperarem', async () => {
  assert.equal(duracao('1min 2.345s'), 62345);
  assert.deepEqual(interpretarTempo(TEMPO), { totalMs: 74789, partes: [{ id: 'firmware', ms: 5216 }, { id: 'loader', ms: 62350 }, { id: 'kernel', ms: 523 }, { id: 'userspace', ms: 6700 }] });
  assert.equal(interpretarTempo('Bootup is not yet finished'), null);
  assert.deepEqual(interpretarCorrente(CORRENTE), [{ unidade: 'NetworkManager-wait-online.service', ms: 2887 }, { unidade: 'docker.service', ms: 2500 }]);
  const pedidos = [];
  const run = async (programa, args) => {
    pedidos.push(args[0]);
    if (args[0] === 'time') return { code: 0, stdout: TEMPO };
    if (args[0] === 'critical-chain') return { code: 0, stdout: CORRENTE };
    return { code: 0, stdout: 'Id=NetworkManager-wait-online.service\nDescription=Network Manager Wait Online\n\nId=docker.service\nDescription=\n' };
  };
  const inicio = createInicioLinux({ run, achar: (nome) => `/usr/bin/${nome}` });
  const lido = await inicio.ver();
  assert.deepEqual(lido.seguraram, [{ nome: 'Network Manager Wait Online', ms: 2887 }, { nome: 'docker.service', ms: 2500 }]);
  assert.equal(await inicio.ver(), lido);
  assert.deepEqual(pedidos, ['time', 'critical-chain', 'show'], 'uma leitura por vez que o PC liga');
  assert.equal(await createInicioLinux({ run, achar: () => null }).ver(), null, 'sem systemd');
});
