/* 0.11.21, itens 13 e 18: a mesa de ajustes do Linux. A casca é a de verdade, numa pasta que imita o sistema. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { pastaFalsa, CPU } = require('./helpers/mesa-falsa.cjs');
const { createMesa } = require('../electron/linux/mesa.cjs');
const { CASCA } = require('../electron/linux/mesa-casca.cjs');

const linux = { skip: process.platform !== 'linux' };
const comPasta = (nome, corpo) => test(nome, linux, async (t) => { const p = pastaFalsa(); t.after(p.limpar); await corpo(p); });
const motivo = (qual) => (e) => e.motivo === qual;

comPasta('muda, lê de volta e devolve tudo quando a mesa fecha', async (p) => {
  const mesa = p.abrir();
  assert.deepEqual(await mesa.abrir(), { ok: true, motivo: '' });
  assert.equal(await mesa.poe(p.em(`${CPU}/scaling_governor`), 'performance'), 'performance');
  assert.equal(await mesa.poe(p.em('/proc/sys/vm/page-cluster'), '0'), '0');
  assert.equal(await mesa.poe(p.em('/proc/sys/vm/page-cluster'), '1'), '1');
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '1');
  assert.equal(await mesa.fechar(), true);
  assert.equal(p.ler(`${CPU}/scaling_governor`), 'powersave');
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '3', 'o primeiro valor, e não o do meio');
  assert.equal(fs.existsSync(p.em('/run/nexo-mesa')), false);
});

comPasta('o Nexo cai no meio: a casca devolve sozinha', async (p) => {
  const mesa = p.abrir();
  await mesa.abrir();
  await mesa.poe(p.em('/sys/kernel/mm/lru_gen/enabled'), '0');
  p.filhos[0].stdin.destroy();
  await once(p.filhos[0], 'close');
  assert.equal(p.ler('/sys/kernel/mm/lru_gen/enabled'), '0x0007');
});

comPasta('a casca também foi morta: a próxima abertura devolve antes de começar', async (p) => {
  const mesa = p.abrir();
  await mesa.abrir();
  await mesa.poe(p.em('/proc/sys/vm/page-cluster'), '0');
  p.filhos[0].kill('SIGKILL');
  await once(p.filhos[0], 'close');
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '0');
  const outra = p.abrir();
  assert.equal((await outra.abrir()).ok, true);
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '3');
  await outra.fechar();
});

comPasta('só a lista fechada: outro arquivo, caminho com .. e valor estranho são recusados', async (p) => {
  p.por('/etc/passwd', 'x');
  p.por('/sys/block/nvme0n1/queue/nr_requests', '64');
  const mesa = p.abrir();
  await mesa.abrir();
  for (const arquivo of ['/etc/passwd', '/sys/block/nvme0n1/queue/nr_requests', '/sys/block/../block/nvme0n1/queue/scheduler', '/sys/block/sdz/queue/scheduler']) {
    await assert.rejects(mesa.poe(`${p.raiz}${arquivo}`, 'none'), motivo('fora'), arquivo);
  }
  await assert.rejects(mesa.poe(p.em('/proc/sys/vm/page-cluster'), '$(id)'), motivo('fora'));
  await assert.rejects(mesa.zram('sda', 'zstd'), motivo('fora'));
  assert.equal(p.ler('/etc/passwd'), 'x');
  await mesa.fechar();
});

comPasta('adotar fica depois de reiniciar, e soltar tira só a linha dele', async (p) => {
  const conf = '/etc/tmpfiles.d/nexo-ajustes.conf';
  const mesa = p.abrir();
  await mesa.abrir();
  const [cluster, mglru] = [p.em('/proc/sys/vm/page-cluster'), p.em('/sys/kernel/mm/lru_gen/enabled')];
  await mesa.poe(cluster, '0');
  await mesa.fica(cluster);
  await mesa.poe(mglru, '0');
  await mesa.fica(mglru);
  await mesa.fechar();
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '0', 'o adotado não volta com a mesa');
  assert.deepEqual(p.ler(conf).split('\n').slice(1), [`w ${cluster} - - - - 0`, `w ${mglru} - - - - 0`]);
  const outra = p.abrir();
  await outra.abrir();
  await outra.poe(cluster, '3');
  await outra.solta(cluster);
  assert.deepEqual(p.ler(conf).split('\n').slice(1), [`w ${mglru} - - - - 0`]);
  await outra.solta(mglru);
  assert.equal(fs.existsSync(p.em(conf)), false, 'sem nada guardado, o arquivo some');
  await outra.fechar();
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '3');
});

comPasta('zram: desliga, refaz igual, religa e volta ao tipo de antes', async (p) => {
  const mesa = p.abrir();
  await mesa.abrir();
  assert.equal(await mesa.zram('zram0', 'zstd'), 'zstd');
  assert.equal(p.ler('/sys/block/zram0/disksize'), '8192000000');
  assert.equal(p.ler('/sys/block/zram0/mem_limit'), '4096');
  assert.deepEqual(p.ler('/feito').split('\n').filter((l) => !l.startsWith('systemctl')), ['swapoff /dev/zram0', 'mkswap /dev/zram0', 'swapon -p 100 -d /dev/zram0']);
  assert.equal(await mesa.fechar(), true);
  assert.equal(p.ler('/sys/block/zram0/comp_algorithm'), 'lz4');
  assert.match(p.ler('/proc/swaps'), /zram0/);
});

comPasta('zram: a troca adotada continua no próximo início só onde o zram-generator monta a memória', async (p) => {
  const RECEITA = '/etc/systemd/zram-generator.conf.d/99-nexo.conf';
  const mesa = p.abrir();
  await mesa.abrir();
  await mesa.zram('zram0', 'zstd');
  await mesa.zramFica('zram0');
  assert.equal(fs.existsSync(p.em(RECEITA)), false, 'aqui o zram foi montado de outro jeito: vale até reiniciar');
  p.por('/run/systemd/generator/dev-zram0.swap', '');
  await mesa.zramFica('zram0');
  assert.equal(p.ler(RECEITA), '# Nexo Device Care\n[zram0]\ncompression-algorithm = zstd');
  await mesa.zram('zram0', 'lz4');
  await mesa.zramFica('zram0', false);
  assert.equal(fs.existsSync(p.em('/etc/systemd/zram-generator.conf.d')), false, 'desfazer não deixa nem a pasta');
  await mesa.fechar();
  assert.equal(p.ler('/sys/block/zram0/comp_algorithm'), 'lz4');
});

comPasta('zram: outro programa com o disco aberto: a casca espera; se ele não solta, a troca volta como estava', async (p) => {
  const mesa = p.abrir();
  await mesa.abrir();
  p.segurar(3);
  assert.equal(await mesa.zram('zram0', 'zstd'), 'zstd');
  assert.match(p.ler('/proc/swaps'), /zram0/);
  p.segurar(1000);
  await assert.rejects(mesa.zram('zram0', 'lz4'), motivo('ocupada'));
  assert.match(p.ler('/proc/swaps'), /zram0/, 'o PC não fica sem a memória comprimida');
  assert.equal(p.ler('/sys/block/zram0/comp_algorithm'), 'zstd');
  p.segurar.soltar();
  assert.equal(await mesa.fechar(), true);
  assert.equal(p.ler('/sys/block/zram0/comp_algorithm'), 'lz4');
});

comPasta('zram: sem memória livre para o que está guardado, ou com a troca ocupada, nada muda', async (p) => {
  const mesa = p.abrir();
  await mesa.abrir();
  p.por('/proc/meminfo', 'MemTotal: 400000 kB\nMemAvailable: 200000 kB\n');
  await assert.rejects(mesa.zram('zram0', 'zstd'), motivo('memoria'));
  p.por('/proc/meminfo', 'MemAvailable: 9000000 kB\n');
  p.por('/ocupada', '');
  await assert.rejects(mesa.zram('zram0', 'zstd'), motivo('ocupada'));
  assert.match(p.ler('/sys/block/zram0/comp_algorithm'), /\[lz4\]/);
  await mesa.fechar();
});

comPasta('duas janelas: a segunda ouve "ocupada" e não atrapalha a primeira', async (p) => {
  const [uma, duas] = [p.abrir(), p.abrir()];
  await uma.abrir();
  await uma.poe(p.em('/proc/sys/vm/page-cluster'), '0');
  assert.deepEqual(await duas.abrir(), { ok: false, motivo: 'ocupada' });
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '0');
  await uma.fechar();
  assert.equal(p.ler('/proc/sys/vm/page-cluster'), '3');
});

test('a senha recusada, o polkit que falta e a queda têm motivos diferentes', async () => {
  const comCodigo = (codigo) => createMesa({ exe: (n) => `/usr/bin/${n}`, spawnFn: () => {
    const f = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
    setImmediate(() => { f.stdout.end(); f.emit('close', codigo); });
    return f;
  } });
  assert.equal((await comCodigo(126).abrir()).motivo, 'recusado');
  assert.equal((await comCodigo(127).abrir()).motivo, 'sem-permissao');
  assert.equal((await comCodigo(1).abrir()).motivo, 'caiu');
  assert.equal((await createMesa({ exe: () => null }).abrir()).motivo, 'sem-permissao');
  await assert.rejects(comCodigo(0).poe('/proc/sys/vm/page-cluster', '0'), motivo('fechada'));
});

test('a casca é um texto fixo e não toca em nada de segurança', () => {
  assert.doesNotMatch(CASCA, /eval|curl|wget|setenforce|apparmor|mitigations|kexec|undefined/);
});
