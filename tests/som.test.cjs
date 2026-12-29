/* O som que parou e o microfone do fone Bluetooth (0.11.21, A8): electron/heal/, a regra da sala Saúde e o cartão. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('../src/i18n.js');
const Imunidade = require('../src/cortex/imunidade.js');
const { comBroker } = require('../electron/broker/broker-client.cjs');
const { createSomLinux, createSomWindows, lerEstadoDoWireplumber, reiniciarSomBody } = require('../electron/heal/audio-heal.cjs');
const Fone = require('../electron/heal/bt-stereo-guard.cjs');

const FONE = { id: 'm-fone', nome: 'Headset (WH-1000XM5)', barramento: 'BTHHFENUM', aparelho: 'c1', forma: 5 };
const USB = { id: 'm-usb', nome: 'Microfone (HyperX)', barramento: 'USB', aparelho: 'c2', forma: 4 };
const VIRTUAL = { id: 'm-cabo', nome: 'CABLE Output', barramento: 'ROOT', aparelho: 'c3', forma: 4 };
const MIXAGEM = { id: 'm-mix', nome: 'Mixagem estéreo', barramento: 'HDAUDIO', aparelho: 'c4', forma: 3 };
const windows = (microfones, padrao, som) => Fone.avaliar(Fone.doWindows({ microfones, padrao, som }));

test('fone Bluetooth no Windows: só é problema com o microfone e o som no mesmo fone', () => {
  const noFone = { id: 's', barramento: 'BTHENUM', aparelho: 'c1' };
  const preso = windows([FONE, VIRTUAL, MIXAGEM, USB], ['m-fone', 'm-fone', 'm-fone'], noFone);
  assert.deepEqual([preso.preso, preso.atual.id, preso.para.id], [true, 'm-fone', 'm-usb'], 'cabo virtual e mixagem não servem de microfone');
  assert.equal(windows([USB, FONE], ['m-usb', 'm-usb', 'm-fone'], noFone).preso, true, 'basta o papel de chamadas');
  assert.equal(windows([FONE, USB], ['m-usb'], noFone).preso, false);
  assert.equal(windows([FONE, USB], ['m-fone'], { id: 's', barramento: 'USB', aparelho: 'c9' }).preso, false, 'o som sai em outro lugar');
  assert.equal(windows([{ ...FONE, barramento: 'BTHLEENUM' }, USB], ['m-fone'], { ...noFone, barramento: 'BTHLEENUM' }).preso, false, 'LE Audio mantém o estéreo');
  assert.equal(windows([FONE], ['m-fone'], noFone).para, null);
  assert.deepEqual(windows([], [null], null), { atual: null, preso: false, para: null });
  assert.deepEqual(Fone.avaliar(Fone.doWindows(null)), { atual: null, preso: false, para: null });
});

const no = (name, classe, extra = {}) => ({ type: 'PipeWire:Interface:Node', info: { props: { 'node.name': name, 'node.description': `Aparelho ${name}`, 'media.class': classe, ...extra } } });
const padroes = (valores) => ({ type: 'PipeWire:Interface:Metadata', props: { 'metadata.name': 'default' }, metadata: Object.entries(valores).map(([key, name]) => ({ subject: 0, key, type: 'Spa:String:JSON', value: { name } })) });
const NOS = [
  no('bluez_output.AA', 'Audio/Sink', { 'device.api': 'bluez5', 'api.bluez5.address': 'AA' }), no('alsa_output.pci', 'Audio/Sink', { 'device.api': 'alsa' }),
  no('bluez_input.AA', 'Audio/Source', { 'device.api': 'bluez5', 'api.bluez5.address': 'AA' }), no('alsa_input.usb', 'Audio/Source', { 'device.api': 'alsa' })
];

test('fone Bluetooth no Linux: lê o padrão pelo nome do nó', () => {
  const lido = Fone.avaliar(Fone.doLinux([...NOS, padroes({ 'default.audio.sink': 'bluez_output.AA', 'default.audio.source': 'bluez_input.AA' })]));
  assert.deepEqual([lido.preso, lido.atual.id, lido.para.id], [true, 'bluez_input.AA', 'alsa_input.usb']);
  assert.equal(Fone.avaliar(Fone.doLinux([...NOS, padroes({ 'default.audio.sink': 'bluez_output.AA', 'default.audio.source': 'alsa_input.usb' })])).preso, false);
  assert.equal(Fone.avaliar(Fone.doLinux(null)).atual, null);
});

/** Um PipeWire de mentira: `depois` são as respostas do pw-dump na ordem, e a última se repete. */
function pipewire({ dumps, restart = 0, estados = { pipewire: 'active', wireplumber: 'active' } }) {
  const pedidos = [];
  const run = async (file, args) => {
    if (file === 'pw-dump') { const dump = dumps.length > 1 ? dumps.shift() : dumps[0]; return { code: dump ? 0 : 1, stdout: dump ? JSON.stringify(dump) : 'connection refused' }; }
    if (args[1] === 'is-active') return { code: 0, stdout: `${estados[args[2]]}\n` };
    pedidos.push([file, ...args]);
    return { code: args[1] === 'restart' ? restart : 0, stdout: '' };
  };
  return { pedidos, som: (extra) => createSomLinux({ run, ferramenta: (nome) => nome, esperar: async () => {}, ...extra }) };
}
const comPadrao = (sink, source, nos = NOS) => [...nos, padroes({ 'default.configured.audio.sink': sink, 'default.configured.audio.source': source })];

test('som no Linux: reinicia sem senha e devolve pelo nome só o que mudou', async () => {
  const p = pipewire({ dumps: [comPadrao('alsa_output.pci', 'alsa_input.usb'), null, comPadrao('bluez_output.AA', 'alsa_input.usb')] });
  assert.deepEqual(await p.som().reiniciar(), { ok: true });
  assert.deepEqual(p.pedidos, [
    ['systemctl', '--user', 'reset-failed', 'wireplumber', 'pipewire', 'pipewire-pulse'], ['systemctl', '--user', 'restart', 'wireplumber', 'pipewire', 'pipewire-pulse'],
    ['pw-metadata', '0', 'default.configured.audio.sink', '{"name":"alsa_output.pci"}', 'Spa:String:JSON']
  ]);
});

test('som no Linux: caído, usa o que o WirePlumber guardou; aparelho sumido e PipeWire morto são ditos', async () => {
  const guardado = lerEstadoDoWireplumber('[default-nodes]\ndefault.configured.audio.sink=alsa_output.pci\ndefault.configured.audio.sink.0=outra\n');
  assert.deepEqual(guardado, { sink: 'alsa_output.pci', source: null });
  const caido = pipewire({ dumps: [null, comPadrao(null, null)] });
  assert.deepEqual(await caido.som({ estadoDoWireplumber: async () => guardado }).reiniciar(), { ok: true });
  assert.equal(caido.pedidos.at(-1)[3], '{"name":"alsa_output.pci"}');
  const sumiu = pipewire({ dumps: [comPadrao('fone-desligado', 'alsa_input.usb')] });
  assert.deepEqual(await sumiu.som().reiniciar(), { ok: false, motivo: 'sem-aparelho' });
  assert.equal(sumiu.pedidos.some(([file]) => file === 'pw-metadata'), false);
  assert.deepEqual(await pipewire({ dumps: [null] }).som().reiniciar(), { ok: false, motivo: 'falhou' });
  assert.deepEqual(await pipewire({ dumps: [null], restart: 1 }).som().reiniciar(), { ok: false, motivo: 'falhou' });
});

test('som no Linux: o estado, sem opinar sobre quem não usa o PipeWire, e nome estranho não vira comando', async () => {
  const servico = async (estados) => (await pipewire({ dumps: [NOS], estados }).som().ler()).servico;
  assert.equal(await servico({ pipewire: 'active', wireplumber: 'active' }), 'ok');
  assert.equal(await servico({ pipewire: 'failed', wireplumber: 'active' }), 'parado');
  assert.equal(await servico({ pipewire: 'active', wireplumber: 'failed' }), 'parado');
  assert.equal(await servico({ pipewire: 'inactive', wireplumber: 'inactive' }), null);
  assert.equal((await createSomLinux({ run: null, ferramenta: () => null }).ler()).servico, null);
  const p = pipewire({ dumps: [NOS] });
  assert.equal(await p.som().usarMicrofone('alsa_input.usb'), true);
  assert.equal(await p.som().usarMicrofone('a" }; x'), false);
  assert.equal(p.pedidos.length, 1);
});

test('som no Windows: lê os serviços pelo coletor e reinicia pelo serviço do Nexo, com a permissão como reserva', async () => {
  const servicos = (rodando, desativado = false) => [{ nome: 'AudioEndpointBuilder', rodando: true, desativado: false }, { nome: 'Audiosrv', rodando, desativado }];
  const ler = async (resposta) => (await createSomWindows({ coletor: async () => JSON.stringify(resposta) }).ler()).servico;
  assert.equal(await ler({ servicos: servicos(true), agora: null }), 'ok');
  assert.equal(await ler({ servicos: servicos(false), agora: null }), 'parado');
  assert.equal(await ler({ servicos: servicos(false, true), agora: null }), 'desativado');
  assert.equal((await createSomWindows({ coletor: async () => '' }).ler()).servico, null);
  const pedidos = [];
  const coletor = async (args) => { pedidos.push(args); return JSON.stringify({ trocou: args[1] === 'm-usb' }); };
  assert.deepEqual([await createSomWindows({ coletor }).usarMicrofone('m-usb'), await createSomWindows({ coletor }).usarMicrofone('outro')], [true, false]);
  assert.deepEqual(pedidos, [['--mics', 'm-usb'], ['--mics', 'outro']]);

  const reiniciar = async (broker, uac = null) => createSomWindows({ elevate: comBroker({ broker: { pedir: broker }, elevate: uac }) }).reiniciar();
  assert.deepEqual(await reiniciar(async (verb, args) => { assert.deepEqual([verb, args], ['audio-restart', {}]); return { ok: true, desativados: [] }; }), { ok: true });
  assert.deepEqual(await reiniciar(async () => ({ ok: false, desativados: ['Audiosrv'] })), { ok: false, motivo: 'desativado' });
  const ausente = async () => { throw Object.assign(new Error('sem serviço'), { ausente: true }); };
  assert.deepEqual(await reiniciar(ausente, async () => ({ declined: true, code: 1223, result: null })), { ok: false, motivo: 'recusou' });
  assert.deepEqual(await reiniciar(ausente, async () => ({ declined: false, code: 1, result: null })), { ok: false, motivo: 'falhou' });
  assert.doesNotMatch(reiniciarSomBody(), /Set-Service|StartupType/, 'nunca religa o que foi desativado');
});

test('sala Saúde: som parado avisa, o microfone do fone só informa', () => {
  const fone = { atual: { id: 'a', nome: 'Fone' }, preso: true, para: { id: 'b', nome: 'HyperX' } };
  const parado = Imunidade.som({ servico: 'parado', microfone: fone });
  assert.equal(parado.estado, 'atencao');
  assert.match(parado.itens[1].texto, /é Fone, do fone.*Trocar para HyperX/);
  assert.deepEqual(Imunidade.niveis(Imunidade.avisos({ som: parado })), { som: 1 });
  assert.equal(Imunidade.som({ servico: 'ok', microfone: fone }).estado, 'info');
  assert.deepEqual(Imunidade.avisos({ som: Imunidade.som({ servico: 'ok', microfone: { ...fone, para: null } }) }), []);
  assert.equal(Imunidade.som({ servico: null, microfone: { atual: null } }), null);
  assert.equal(Imunidade.som(null), null);
});

test('cartão: troca o microfone com volta no Diário e reinicia o som', async () => {
  const toasts = []; const usados = []; const diario = []; const revertidos = []; let motivo = null;
  Object.assign(globalThis, {
    window: { NexoI18n: I18n, nexoDesktop: { somVer: async () => ({ servico: 'ok' }), somReiniciar: async () => (motivo ? { ok: false, motivo } : { ok: true }), somMicrofone: async (id) => { usados.push(id); return id !== 'ruim'; } } },
    Nexo: { emit() {}, revertJournal: async (id) => { revertidos.push(id); }, journal: { list: () => diario, record: (e) => diario.push({ id: 'd1', status: 'applied', ...e }) } },
    showToast: (m) => toasts.push(m), recordActivity: () => {}, escapeHtml: (s) => String(s).replaceAll('<', '&lt;')
  });
  require('../src/imunidade-som.js');
  const Som = globalThis.window.NexoSomDoPc;
  const antes = { servico: 'ok', microfone: { atual: { id: 'fone', nome: 'Fone' }, preso: true, para: { id: 'usb', nome: '<USB>' } } };
  assert.match(Som.botoes(antes), /data-som="microfone">Usar &lt;USB></);
  assert.doesNotMatch(Som.botoes({ servico: 'desativado' }), /reiniciar/);
  let mudou = 0;
  await Som.clicou('microfone', antes, () => { mudou += 1; });
  assert.deepEqual([usados, mudou, diario[0].before.id, diario[0].after.id, diario[0].reversible], [['usb'], 1, 'fone', 'usb', true]);
  const depois = { servico: 'ok', microfone: { atual: { id: 'usb', nome: 'USB' }, preso: false, para: null } };
  assert.match(Som.botoes(depois), /data-som="voltar">Voltar para Fone</);
  await Som.clicou('voltar', depois, () => {});
  assert.deepEqual(revertidos, ['d1']);
  await globalThis.Nexo.somDoPc.desfazer(diario[0]);
  assert.equal(usados.at(-1), 'fone');
  await Som.clicou('microfone', { microfone: { atual: antes.microfone.atual, para: { id: 'ruim', nome: 'x' } } }, () => {});
  assert.equal(diario.length, 1, 'troca recusada não entra no Diário');
  motivo = 'desativado';
  await Som.clicou('reiniciar', depois, () => {});
  assert.match(toasts.at(-1), /está desativado/);
  for (const nome of ['window', 'Nexo', 'showToast', 'recordActivity', 'escapeHtml']) delete globalThis[nome];
});
