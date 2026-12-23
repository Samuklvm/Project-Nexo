/*
 * O vigia de travadas do Linux (0.11.20, itens 10, 11, 12 e 51): a janela da frente no Wayland, a placa AMD pelo /sys, a
 * espera por disco e memória e o som que falha. As respostas do pw-top e do Wayland foram gravadas de um PipeWire 1.0.5 e
 * de um Sway 1.9 de verdade. Com NEXO_PSI=1 e a peça compilada (npm run build:psi), o aviso é testado no Linux deste PC.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const W = require('../electron/linux/wayland-toplevel.cjs');
const { createDonoDaJanela } = require('../electron/linux/dono-da-janela.cjs');
const { createGpuSysfs } = require('../electron/linux/gpu-sysfs.cjs');
const { createLinuxAnel, interpretarStat } = require('../electron/linux/anel.cjs');
const { createPsi, totalDe } = require('../electron/linux/psi.cjs');
const { createEspera, lugar } = require('../electron/linux/espera.cjs');
const { createVigiaSom, interpretarLinha } = require('../electron/linux/pipewire.cjs');
const { createVigiaLinux } = require('../electron/linux/vigia.cjs');
const { createLinux } = require('../electron/linux.cjs');
const { createLinuxProbe } = require('../electron/probe.cjs');

const PECA = path.join(__dirname, '..', 'native', 'psi', 'dist', 'nexo_psi.node');
/** Um disco de mentira: { caminho: conteúdo }; pasta é o que tem algo embaixo. */
function disco(arquivos, links = {}) {
  const sumiu = () => Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
  return {
    readFile: (arquivo) => (arquivo in arquivos ? Promise.resolve(String(arquivos[arquivo])) : sumiu()),
    readlink: (arquivo) => (arquivo in links ? Promise.resolve(links[arquivo]) : sumiu()),
    readdir: async (pasta) => [...new Set(Object.keys(arquivos).filter((a) => a.startsWith(`${pasta}/`)).map((a) => a.slice(pasta.length + 1).split('/')[0]))]
  };
}

/* ---------- Wayland ---------- */
const WLR = 'zwlr_foreign_toplevel_manager_v1';
const EXT = 'ext_foreign_toplevel_list_v1';
const { inteiro, pedido, texto } = W;
const lista = (...n) => Buffer.concat([inteiro(n.length * 4), ...n.map(inteiro)]);

/** Um compositor de mentira que fala o protocolo de verdade: lê os pedidos do app e responde byte a byte. */
function compositor(ofertas) {
  const soquete = new EventEmitter();
  const c = { soquete, gerente: 0, ligado: null, pedidos: [], mandar: (...m) => soquete.emit('data', Buffer.concat(m)) };
  soquete.unref = () => {};
  soquete.destroy = () => { c.fechado = true; };
  soquete.write = (bytes) => {
    for (const { objeto, codigo, corpo } of W.separar(bytes).mensagens) {
      c.pedidos.push([objeto, codigo]);
      if (objeto === 1 && codigo === 1) c.registro = corpo.readUInt32LE(0);
      else if (objeto === c.registro) { c.ligado = corpo.subarray(8).toString('latin1').split('\0')[0]; c.gerente = corpo.readUInt32LE(corpo.length - 4); c.aoLigar?.(); }
      if (objeto !== 1 || codigo !== 0) continue;
      const volta = corpo.readUInt32LE(0);
      queueMicrotask(() => {
        if (!c.ligado) c.mandar(...ofertas.map((nome, i) => pedido(c.registro, 0, inteiro(i + 1), texto(nome), inteiro(9))));
        c.mandar(pedido(volta, 0, inteiro(0)));
      });
    }
  };
  queueMicrotask(() => soquete.emit('connect'));
  return c;
}
const janelaWlr = (c, id, app, ...estados) => c.mandar(pedido(c.gerente, 0, inteiro(id)), pedido(id, 1, texto(app)), pedido(id, 0, texto(`Janela ${app}`)), pedido(id, 4, lista(...estados)), pedido(id, 5));
const cliente = (c, extra = {}) => W.createWaylandToplevel({ env: { WAYLAND_DISPLAY: 'wayland-1', XDG_RUNTIME_DIR: '/run/user/1000' }, conectar: (alvo) => { c.alvo = alvo; return c.soquete; }, ...extra });

test('Wayland: a janela ativa, a tela cheia, a troca e o fechar', async () => {
  const c = compositor(['wl_compositor', EXT, WLR]);
  c.aoLigar = () => { janelaWlr(c, 0xff000000, 'foot'); janelaWlr(c, 0xff000001, 'steam_app_570', 2, 3); };
  const w = cliente(c);
  assert.deepEqual(await w.naFrente(), { appId: 'steam_app_570', titulo: 'Janela steam_app_570', telaCheia: true });
  assert.equal(c.alvo, '/run/user/1000/wayland-1');
  assert.equal(c.ligado, WLR, 'com os dois, vale o que diz qual está ativa');
  // O estado só vale depois do "pronto": no meio da troca, continua a de antes.
  c.mandar(pedido(0xff000001, 4, lista()));
  assert.equal((await w.naFrente()).appId, 'steam_app_570');
  c.mandar(pedido(0xff000001, 5), pedido(0xff000000, 4, lista(2)), pedido(0xff000000, 5));
  assert.deepEqual(await w.naFrente(), { appId: 'foot', titulo: 'Janela foot', telaCheia: false });
  c.mandar(pedido(0xff000000, 6));
  assert.equal(await w.naFrente(), null, 'ninguém na frente é uma resposta');
  assert.deepEqual(c.pedidos.at(-1), [0xff000000, 7], 'devolve a janela fechada ao compositor');
});

test('Wayland: a mensagem partida ao meio é remontada; lixo ou compositor fechado viram "não sei"', async () => {
  const c = compositor([WLR]);
  let agora = 0;
  let aberturas = 0;
  const w = cliente(c, { now: () => agora, conectar: () => { aberturas += 1; return c.soquete; } });
  assert.equal(await w.naFrente(), null);
  const tudo = Buffer.concat([pedido(c.gerente, 0, inteiro(0xff000000)), pedido(0xff000000, 1, texto('jogo')), pedido(0xff000000, 4, lista(2)), pedido(0xff000000, 5)]);
  for (const byte of tudo) c.mandar(Buffer.from([byte]));
  assert.equal((await w.naFrente()).appId, 'jogo');
  c.mandar(Buffer.from([1, 0, 0, 0, 0, 0, 1, 0]));
  assert.equal(await w.naFrente(), undefined);
  assert.equal(c.fechado, true);
  assert.equal(aberturas, 1, 'não insiste a cada pergunta');
  agora = 61000;
  void w.naFrente();
  assert.equal(aberturas, 2, 'tenta de novo depois de um minuto');
});

test('Wayland: só com a lista, uma janela é a da frente e duas são "não sei"; sem protocolo, "não sei"', async () => {
  const c = compositor([EXT]);
  c.aoLigar = () => c.mandar(pedido(c.gerente, 0, inteiro(0xff000000)), pedido(0xff000000, 3, texto('jogo')), pedido(0xff000000, 1));
  const w = cliente(c);
  assert.deepEqual(await w.naFrente(), { appId: 'jogo', titulo: '', telaCheia: null });
  c.mandar(pedido(c.gerente, 0, inteiro(0xff000001)), pedido(0xff000001, 1));
  assert.equal(await w.naFrente(), undefined);
  assert.equal(await cliente(compositor(['wl_compositor'])).naFrente(), undefined, 'GNOME e KDE');
  assert.equal(await W.createWaylandToplevel({ env: {} }).naFrente(), undefined, 'X11');
  const mudo = new EventEmitter();
  Object.assign(mudo, { unref() {}, destroy() {}, write() {} });
  assert.equal(await W.createWaylandToplevel({ env: { WAYLAND_DISPLAY: '/w' }, conectar: () => mudo, setTimer: (fn) => { queueMicrotask(fn); return 1; }, clearTimer() {} }).naFrente(), undefined, 'compositor travado');
});

test('Linux: o app_id do Wayland vira o processo certo, e o xprop só entra quando o compositor não conta', async () => {
  const arquivos = {
    '/proc/10/stat': '10 (wineserver) S 1 1 1 0 0 0 0 0 0 0 5 5 0 0 20 0 1 0 5 100 900', '/proc/10/environ': 'A=1\0SteamAppId=570\0',
    '/proc/11/stat': '11 (dota2.exe) R 1 1 1 0 0 0 0 0 0 0 5 5 0 0 20 0 1 0 5 100 90000', '/proc/11/environ': 'SteamGameId=570\0', '/proc/11/comm': 'dota2.exe\n',
    '/proc/12/stat': '12 (firefox) S 1 1 1 0 0 0 0 0 0 0 5 5 0 0 20 0 1 0 5 100 50000', '/proc/12/environ': 'SteamAppId=5701\0', '/proc/12/comm': 'firefox\n'
  };
  const fsp = disco(arquivos, { '/proc/11/exe': '/opt/proton/bin/wine64-preloader', '/proc/11/cwd': '/jogos/dota', '/proc/12/exe': '/usr/lib/firefox/firefox' });
  let janela = { appId: 'steam_app_570', telaCheia: true };
  const chamou = [];
  const linux = createLinux({ fs: fsp, path: path.posix, os: { homedir: () => '/h' }, env: {}, wayland: { naFrente: async () => janela }, run: async (nome) => { chamou.push(nome); return { code: 1, stdout: '' }; } });
  assert.deepEqual(await linux.foreground(), { pid: 11, name: 'dota2.exe', path: '/jogos/dota/jogo', fullscreen: true });
  janela = { appId: 'org.mozilla.firefox', telaCheia: null };
  assert.deepEqual(await linux.foreground(), { pid: 12, name: 'firefox', path: '/usr/lib/firefox/firefox' });
  janela = { appId: 'desconhecido', telaCheia: false };
  assert.equal(await linux.foreground(), null, 'sem processo não há o que vigiar');
  janela = null;
  assert.equal(await linux.foreground(), null);
  assert.deepEqual(chamou, []);
  janela = undefined;
  await linux.foreground();
  assert.deepEqual(chamou, ['xprop']);
});

test('o dono da janela é lembrado, e procurado de novo se o processo trocou', async () => {
  const arquivos = { '/proc/7/comm': 'jogo\n' };
  let procurou = 0;
  const dono = createDonoDaJanela({ fs: disco(arquivos), path: path.posix, processos: async () => { procurou += 1; return new Map([[7, { pid: 7, name: 'jogo', rssPages: 1 }]]); } });
  assert.equal(await dono.achar('jogo'), 7);
  assert.equal(await dono.achar('jogo'), 7);
  assert.equal(procurou, 1);
  arquivos['/proc/7/comm'] = 'outro\n';
  await dono.achar('jogo');
  assert.equal(procurou, 2);
});

/* ---------- placa e processador ---------- */
const placa = (n, extra) => Object.fromEntries(Object.entries({ vendor: '0x1002\n', gpu_busy_percent: '97\n', mem_info_vram_total: 8 * 1024 ** 3, mem_info_vram_used: 7 * 1024 ** 3, mem_info_vis_vram_total: 256 * 1024 ** 2, mem_info_vis_vram_used: 200 * 1024 ** 2, mem_info_gtt_used: 512 * 1024 ** 2, pcie_replay_count: 3, 'power/runtime_status': 'active\n', ...extra }).map(([k, v]) => [`/sys/class/drm/card${n}/device/${k}`, v]));

test('placa AMD: escolhe a dedicada, diz se o Resizable BAR está ligado e nunca acorda uma placa dormindo', async () => {
  const lida = await createGpuSysfs({ fs: disco({ ...placa(0, { mem_info_vram_total: 512 * 1024 ** 2 }), ...placa(1) }), path: path.posix }).ler();
  assert.deepEqual(lida, { gpu: 97, vramDedMB: 7168, vramTotalMB: 8192, vramShrMB: 512, visivelMB: 200, visivelTotalMB: 256, rebar: false, repeticoes: 3, dormindo: false });
  assert.equal((await createGpuSysfs({ fs: disco(placa(1, { mem_info_vis_vram_total: 8 * 1024 ** 3 })), path: path.posix }).ler()).rebar, true);
  const leu = [];
  const dorme = disco(placa(0, { 'power/runtime_status': 'suspended\n' }));
  const vista = await createGpuSysfs({ fs: { ...dorme, readFile: (a) => { leu.push(path.basename(a)); return dorme.readFile(a); } }, path: path.posix }).ler();
  assert.equal(vista.dormindo, true);
  assert.equal(vista.gpu, null);
  assert.ok(!leu.includes('gpu_busy_percent') && !leu.includes('pcie_replay_count'), 'estas duas leituras ligariam a placa');
  assert.equal(await createGpuSysfs({ fs: disco(placa(0, { vendor: '0x10de\n' })), path: path.posix }).ler(), null, 'NVIDIA não conta por aqui');
});

test('o resumo do Linux tem os campos do anel do Windows, e chega à sonda e à Caixa-Preta', async () => {
  const arquivos = { ...placa(0), '/proc/stat': 'cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 1 1 1 1\nintr 1000 5 6\n', '/proc/7/stat': '7 (jogo) R 1 1 1 0 0 0 0 0 0 0 5 5 0 0 20 0 1 0 5 100 9' };
  let agora = 1000;
  const anel = createLinuxAnel({ fs: disco(arquivos), gpu: createGpuSysfs({ fs: disco(arquivos), path: path.posix }), now: () => agora });
  assert.equal((await anel.ler()).cpu, null, 'a primeira só marca o ponto de partida');
  arquivos['/proc/stat'] = 'cpu  130 0 110 850 0 4 6 0 0 0\nintr 5000 5 6\n';
  agora = 2000;
  const lido = await anel.ler();
  assert.deepEqual({ cpu: lido.cpu, dpc: lido.dpc, intr: lido.intr, intrSeg: lido.intrSeg, gpu: lido.gpu, vramShrMB: lido.vramShrMB }, { cpu: 50, dpc: 6, intr: 4, intrSeg: 4000, gpu: 97, vramShrMB: 512 });
  for (const campo of require('../electron/shm-reader.cjs').CAMPOS) assert.ok(campo in lido, campo);
  agora = 2050;
  assert.equal((await anel.ler()).cpu, 50, 'duas perguntas coladas repetem a última conta');
  assert.equal(interpretarStat('nada'), null);
  const amostras = [];
  const linux = { foreground: async () => ({ pid: 7, name: 'jogo', path: '/jogos/jogo' }), processSample: async () => new Map() };
  const sonda = createLinuxProbe({ linux, anel, emit: (s) => amostras.push(s), interval: 60000 });
  sonda.start();
  await new Promise((r) => { setTimeout(r, 20); });
  sonda.stop();
  assert.deepEqual(amostras[0].sys, { dpc: 6, intr: 4, intrSeg: 4000, vramDedMB: 7168, vramShrMB: 512, gpu: 97 });
  const caixa = require('../src/cortex/caixapreta.js').criarCaixaPreta();
  caixa.sonda(amostras[0]);
  assert.equal(caixa.estado().gpu, 97);
  assert.equal(caixa.estado().vramShr, 512);
});

/* ---------- pressão ---------- */
test('pressão: a parte do tempo em espera entre duas leituras, com um descritor por recurso', () => {
  const totais = { cpu: 0, io: 0, memory: 0 };
  const abertos = [];
  const falso = {
    openSync: (arquivo) => { abertos.push(arquivo); return abertos.length; },
    readSync: (fd, buffer) => buffer.write(`some avg10=0.00 avg60=0.00 avg300=0.00 total=${totais[abertos[fd - 1].split('/').pop()]}\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=9\n`, 'latin1'),
    closeSync() {}
  };
  let us = 0;
  const psi = createPsi({ fs: falso, carregar: () => { throw new Error('sem a peça'); }, agoraUs: () => us });
  assert.equal(psi.fatia(), null);
  Object.assign(totais, { cpu: 25000, io: 125000 });
  us = 250000;
  assert.deepEqual(psi.fatia(), { ms: 250, cpu: 10, io: 50, memory: 0 });
  assert.equal(new Set(abertos).size, 3);
  assert.equal(abertos.length, 3, 'abre uma vez só');
  assert.equal(psi.armar(() => {}), 0, 'sem a peça nativa, fica a leitura');
  psi.fechar();
  assert.equal(totalDe('cat: não existe'), null);
  const sem = createPsi({ fs: { openSync() { throw new Error('ENOENT'); } }, carregar() {} });
  sem.fatia();
  assert.equal(sem.fatia(), null, 'Linux sem PSI');
});

test('quem está parado: só as linhas em "D", com o lugar tirado da função do Linux', async () => {
  const t = (tid, nome, estado, wchan) => ({ [`/proc/50/task/${tid}/stat`]: `${tid} (${nome}) ${estado} 1 1`, [`/proc/50/task/${tid}/wchan`]: wchan });
  const espera = createEspera({ fs: disco({ ...t(50, 'jogo', 'S', 'futex_wait'), ...t(51, 'Render (1)', 'D', 'dma_fence_default_wait'), ...t(52, 'Loader', 'D', 'folio_wait_bit_common'), ...t(53, 'X', 'D', '0') }) });
  assert.deepEqual(await espera.quem(50), [{ nome: 'Render (1)', onde: 'video', funcao: 'dma_fence_default_wait' }, { nome: 'Loader', onde: 'disco', funcao: 'folio_wait_bit_common' }, { nome: 'X', onde: null, funcao: '' }]);
  assert.deepEqual(await espera.quem(null), []);
  assert.equal(lugar('do_swap_page'), 'memoria');
  assert.equal(lugar('rcu_gp_fqs'), null);
});

/* ---------- som ---------- */
const TABELA = [
  'S   ID  QUANT   RATE    WAIT    BUSY   W/Q   B/Q  ERR FORMAT           NAME ',
  'C   43      0      0    ---     ---   ---   ---     0                  pw-play',
  'R   32    256  48000 172.8us   1.5us  0.03  0.00    0     F32P 2 48000 saida',
  'R   43    256  48000 112.3us  25.3us  0.02  0.00    1    S16LE 2 48000  + pw-play',
  'R   32    256  48000    +++    4.8us  +++   0.00    0     F32P 2 48000 saida',
  'R   43    256  48000    ---   18.2us  ---   0.00   97    S16LE 2 48000  + WEBRTC VoiceEngine',
  'S   43      0      0    ---     ---   ---   ---    97                  WEBRTC VoiceEngine'
];
test('som: conta só o que falhou desde que o vigia olha, com o nome inteiro do programa', async () => {
  assert.equal(interpretarLinha(TABELA[0]), null);
  assert.equal(interpretarLinha(TABELA[1]), null, 'a primeira tabela vem zerada e não é um ponto de partida');
  assert.deepEqual(interpretarLinha(TABELA[5]), { id: 43, bloco: 256, taxa: 48000, erros: 97, nome: 'WEBRTC VoiceEngine' });
  const falhas = [];
  const filhos = [];
  const spawnFn = (exe, args) => { const f = new EventEmitter(); f.stdout = new PassThrough(); f.kill = () => { f.morto = true; }; f.pedido = [exe, args]; filhos.push(f); return f; };
  const som = createVigiaSom({ spawnFn, exe: () => '/usr/bin/pw-top', aoFalhar: (f) => falhas.push(f) });
  assert.equal(som.comecar(), true);
  assert.equal(som.comecar(), false, 'um por vez');
  assert.deepEqual(filhos[0].pedido, ['/usr/bin/pw-top', ['-b']]);
  filhos[0].stdout.end(`${TABELA.join('\n')}\n`);
  await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(falhas, [{ nome: 'WEBRTC VoiceEngine', vezes: 96, blocoMs: 5.3 }]);
  som.parar();
  assert.equal(filhos[0].morto, true);
  for (let i = 1; i <= 3; i += 1) { som.comecar(); filhos[i].emit('exit', 1); }
  assert.equal(som.comecar(), false, 'um pw-top que não abre não é chamado para sempre');
  assert.equal(createVigiaSom({ exe: () => null }).comecar(), false, 'sem PipeWire');
});

/* ---------- o vigia ---------- */
test('o vigia marca o que segurou o jogo e quem parou; sem jogo, só o aviso do sistema', async () => {
  const v = { agora: 10000, fatia: null, repeticoes: 5, tique: null, marcas: [], som: 0, avisar: null, olhadas: 0 };
  const vigia = createVigiaLinux({
    psi: { fatia: () => v.fatia, zerar() {}, armar: (f) => { v.avisar = f; }, fechar() { v.fechou = true; } },
    som: { comecar: () => { v.som += 1; }, parar: () => { v.som -= 1; } }, anel: { ler: async () => ({ repeticoes: v.repeticoes }) }, nucleos: { zerar() {}, fatia: async () => ({ nucleo: 0, parte: 12 }) },
    espera: { quem: async (pid) => { v.olhadas += 1; return pid === 77 ? [{ nome: 'Loader', onde: 'disco' }, { nome: 'Outra', onde: 'disco' }, { nome: '?', onde: null }] : []; } },
    marcas: { comecar() {}, marcar: (m) => v.marcas.push(m) }, now: () => v.agora, setTimer: (f, ms) => { assert.equal(ms, 250); v.tique = f; return { unref() {} }; }, clearTimer: () => { v.tique = null; }
  });
  vigia.armar();
  v.avisar({ recurso: 'io', ms: 2000, parte: 15 });
  assert.deepEqual(v.marcas.splice(0), [{ tipo: 'psi-io', de: 8000, valor: 15 }]);
  vigia.entrar(77);
  const andar = async (n) => { for (let i = 0; i < n; i += 1) { v.agora += 250; v.tique(); } await new Promise((r) => { setImmediate(r); }); };
  v.fatia = { ms: 250, cpu: 10, io: 5, memory: 0 };
  await andar(4);
  assert.deepEqual(v.marcas, [], 'pouca espera é o normal');
  v.repeticoes = 9;
  v.fatia = { ms: 250, cpu: 80, io: 90, memory: 0 };
  await andar(4);
  assert.equal(v.olhadas, 1, 'olha os processos no máximo uma vez por segundo');
  assert.deepEqual(v.marcas.find((m) => m.tipo === 'espera-disco'), { tipo: 'espera-disco', at: 11250, valor: 2, quem: 'Loader' });
  assert.deepEqual(v.marcas.find((m) => m.tipo === 'psi-io'), { tipo: 'psi-io', de: 11000, at: 11250, valor: 90 });
  assert.deepEqual(v.marcas.find((m) => m.tipo === 'pcie'), { tipo: 'pcie', de: 11000, valor: 4 });
  assert.equal(v.marcas.filter((m) => m.tipo === 'psi-cpu').length, 4);
  assert.equal(v.som, 1);
  vigia.sair();
  assert.equal(v.som, 0);
  assert.equal(v.tique, null);
  assert.equal(v.fechou, undefined, 'o aviso do sistema continua armado');
  vigia.fechar();
  assert.equal(v.fechou, true);
});

/* ---------- no Linux deste PC ---------- */
const deVerdade = process.platform === 'linux' && process.env.NEXO_PSI === '1' && fs.existsSync(PECA);
test('de verdade: o Linux avisa quando falta processador, e a leitura concorda', { skip: !deVerdade && 'precisa de NEXO_PSI=1 e da peça compilada' }, async () => {
  const peca = require(PECA);
  assert.throws(() => peca.vigiar('/etc/passwd', 'some 1 2', () => {}), { code: 'EINVAL' });
  assert.throws(() => peca.vigiar('/proc/pressure/../version', 'some 1 2', () => {}), { code: 'EINVAL' });
  const psi = createPsi({ fs, carregar: () => peca });
  const avisos = [];
  assert.equal(psi.armar((a) => avisos.push(a)), 3, 'processador, disco e memória');
  psi.fatia();
  const filhos = Array.from({ length: require('node:os').cpus().length * 3 }, () => spawn(process.execPath, ['-e', 'const f = Date.now() + 5000; while (Date.now() < f);'], { stdio: 'ignore' }));
  await new Promise((r) => { setTimeout(r, 6000); });
  for (const f of filhos) f.kill();
  assert.ok(avisos.some((a) => a.recurso === 'cpu' && a.parte === 30), 'o sistema avisou');
  assert.ok(psi.fatia().cpu > 30);
  psi.fechar();
});
