/*
 * Itens 73 e 74 da 0.11.21: toda peça termina num dos seis estados, e nenhum deles manda a pessoa procurar driver num site.
 * Cinco PCs × dez respostas das fontes = 50 cenários.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { D, NOW, sample, oemData, amdData } = require('./drivers.comum.cjs');

const FINAIS = ['update_ready', 'rescue_needed', 'held_regression', 'watching', 'up_to_date', 'inbox_managed'];
const peca = (name, cls, provider, hwid, ids, extra) => ({ name, cls, provider, maker: provider, version: '10.50.511.2021', date: '2021-05-11', ids, signed: true, hwids: [hwid], ...extra });
const REDE = 'PCI\\VEN_10EC&DEV_8125&SUBSYS_87D71043&REV_05';
const RUNTIMES = { os: { build: 26100 }, board: {}, vc: {}, uninstall: [], desktop: [], missing: [{ name: 'Dispositivo PCI', code: 28, cls: '', ids: '8086:7AE8', hwids: ['PCI\\VEN_8086&DEV_7AE8&REV_11'] }] };
const simples = (...devices) => ({ devices, runtimes: structuredClone(RUNTIMES), latest: {} });
const PCS = {
  'desktop com NVIDIA': sample,
  'desktop com AMD': amdData,
  'notebook Dell': () => oemData(),
  'Wi-Fi com driver do Windows': () => simples(peca('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', 'PCI\\VEN_8086&DEV_51F1&REV_01', '8086:51F1')),
  'rede e som Realtek, uma peça sem driver': () => simples(peca('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', REDE, '10EC:8125'), peca('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897', ''))
};
const wu = (extra) => ({ pending: false, at: NOW, erro: null, drivers: [], ...extra });
const oferta = (extra) => ({ id: '11111111-1111-2222-3333-444444444444', hwid: 'PCI\\VEN_10EC&DEV_8125&REV_05', title: 'Realtek - Net - 1125.21.903.2024', model: 'Realtek 2.5GbE', version: '1125.21.903.2024', date: '2026-09-03', cls: 'NET', provider: 'Realtek', url: 'https://catalog.s.download.windowsupdate.com/d/a.cab', falhas: [], ...extra });
const FONTES = {
  'sem internet': (r) => { r.latest = {}; },
  'Windows Update perguntando': (r) => { r.latest.windowsUpdate = wu({ pending: true, at: null }); },
  'Windows Update sem nada': (r) => { r.latest.windowsUpdate = wu(); },
  'Windows Update com driver': (r) => { r.latest.windowsUpdate = wu({ drivers: [oferta()] }); },
  'Windows Update sem arquivo no Catálogo': (r) => { r.latest.windowsUpdate = wu({ drivers: [oferta({ url: null })] }); },
  'driver para a peça sem driver': (r) => { r.latest.windowsUpdate = wu({ drivers: [oferta({ hwid: 'PCI\\VEN_8086&DEV_7AE8&REV_11', cls: 'SYSTEM' })] }); },
  'Windows Update desligado': (r) => { r.latest.windowsUpdate = wu({ erro: 'desligado' }); },
  'Windows Update falhou': (r) => { r.latest.windowsUpdate = wu({ erro: 'falhou' }); },
  'versão nova com problema em outros PCs': (r) => { r.latest.windowsUpdate = wu({ drivers: [oferta()] }); r.problemas = { 'Realtek Gaming 2.5GbE Family Controller': [{ versao: '1125.21.903.2024', pcs: 12, ruins: 5 }] }; },
  'fonte do fabricante fora do ar': (r) => { r.latest.oem = { oem: 'dell', packages: [], error: 'rede', pending: false }; r.latest.windowsUpdate = wu(); }
};
/** "Site da NVIDIA" no nome de um botão é um lugar; o que não pode é a frase que manda a pessoa ir procurar lá. */
const MANDA_AO_SITE = /\b(confira|procure|busque|baixe|veja|visite|acesse|entre|pegue)\b[^.]*\bsites?\b/i;

let cenarios = 0;
for (const [pc, montar] of Object.entries(PCS)) {
  for (const [fonte, aplicar] of Object.entries(FONTES)) {
    cenarios += 1;
    test(`${pc} · ${fonte}`, () => {
      const leitura = structuredClone(montar());
      leitura.latest ||= {};
      aplicar(leitura);
      const modelo = D.build(leitura, NOW);
      const { secoes, contas } = D.lista(modelo);
      const linhas = secoes.flatMap((s) => s.items);
      assert.ok(linhas.length > 0);
      for (const item of linhas) {
        if (item.state === 'optional') { assert.equal(item.final, null); continue; }
        assert.ok(FINAIS.includes(item.final), `${item.id}: ${item.state} ficou sem resposta`);
        if (item.final === 'update_ready') assert.ok(item.download || item.comando, `${item.id}: diz que dá para atualizar e não tem botão`);
        if (item.final === 'rescue_needed') assert.ok(!item.download, `${item.id}: tem de onde baixar e pede ajuda`);
        for (const texto of [item.note, item.purpose, D.STATES[item.state]]) assert.doesNotMatch(String(texto || ''), MANDA_AO_SITE, item.id);
      }
      const soma = Object.entries(contas).filter(([id]) => id !== 'tudo').reduce((total, [, n]) => total + n, 0);
      assert.equal(contas.tudo, soma, 'cada peça conta uma vez só');
      const prontos = new Set(linhas.filter((i) => i.final === 'update_ready').map((i) => i.id));
      assert.deepEqual(D.updatePlan(modelo).filter((id) => !prontos.has(id)), [], '"Atualizar tudo" só leva o que está em "Para atualizar"');
      // Nenhuma peça some: ou tem linha, ou está dentro do pacote que cuida dela.
      const naTela = new Set(linhas.map((i) => i.id));
      for (const item of modelo.groups.flatMap((g) => g.items)) assert.ok(naTela.has(item.id) || naTela.has(item.coveredBy), `${item.id} sumiu`);
    });
  }
}
test('são 50 cenários', () => assert.equal(cenarios, 50));
