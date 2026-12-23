/*
 * As peças do Linux que só a pessoa liga (0.11.20, itens 13 e 14): a casca que prende um programa do administrador à vida
 * do Nexo, o olhar profundo e o agendador de jogo. As linhas do roteiro foram gravadas de um bpftrace 0.20.2 de verdade.
 * No Linux, a casca é testada com processos reais, sem administrador.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { setTimeout: esperar } = require('node:timers/promises');
const A = require('../electron/linux/agendador.cjs');
const { CASCA, createComSenha } = require('../electron/linux/com-senha.cjs');
const { createNucleos, interpretar: lerStat } = require('../electron/linux/nucleos.cjs');
const { ROTEIRO, createProfundo, interpretar } = require('../electron/linux/profundo.cjs');
const { systemTool } = require('../electron/system-path.cjs');
const { createVigiaLinux } = require('../electron/linux/vigia.cjs');
const { criarMarcas, sinais } = require('../src/cortex/marcas.cjs');

const naoWindows = { skip: process.platform === 'win32' && 'só no Linux' };
const doRoot = { statSync: () => ({ isFile: () => true, uid: 0, mode: 0o755 }) };
const exe = (nome) => `/usr/bin/${nome}`;
const assentar = () => new Promise((resolve) => { setImmediate(resolve); });

/** Um pkexec de mentira: o teste diz quando o programa sai e com que código. */
function pkexec() {
  const feitos = [];
  const spawnFn = (programa, args, opcoes) => {
    const filho = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), programa, args, opcoes });
    filho.stdin.on('finish', () => filho.emit('exit', null, 'SIGINT'));
    feitos.push(filho);
    return filho;
  };
  return { feitos, spawnFn };
}

/* ---------- a senha ---------- */
test('com senha: o programa entra como argumento da casca fixa, e cada saída tem o seu motivo', async () => {
  const p = pkexec();
  const senha = createComSenha({ fs: doRoot, exe, spawnFn: p.spawnFn });
  const linhas = [];
  const casos = [[126, 'recusado'], [127, 'sem-permissao'], [1, 'caiu'], [0, 'caiu']];
  for (const [codigo, motivo] of casos) {
    const peca = senha.ligar({ programa: '/usr/bin/x', args: ['$(rm -rf /)'], aoLer: (l) => linhas.push(l) });
    const filho = p.feitos.at(-1);
    filho.stdout.write('v\n');
    filho.stderr.write('não deu\n');
    await assentar();
    filho.emit('exit', codigo);
    assert.deepEqual(await peca.fim, { motivo, texto: 'não deu' });
    assert.ok(filho.stdin.destroyed, 'a ponta é solta: o vigia da casca não fica para trás');
  }
  assert.deepEqual([p.feitos[0].programa, p.feitos[0].args], ['/usr/bin/pkexec', ['--disable-internal-agent', systemTool('sh'), '-c', CASCA, 'nexo', '/usr/bin/x', '$(rm -rf /)']]);
  assert.deepEqual(linhas, ['v', 'v', 'v', 'v']);
  const peca = senha.ligar({ programa: '/usr/bin/x' });
  peca.parar();
  assert.equal((await peca.fim).motivo, 'parado');
});

test('com senha: programa que não é do root, ou que outros podem mudar, nunca recebe a senha', async () => {
  const p = pkexec();
  for (const s of [{ uid: 1000, mode: 0o755 }, { uid: 0, mode: 0o777 }, { uid: 0, mode: 0o775 }]) {
    const senha = createComSenha({ fs: { statSync: () => ({ isFile: () => true, ...s }) }, exe, spawnFn: p.spawnFn });
    assert.equal((await senha.ligar({ programa: '/usr/local/bin/x' }).fim).motivo, 'caiu');
  }
  const semPkexec = createComSenha({ fs: doRoot, exe: () => null, spawnFn: p.spawnFn });
  assert.equal((await semPkexec.ligar({ programa: '/usr/bin/x' }).fim).motivo, 'sem-permissao');
  assert.equal(p.feitos.length, 0);
});

test('a casca de verdade: soltar a entrada para o programa; o que ignora o pedido é encerrado em 3 s', naoWindows, async () => {
  const abrir = (...programa) => spawn('/bin/sh', ['-c', CASCA, 'nexo', ...programa], { stdio: ['pipe', 'pipe', 'ignore'] });
  const manso = abrir('/bin/sleep', '30');
  await esperar(150);
  manso.stdin.end();
  assert.deepEqual(await once(manso, 'exit'), [null, 'SIGINT']);
  const teimoso = abrir('/bin/sh', '-c', 'trap "" INT; echo pronto; while :; do sleep 0.1; done');
  await once(teimoso.stdout, 'data');
  teimoso.stdin.end();
  assert.deepEqual(await once(teimoso, 'exit'), [null, 'SIGKILL']);
  const sozinho = abrir('/bin/sh', '-c', 'exit 5');
  assert.deepEqual(await once(sozinho, 'exit'), [5, null], 'quem sai sozinho é visto na hora, com o código dele');
  sozinho.stdin.destroy();
});

test('a casca de verdade: se o Nexo cai, o programa para sozinho', naoWindows, async () => {
  const codigo = `const f = require('child_process').spawn('/bin/sh', ['-c', ${JSON.stringify(CASCA)}, 'nexo', '/bin/sleep', '30'], { stdio: ['pipe', 'ignore', 'ignore'] }); console.log(f.pid); setInterval(() => {}, 1000);`;
  const nexo = spawn(process.execPath, ['-e', codigo], { stdio: ['ignore', 'pipe', 'ignore'] });
  const pid = Number(String((await once(nexo.stdout, 'data'))[0]).trim());
  await esperar(150);
  process.kill(pid, 0);
  nexo.kill('SIGKILL');
  // Órfão, ele pode ficar como zumbi num contêiner sem init: zumbi já parou.
  const parou = () => { try { return /^State:\s+[ZX]/m.test(require('node:fs').readFileSync(`/proc/${pid}/status`, 'utf8')); } catch { return true; } };
  for (let i = 0; i < 40 && !parou(); i += 1) await esperar(50);
  assert.ok(parou());
});

/* ---------- o olhar profundo ---------- */
test('olhar profundo: cada linha vira a marca certa, e lixo não vira nada', () => {
  assert.deepEqual(interpretar('v'), { ligou: true });
  assert.deepEqual(interpretar('i|2417|nvidia'), { tipo: 'irq', ms: 2.417, quem: 'nvidia' });
  assert.deepEqual(['s|2100|3', 's|2100|2', 's|2100|4', 's|9000|1'].map((l) => interpretar(l).tipo), ['softirq-rede', 'softirq-rede', 'softirq-disco', 'softirq-outro']);
  for (const lixo of ['', 'i|', 'i|abc|x', 's|-1|3', 'Attaching 5 probes...', 'x|2100|3']) assert.equal(interpretar(lixo), null, lixo);
  assert.ok(!/system|unsafe|override|signal/.test(ROTEIRO), 'o roteiro só mede');
});

test('olhar profundo: só está ligado quando o Linux responde; sai no clique, em 6 h e quando o programa cai', async () => {
  const p = pkexec();
  const marcas = [];
  const vistos = [];
  let naHora = null;
  const prof = createProfundo({
    senha: createComSenha({ fs: doRoot, exe, spawnFn: p.spawnFn }), exe, aoAtrasar: (m) => marcas.push(m),
    aoMudar: () => vistos.push(prof.estado().estado), setTimer: (f) => { naHora = f; return {}; }, clearTimer: () => {}
  });
  assert.deepEqual(prof.estado(), { instalado: true, estado: 'desligado', motivo: null });
  prof.ligar();
  prof.ligar();
  assert.equal(p.feitos.length, 1, 'dois cliques, uma senha');
  p.feitos[0].stdout.write('v\ni|3000|xhci_hcd\n');
  await assentar();
  assert.deepEqual(marcas, [{ tipo: 'irq', ms: 3, quem: 'xhci_hcd' }]);
  naHora();
  await assentar();
  assert.deepEqual(prof.estado(), { instalado: true, estado: 'desligado', motivo: null });
  prof.ligar();
  p.feitos[1].emit('exit', 126);
  await assentar();
  assert.equal(prof.estado().motivo, 'recusado');
  assert.deepEqual(vistos, ['abrindo', 'ligado', 'desligado', 'abrindo', 'desligado']);
  assert.equal(createProfundo({ senha: null, exe: () => null }).ligar(), false);
});

/* ---------- o agendador ---------- */
function agendador({ kernel = 'disabled', tem = ['scx_bpfland', 'scx_lavd'] } = {}) {
  const p = pkexec();
  const m = { p, kernel, t: 0, vivos: new Set(), tique: null };
  m.a = A.createAgendador({
    senha: createComSenha({ fs: doRoot, exe, spawnFn: p.spawnFn }), exe: (nome) => (tem.includes(nome) ? exe(nome) : null),
    ler: async (arquivo) => { assert.equal(arquivo, '/sys/kernel/sched_ext/state'); if (m.kernel === null) throw new Error('ENOENT'); return `${m.kernel}\n`; },
    vivo: (pid) => m.vivos.has(pid), now: () => m.t, setTimer: (f) => { m.tique = f; return {}; }, clearTimer: () => { m.tique = null; }
  });
  m.passar = async (ms) => { m.t += ms; m.tique?.(); await assentar(); await assentar(); };
  m.abrir = async () => { assert.equal(await m.a.ligar(), 'sim'); m.kernel = 'enabled'; await m.passar(3000); };
  return m;
}

test('agendador: escolhe o de jogos, vale para o PC todo e volta ao normal quando o jogo fecha', async () => {
  const m = agendador();
  await m.abrir();
  assert.deepEqual(m.p.feitos[0].args.slice(5), ['/usr/bin/scx_lavd', '--performance']);
  assert.ok(!m.p.feitos[0].args.includes('--partial'));
  m.vivos.add(50);
  m.a.jogo(50);
  await m.passar(3 * 3600000);
  assert.deepEqual(await m.a.estado(), { disponivel: 'sim', programa: 'scx_lavd', estado: 'ligado', motivo: null, temJogo: true });
  m.vivos.delete(50);
  await m.passar(A.SEM_JOGO_MS);
  assert.equal((await m.a.estado()).estado, 'ligado', 'dá tempo de abrir o próximo');
  await m.passar(1000);
  m.kernel = 'disabled';
  assert.deepEqual([(await m.a.estado()).estado, (await m.a.estado()).motivo], ['desligado', 'jogo-fechou']);
  assert.equal(m.tique, null);
});

test('agendador: sem jogo em 15 minutos, senha esquecida ou queda, ele sai; quem já tem um ligado não é tocado', async () => {
  const semJogo = agendador();
  await semJogo.abrir();
  await semJogo.passar(A.ESPERA_JOGO_MS + 1);
  assert.equal((await semJogo.a.estado()).motivo, 'sem-jogo');
  const esquecida = agendador();
  await esquecida.a.ligar();
  await esquecida.passar(A.SENHA_MS + 1);
  assert.equal((await esquecida.a.estado()).motivo, 'demorou');
  const caiu = agendador();
  await caiu.abrir();
  caiu.p.feitos[0].emit('exit', 1);
  await assentar();
  assert.equal((await caiu.a.estado()).motivo, 'caiu');
  for (const [opcoes, resposta] of [[{ kernel: 'enabled' }, 'ocupado'], [{ kernel: null }, 'sem-suporte'], [{ tem: [] }, 'sem-programa']]) {
    const m = agendador(opcoes);
    assert.equal(await m.a.ligar(), resposta);
    assert.equal(m.p.feitos.length, 0, resposta);
  }
});

/* ---------- sem administrador ---------- */
test('núcleos: o pior núcleo atendendo placas desde a última pergunta', async () => {
  const textos = ['cpu  9 9 9 9 9 9 9 0 0 0\ncpu0 100 0 0 900 0 0 0 0 0 0\ncpu1 0 0 0 1000 0 0 0 0 0 0\nintr 5\n', 'cpu  9\ncpu0 110 0 0 915 0 0 0 0 0 0\ncpu1 5 0 0 1005 0 10 5 0 0 0\nintr 5\n'];
  const n = createNucleos({ ler: async (arquivo) => { assert.equal(arquivo, '/proc/stat'); return textos.shift(); } });
  assert.equal(await n.fatia(), null);
  assert.deepEqual(await n.fatia(), { nucleo: 1, parte: 60 });
  assert.equal(lerStat('nada').size, 0);
});

test('do vigia à Caixa-Preta: o núcleo tomado vira sinal, e o nome do driver vale no lugar dele', async () => {
  let t = 1_000_000;
  let tique = null;
  const marcas = criarMarcas({ now: () => t });
  const vigia = createVigiaLinux({
    marcas, now: () => t, psi: { zerar() {}, fatia: () => null, fechar() {} }, som: { comecar() {}, parar() {} }, espera: {}, anel: { ler: async () => null },
    nucleos: { zerar() {}, fatia: async () => ({ nucleo: 3, parte: 80 }) }, setTimer: (f) => { tique = f; return {}; }, clearTimer: () => {}
  });
  vigia.entrar(9);
  t += 60000;
  tique();
  await assentar();
  const inc = { at: t, quadroEm: t, quadroMs: 40, motivo: 'travadinha' };
  assert.deepEqual(sinais(marcas.perto(inc)).map((s) => s.id), ['irq-nucleo']);
  marcas.marcar({ tipo: 'irq', de: t - 3, at: t, valor: 3.24, quem: 'nvidia' });
  const [sinal, ...resto] = sinais(marcas.perto(inc));
  assert.equal(resto.length, 0);
  assert.match(sinal.texto, /"nvidia".*3,2 ms/);
});
