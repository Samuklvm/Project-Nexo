/* 0.11.21, itens 13 e 18: o laboratório do Linux com processador, fila do disco, GameMode e memória comprimida. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createAjustesLinux, itemDoDiario, COMO_ESTAVA } = require('../electron/linux/ajustes-lab.cjs');
const { createMemoriaLinux } = require('../electron/linux/zram-mglru.cjs');
const { createGameMode } = require('../electron/linux/gamemode.cjs');
const { createAperto } = require('../electron/linux/aperto.cjs');
const { createLinuxLabSystem } = require('../electron/lab-linux.cjs');
const Lab = require('../src/lab.js');
const Journal = require('../src/journal.js');

const P0 = '/sys/devices/system/cpu/cpufreq/policy0';
const FILA = '/sys/block/nvme0n1/queue/scheduler';
const ZRAM = '/sys/block/zram0/comp_algorithm';
const SWAPS = 'Filename Type Size Used Priority\n/dev/zram0 partition 8000000 1000 100\n';

const ARQUIVOS = {
  [`${P0}/scaling_governor`]: 'powersave', [`${P0}/energy_performance_preference`]: 'balance_performance', [`${P0}/scaling_available_governors`]: 'performance powersave',
  [FILA]: 'none [mq-deadline] kyber', '/sys/kernel/mm/lru_gen/enabled': '0x0007', '/proc/sys/vm/page-cluster': '3', '/proc/swaps': SWAPS, [ZRAM]: 'lzo-rle [lz4] zstd'
};
/** Um /sys de mentira: quem tem colchetes escolhe entre os itens, e o governador "performance" prende a preferência. */
function sistema(mais = {}) {
  const a = { ...ARQUIVOS, ...mais };
  const escrever = (arquivo, valor) => {
    if (a[arquivo].includes('[')) { a[arquivo] = a[arquivo].replace(/[[\]]/g, '').split(' ').map((v) => (v === valor ? `[${v}]` : v)).join(' '); return; }
    if (arquivo.endsWith('preference') && a[`${P0}/scaling_governor`] === 'performance') return;
    a[arquivo] = valor;
    if (arquivo.endsWith('governor') && valor === 'performance') a[`${P0}/energy_performance_preference`] = 'performance';
  };
  const lido = (v) => /\[(.+?)\]/.exec(v)?.[1] || v;
  return { a, escrever, lido, fs: { readFile: async (f) => { if (a[f] === undefined) throw new Error('ENOENT'); return `${a[f]}\n`; }, readdir: async () => ['policy0'] } };
}
function mesaFalsa(s, { recusa = false } = {}) {
  const [guardado, ficou, feito] = [new Map(), new Set(), []];
  let aberta = false;
  let zram = null;
  const guarda = (f) => { if (!guardado.has(f)) guardado.set(f, s.lido(s.a[f])); };
  const volta = async () => { for (const [f, v] of guardado) s.escrever(f, v); guardado.clear(); if (zram) s.escrever(ZRAM, zram); zram = null; return true; };
  return {
    ficou, feito, aberta: () => aberta,
    abrir: async () => { feito.push('abrir'); aberta = !recusa; return recusa ? { ok: false, motivo: 'recusado' } : { ok: true, motivo: '' }; },
    guarda: async (f) => guarda(f), poe: async (f, v) => { guarda(f); s.escrever(f, v); return s.lido(s.a[f]); },
    zram: async (_d, tipo) => { zram ||= s.lido(s.a[ZRAM]); s.escrever(ZRAM, tipo); return tipo; }, zramFica: async () => { zram = null; return true; },
    fica: async (f) => { guardado.delete(f); ficou.add(f); return true; }, solta: async (f) => { guardado.delete(f); ficou.delete(f); return true; },
    volta, fechar: async () => { if (aberta) await volta(); aberta = false; return true; }
  };
}
function montar(s, { gerente = '', perfis = false, jogo = false, aperto = true, recusa = false } = {}) {
  const run = async (exe) => ({ code: 0, stdout: { systemctl: `${gerente}\n`, findmnt: '/dev/mapper/luks[/@home]\n', lsblk: 'luks crypt\nnvme0n1p2 part\nnvme0n1 disk\n' }[path.basename(exe)] || '' });
  const segurando = { sim: false };
  const gamemode = { tem: () => true, ativo: async () => jogo || segurando.sim, segurar: async () => { segurando.sim = true; return true; }, soltar: async () => { segurando.sim = false; return true; } };
  const mesa = mesaFalsa(s, { recusa });
  const ajustes = createAjustesLinux({ fs: s.fs, run, mesa, gamemode, memoria: createMemoriaLinux(s), aperto: { pode: async () => aperto }, temPerfis: async () => perfis, pasta: '/home/x', achar: (n) => `/usr/bin/${n}` });
  return { ajustes, mesa, segurando };
}

test('lê o que este PC tem, e com um programa de energia ligado o processador fica com ele', async () => {
  const lido = await montar(sistema()).ajustes.ler();
  assert.deepEqual(Object.fromEntries(Object.entries(lido).map(([id, k]) => [id, [k.current, k.values, k.senha]])), {
    cpulinux: [2, [0, 1, 2, 3], true], agendadordisco: [1, [0, 1, 2], true], mglru: [7, [0, 7], true], pagecluster: [3, [0, 1, 2, 3], true], zramtipo: [0, [0, 1], true], gamemode: [0, [0, 1], false]
  });
  assert.equal((await montar(sistema(), { gerente: 'active' }).ajustes.ler()).cpulinux, undefined);
  assert.equal((await montar(sistema(), { perfis: true }).ajustes.ler()).cpulinux, undefined);
  assert.equal((await montar(sistema(), { jogo: true }).ajustes.ler()).gamemode, undefined, 'um jogo já pediu: não há "desligado" para comparar');
  assert.deepEqual(Object.keys(await montar(sistema(), { aperto: false }).ajustes.ler()).sort(), ['agendadordisco', 'cpulinux', 'gamemode'], 'sem como medir, não oferece');
});

test('processador sem preferência de energia: "powersave" prenderia no mínimo e não é oferecido', async () => {
  const s = sistema({ [`${P0}/scaling_governor`]: 'schedutil', [`${P0}/scaling_available_governors`]: 'performance powersave schedutil' });
  delete s.a[`${P0}/energy_performance_preference`];
  const { cpulinux } = await montar(s).ajustes.ler();
  assert.deepEqual([cpulinux.current, cpulinux.values], [1, [1, 3]]);
});

test('testa, volta exatamente ao que era e adota só o que mudou', async () => {
  const s = sistema({ [`${P0}/energy_performance_preference`]: 'balance_power', '/sys/kernel/mm/lru_gen/enabled': '0x0003' });
  const antes = structuredClone(s.a);
  const { ajustes, mesa, segurando } = montar(s);
  await mesa.abrir();
  const base = await ajustes.comecar();
  assert.equal(base.mglru, 3);
  for (const [id, valor] of [['cpulinux', 3], ['agendadordisco', 0], ['mglru', 7], ['pagecluster', 0], ['zramtipo', 1], ['gamemode', 1]]) await ajustes.aplicar(id, valor);
  assert.equal(s.a[`${P0}/scaling_governor`], 'performance');
  assert.equal(s.a[FILA], '[none] mq-deadline kyber');
  assert.equal(segurando.sim, true);
  await ajustes.aplicar('cpulinux', base.cpulinux);
  assert.equal(s.a[`${P0}/energy_performance_preference`], 'balance_power');
  await assert.rejects(ajustes.aplicar('pagecluster', 7), /fora/);
  assert.equal(await ajustes.voltar(), true);
  assert.deepEqual({ ...s.a, '/sys/kernel/mm/lru_gen/enabled': '0x0003' }, antes);

  await ajustes.comecar();
  const itens = await ajustes.adotar({ cpulinux: 3, agendadordisco: 1, zramtipo: 1, gamemode: 1 });
  assert.deepEqual(itens, [
    { arquivo: `${P0}/scaling_governor`, antes: 'powersave', depois: 'performance', ficava: false },
    { arquivo: `${P0}/energy_performance_preference`, antes: 'balance_power', depois: 'performance', ficava: false },
    { disco: 'zram0', antes: 'lz4', depois: 'zstd', ficava: false }, { gamemode: true, antes: false, depois: true }
  ]);
  assert.ok(itens.every(itemDoDiario));
  await mesa.fechar();
  assert.equal(s.lido(s.a[ZRAM]), 'zstd', 'o adotado fica');
  assert.equal(await ajustes.mudou(itens), false);
  await mesa.abrir();
  await ajustes.desfazer(itens);
  await mesa.fechar();
  assert.equal(s.a[`${P0}/scaling_governor`], 'powersave');
  assert.equal(s.a[`${P0}/energy_performance_preference`], 'balance_power');
  assert.equal(s.lido(s.a[ZRAM]), 'lz4');
  assert.equal(mesa.ficou.size, 0);
  assert.equal(await ajustes.mudou(itens), true);
});

test('um valor que não está na tabela é "como estava", e volta igual', async () => {
  const s = sistema({ [ZRAM]: '[lzo-rle] lz4 zstd', [`${P0}/energy_performance_preference`]: 'balance_power_x' });
  const { ajustes, mesa } = montar(s);
  await mesa.abrir();
  const base = await ajustes.comecar();
  assert.deepEqual([base.zramtipo, base.cpulinux], [COMO_ESTAVA, COMO_ESTAVA]);
  await ajustes.aplicar('zramtipo', 1);
  await ajustes.aplicar('zramtipo', COMO_ESTAVA);
  assert.equal(s.lido(s.a[ZRAM]), 'lzo-rle');
});

test('zram: só a troca única e simples de refazer; o resto diz por quê', async () => {
  const ler = async (mais) => (await createMemoriaLinux(sistema(mais)).ler()).zram;
  assert.equal((await ler({})).porque, '');
  assert.equal(await ler({ '/proc/swaps': `${SWAPS}/dev/sda2 partition 1 0 -2\n` }), null);
  assert.equal((await ler({ '/sys/block/zram0/backing_dev': '/dev/sda3' })).porque, 'disco-junto');
  assert.equal((await ler({ '/sys/block/zram0/recomp_algorithm': '#1: zstd' })).porque, 'recompressao');
  assert.equal((await ler({ '/etc/systemd/zram-generator.conf': '[zram0]\ncompression-algorithm = zstd(level=3)' })).porque, 'nivel-proprio');
  const pedaco = sistema({ '/etc/systemd/zram-generator.conf.d/10-meu.conf': '[zram0]\ncompression-algorithm = zstd(level=3)' });
  pedaco.fs.readdir = async (pasta) => (pasta === '/etc/systemd/zram-generator.conf.d' ? ['10-meu.conf', '99-nexo.conf'] : []);
  assert.equal((await createMemoriaLinux(pedaco).ler()).zram.porque, 'nivel-proprio', 'a receita da pessoa pode vir em pedaços');
});

test('GameMode: segura para medir, e no jogo não desliga quem já pediu', async () => {
  const pedidos = [];
  let estado = 'gamemode is inactive';
  const run = async (_exe, args) => { pedidos.push(args[0]); return { code: 0, stdout: estado }; };
  const filho = Object.assign(new EventEmitter(), { kill: (sinal) => { pedidos.push(sinal); estado = 'gamemode is inactive'; } });
  const gm = createGameMode({ run, exe: (n) => `/usr/bin/${n}`, dormir: async () => {}, spawnFn: () => { estado = 'gamemode is active'; return filho; } });
  assert.equal(await gm.segurar(), true);
  assert.equal(await gm.soltar(), true);
  assert.ok(pedidos.includes('SIGINT'));
  pedidos.length = 0;
  estado = 'gamemode is active and [77] registered';
  assert.equal(await gm.comecou(77), false);
  assert.deepEqual(pedidos, ['-s77']);
  estado = 'gamemode is active but [77] not registered';
  assert.equal(await gm.comecou(77), true);
  assert.equal(pedidos.at(-1), '-r77');
  await gm.terminou();
  assert.equal(pedidos.at(-1), '-s77', 'já saiu sozinho: pedir de novo o ligaria');
  const sem = createGameMode({ run, exe: () => null });
  assert.deepEqual([sem.tem(), await sem.ativo(), await sem.segurar()], [false, null, false]);
});

test('memória apertada: só com folga no PC e na troca, e nunca sem o grupo com teto', async () => {
  const arquivos = { '/sys/fs/cgroup/user.slice/user-1000.slice/user@1000.service/cgroup.subtree_control': 'cpu memory pids', '/proc/meminfo': 'MemAvailable: 9000000 kB' };
  const criar = (mais, usadoKB = 0, code = 0, pedir = async () => ({ porMs: 12, toques: 1 })) => {
    const a = { ...arquivos, ...mais };
    const encerrados = [];
    const aperto = createAperto({ fs: { readFile: async (f) => a[f] ?? Promise.reject(new Error('ENOENT')) }, run: async () => ({ code, stdout: '' }), achar: (n) => n, uid: 1000, folga: 20,
      memoria: { ler: async () => ({ zram: { tamanhoKB: 8000000, usadoKB } }) }, abrir: async () => ({ pid: 5, pedir, encerrar: () => encerrados.push(5) }) });
    return { aperto, encerrados };
  };
  assert.equal(await criar({}).aperto.pode(), true);
  assert.equal(await criar({ '/proc/meminfo': 'MemAvailable: 900000 kB' }).aperto.pode(), false);
  assert.equal(await criar({}, 7900000).aperto.pode(), false);
  assert.equal(await criar({ '/sys/fs/cgroup/user.slice/user-1000.slice/user@1000.service/cgroup.subtree_control': 'pids' }).aperto.pode(), false);
  const recusado = criar({}, 0, 1);
  await assert.rejects(recusado.aperto.medir(100), /aperto-grupo/);
  assert.deepEqual(recusado.encerrados, [5], 'o processo sai mesmo quando falha');
  const noGrupo = { '/proc/5/cgroup': '0::/user.slice/x/nexo-aperto-5.scope', '/sys/fs/cgroup/user.slice/x/nexo-aperto-5.scope/memory.high': String(160 * 1048576) };
  assert.equal((await criar(noGrupo).aperto.medir(100)).porMs, 12);
  const preso = criar(noGrupo, 0, 0, () => new Promise(() => {}));
  await assert.rejects(preso.aperto.medir(10), /aperto-prazo/, 'processo preso na troca não segura o laboratório');
  assert.deepEqual(preso.encerrados, [5]);
});

function laboratorio(s, opcoes) {
  const partes = montar(s, opcoes);
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-lab-'));
  const pedidos = [];
  const lab = createLinuxLabSystem({ linux: { PROFILE_ORDER: ['power-saver', 'balanced', 'performance'], PROFILES: {}, powerProfiles: async () => [] }, run: async () => ({ code: 0, stdout: '' }), bench: async () => ({ mopsPerSec: 100 }),
    ajustes: partes.ajustes, mesa: partes.mesa, pedirGameMode: async (v) => { pedidos.push(v); }, readTemp: async () => 50, cpuLoad: async () => 3, onBattery: async () => false, fs: fs.promises, path, dir: pasta, sleep: async () => {} });
  return { ...partes, lab, pedidos, limpar: () => fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }) };
}

test('quem muda com senha é a pessoa: sozinho, o Cortex nem vê esses ajustes', async (t) => {
  const { lab, mesa, limpar } = laboratorio(sistema());
  t.after(limpar);
  assert.deepEqual(Object.keys((await lab.preflight()).knobs), ['ppd']);
  assert.deepEqual(Lab.spaceFor('linux', { deep: true }).map((k) => k.id), ['ppd']);
  lab.pelaPessoa({ senha: false });
  assert.deepEqual(Object.keys((await lab.preflight()).knobs), ['ppd', 'gamemode']);
  await lab.createRestorePoint();
  assert.deepEqual(mesa.feito, [], 'sem marcar a caixa, nenhuma senha é pedida');
  lab.pelaPessoa({ senha: true });
  assert.equal(Object.keys((await lab.preflight()).knobs).length, 7);
});

test('a rodada inteira: mede, volta, adota e desfaz pelo Diário', async (t) => {
  const s = sistema();
  const antes = structuredClone(s.a);
  const { lab, mesa, pedidos, limpar } = laboratorio(s);
  t.after(limpar);
  lab.pelaPessoa({ senha: true });
  await lab.createRestorePoint();
  await lab.begin();
  const base = await lab.readConfig();
  await lab.apply([{ id: 'agendadordisco', value: 0 }, { id: 'gamemode', value: 1 }]);
  assert.equal((await lab.restore()).ok, true);
  assert.equal(s.a[FILA], antes[FILA]);
  const feito = await lab.adopt({ ...base, agendadordisco: 0, gamemode: 1 });
  await lab.finish();
  await lab.encerrar();
  assert.equal(s.lido(s.a[FILA]), 'none');
  assert.deepEqual(pedidos, [true]);
  assert.equal(feito.guid, undefined, 'o perfil de energia não mudou');
  assert.equal((await lab.desfazer(feito.itens)).ok, true);
  assert.equal(s.a[FILA], antes[FILA]);
  assert.deepEqual(pedidos, [true, false]);
  assert.equal(mesa.aberta(), false);
  assert.deepEqual(await lab.desfazer(feito.itens), { ok: false, mudou: true }, 'alguém mexeu depois: pergunta antes');
});

test('senha recusada no começo: a rodada segue só com o que não precisa dela', async (t) => {
  const { lab, limpar } = laboratorio(sistema(), { recusa: true });
  t.after(limpar);
  lab.pelaPessoa({ senha: true });
  assert.equal((await lab.createRestorePoint()).ok, true);
  await lab.begin();
  assert.deepEqual(await lab.readConfig(), { gamemode: 0 });
});

test('o Diário só devolve o que o próprio Nexo anotaria', () => {
  assert.equal(itemDoDiario({ arquivo: FILA, antes: 'none', depois: 'bfq', ficava: false }), true);
  for (const ruim of [null, {}, { arquivo: '/etc/shadow', antes: 'x', depois: 'y' }, { arquivo: '/sys/../etc/x', antes: 'x', depois: 'y' }, { arquivo: FILA, antes: 'a b', depois: 'c' }, { disco: 'sda', antes: 'lz4', depois: 'zstd' }, { gamemode: true }]) assert.equal(itemDoDiario(ruim), false, JSON.stringify(ruim));
  let guardado = [];
  const diario = Journal.create({ get: () => guardado, set: (e) => { guardado = e; } });
  const anotar = (before) => diario.record({ actionId: 'lab-linux', title: 'x', risk: 'moderado', reversible: true, before });
  assert.equal(diario.canRevert(anotar({ itens: [{ arquivo: FILA, antes: 'none', depois: 'bfq', ficava: false }] }), null).ok, true);
  assert.equal(diario.canRevert(anotar({ itens: [] }), null).ok, false);
});
