/*
 * Quem anda devagar com o jogo aberto (0.11.21, itens 1, 2, 3 e 9): as páginas que ninguém vê e as peças do Nexo no
 * Windows, os grupos do systemd no Linux e o cuidado pelo tipo do programa. O coletor de verdade roda no CI
 * (sensor-host/testes/jogo-real.cjs), e o systemd de verdade também (tests/helpers/grupos-real.cjs).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { PAGINAS, pecasDoNexo } = require('../electron/perf/ecoqos.cjs');
const { FUNDO } = require('../electron/perf/topology-scheduler.cjs');
const { createJogoAberto } = require('../electron/perf/jogo-aberto.cjs');
const { createJogoAbertoLinux } = require('../electron/perf/jogo-aberto-linux.cjs');
const { createPorTipo, tipoDoApp, ENTRA_MS, SAI_MS } = require('../electron/perf/tipos-de-app.cjs');
const { createCgroups, interpretar } = require('../electron/linux/cgroups-v2.cjs');
const { createWatchLogic } = require('../electron/watcher.cjs');
const { registrarNativos } = require('../electron/ia-tools/hooks-nativos.cjs');

test('páginas: só navegadores e parecidos; nada de chamada, música, jogo ou janela embutida em outro programa', () => {
  const lista = new Set(PAGINAS.map((n) => n.toLowerCase()));
  for (const nome of ['discord', 'ms-teams', 'zoom', 'slack', 'spotify', 'steamwebhelper', 'msedgewebview2', 'obs64', 'electron', 'nexo device care']) assert.equal(lista.has(nome), false, nome);
  assert.equal(PAGINAS.some((n) => FUNDO.includes(n)), false, 'cada programa está numa lista só');
  assert.ok(PAGINAS.every((n) => !/[;\n]/.test(n)));
});

test('do Nexo, só as peças que trabalham escondidas', () => {
  assert.deepEqual(pecasDoNexo([
    { pid: 1, type: 'Browser' }, { pid: 2, type: 'Tab' }, { pid: 3, type: 'GPU' }, { pid: 4, type: 'Utility', serviceName: 'network.mojom.NetworkService' },
    { pid: 5, type: 'Utility', serviceName: 'audio.mojom.AudioService' }, { pid: 6, type: 'Utility', serviceName: 'node.mojom.NodeService', name: 'Nexo Utility' }
  ]), [6]);
  assert.deepEqual(pecasDoNexo(), []);
});

/** Um coletor que responde tudo na hora. */
function coletor() {
  const pedidos = [];
  return { pedidos, disponivel: () => true, abrir: (o) => ({ pedir(texto) { pedidos.push(texto); const fato = texto.split(' ')[0]; setImmediate(() => o.aoLer({ fato, total: 2, ok: true, energia: { tomada: false }, nucleos: [], caches: [] })); }, fechar() {} }) };
}

test('programa de criação: fundo, páginas e energia, e os núcleos dele ficam com o Windows', async () => {
  const eventos = coletor();
  let naFrente = false;
  const memoria = { ligada: () => true, cuidar: async () => assert.fail('a memória de espera é só do jogo') };
  const cuidado = createJogoAberto({ eventos, memoria, pecasDoNexo: () => (naFrente ? [] : [77]), setTimer: () => ({}), clearTimer() {} });
  const feito = await cuidado.comecou({ pid: 9, name: 'Blender', tipo: 'criacao' });
  assert.deepEqual([feito.nome, feito.nucleos, feito.fundo, feito.abas], ['Blender', 'nao-e-jogo', 2, 2]);
  assert.equal(eventos.pedidos.some((p) => p.startsWith('nucleos')), false);
  assert.ok(eventos.pedidos.includes('nexo 77'));
  naFrente = true;
  await cuidado.pecas();
  assert.equal(eventos.pedidos.at(-1), 'nexo', 'a pessoa abriu o Nexo: as peças voltam ao normal');
  await cuidado.terminou();
  const total = eventos.pedidos.length;
  await cuidado.pecas();
  assert.equal(eventos.pedidos.length, total, 'sem nada aberto, ninguém pergunta');
});

test('o tipo sai do nome, igual no Windows e no Linux', () => {
  assert.deepEqual(tipoDoApp('Resolve.exe'), { tipo: 'criacao', nome: 'DaVinci Resolve' });
  assert.equal(tipoDoApp('Adobe Premiere Pro').nome, 'Premiere Pro');
  assert.equal(tipoDoApp('vegas220').nome, 'VEGAS Pro');
  assert.equal(tipoDoApp('Discord').tipo, 'chamada');
  for (const nome of ['chrome', 'explorer', 'unitycrashhandler64', 'flux', 'mayor', '', null]) assert.equal(tipoDoApp(nome), null, String(nome));
});

function porTipo(opcoes = {}) {
  const c = { t: 0, feitos: [], vivos: new Set([1, 2, 3]) };
  c.p = createPorTipo({ agora: () => c.t, vivo: (pid) => c.vivos.has(pid), comecou: (a) => c.feitos.push(`+${a.name}`), terminou: () => c.feitos.push('-'), ...opcoes });
  c.passar = (ms) => { c.t += ms; c.p.ronda(); };
  return c;
}
const RESOLVE = { pid: 1, name: 'Resolve' };

test('criação entra depois de 15 s na frente e só sai quando fecha ou some por 10 min', () => {
  const c = porTipo();
  c.p.ver(RESOLVE);
  c.passar(ENTRA_MS - 1);
  assert.deepEqual(c.feitos, []);
  c.p.ver({ pid: 5, name: 'explorer' });
  c.passar(ENTRA_MS);
  assert.deepEqual(c.feitos, [], 'só passou por ele');
  c.p.ver(RESOLVE);
  c.passar(ENTRA_MS);
  assert.deepEqual(c.feitos, ['+DaVinci Resolve']);
  c.p.ver({ pid: 5, name: 'chrome' });
  c.passar(SAI_MS);
  assert.deepEqual(c.feitos.length, 1, 'exportando no fundo');
  c.passar(1);
  assert.deepEqual(c.feitos, ['+DaVinci Resolve', '-']);
  c.p.ver(RESOLVE); c.passar(ENTRA_MS);
  c.vivos.delete(1);
  c.passar(3000);
  assert.deepEqual(c.feitos, ['+DaVinci Resolve', '-', '+DaVinci Resolve', '-']);
});

test('desligado, nada entra; e o que está na frente vale por um minuto', () => {
  const c = porTipo({ ligado: () => false });
  c.p.ver(RESOLVE); c.passar(ENTRA_MS);
  assert.deepEqual(c.feitos, []);
  assert.equal(c.p.naFrente(), 'criacao');
  c.passar(60000);
  assert.equal(c.p.naFrente(), null);
});

test('no observador: um jogo toma o lugar da criação sem devolver no meio, e desligar devolve', () => {
  const c = porTipo();
  const logica = createWatchLogic({ porTipo: c.p, alive: (pid) => c.vivos.has(pid), match: (caminho) => (caminho === 'jogo' ? { id: 'j', name: 'Jogo' } : null), onStart: () => c.feitos.push('+jogo'), onEnd: () => c.feitos.push('-jogo') });
  logica.feed({ ...RESOLVE, path: 'r' });
  c.t += ENTRA_MS;
  logica.tick();
  logica.feed({ pid: 2, name: 'Jogo', path: 'jogo' });
  logica.feed({ pid: 2, name: 'Jogo', path: 'jogo' });
  assert.deepEqual(c.feitos, ['+DaVinci Resolve', '+jogo']);
  c.t += SAI_MS * 2;
  logica.tick();
  c.vivos.delete(2);
  logica.tick();
  assert.deepEqual(c.feitos.slice(2), ['-jogo']);
  logica.feed({ ...RESOLVE, path: 'r' });
  c.t += ENTRA_MS;
  logica.tick();
  logica.soltar();
  assert.deepEqual(c.feitos.slice(3), ['+DaVinci Resolve', '-']);
});

test('numa chamada, a IA não começa medição', () => {
  const regras = {};
  let tipo = 'chamada';
  registrarNativos({ registrar: (evento, nome, f) => { regras[nome] = f; }, selar() {} }, { redigir: (x) => x, tipoNaFrente: () => tipo });
  assert.match(regras['medir-em-jogo']({ ferramenta: 'lab_medir' }), /chamada/);
  assert.equal(regras['medir-em-jogo']({ ferramenta: 'pc_ler' }), null);
  tipo = 'criacao';
  assert.equal(regras['medir-em-jogo']({ ferramenta: 'lab_medir' }), null);
});

/* ---------- Linux ---------- */
const RAIZ = '/sys/fs/cgroup/user.slice/user-1000.slice/user@1000.service';
/** Uma máquina de mentira: `grupos` é { caminho: [[pid, nome], ...] } e `pesos` o que o systemd já tem. */
function maquina({ grupos, pesos = {}, controles = 'cpu memory pids', livre = 50, recusa = [] }) {
  const m = { pedidos: [], anotado: null };
  const arquivos = { [`${RAIZ}/app.slice/cgroup.controllers`]: controles, '/proc/meminfo': `MemTotal: 100 kB\nMemAvailable: ${livre} kB\n` };
  for (const [caminho, lista] of Object.entries(grupos)) {
    arquivos[`${RAIZ}/${caminho}/cgroup.procs`] = lista.map(([pid]) => `${pid}\n`).join('');
    arquivos[`${RAIZ}/${caminho}/memory.current`] = '5000\n';
    for (const [pid, nome] of lista) arquivos[`/proc/${pid}/comm`] = `${nome}\n`;
  }
  const fs = {
    readFile: async (a) => { if (!(a in arquivos)) throw new Error('ENOENT'); return arquivos[a]; },
    readdir: async (d) => [...new Set(Object.keys(arquivos).filter((a) => a.startsWith(`${d}/`)).map((a) => a.slice(d.length + 1).split('/')[0]))]
  };
  const run = async (exe, args) => {
    assert.deepEqual([exe, args[0]], ['/usr/bin/systemctl', '--user']);
    if (args[1] === 'show') return { code: 0, stdout: `CPUWeight=${pesos[args.at(-1)] || '[not set]'}\nMemoryHigh=infinity\n` };
    m.pedidos.push(args.slice(2).join(' '));
    return { code: recusa.includes(args[3]) ? 1 : 0, stdout: '' };
  };
  m.cg = createCgroups({ fs, run, achar: () => '/usr/bin/systemctl', uid: 1000, eu: 900, anotar: (l) => { m.anotado = l; } });
  return m;
}
const COMUM = {
  'app.slice/app-gnome-dropbox-10.scope': [[10, 'dropbox']],
  'app.slice/app-flatpak-com.nextcloud.desktopclient.nextcloud-20.scope': [[20, 'bwrap'], [21, 'xdg-dbus-proxy'], [22, 'nextcloud']],
  'app.slice/app-gnome-firefox-30.scope': [[30, 'firefox']],
  'app.slice/app-gnome-nexo-899.scope': [[899, 'nexo-device-car'], [900, 'nexo-device-car']],
  'background.slice/tracker-miner-fs-3.service': [[40, 'tracker-miner-f']]
};

test('Linux: nuvem, busca de arquivos e o próprio Nexo dão a vez; o resto não é tocado', async () => {
  const m = maquina({ grupos: COMUM });
  assert.equal(await m.cg.aliviar({ pid: 777 }), 4);
  assert.deepEqual([...m.pedidos].sort((a, b) => a.localeCompare(b)), [
    '--runtime app-flatpak-com.nextcloud.desktopclient.nextcloud-20.scope CPUWeight=20', '--runtime app-gnome-dropbox-10.scope CPUWeight=20',
    '--runtime app-gnome-nexo-899.scope CPUWeight=20', '--runtime tracker-miner-fs-3.service CPUWeight=20'
  ]);
  assert.equal(m.anotado.length, 4);
  assert.equal(await m.cg.aliviar({ pid: 777 }), 4);
  assert.equal(m.pedidos.length, 4, 'a segunda ronda não repete');
  assert.equal(await m.cg.devolver(), 4);
  assert.ok(m.pedidos.slice(4).every((p) => p.endsWith(' CPUWeight=100')));
  assert.deepEqual(m.anotado, []);
});

test('Linux: o grupo do jogo, o peso que a pessoa pôs e o systemd que recusa ficam como estão', async () => {
  const dropbox = 'app-gnome-dropbox-10.scope';
  const noGrupo = maquina({ grupos: { [`app.slice/${dropbox}`]: [[10, 'dropbox'], [777, 'jogo']] } });
  assert.equal(await noGrupo.cg.aliviar({ pid: 777 }), 0);
  const comPeso = maquina({ grupos: { [`app.slice/${dropbox}`]: [[10, 'dropbox']] }, pesos: { [dropbox]: '300' } });
  assert.equal(await comPeso.cg.aliviar({ pid: 777 }), 0);
  assert.deepEqual([noGrupo.pedidos, comPeso.pedidos], [[], []]);
  const recusado = maquina({ grupos: { [`app.slice/${dropbox}`]: [[10, 'dropbox']] }, recusa: [dropbox] });
  await recusado.cg.aliviar({ pid: 777 });
  assert.equal(await recusado.cg.aliviar({ pid: 777 }), 0);
  assert.equal(recusado.pedidos.length, 1, 'quem recusou não é perguntado de novo no mesmo jogo');
});

test('Linux: com pouca memória livre, o programa fica do tamanho em que está', async () => {
  const m = maquina({ grupos: { 'app.slice/app-gnome-dropbox-10.scope': [[10, 'dropbox']] }, livre: 5 });
  await m.cg.aliviar({ pid: 777 });
  assert.deepEqual(m.pedidos, ['--runtime app-gnome-dropbox-10.scope CPUWeight=20 MemoryHigh=5000']);
  await m.cg.devolver();
  assert.equal(m.pedidos.at(-1), '--runtime app-gnome-dropbox-10.scope CPUWeight=100 MemoryHigh=infinity');
});

test('Linux: depois de uma queda, devolve o que ficou anotado e ignora o que não é unidade', async () => {
  const m = maquina({ grupos: {} });
  assert.equal(await m.cg.devolver([['app-x-1.scope', ['CPUWeight']], ['--now', ['CPUWeight']], 'lixo', ['../x.scope', ['CPUWeight']]]), 1);
  assert.deepEqual(m.pedidos, ['--runtime app-x-1.scope CPUWeight=100']);
  assert.equal(await m.cg.devolver(undefined), 0);
});

test('Linux: sem o controle de processador liberado, nem tenta', async () => {
  const m = maquina({ grupos: COMUM, controles: 'memory pids' });
  assert.equal(await m.cg.disponivel(), false);
  assert.equal(await m.cg.aliviar({ pid: 777 }), 0);
  assert.deepEqual(m.pedidos, []);
  assert.deepEqual(interpretar('CPUWeight=18446744073709551615\nMemoryHigh=infinity\n'), { peso: null, memoria: null });
  assert.deepEqual(interpretar('CPUWeight=100\n').peso, null, 'o que o próprio Nexo devolveu');
  assert.deepEqual(interpretar('CPUWeight=50\nMemoryHigh=1024'), { peso: '50', memoria: '1024' });
});

test('Linux: o jogo abre e fecha', async () => {
  const feitos = [];
  const resumos = [];
  let total = 2;
  let ronda = null;
  const cgroups = { aliviar: async ({ pid }) => { feitos.push(pid); return total; }, devolver: async () => { feitos.push('volta'); } };
  const cuidado = createJogoAbertoLinux({ cgroups, aoMudar: (r) => resumos.push(r), agora: () => 5, setTimer: (f) => { ronda = f; return {}; }, clearTimer: () => { ronda = null; } });
  assert.equal(cuidado.aoSair(), null);
  await cuidado.comecou({ pid: 8, name: 'Jogo' });
  assert.deepEqual(resumos.at(-1), { nome: 'Jogo', em: 5, aberto: true, nucleos: null, fundo: 2, abas: 0, energia: null, memoria: 0 });
  total = 3;
  ronda();
  await new Promise(setImmediate);
  assert.equal(resumos.at(-1).fundo, 3);
  await cuidado.terminou();
  assert.equal(resumos.at(-1).aberto, false);
  assert.deepEqual(feitos, [8, 8, 'volta']);
  assert.equal(ronda, null);
  const ocupado = createJogoAbertoLinux({ cgroups, ocupado: () => true });
  assert.equal(await ocupado.comecou({ pid: 8 }), null);
  await cuidado.comecou({ pid: 8, name: 'Jogo' });
  await cuidado.aoSair();
  assert.equal(feitos.at(-1), 'volta');
});
