/* A tela presa em 60 Hz (0.11.21, A8): electron/heal/display-guard.cjs, a regra da sala Saúde e o cartão com os 15 segundos. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const I18n = require('../src/i18n.js');
const { lerXrandr } = require('../electron/detect/monitor-vrr.cjs');
const { createTelasLinux, createTelasWindows } = require('../electron/heal/display-guard.cjs');
const Imunidade = require('../src/cortex/imunidade.js');

const presa = (extra = {}) => ({ id: 't1', nome: 'LG', interna: false, hz: 60, hzMax: 144, ...extra });

/** O coletor de mentira: responde a troca na hora e o fim conforme o que chega na entrada. */
function coletorFalso({ mudou = true } = {}) {
  const abertos = [];
  const abrir = (args) => {
    const filho = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), args, recebido: '' });
    abertos.push(filho);
    const sair = (ficou) => { filho.stdout.end(`${JSON.stringify({ ficou })}\n`); setImmediate(() => filho.emit('close', 0)); };
    filho.sair = sair;
    filho.stdin.on('data', (texto) => { filho.recebido += texto; });
    filho.stdin.on('end', () => sair(filho.recebido === 'ficar\n'));
    filho.stdout.write(`${JSON.stringify({ mudou })}\n`);
    if (!mudou) sair(false);
    return filho;
  };
  return { abertos, telas: createTelasWindows({ coletor: async () => '{"telas":[],"servico":true}', abrir }) };
}
const respiro = () => new Promise((resolve) => { setTimeout(resolve, 10); });

test('troca da taxa no Windows: só grava com o "ficar", uma por vez', async () => {
  const { abertos, telas } = coletorFalso();
  assert.equal(await telas.responder(true), false, 'nada a responder');
  assert.equal(await telas.trocar('t1', 144), true);
  assert.deepEqual(abertos[0].args, ['--screen', 't1', '144']);
  assert.equal(await telas.trocar('t2', 144), false, 'a primeira ainda espera');
  assert.equal(await telas.responder(true), true);
  await respiro();
  assert.equal(await telas.trocar('t1', 60), true);
  assert.equal(await telas.responder(false), false);
  assert.equal(abertos[1].recebido, 'voltar\n');
  assert.deepEqual(await telas.ler(), { telas: [], servico: true, troca: true });
});

test('troca da taxa no Windows: recusada, sem resposta a tempo ou sem o coletor', async () => {
  const recusada = coletorFalso({ mudou: false });
  assert.equal(await recusada.telas.trocar('t1', 144), false);
  await respiro();
  assert.equal(await recusada.telas.trocar('t1', 120), false);
  assert.equal(recusada.abertos.length, 2, 'a recusa não trava a próxima');

  const tarde = coletorFalso();
  await tarde.telas.trocar('t1', 144);
  tarde.abertos[0].sair(false); // passaram os 15 s: o coletor voltou sozinho
  await respiro();
  assert.equal(await tarde.telas.responder(true), false);

  const semColetor = createTelasWindows({
    coletor: async () => { throw new Error('ENOENT'); },
    abrir: () => { const filho = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() }); setImmediate(() => { filho.emit('error', new Error('ENOENT')); filho.stdout.end(); filho.emit('close', -2); }); return filho; }
  });
  assert.deepEqual([await semColetor.ler(), await semColetor.trocar('t1', 144)], [null, false]);
});

const XRANDR = `Screen 0: minimum 8 x 8, current 2560 x 1440, maximum 32767 x 32767
DP-1 connected primary 2560x1440+0+0 (normal left inverted right x axis y axis) 597mm x 336mm
   2560x1440     59.95*+ 143.97   120.00
   1920x1080    239.76   60.00
eDP-1 connected 1920x1080+2560+0 (normal left inverted right x axis y axis) 344mm x 194mm
   1920x1080     60.01*+  40.00
HDMI-1 disconnected (normal left inverted right x axis y axis)
`;

test('telas no Linux: só leitura, só no X11, e a maior taxa é a da resolução em uso', async () => {
  assert.equal(lerXrandr(XRANDR)[0].hzMax, 143.97, '239 Hz é de outra resolução');
  const no = (sessao, code = 0) => createTelasLinux({ sessao, ferramenta: (nome) => nome, run: async () => ({ code, stdout: XRANDR }) });
  const lido = await no('x11').ler();
  assert.deepEqual(lido.telas.map(({ nome, interna, hz, hzMax }) => [nome, interna, hz, hzMax]), [['DP-1', false, 60, 144], ['eDP-1', true, 60, 60]]);
  assert.equal(Imunidade.tela(lido).troca, false);
  assert.match(Imunidade.tela(lido).itens[1].texto, /Ajustes do sistema/);
  assert.deepEqual([await no('wayland').ler(), await no('x11', 1).ler(), await no('x11').trocar('DP-1', 144)], [null, null, false]);
});

test('sala Saúde: fala da tela em 60 Hz que aceita mais, e respeita quem escolheu', () => {
  const regra = (tela, extra) => Imunidade.tela({ telas: [tela], servico: true, troca: true, ...extra });
  const r = regra(presa());
  assert.deepEqual([r.estado, r.troca, r.presas], ['info', true, [{ id: 't1', nome: 'LG', hz: 60, hzMax: 144 }]]);
  assert.match(r.itens[0].texto, /^LG está em 60 Hz e aceita 144 Hz/);
  assert.equal(regra(presa({ hz: 120 })), null, '120 numa tela de 144 costuma ser escolha');
  assert.equal(regra(presa({ hzMax: 72 })), null);
  assert.equal(regra(presa({ interna: true }), { naBateria: true }), null, 'notebook na bateria');
  assert.equal(regra(presa({ interna: true, nome: null })).presas[0].nome, I18n.t('imunidade.telas.doNotebook'));
  assert.equal(regra(presa(), { servico: false }).troca, false);
  assert.equal(Imunidade.tela(null), null);
  assert.deepEqual(Imunidade.avisos({ tela: r }), [], 'nunca vira aviso do Cortex');
});

test('cartão: só fica com o "Manter"; sem resposta, com Voltar ou com a tela recusando, nada vai para o Diário', async (contexto) => {
  contexto.mock.timers.enable({ apis: ['setInterval'] });
  const registros = []; const falas = []; const pedidos = []; let janela; let aceita = true;
  const antes = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, {
    window: globalThis, NexoI18n: I18n, escapeHtml: (v) => String(v), showToast: (texto) => falas.push(texto),
    plural: (chave, n, vars) => I18n.tp(chave, n, vars),
    desktopBridge: { telaVer: async () => null, telaTrocar: async (...args) => { pedidos.push(args); return aceita; }, telaResponder: async (ficar) => { pedidos.push(ficar); return ficar; } },
    Nexo: { journal: { record: (r) => registros.push(r) }, emit() {}, dialog: ({ actions, html }) => { let close; const done = new Promise((resolve) => { close = resolve; }); janela = { actions, html, done, close, setBody(texto) { janela.html = texto; } }; return janela; } }
  });
  contexto.after(() => { for (const nome of ['window', 'NexoI18n', 'escapeHtml', 'showToast', 'plural', 'desktopBridge', 'Nexo', 'NexoTelaDoPc']) if (antes[nome]) Object.defineProperty(globalThis, nome, antes[nome]); else delete globalThis[nome]; });
  delete require.cache[require.resolve('../src/imunidade-tela.js')];
  require('../src/imunidade-tela.js');
  const { botoes, clicou } = globalThis.NexoTelaDoPc;
  const tela = Imunidade.tela({ telas: [presa()], servico: true, troca: true });
  assert.match(botoes(tela), /data-tela="t1">Usar 144 Hz</);
  assert.equal(botoes({ ...tela, troca: false }), '');
  const clicar = async (agir) => { const fim = clicou('t1', tela, async () => {}); await new Promise(setImmediate); await agir?.(); await fim; };

  await clicar(() => contexto.mock.timers.tick(15000));
  assert.deepEqual([pedidos.splice(0), registros.length, falas.pop()], [[['t1', 144], false], 0, 'A tela voltou para 60 Hz.']);
  await clicar(() => { contexto.mock.timers.tick(5000); assert.match(janela.html, /em 10 segundos/); assert.equal(janela.actions.at(-1).id, 'voltar'); janela.close('dismiss'); });
  assert.equal(registros.length, 0);
  aceita = false; await clicar(); aceita = true;
  assert.match(falas.pop(), /não aceitou 144 Hz/);
  await clicar(() => janela.close('manter'));
  assert.deepEqual([registros[0].actionId, registros[0].before, registros[0].after], ['tela-hz', { id: 't1', hz: 60 }, { id: 't1', hz: 144 }]);
  pedidos.length = 0;
  assert.equal(await globalThis.Nexo.telaDoPc.desfazer(registros[0]), true);
  assert.deepEqual(pedidos, [['t1', 60], true]);
});
