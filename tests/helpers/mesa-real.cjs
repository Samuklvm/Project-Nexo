/*
 * A mesa de ajustes do laboratório num Linux de verdade (.github/workflows/linux-helper.yml): a mesma casca do app, com o
 * `sudo` no lugar do pedido de senha. Monta uma memória comprimida de 2 GB só para a prova.
 *   XDG_RUNTIME_DIR=/run/user/$(id -u) node tests/helpers/mesa-real.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: espera } = require('node:timers/promises');
const { createMesa } = require('../../electron/linux/mesa.cjs');
const { createAjustesLinux } = require('../../electron/linux/ajustes-lab.cjs');
const { createMemoriaLinux, MGLRU, CLUSTER } = require('../../electron/linux/zram-mglru.cjs');
const { createAperto } = require('../../electron/linux/aperto.cjs');
const { GUARDADO, ANOTACOES } = require('../../electron/linux/mesa-casca.cjs');
const { linuxTool } = require('../../electron/system-path.cjs');

const run = async (exe, args) => { try { return { code: 0, stdout: execFileSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status ?? -1, stdout: String(e.stdout || '') }; } };
const raiz = (texto) => execFileSync('/usr/bin/sudo', ['sh', '-c', texto], { encoding: 'utf8' });
const ler = (arquivo) => fs.readFileSync(arquivo, 'utf8').trim();
const trocas = () => ler('/proc/swaps').split('\n').slice(1).map((l) => l.split(/\s+/).filter((_, i) => i !== 3).join(' '));

const filhos = [];
const abrirMesa = () => createMesa({ exe: (nome) => `/usr/bin/${nome}`, spawnFn: (_pkexec, args, o) => { const f = spawn('/usr/bin/sudo', args.slice(1), o); filhos.push(f); return f; } });

/** Prepara a troca comprimida e desliga a que o runner traz em disco. Devolve o que ligar de novo no fim. */
function montarZram() {
  const antigas = ler('/proc/swaps').split('\n').slice(1).map((l) => l.split(/\s+/)[0]);
  for (const nome of antigas) raiz(`swapoff ${nome}`);
  raiz('[ -e /sys/block/zram0 ] || cat /sys/class/zram-control/hot_add; echo 1 > /sys/block/zram0/reset; echo lz4 > /sys/block/zram0/comp_algorithm; echo 2G > /sys/block/zram0/disksize; mkswap /dev/zram0 >/dev/null; swapon -p 100 /dev/zram0');
  return antigas;
}

const memoria = createMemoriaLinux({ fs: fs.promises });
/** O mesmo trabalho do app, num processo comum do Node no lugar do utilityProcess. */
async function abrirAperto() {
  const calco = "const { EventEmitter } = require('node:events'); process.parentPort = Object.assign(new EventEmitter(), { postMessage: (m) => process.send(m) }); process.on('message', (data) => process.parentPort.emit('message', { data })); require(process.argv[1]);";
  const filho = spawn(process.execPath, ['-e', calco, path.join(__dirname, '../../electron/workers/aperto.cjs')], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const saiu = once(filho, 'exit').then(([codigo, sinal]) => { throw new Error(`o aperto saiu antes da resposta: ${codigo} ${sinal}\n${raiz('dmesg | tail -40')}`); });
  saiu.catch(() => { /* sair depois da resposta é o normal */ });
  await once(filho, 'spawn');
  return { pid: filho.pid, encerrar: () => filho.kill(), pedir: (dados) => { filho.send(dados); return Promise.race([saiu, demorou(filho.pid), once(filho, 'message').then(([r]) => r)]); } };
}

/** O que o processo preso está fazendo, visto pelo sistema: sem isto, um travamento vira só "o tempo acabou". */
async function demorou(pid) {
  await espera(20000, null, { ref: false });
  const grupo = `/sys/fs/cgroup${ler(`/proc/${pid}/cgroup`).split('::')[1]}`;
  throw new Error(`o aperto não respondeu\n${raiz(`grep -E 'State|VmRSS|VmSwap' /proc/${pid}/status; cat /proc/${pid}/stack /proc/swaps /sys/block/zram0/mm_stat; cd ${grupo} && grep . memory.current memory.max memory.swap.current memory.swap.max memory.events memory.pressure; dmesg | tail -40; true`)}`);
}

async function principal() {
  assert.notEqual(process.getuid(), 0, 'o app não roda como root: só a casca');
  const antigas = montarZram();
  for (let i = 0; process.env.VEZES && i < Number(process.env.VEZES); i += 1) { const a = createAperto({ fs: fs.promises, run, memoria, abrir: abrirAperto }); raiz(`echo ${i % 2 ? 7 : 0} > ${MGLRU}; echo ${i % 4} > ${CLUSTER}`); const c = performance.now(); const r = await a.medir(1500).catch((e) => { console.log(i, String(e.message)); return null; }); console.log(i, r, Math.round(performance.now() - c)); }
  const aperto = createAperto({ fs: fs.promises, run, memoria, abrir: abrirAperto });
  const criar = (mesa) => createAjustesLinux({ fs: fs.promises, run, mesa, memoria, aperto, gamemode: { tem: () => false, soltar: async () => true }, pasta: os.homedir(), achar: linuxTool });
  try {
    assert.equal(await aperto.pode(), true, 'dá para medir a memória apertada sem root');
    const uma = abrirMesa();
    const ajustes = criar(uma);
    const lido = await ajustes.ler();
    console.log('este PC:', JSON.stringify(lido));
    for (const id of ['mglru', 'pagecluster', 'zramtipo']) assert.ok(lido[id], `faltou ${id}`);
    const antes = { mglru: ler(MGLRU), cluster: ler(CLUSTER), trocas: trocas(), tipo: ler('/sys/block/zram0/comp_algorithm') };

    assert.deepEqual(await uma.abrir(), { ok: true, motivo: '' });
    await assert.rejects(uma.poe('/etc/hostname', 'x'), (e) => e.motivo === 'fora');
    const base = await ajustes.comecar();
    for (const [id, atual] of Object.entries(base)) {
      for (const valor of lido[id].values.filter((v) => v !== atual)) {
        await ajustes.aplicar(id, valor);
        assert.equal((await ajustes.ler())[id].current, valor, id);
        if (['mglru', 'pagecluster', 'zramtipo'].includes(id)) {
          const { porMs } = await aperto.medir(1500);
          console.log(`${id} = ${valor}: ${porMs.toFixed(1)} páginas por ms`);
          assert.ok(porMs > 0);
        }
      }
    }
    assert.match(ler('/sys/block/zram0/comp_algorithm'), /\[zstd\]/);
    assert.ok(Number(ler('/sys/block/zram0/mm_stat').split(/\s+/)[0]) >= 0);
    assert.equal(await ajustes.voltar(), true, 'a volta confere');
    assert.deepEqual({ mglru: ler(MGLRU), cluster: ler(CLUSTER), trocas: trocas(), tipo: ler('/sys/block/zram0/comp_algorithm') }, antes);

    // O Nexo cai no meio: ninguém pede a volta, e ela acontece.
    await ajustes.aplicar('pagecluster', 0);
    await ajustes.aplicar('zramtipo', 1);
    filhos[0].stdin.destroy();
    await once(filhos[0], 'close');
    assert.deepEqual({ mglru: ler(MGLRU), cluster: ler(CLUSTER), trocas: trocas(), tipo: ler('/sys/block/zram0/comp_algorithm') }, antes);
    assert.equal(raiz(`ls -d ${ANOTACOES} 2>/dev/null || echo limpo`).trim(), 'limpo');

    // Adotar fica guardado para o próximo início; desfazer tira.
    const duas = abrirMesa();
    const outros = criar(duas);
    await duas.abrir();
    await outros.comecar();
    const itens = await outros.adotar({ pagecluster: 0, zramtipo: 1 });
    await duas.fechar();
    assert.equal(ler(CLUSTER), '0');
    assert.match(ler(GUARDADO), new RegExp(`^w ${CLUSTER} - - - - 0$`, 'm'));
    raiz(`echo 2 > ${CLUSTER}; systemd-tmpfiles --create ${GUARDADO}`);
    assert.equal(ler(CLUSTER), '0', 'o systemd aplica no início');
    assert.equal(await outros.mudou(itens), false);
    await duas.abrir();
    await outros.desfazer(itens);
    await duas.fechar();
    assert.equal(ler(CLUSTER), antes.cluster);
    assert.equal(ler('/sys/block/zram0/comp_algorithm'), antes.tipo);
    assert.equal(fs.existsSync(GUARDADO), false);
    console.log('tudo mudou, foi medido e voltou');
  } finally {
    raiz('swapoff /dev/zram0; echo 1 > /sys/block/zram0/reset; true');
    for (const nome of antigas) raiz(`swapon ${nome}`);
  }
}

principal().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
