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
const { createMesa } = require('../../electron/linux/mesa.cjs');
const { createAjustesLinux } = require('../../electron/linux/ajustes-lab.cjs');
const { createMemoriaLinux, MGLRU, CLUSTER } = require('../../electron/linux/zram-mglru.cjs');
const { createAperto } = require('../../electron/linux/aperto.cjs');
const { GUARDADO, ANOTACOES, RECEITA_DO_ZRAM } = require('../../electron/linux/mesa-casca.cjs');
const { linuxTool } = require('../../electron/system-path.cjs');

const run = async (exe, args) => { try { return { code: 0, stdout: execFileSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status ?? -1, stdout: String(e.stdout || '') }; } };
const raiz = (texto) => execFileSync('/usr/bin/sudo', ['sh', '-c', texto], { encoding: 'utf8' });
const ler = (arquivo) => fs.readFileSync(arquivo, 'utf8').trim();
const trocas = () => ler('/proc/swaps').split('\n').slice(1).map((l) => l.split(/\s+/).filter((_, i) => i !== 3).join(' '));

const filhos = [];
const abrirMesa = () => createMesa({ exe: (nome) => `/usr/bin/${nome}`, spawnFn: (_pkexec, args, o) => { const f = spawn('/usr/bin/sudo', args.slice(1), o); filhos.push(f); return f; } });

/** Zera o zram0. O udev abre todo disco que acabou de mudar, e o Linux recusa zerar enquanto isso: insiste por 10 s. */
const LIMPAR = 'n=0; until (echo 1 > /sys/block/zram0/reset) 2>/dev/null; do n=$((n+1)); [ $n -lt 100 ] || { echo "zram0 preso" >&2; exit 1; }; sleep 0.1; done';
/** Prepara a troca comprimida e desliga a que o runner traz em disco. Devolve o que ligar de novo no fim. */
function montarZram() {
  const antigas = ler('/proc/swaps').split('\n').slice(1).map((l) => l.split(/\s+/)[0]);
  for (const nome of antigas) raiz(`swapoff ${nome}`);
  raiz(`[ -e /sys/block/zram0 ] || cat /sys/class/zram-control/hot_add; ${LIMPAR}; echo lz4 > /sys/block/zram0/comp_algorithm; echo 2G > /sys/block/zram0/disksize; mkswap /dev/zram0 >/dev/null; swapon -p 100 /dev/zram0`);
  return antigas;
}

const compressao = () => /\[([^[\]]+)\]/.exec(ler('/sys/block/zram0/comp_algorithm'))[1];
/** O que o sistema faz a cada início: o zram-generator lê as receitas e monta a memória comprimida. */
const iniciar = () => raiz(`systemctl stop dev-zram0.swap systemd-zram-setup@zram0.service 2>/dev/null; swapoff /dev/zram0 2>/dev/null; ${LIMPAR}
  systemctl daemon-reload && systemctl start systemd-zram-setup@zram0.service && systemctl start dev-zram0.swap && udevadm settle`);
/** Onde o zram-generator monta a memória, a troca adotada continua no próximo início, e desfazer não deixa rastro. */
async function noProximoInicio(criar) {
  const receita = '/etc/systemd/zram-generator.conf';
  const antiga = raiz(`cat ${receita} 2>/dev/null || true`);
  raiz(`printf '[zram0]\\nzram-size = 1024\\ncompression-algorithm = lz4\\nswap-priority = 100\\n' > ${receita}`);
  iniciar();
  assert.equal(compressao(), 'lz4');
  const mesa = abrirMesa();
  const ajustes = criar(mesa);
  await mesa.abrir();
  await ajustes.comecar();
  const itens = await ajustes.adotar({ zramtipo: 1 });
  await mesa.fechar();
  console.log(itens, raiz(`cat ${RECEITA_DO_ZRAM}`));
  iniciar();
  assert.equal(compressao(), 'zstd', 'continua depois de reiniciar');
  assert.equal(await ajustes.mudou(itens), false);
  await mesa.abrir();
  await ajustes.desfazer(itens);
  await mesa.fechar();
  assert.equal(compressao(), 'lz4');
  assert.equal(fs.existsSync(path.dirname(RECEITA_DO_ZRAM)), false);
  iniciar();
  assert.equal(compressao(), 'lz4', 'o próximo início volta a ser o de antes');
  raiz(`systemctl stop dev-zram0.swap systemd-zram-setup@zram0.service; ${antiga ? `printf %s '${antiga.replaceAll("'", '')}' > ${receita}` : `rm -f ${receita}`}; systemctl daemon-reload`);
}

const memoria = createMemoriaLinux({ fs: fs.promises });
/** O mesmo trabalho do app, num processo comum do Node no lugar do utilityProcess. */
async function abrirAperto() {
  const calco = "const { EventEmitter } = require('node:events'); process.parentPort = Object.assign(new EventEmitter(), { postMessage: (m) => process.send(m) }); process.on('message', (data) => process.parentPort.emit('message', { data })); require(process.argv[1]);";
  const filho = spawn(process.execPath, ['-e', calco, path.join(__dirname, '../../electron/workers/aperto.cjs')], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const saiu = once(filho, 'exit').then(([codigo, sinal]) => { throw new Error(`o aperto saiu antes da resposta: ${codigo} ${sinal}\n${raiz('dmesg | tail -40')}`); });
  saiu.catch(() => { /* sair depois da resposta é o normal */ });
  await once(filho, 'spawn');
  return { pid: filho.pid, encerrar: () => filho.kill('SIGKILL'), pedir: (dados) => { filho.send(dados); return Promise.race([saiu, once(filho, 'message').then(([r]) => r)]); } };
}

async function principal() {
  assert.notEqual(process.getuid(), 0, 'o app não roda como root: só a casca');
  const antigas = montarZram();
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

    // Outro programa com o disco aberto (o udev faz isso sozinho, por um instante): espera; se ele não solta, volta como estava.
    for (const [segundos, aceita] of [[1, true], [9, false]]) {
      const abriu = Promise.withResolvers();
      const f = spawn('/usr/bin/sudo', ['sh', '-c', `exec 3< /dev/zram0; echo aberto; exec sleep ${segundos}`], { stdio: ['ignore', 'pipe', 'inherit'] });
      f.stdout.once('data', abriu.resolve);
      await abriu.promise;
      const solto = once(f, 'exit');
      const pedido = uma.zram('zram0', 'zstd');
      if (aceita) assert.equal(await pedido, 'zstd'); else await assert.rejects(pedido, (e) => e.motivo === 'ocupada');
      assert.equal(trocas().length, 1, 'a memória comprimida continua ligada');
      await solto;
      await uma.volta();
      assert.deepEqual({ trocas: trocas(), tipo: ler('/sys/block/zram0/comp_algorithm') }, { trocas: antes.trocas, tipo: antes.tipo });
    }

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
    await noProximoInicio(criar);
    console.log('tudo mudou, foi medido e voltou');
  } finally {
    raiz('swapoff /dev/zram0; echo 1 > /sys/block/zram0/reset; true');
    // Um runner que já traz a troca comprimida no zram0 fica sem ela: foi refeita no começo, e o tamanho antigo se perdeu.
    for (const nome of antigas.filter((n) => n !== '/dev/zram0')) raiz(`swapon ${nome}`);
  }
}

principal().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
