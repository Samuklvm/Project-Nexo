/* 0.11.20, itens 29 e 32: a rede do jogo no Linux (rede.cjs) e o PresentMon conferido antes de abrir. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createRede, interpretarSnmp, interpretarTabela } = require('../electron/linux/rede.cjs');
const { createVigiaLinux } = require('../electron/linux/vigia.cjs');
const { createPresentMon } = require('../electron/presentmon-conferido.cjs');
const { criarMarcas, sinais } = require('../src/cortex/marcas.cjs');

/* ---------- 29: a rede ---------- */

const linhaTcp = (inode, envio, chegou) => `   0: 0100007F:A1A7 0100007F:0050 01 ${envio.toString(16).padStart(8, '0')}:${chegou.toString(16).padStart(8, '0')} 00:00000000 00000000  1000        0 ${inode} 1 0000000028872c92 20 4 30 10 -1`;
const linhaUdp = (inode, chegou, drops) => `  12: 0100007F:B001 00000000:0000 07 00000000:${chegou.toString(16).padStart(8, '0')} 00:00000000 00000000  1000        0 ${inode} 2 0000000065a7446a ${drops}`;
const snmp = (enviados, reenvios) => `Ip: Forwarding\nIp: 1\nTcp: RtoAlgorithm OutSegs RetransSegs InErrs\nTcp: 1 ${enviados} ${reenvios} 0\nUdp: InDatagrams\nUdp: 9\n`;
const CABECA = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n';

function jogoDeMentira(pid = 77) {
  const rede = { enviados: 1000, reenvios: 10, tcp: [0, 0], udp: [0, 0] };
  const links = { 3: 'socket:[501]', 4: 'socket:[502]', 5: '/dev/null' };
  let olhadas = 0;
  const arquivos = {
    snmp: () => snmp(rede.enviados, rede.reenvios), tcp: () => `${CABECA}${linhaTcp(501, ...rede.tcp)}\n${linhaTcp(999, 9e6, 9e6)}\n`,
    tcp6: () => CABECA, udp: () => `${CABECA}${linhaUdp(502, ...rede.udp)}\n${linhaUdp(998, 9e6, 9e6)}\n`, udp6: () => ''
  };
  const falha = () => Promise.reject(new Error('ENOENT'));
  const deMentira = {
    readdir: async (p) => { olhadas += 1; return p === `/proc/${pid}/fd` ? Object.keys(links) : falha(); },
    readlink: async (p) => links[p.split('/').pop()],
    readFile: async (p) => { const nome = p.replace(`/proc/${pid}/net/`, ''); return arquivos[nome] ? arquivos[nome]() : falha(); }
  };
  return { rede, fs: deMentira, olhadas: () => olhadas };
}

test('rede: só as conexões do jogo contam, e só o que mudou desde a leitura anterior', async () => {
  const clock = { t: 0 };
  const j = jogoDeMentira();
  const r = createRede({ fs: j.fs, now: () => clock.t });
  j.rede.udp = [0, 40];
  assert.equal(await r.ler(77), null, 'a primeira só marca o ponto de partida');
  Object.assign(j.rede, { enviados: 1200, reenvios: 25, tcp: [70000, 0], udp: [200000, 43] });
  clock.t += 1000;
  assert.deepEqual(await r.ler(77), { enviados: 200, reenvios: 15, descartes: 3, naoLidos: 200000, presos: 70000 });
  clock.t += 1000;
  assert.deepEqual(await r.ler(77), { enviados: 0, reenvios: 0, descartes: 0, naoLidos: 200000, presos: 70000 });
  assert.equal(j.olhadas(), 1, 'a lista de conexões não é refeita a cada segundo');
  clock.t += 15000;
  await r.ler(77);
  assert.equal(j.olhadas(), 2);
  assert.equal(await r.ler(null), null);
  assert.equal(await r.ler(78), null, 'jogo que já fechou');
});

test('rede: textos estranhos não derrubam a leitura', () => {
  assert.equal(interpretarSnmp(''), null);
  assert.equal(interpretarSnmp('Tcp: a\n'), null);
  assert.deepEqual(interpretarTabela(`${CABECA}lixo\n\n`, new Set(['1']), true), []);
});

test('vigia: a rede vira marca só longe do normal, e a fila presa precisa durar', async () => {
  let tique = null;
  const clock = { t: 100000 };
  const marcadas = [];
  let lido = null;
  const nada = () => {};
  const vigia = createVigiaLinux({
    psi: { armar: nada, zerar: nada, fatia: () => null, fechar: nada }, som: { comecar: nada, parar: nada }, espera: { quem: async () => [] }, anel: { ler: async () => null },
    nucleos: { zerar: nada, fatia: async () => null }, rede: { ler: async () => lido, zerar: nada }, marcas: { comecar: nada, marcar: (m) => marcadas.push([m.tipo, m.valor]) },
    now: () => clock.t, setTimer: (f) => { tique = f; return 1; }, clearTimer: nada
  });
  vigia.entrar(77);
  const segundo = async (r) => { lido = { enviados: 0, reenvios: 0, descartes: 0, naoLidos: 0, presos: 0, ...r }; marcadas.length = 0; for (let i = 0; i < 4; i += 1) tique(); await new Promise((ok) => { setImmediate(ok); }); return [...marcadas]; };
  assert.deepEqual(await segundo({ enviados: 5000, reenvios: 12 }), [], '12 em 5 mil é a internet de sempre');
  assert.deepEqual(await segundo({ enviados: 60, reenvios: 12 }), [['rede-perdeu', 12]]);
  assert.deepEqual(await segundo({ naoLidos: 262144, descartes: 8 }), [['rede-descarte', 8], ['rede-nao-lida', 256]]);
  assert.deepEqual(await segundo({ presos: 131072 }), []);
  assert.deepEqual(await segundo({ presos: 131072 }), [['rede-presa', 128]]);
  assert.deepEqual(await segundo({}), []);
});

test('marcas da rede: o texto diz de quem foi a culpa, e o pacote descartado fala pelos dois', () => {
  const clock = { t: 1e6 };
  const marcas = criarMarcas({ now: () => clock.t });
  marcas.comecar();
  clock.t += 60000;
  for (const [tipo, valor] of [['rede-nao-lida', 256], ['rede-descarte', 8]]) marcas.marcar({ tipo, de: clock.t - 1000, valor });
  const textos = sinais(marcas.perto({ at: clock.t, motivo: 'manual' }));
  assert.deepEqual(textos.map((s) => s.id), ['rede-descarte']);
  assert.match(textos[0].texto, /quem parou foi o jogo/);
});

test('rede, neste Linux: um programa que para de ler enche a fila dele e perde pacotes', { skip: process.platform !== 'linux' }, async (t) => {
  const preso = "const d=require('dgram').createSocket('udp4');d.bind(0,'127.0.0.1',()=>{console.log(d.address().port);setTimeout(()=>{const t=Date.now();while(Date.now()-t<6000);},50)})";
  const filho = spawn(process.execPath, ['-e', preso], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => filho.kill('SIGKILL'));
  const porta = Number(await new Promise((ok) => { filho.stdout.once('data', ok); }));
  await new Promise((ok) => { setTimeout(ok, 300); });
  const r = createRede({ fs: fs.promises });
  assert.equal(await r.ler(filho.pid), null);
  const envio = dgram.createSocket('udp4');
  t.after(() => envio.close());
  await Promise.all(Array.from({ length: 1500 }, () => new Promise((ok) => { envio.send(Buffer.alloc(1200), porta, '127.0.0.1', ok); })));
  const lido = await r.ler(filho.pid);
  assert.ok(lido.naoLidos >= 128 * 1024, `fila de ${lido.naoLidos}`);
  assert.ok(lido.descartes > 0, `${lido.descartes} descartados`);
});

/* ---------- 32: o PresentMon ---------- */

test('PresentMon: o que veio com o Nexo só abre se for o original; o escolhido, se não mudou desde a escolha', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pm-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const na = (nome) => path.join(dir, nome);
  const hash = (texto) => crypto.createHash('sha256').update(texto).digest('hex');
  const fazer = () => createPresentMon({ fs: fs.promises, crypto, lock: { sha256: hash('original') }, anotado: () => na('presentmon.path'), embutido: () => na('PresentMon.exe') });
  const pm = fazer();
  assert.deepEqual(await pm.achar(), { path: null, source: null, conferido: false, motivo: 'falta' });
  fs.writeFileSync(na('PresentMon.exe'), 'original');
  assert.deepEqual(await pm.achar(), { path: na('PresentMon.exe'), source: 'embutido', conferido: true, motivo: null });
  fs.writeFileSync(na('PresentMon.exe'), 'trocado!!');
  assert.deepEqual(await pm.achar(), { path: null, source: 'embutido', conferido: false, motivo: 'mudou' });

  fs.writeFileSync(na('PresentMon-2.7.exe'), 'outra versão');
  await pm.escolher(na('PresentMon-2.7.exe'));
  assert.deepEqual(await fazer().achar(), { path: na('PresentMon-2.7.exe'), source: 'escolhido', conferido: false, motivo: null });
  fs.writeFileSync(na('PresentMon-2.7.exe'), 'outra coisa no lugar');
  assert.deepEqual(await pm.achar(), { path: null, source: 'escolhido', conferido: false, motivo: 'mudou' });
  await pm.escolher(na('PresentMon-2.7.exe'));
  assert.equal((await pm.achar()).path, na('PresentMon-2.7.exe'));
  await pm.esquecer();
  assert.equal((await pm.achar()).source, 'embutido');

  fs.writeFileSync(na('presentmon.path'), na('PresentMon-2.7.exe'));
  assert.equal((await pm.achar()).source, 'escolhido', 'a escolha feita numa versão antiga do Nexo continua valendo');
  assert.equal(fs.readFileSync(na('presentmon.path'), 'utf8').split('\n')[1], hash('outra coisa no lugar'));
  await assert.rejects(pm.escolher(na('nao-existe.exe')));
});

test('o arquivo com o SHA-256 vai dentro do app, e nada mais acha o PresentMon por conta própria', () => {
  const raiz = path.join(__dirname, '..');
  assert.ok(require('../package.json').build.files.includes('third-party/presentmon.lock.json'));
  assert.match(require('../third-party/presentmon.lock.json').sha256, /^[0-9a-f]{64}$/);
  const monitor = fs.readFileSync(path.join(raiz, 'electron', 'ipc', 'monitor.cjs'), 'utf8');
  assert.equal(monitor.match(/PresentMon\.exe'/g).length, 2, 'só dentro de createPresentMon');
  assert.match(monitor, /await presentMon\.achar\(\);\s+if \(motivo === 'mudou'\) throw/);
});

/* ---------- 33: as lacunas L1 a L4 ---------- */

const Lacunas = require('../scripts/bench-lacunas.cjs');

test('lacunas: a lista de fontes do Windows é a mesma que o serviço liga', () => {
  const cs = fs.readFileSync(path.join(__dirname, '..', 'privilege-host', 'VigiaDeTravadas.cs'), 'utf8');
  const noServico = Object.fromEntries([...cs.matchAll(/Ligar\(new Guid\("([0-9a-f-]{36})"\), \w+, \w+, ([\d, ]+)\);/g)].map((m) => [m[1], m[2].split(', ').map(Number)]));
  assert.deepEqual(Lacunas.FONTES, noServico);
});

test('lacunas L1: diz o evento que falta neste Windows e o GUID que o roteiro não tinha', () => {
  const guid = '9e9bba3c-2e38-40cb-99f4-9e8281425164';
  const r = Lacunas.conferirFontes([{ guid, nome: 'Dwm', eventos: [24], chaves: [] }, { guid: 'aa', nome: Lacunas.SEM_DOCUMENTO[0], eventos: [1, 2], chaves: [{ nome: 'k', valor: '0x1' }] }]);
  assert.deepEqual(r.usadas[0], { guid, nome: 'Dwm', existe: true, faltam: [172] });
  assert.equal(r.usadas[1].existe, false);
  assert.deepEqual(r.semDocumento[0], { nome: Lacunas.SEM_DOCUMENTO[0], guid: 'aa', eventos: 2, chaves: [{ nome: 'k', valor: '0x1' }] });
  assert.equal(r.semDocumento[1].guid, null);
});

test('lacunas L2: duas capturas coladas, e a coluna só serve com cliques bastantes e pouco espalhados', () => {
  const captura = (valores) => ['Application,ProcessID,MsClickToPhotonLatency', ...valores.map((v) => `jogo.exe,7,${v}`)].join('\r\n');
  const firme = Array.from({ length: 80 }, (_, i) => (i % 2 ? 'NA' : 20 + (i % 5)));
  const [a, b, c] = Lacunas.lerCliques([captura(firme), captura([10, 90, 'NA']), 'Application,ProcessID,FrameTime\njogo.exe,7,5'].join('\r\n'));
  assert.deepEqual([a.quadros, a.cliques, a.serve], [80, 40, true]);
  assert.deepEqual([b.cliques, b.serve], [2, false]);
  assert.deepEqual(c, { quadros: 1, temColuna: false, cliques: 0, serve: false });
});

test('lacunas L3: lê os campos do ponto de medição e soma o que o bpftrace perdeu', () => {
  const formato = 'name: sched_switch\nID: 1\nformat:\n\tfield:unsigned short common_type;\toffset:0;\tsize:2;\tsigned:0;\n\n\tfield:pid_t prev_pid;\toffset:24;\tsize:4;\tsigned:1;\n';
  assert.deepEqual(Lacunas.lerFormato(formato), [{ campo: 'pid_t prev_pid', lugar: 24, tamanho: 4 }]);
  assert.equal(Lacunas.perdidos('WARNING: Lost 12 events\nLost 3 events\n'), 15);
});

test('lacunas: o que não dá para medir aqui sai com o motivo, e um erro numa não derruba as outras', async () => {
  const win = await Lacunas.sondar({ platform: 'win32', perguntarWindows: async (s) => { if (s.includes('Publishers')) throw new Error('acesso negado'); return { servicos: [{ nome: 'vgk', estado: 'Running' }], drivers: [], processos: [] }; } });
  assert.deepEqual(win.L1, { medido: false, motivo: 'acesso negado' });
  assert.equal(win.L2.medido, false);
  assert.equal(win.L3.medido, false);
  assert.deepEqual(win.L4.achados.map((a) => [a.id, a.ativo]), [['vanguard', true]]);
  const linux = await Lacunas.sondar({ platform: 'linux', ler: () => '', exe: () => null, uid: 1000 });
  assert.deepEqual([linux.L1.medido, linux.L3.medido, linux.L3.bpf.medido, linux.L4.medido], [false, true, false, false]);
});
