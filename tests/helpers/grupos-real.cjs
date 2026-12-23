/*
 * Os grupos do systemd num Linux de verdade, sem root (.github/workflows/linux-helper.yml): um programa de fundo ganha
 * menos processador do que outro igual, e no fim tudo volta. Roda dentro do systemd da pessoa:
 *   XDG_RUNTIME_DIR=/run/user/$(id -u) node tests/helpers/grupos-real.cjs
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { createCgroups } = require('../../electron/linux/cgroups-v2.cjs');
const { linuxTool } = require('../../electron/system-path.cjs');

const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const run = async (exe, args) => { try { return { code: 0, stdout: execFileSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { console.log(args.join(' '), '→', String(e.stderr).trim()); return { code: e.status ?? -1, stdout: '' }; } };
const grupo = (unidade) => `/sys/fs/cgroup/user.slice/user-${process.getuid()}.slice/user@${process.getuid()}.service/app.slice/${unidade}`;
// O systemd só cria o arquivo do peso quando alguém muda um: enquanto ele não existe, todos dividem por igual.
const PADRAO = { 'cpu.weight': '100', 'memory.high': 'max' };
const lerDo = (unidade, arquivo) => { try { return fs.readFileSync(`${grupo(unidade)}/${arquivo}`, 'utf8').trim(); } catch (e) { if (e.code === 'ENOENT' && fs.existsSync(grupo(unidade)) && PADRAO[arquivo]) return PADRAO[arquivo]; throw e; } };
const usado = (unidade) => Number(/usage_usec (\d+)/.exec(lerDo(unidade, 'cpu.stat'))[1]);

async function principal() {
  assert.notEqual(process.getuid(), 0, 'a prova é sem root');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-grupos-'));
  const abertos = [];
  /** Um programa que gasta um núcleo, no próprio grupo, preso ao núcleo 0 para disputar com o outro. */
  const abrir = (nome) => {
    const programa = path.join(pasta, nome);
    fs.symlinkSync('/bin/sh', programa); // o Linux dá ao processo o nome do atalho
    const unidade = `app-teste-${nome}-${process.pid}.scope`;
    abertos.push(spawn(linuxTool('systemd-run'), ['--user', '--scope', '--slice=app.slice', `--unit=${unidade}`, linuxTool('taskset'), '-c', '0', programa, '-c', 'while :; do :; done'], { stdio: 'ignore' }));
    return unidade;
  };
  let anotado = null;
  const cg = createCgroups({ fs: fs.promises, run, anotar: (l) => { anotado = l; } });
  try {
    assert.equal(await cg.disponivel(), true, 'o processador está liberado para a conta');
    const [fundo, jogo] = [abrir('dropbox'), abrir('jogo')];
    await esperar(1500);
    assert.equal(lerDo(fundo, 'cpu.weight'), '100');
    assert.equal(await cg.aliviar({ pid: 1 }), 1);
    await esperar(300);
    assert.equal(lerDo(fundo, 'cpu.weight'), '20');
    assert.equal(lerDo(jogo, 'cpu.weight'), '100', 'só quem é de fundo');
    const antes = [usado(fundo), usado(jogo)];
    await esperar(4000);
    const [doFundo, doJogo] = [usado(fundo) - antes[0], usado(jogo) - antes[1]];
    console.log(`em 4 s no mesmo núcleo: fundo ${Math.round(doFundo / 1000)} ms, jogo ${Math.round(doJogo / 1000)} ms`);
    assert.ok(doJogo > doFundo * 3, 'o jogo passa na frente');

    // O Nexo caiu: outro abre, com a lista guardada, e devolve.
    await createCgroups({ fs: fs.promises, run }).devolver(structuredClone(anotado));
    await esperar(300); // o systemd grava logo depois de responder
    assert.equal(lerDo(fundo, 'cpu.weight'), '100');
    assert.equal(await cg.devolver(), 1);
    assert.deepEqual(anotado, []);

    // Com pouca memória livre, o teto entra e sai.
    const semMemoria = createCgroups({ fs: { ...fs.promises, readFile: (a, c) => (a === '/proc/meminfo' ? Promise.resolve('MemTotal: 100 kB\nMemAvailable: 5 kB\n') : fs.promises.readFile(a, c)) }, run });
    await semMemoria.aliviar({ pid: 1 });
    await esperar(300);
    console.log('teto:', lerDo(fundo, 'memory.high'));
    assert.match(lerDo(fundo, 'memory.high'), /^\d+$/);
    await semMemoria.devolver();
    await esperar(300);
    assert.deepEqual([lerDo(fundo, 'memory.high'), lerDo(fundo, 'cpu.weight')], ['max', '100']);

    // Por que a volta escreve 100 em vez de limpar o campo.
    const mudar = async (peso) => { await run(linuxTool('systemctl'), ['--user', 'set-property', '--runtime', fundo, `CPUWeight=${peso}`]); await esperar(500); return lerDo(fundo, 'cpu.weight'); };
    console.log('peso 20:', await mudar(20), '| campo vazio:', await mudar(''), '| peso 100:', await mudar(100));
  } finally {
    for (const nome of ['dropbox', 'jogo']) await run(linuxTool('systemctl'), ['--user', 'stop', `app-teste-${nome}-${process.pid}.scope`]);
    for (const filho of abertos) filho.kill();
    fs.rmSync(pasta, { recursive: true, force: true });
  }
  console.log('ok');
}

principal().catch((erro) => { console.error(erro); process.exit(1); });
