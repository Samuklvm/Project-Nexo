/* v0.11.19, itens 58, 59 e 65: reiniciar o PC sem perder nada (electron/system/, electron/linux/, electron/ipc/reinicio-seguro.cjs). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createPendingReboot, interpretar, trocasDeVerdade } = require('../electron/system/pending-reboot.cjs');
const { OCIOSO_S, avaliar, lerColetor } = require('../electron/system/safe-reboot-guard.cjs');
const { createReiniciar } = require('../electron/system/reiniciar.cjs');
const Inhibit = require('../electron/linux/inhibit.cjs');
const { interpretarSom } = require('../electron/linux/som.cjs');
const { createLeituras } = require('../electron/broker/leituras.cjs');
const Deep = require('../src/deep-analysis.js');

/* ---------- reinício pendente ---------- */
const LIMPO = { cbs: false, update: false, nome: ['PC', 'PC'], dominio: false, msi: false, volatil: 0, trocas: [] };

test('pendente: cada marcador tem o seu nome, e um PC em dia não tem nenhum', () => {
  assert.deepEqual(interpretar(LIMPO), { lido: true, pendente: false, motivos: [], pacotes: [] });
  const motivos = (extra) => interpretar({ ...LIMPO, ...extra }).motivos;
  assert.deepEqual(motivos({ cbs: true }), ['componentes']);
  assert.deepEqual(motivos({ update: true }), ['atualizacao']);
  assert.deepEqual(motivos({ nome: ['PC', 'SALA'] }), ['nome']);
  assert.deepEqual(motivos({ nome: ['pc', 'PC'] }), [], 'só maiúsculas não é outro nome');
  assert.deepEqual(motivos({ dominio: true }), ['nome']);
  assert.deepEqual(motivos({ msi: true }), ['instalador']);
  assert.deepEqual(motivos({ volatil: 3 }), ['instalador']);
  assert.deepEqual(motivos({ trocas: ['\\??\\C:\\Windows\\a.dll', '!\\??\\C:\\Windows\\b.dll'] }), ['arquivos']);
});

test('pendente: o log do Edge e a limpeza de pasta temporária não pedem reinício', () => {
  const edge = ['\\??\\C:\\ProgramData\\Microsoft\\EdgeUpdate\\Log\\MicrosoftEdgeUpdate.log', ''];
  const temporario = ['\\??\\C:\\Users\\x\\AppData\\Local\\Temp\\is-1.tmp\\a.dll', ''];
  assert.equal(trocasDeVerdade([...edge, ...temporario]), 0);
  assert.equal(trocasDeVerdade([...edge, '\\??\\C:\\Program Files\\App\\velho.dll', '']), 1);
  assert.equal(trocasDeVerdade(['\\??\\C:\\Windows\\Temp\\novo.sys', '!\\??\\C:\\Windows\\System32\\drivers\\x.sys']), 1, 'trocar um arquivo do sistema conta, venha de onde vier');
  assert.equal(trocasDeVerdade(null), 0);
});

test('pendente: leitura que falhou não vira "está em dia"', async () => {
  const ler = (runPowerShell) => createPendingReboot({ platform: 'win32', runPowerShell }).ler();
  assert.equal((await ler(async () => ({ stdout: 'x' }))).lido, false);
  assert.equal((await ler(async () => { throw new Error('tempo'); })).lido, false);
  assert.equal((await ler(async () => ({ stdout: JSON.stringify(LIMPO) }))).lido, true);
});

test('pendente, no Linux: o pedido do Ubuntu e o núcleo trocado com o PC ligado', async () => {
  const pc = (arquivos, nucleos, release = '6.12.1') => createPendingReboot({
    platform: 'linux', release: () => release,
    fs: {
      stat: async (f) => { if (!(f in arquivos)) throw new Error('ENOENT'); }, readdir: async () => nucleos,
      readFile: async (f) => { if (!(f in arquivos)) throw new Error('ENOENT'); return arquivos[f]; }
    }
  }).ler();
  assert.deepEqual((await pc({}, ['6.12.1'])).motivos, []);
  assert.deepEqual((await pc({}, ['6.12.2'])).motivos, ['nucleo']);
  assert.deepEqual((await pc({}, [])).motivos, [], 'sem a pasta de módulos (contêiner) não dá para dizer');
  const ubuntu = await pc({ '/var/run/reboot-required': '', '/var/run/reboot-required.pkgs': 'linux-base\nlinux-base\nlibc6\n; rm\n' }, ['6.12.1']);
  assert.deepEqual(ubuntu, { lido: true, pendente: true, motivos: ['atualizacao'], pacotes: ['linux-base', 'libc6'] });
});

/* ---------- os portões ---------- */
const programa = (nome, extra = {}) => ({ pid: 10, nome, marca: false, protegida: false, volta: false, ...extra });
const CALMO = { ociosoS: OCIOSO_S, estado: 0, pedidos: [], som: [], microfone: [], janelas: [programa('explorer')], testes: [] };
const portao = (r, id) => r.portoes.find((p) => p.id === id);

test('portões: sozinho, só reinicia com o PC parado e tudo conferido', () => {
  assert.equal(avaliar(CALMO).livre, true);
  const barra = (extra, id, estado) => {
    const r = avaliar({ ...CALMO, ...extra });
    assert.equal(r.livre, false, id);
    assert.equal(portao(r, id).estado, estado, id);
  };
  barra({ ociosoS: OCIOSO_S - 1 }, 'parado', 'bloqueado');
  barra({ ociosoS: undefined }, 'parado', 'bloqueado');
  barra({ microfone: [programa('Discord')] }, 'audio', 'bloqueado');
  barra({ janelas: [programa('Notepad', { marca: true })] }, 'arquivos', 'bloqueado');
  barra({ testes: ['lab:run'] }, 'testes', 'bloqueado');
  barra({ som: [programa('Spotify')] }, 'audio', 'aviso');
  barra({ pedidos: ['steam'] }, 'energia', 'aviso');
  barra({ janelas: [programa('app', { protegida: true })] }, 'arquivos', 'aviso');
  barra({ microfone: null }, 'audio', 'desconhecido');
  barra({ janelas: null }, 'arquivos', 'desconhecido');
  barra({ pedidos: null, estado: null }, 'energia', 'desconhecido');
});

test('portões: com o clique, só o que faria perder coisa segura; o resto avisa', () => {
  const clique = (extra) => avaliar({ ...CALMO, ociosoS: 0, ...extra }, { clique: true });
  assert.equal(clique({}).livre, true);
  assert.equal(clique({ som: [programa('Spotify')], pedidos: ['steam'], janelas: null }).livre, true);
  assert.equal(clique({ microfone: [programa('Discord')] }).livre, false);
  assert.equal(clique({ janelas: [programa('Notepad', { marca: true })] }).livre, false);
  assert.equal(clique({ testes: ['opt:run'] }).livre, false);
});

test('portões: o próprio Nexo não conta, e os nomes saem limpos e sem repetir', () => {
  const r = avaliar({ ...CALMO, microfone: [programa('Nexo Device Care'), programa('outro', { pid: 77 })], ignorar: [77], pedidos: ['Nexo Device Care'] });
  assert.equal(r.livre, true);
  const nomes = portao(avaliar({ ...CALMO, janelas: [programa('Bloco', { marca: true }), programa('Bloco', { pid: 11, marca: true })] }), 'arquivos').nomes;
  assert.deepEqual(nomes, ['Bloco']);
  assert.deepEqual(avaliar({ ...CALMO, janelas: [programa('Edge', { volta: true })] }).voltam, ['Edge']);
});

test('portões: sem o serviço, o Windows ainda diz se alguém pediu para não dormir', () => {
  assert.equal(portao(avaliar({ ...CALMO, pedidos: null, estado: 1 }), 'energia').estado, 'aviso');
  assert.equal(portao(avaliar({ ...CALMO, pedidos: null, estado: 2 }), 'energia').estado, 'aviso');
  assert.equal(portao(avaliar({ ...CALMO, pedidos: null, estado: 4 }), 'energia').estado, 'livre', 'só "há alguém no PC"');
});

test('coletor: linha estranha vira "não li", nunca "está tudo livre"', () => {
  assert.deepEqual(lerColetor('lixo'), { estado: null, som: null, microfone: null, janelas: null });
  const lido = lerColetor(JSON.stringify({ estado: 0, som: [], microfone: null, janelas: [{ pid: 5, nome: 'a<b>c', marca: 'sim' }, null] }));
  assert.equal(lido.microfone, null);
  assert.deepEqual(lido.janelas, [{ pid: 5, nome: 'abc', marca: false, protegida: false, volta: false }]);
});

/* ---------- a contagem ---------- */
function relogio({ codigo = 0 } = {}) {
  const r = { chamadas: [], agendados: [] };
  r.contagem = createReiniciar({
    now: () => 1000, agendar: (f, ms) => { r.agendados.push({ f, ms }); return r.agendados.length; }, cancelar: (id) => { r.agendados[id - 1].f = null; },
    run: async (...args) => { r.chamadas.push(args); return { code: codigo }; }
  });
  return r;
}

test('reiniciar: a contagem é do Nexo e o pedido sai sem prazo e sem forçar', async () => {
  const r = relogio();
  const ordem = [];
  assert.deepEqual(r.contagem.pedir({ antes: () => ordem.push(r.chamadas.length) }), { ok: true, at: 16000 });
  assert.equal(r.contagem.pedir({ segundos: 60 }).at, 16000, 'dois cliques valem um');
  assert.equal(r.agendados.length, 1);
  await r.agendados[0].f();
  assert.deepEqual(r.chamadas, [['shutdown', ['/g', '/t', '0']]]);
  assert.deepEqual(ordem, [0], 'os modos são guardados antes');
  assert.equal(r.contagem.quando(), null);
});

test('reiniciar: cancelar para tudo; recusado, conta o motivo', async () => {
  const r = relogio();
  r.contagem.pedir({ segundos: 60 });
  assert.equal(r.contagem.cancelarPedido(), true);
  assert.equal(r.agendados[0].f, null);
  assert.equal(r.contagem.cancelarPedido(), false);
  for (const [codigo, motivo] of [[1191, 'outra-conta'], [5, 'recusado']]) {
    const recusa = relogio({ codigo });
    const ditos = [];
    recusa.contagem.pedir({ falhou: (m) => ditos.push(m) });
    await recusa.agendados[0].f(); // eslint-disable-line no-await-in-loop
    assert.deepEqual(ditos, [motivo]);
  }
});

test('nenhum reinício do app usa prazo ou /f, que fecham os programas à força', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const raiz = path.join(__dirname, '..');
  const andar = (dir) => fs.readdirSync(path.join(raiz, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? andar(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const arquivo of andar('electron').filter((f) => f.endsWith('.cjs'))) {
    const texto = fs.readFileSync(path.join(raiz, arquivo), 'utf8');
    assert.doesNotMatch(texto, /'\/[rg]',(?: '\/fw',)? '\/(?:f'|t', (?!'0'))/, arquivo);
  }
});

/* ---------- Linux ---------- */
test('Linux: só quem barra de verdade entra na lista de quem segura', () => {
  const resposta = JSON.stringify({ type: 'a(ssssuu)', data: [[
    ['sleep', 'NetworkManager', 'x', 'delay', 0, 1], ['shutdown:sleep', 'PackageKit', 'x', 'block', 0, 2],
    ['sleep', 'Transmission', 'x', 'block', 0, 3], ['handle-lid-switch', 'gnome', 'x', 'block', 0, 4]
  ]] });
  assert.deepEqual(Inhibit.interpretar(resposta), [{ quem: 'PackageKit', segura: 'desligar' }, { quem: 'Transmission', segura: 'dormir' }]);
  assert.equal(Inhibit.interpretar('x'), null);
});

function linux({ instalados, codigo = 0, area = 'ubuntu:GNOME' }) {
  const abertos = [];
  const spawnFn = (arquivo, args) => {
    const filho = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { end() { this.fechou = true; } }), unref() {} });
    abertos.push({ arquivo, args, filho });
    if (codigo !== null) queueMicrotask(() => filho.emit('exit', codigo));
    return filho;
  };
  return { abertos, inhibit: Inhibit.createInhibit({ spawnFn, env: { XDG_CURRENT_DESKTOP: area }, achar: (p) => (instalados.includes(p) ? `/usr/bin/${p}` : null) }) };
}

test('Linux: segurar abre o systemd-inhibit e soltar fecha a ponta, uma vez só', () => {
  const pc = linux({ instalados: ['systemd-inhibit', 'cat'], codigo: null });
  const soltar = pc.inhibit.segurar('limpando');
  const [{ arquivo, args, filho }] = pc.abertos;
  assert.equal(arquivo, '/usr/bin/systemd-inhibit');
  assert.deepEqual([args[0], args.at(-1)], ['--what=shutdown:sleep', '/usr/bin/cat']);
  assert.doesNotThrow(() => filho.emit('error', new Error('sem permissão')));
  soltar();
  soltar();
  assert.equal(filho.stdin.fechou, true);
  assert.equal(linux({ instalados: [] }).inhibit.segurar('x'), null, 'sem systemd, o trabalho segue');
});

test('Linux: quem reinicia é a pergunta da área de trabalho; sem ela, o app diz para usar o menu', async () => {
  const gnome = linux({ instalados: ['gnome-session-quit'] });
  assert.equal(await gnome.inhibit.reiniciar(), true);
  assert.deepEqual(gnome.abertos.map((a) => [a.arquivo, a.args]), [['/usr/bin/gnome-session-quit', ['--reboot']]]);
  assert.equal(await linux({ instalados: ['gnome-session-quit'], codigo: 1 }).inhibit.reiniciar(), false);
  assert.equal(await linux({ instalados: ['gnome-session-quit'], area: 'Hyprland' }).inhibit.reiniciar(), false);
});

test('Linux: som e microfone pelo PipeWire; gravar a saída de som não é ouvir o microfone', () => {
  const no = (classe, nome, extra = {}, state = 'running') => ({ info: { state, props: { 'media.class': classe, 'application.name': nome, 'application.process.id': 7, ...extra } } });
  const lido = interpretarSom(JSON.stringify([
    no('Stream/Output/Audio', 'Firefox'), no('Stream/Input/Audio', 'Discord'), no('Stream/Output/Audio', 'parado', {}, 'suspended'),
    no('Stream/Input/Audio', 'OBS', { 'stream.capture.sink': true }), no('Audio/Sink', 'placa'), {}
  ]));
  assert.deepEqual(lido, { som: [{ pid: 7, nome: 'Firefox' }], microfone: [{ pid: 7, nome: 'Discord' }] });
  assert.deepEqual(interpretarSom(''), { som: null, microfone: null });
});

/* ---------- serviço e análise profunda ---------- */
test('serviço: quem segura o PC acordado; um serviço antigo, sem esse pedido, vira "não sei"', async () => {
  const leituras = (resposta) => createLeituras({ broker: { pedir: async (verbo) => { if (verbo !== 'power-requests' || !resposta) throw new Error('verbo desconhecido'); return resposta; } } });
  assert.deepEqual(await leituras({ ok: true, names: ['firefox', '<b>', 'UsoSvc'] }).pedidos(), ['firefox', 'UsoSvc']);
  assert.equal(await leituras(null).pedidos(), null);
});

test('análise profunda: o achado diz o que espera o reinício, com a leitura nova ou só com a antiga', () => {
  const achado = (rebootPending) => Deep.buildFindings({ profile: {}, health: { platform: 'win32', events: {}, rebootPending }, facts: null, drives: [], startup: null, now: 1 }).find((f) => f.id === 'reinicio-pendente');
  assert.equal(achado({ servicing: false, update: false, motivos: [] }), undefined);
  assert.equal(achado({ update: true }).evidence.length, 1);
  const arquivos = achado({ motivos: ['arquivos'] });
  assert.match(arquivos.evidence[0], /Arquivos em uso/);
  assert.doesNotMatch(JSON.stringify(arquivos), /atualização já foi baixada/i);
});
