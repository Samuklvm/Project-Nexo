/*
 * Conversa com o serviço NexoBroker instalado de verdade (só no CI, .github/workflows/privilege-host.yml).
 *   node servico-real.cjs aceito     quem roda é a cópia do node no lugar do Nexo: tudo tem que funcionar
 *   node servico-real.cjs recusado   quem roda é outro programa ou outra pessoa: nada pode ser atendido
 *   node servico-real.cjs dns <n>    troca e devolve o DNS da placa n
 */
const assert = require('node:assert/strict');
const net = require('node:net');
const { execFile, execFileSync } = require('node:child_process');
const { CHAVE, createBroker, comBroker } = require('../../electron/broker/broker-client.cjs');
const { createManutencao } = require('../../electron/broker/manutencao.cjs');
const { createLeituras } = require('../../electron/broker/leituras.cjs');
const { TWEAKS } = require('../../electron/system-scan.cjs');
const REG = `${process.env.SystemRoot}\\System32\\reg.exe`;
const POWERSHELL = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;

const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const broker = createBroker({ net, run });
const semUac = async (task) => { throw new Error(`${task} caiu no UAC`); };
const elevar = comBroker({ broker, elevate: semUac, registrar: console.log });
const ler = (key, name) => { try { return execFileSync(REG, ['query', `HKLM\\${key}`, '/v', name, '/reg:64'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return null; } };

const MODOS = {
  async aceito() {
    const status = await broker.status();
    console.log(status);
    assert.equal(status.ligado, true, status.motivo);
    // Um ajuste de DWORD com uma entrada só, em Policies (não muda nada num servidor de teste).
    const tweak = TWEAKS.find((t) => t.entries.length === 1 && t.entries[0].hive === 'HKLM' && t.entries[0].type === 'dword' && /Policies/.test(t.entries[0].key));
    const [{ key, name }] = tweak.entries;
    const gravar = (value) => elevar('registry-tweaks', { changes: [{ id: tweak.id, values: [value], revert: true }] });
    const inicio = Date.now();
    const r = await gravar(4294967295);
    console.log(tweak.id, r, `${Date.now() - inicio} ms`);
    assert.deepEqual([r.via, r.result.ok, r.result.failed], ['servico', true, []]);
    assert.match(ler(key, name), /0xffffffff/);
    await gravar(null);
    assert.equal(ler(key, name), null);
    assert.equal((await elevar('net-flush')).result.ok, true);
    console.log('ponto de restauração:', (await elevar('restore-point', { description: 'Nexo - teste' })).result);
    await assert.rejects(broker.pedir('registry-set', { changes: [{ id: 'x', values: [{ key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', name: 'x', value: 'calc' }] }] }), /fora do catálogo/);
    await assert.rejects(broker.pedir('cmd', { file: 'calc' }), /desconhecido/);
    // Leituras de administrador: saúde dos discos, BitLocker e telas azuis.
    const leituras = createLeituras({ broker });
    const saude = await leituras.saude();
    console.log('saúde:', JSON.stringify(saude, (k, v) => (k === 'hex' ? `${v.length} letras` : v)));
    assert.ok(saude?.discos.length >= 1 && saude.discos.every((d) => Number.isInteger(d.n)));
    const despejos = await leituras.telasAzuis();
    console.log('telas azuis:', despejos);
    assert.ok(Array.isArray(despejos));
    // Adiar o Windows Update e devolver: adiar duas vezes ainda volta ao que era antes da primeira.
    const UPDATE = ['SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings', 'PauseUpdatesExpiryTime'];
    const pausa = ler(...UPDATE);
    for (const horas of [1, 2]) {
      const { ate } = await leituras.adiarUpdate(horas);
      assert.ok(Math.abs(ate - Date.now() - horas * 3600e3) < 60e3, String(ate));
      assert.ok(ler(...UPDATE).includes(new Date(ate).toISOString().slice(0, 19)));
    }
    assert.equal(await leituras.desfazerUpdate(), true);
    assert.equal(ler(...UPDATE), pausa);
    assert.equal(await leituras.desfazerUpdate(), false, 'não há o que desfazer');
    await assert.rejects(broker.pedir('update-pause', { hours: 9 }), /inválida/);
    // O grupo de medição de FPS recebe só a conta de quem pediu.
    const noGrupo = () => execFileSync(POWERSHELL, ['-NoProfile', '-Command', "@(Get-LocalGroupMember -SID 'S-1-5-32-559' | Where-Object { $_.SID.Value -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }).Count"]).toString().trim();
    const estava = noGrupo();
    assert.equal((await elevar('perf-log-users', { action: 'add', sid: 'S-1-5-18' })).result.ok, true);
    assert.equal(noGrupo(), '1');
    assert.equal((await elevar('perf-log-users', { action: 'add' })).result.changed, false);
    if (estava === '0') { await elevar('perf-log-users', { action: 'remove' }); assert.equal(noGrupo(), '0'); }
    // Manutenção: sem a permissão que só a janela do Windows grava, nada começa; com ela, começa, para e acaba.
    const manutencao = createManutencao({ broker });
    assert.equal(status.sozinho, false);
    assert.match((await manutencao.rodar('sfc')).resumo, /permissão/);
    assert.ok(await leituras.temporizadores() >= 0);
    const SOZINHO = `HKLM\\SOFTWARE\\NexoDeviceCare\\Broker\\Sozinho`;
    execFileSync(REG, ['add', SOZINHO, '/v', status.conta, '/t', 'REG_DWORD', '/d', '1', '/f', '/reg:64']);
    assert.equal((await broker.status()).sozinho, true);
    const unidade = process.env.SystemDrive[0];
    const otimizada = await manutencao.rodar('otimizar-unidade', unidade);
    console.log('defrag:', otimizada);
    assert.ok(Number.isInteger(otimizada.code) && otimizada.resumo, 'o defrag terminou e disse algo');
    const sfc = manutencao.rodar('sfc');
    await new Promise((resolve) => { setTimeout(resolve, 6000); });
    await assert.rejects(broker.pedir('job-start', { tool: 'defrag', drive: unidade }), /já tem uma manutenção/);
    const uso = await manutencao.cpuUsada('sfc');
    console.log('CPU do sfc em 5 s:', uso);
    assert.ok(uso >= 0);
    assert.equal(await manutencao.parar(), true);
    assert.deepEqual(await sfc, { ok: false, cortada: true });
    await assert.rejects(broker.pedir('job-start', { tool: 'defrag', drive: 'C: /x' }), /unidade inválida/);
    await assert.rejects(broker.pedir('job-start', { tool: 'calc' }), /desconhecida/);
    await broker.pedir('solo-off');
    assert.equal((await broker.status()).sozinho, false);
    assert.match((await manutencao.rodar('sfc')).resumo, /permissão/);
    // Vários pedidos ao mesmo tempo: o serviço atende um por vez, e nenhum pode se perder.
    const juntos = await Promise.all(Array.from({ length: 8 }, () => broker.status()));
    assert.deepEqual(juntos.map((s) => s.ligado), Array(8).fill(true), JSON.stringify(juntos));
    // A chave privada do serviço não se lê, nem como administrador.
    assert.equal(ler(`${CHAVE.slice(5)}\\Segredo`, 'Privada'), null);
  },
  async recusado() {
    const status = await broker.status();
    console.log(status);
    assert.equal(status.ligado, false);
  },
  async dns() {
    const ifIndex = Number(process.argv[3]);
    const servidores = () => execFileSync(POWERSHELL, ['-NoProfile', '-Command', `(Get-DnsClientServerAddress -InterfaceIndex ${ifIndex} -AddressFamily IPv4).ServerAddresses -join ','`]).toString().trim();
    const antes = servidores();
    const troca = await elevar('net-dns', { ifIndex, servers: ['1.1.1.1', '1.0.0.1'] });
    assert.equal(troca.result.ok, true, troca.result.note);
    assert.equal(servidores(), '1.1.1.1,1.0.0.1');
    assert.equal((await elevar('net-dns', { ifIndex, reset: true })).result.ok, true);
    console.log({ antes, depois: servidores() });
    assert.equal(servidores(), antes);
  }
};
MODOS[process.argv[2]]().then(() => console.log('ok:', process.argv[2])).catch((erro) => { console.error(erro); process.exit(1); });
