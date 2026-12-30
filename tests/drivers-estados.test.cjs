/* A tela de Drivers da 0.11.21 (itens 64, 73 e 74): estados finais, filtros, ficha da peça e o que o Cortex mediu. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { D, NOW, sample } = require('./drivers.comum.cjs');

const DIA = 86400000;
const item = (state, extra) => ({ id: state, name: state, state, ...extra });

test('estado final: a resposta que a pessoa procura, e não o detalhe de cada fonte', () => {
  const download = { url: 'https://exemplo.test/a.exe' };
  assert.equal(D.estadoFinal(item('update', { download })), 'update_ready');
  assert.equal(D.estadoFinal(item('update')), 'watching', 'sem de onde baixar não há botão: o Nexo acompanha');
  assert.equal(D.estadoFinal(item('missing', { download })), 'update_ready');
  assert.equal(D.estadoFinal(item('missing')), 'rescue_needed');
  assert.equal(D.estadoFinal(item('problem', { comando: 'sudo apt install x' })), 'update_ready');
  assert.deepEqual(['held', 'alerta'].map((s) => D.estadoFinal(item(s))), ['held_regression', 'held_regression']);
  assert.deepEqual(['check', 'checking', 'oem', 'generic'].map((s) => D.estadoFinal(item(s))), ['watching', 'watching', 'watching', 'watching']);
  assert.deepEqual(['ok', 'ended', 'windows'].map((s) => D.estadoFinal(item(s))), ['up_to_date', 'up_to_date', 'inbox_managed']);
  assert.equal(D.estadoFinal(item('optional')), null);
  assert.equal(D.estadoFinal(item('ok'), { reiniciar: true }), 'watching', 'instalado, mas só vale depois de reiniciar');
  assert.equal(D.estadoFinal(item('generic', { download: { primary: true } })), 'update_ready');
});

test('lista: seções na ordem dos estados, com a busca e os filtros, e as contas não mudam com a busca', () => {
  const modelo = D.build(sample(), NOW);
  const { secoes, contas } = D.lista(modelo);
  const ordem = ['update_ready', 'rescue_needed', 'held_regression', 'watching', 'up_to_date', 'inbox_managed', 'optional'];
  assert.deepEqual(secoes.map((s) => s.id), ordem.filter((id) => secoes.some((s) => s.id === id)));
  assert.ok(secoes.every((s) => s.items.length > 0), 'sem seção vazia');
  const achados = D.lista(modelo, { query: 'realtek' });
  assert.ok(achados.secoes.flatMap((s) => s.items).length >= 1);
  assert.deepEqual(achados.contas, contas);
  assert.deepEqual(D.lista(modelo, { query: 'xyzxyz' }).secoes, []);
  const soAtualizar = D.lista(modelo, { segmento: 'atualizar' });
  assert.deepEqual(soAtualizar.secoes.map((s) => s.id), ['update_ready']);
  assert.equal(soAtualizar.secoes[0].items.length, contas.atualizar);
  assert.deepEqual(D.updatePlan(modelo).filter((id) => !soAtualizar.secoes[0].items.some((i) => i.id === id)), [], '"Atualizar tudo" só leva o que está em "Para atualizar"');
  assert.deepEqual(D.lista(null).secoes, []);
});

test('ficha: a peça leva os códigos, a nota do Windows e quem respondeu por ela', () => {
  const leitura = sample();
  Object.assign(leitura.devices[0], { hwids: ['PCI\\VEN_10DE&DEV_2783'], nota: 0x00ff0000, inf: 'oem12.inf', partes: ['SWC\\VEN_10DE'] });
  const video = D.build(leitura, NOW).groups.flatMap((g) => g.items).find((i) => i.id.startsWith('video-'));
  assert.equal(video.fonte, 'NVIDIA');
  assert.deepEqual([video.pecas[0].hwids, video.pecas[0].inf, video.pecas[0].partes], [['PCI\\VEN_10DE&DEV_2783'], 'oem12.inf', ['SWC\\VEN_10DE']]);
  assert.deepEqual(D.lerNota(0x00ff0000), { hex: '0x00FF0000', confiavel: true, exato: true, posicao: 1 });
  assert.deepEqual(D.lerNota(0x80ff2003), { hex: '0x80FF2003', confiavel: false, exato: false, posicao: 4 });
  assert.equal(D.lerNota(null), null);
  assert.equal(D.lerNota(-1), null);
});

test('impacto: mesmo jogo, três sessões de cada lado, e nada além de 60 dias', () => {
  const troca = NOW - 20 * DIA;
  const historico = [{ v: '1', at: NOW - 200 * DIA }, { v: '2', at: troca }];
  const jogou = (game, dias, fpsAvg) => ({ game, at: troca + dias * DIA, fpsAvg });
  const antes = [jogou('Hades II', -9, 100), jogou('Hades II', -5, 104), jogou('Hades II', -2, 90)];
  const depois = [jogou('Hades II', 1, 120), jogou('Hades II', 3, 118), jogou('Hades II', 6, 122)];
  assert.deepEqual(D.impacto(historico, [...antes, ...depois]), { jogo: 'Hades II', antes: 100, depois: 120, sessoes: 6 });
  assert.equal(D.impacto(historico, [...antes, ...depois.slice(1)]), null, 'duas sessões de um lado é sorte');
  assert.equal(D.impacto(historico, [...antes.map((s) => ({ ...s, at: s.at - 90 * DIA })), ...depois]), null);
  assert.equal(D.impacto(historico, [...antes.map((s) => ({ ...s, game: 'Outro' })), ...depois]), null, 'jogos diferentes não se comparam');
  assert.equal(D.impacto([{ v: '1', at: troca }], [...antes, ...depois]), null, 'sem troca não há antes e depois');
  assert.equal(D.impacto(undefined, null), null);
});
