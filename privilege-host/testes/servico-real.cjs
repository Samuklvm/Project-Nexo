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
const { TWEAKS } = require('../../electron/system-scan.cjs');

const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const broker = createBroker({ net, run });
const semUac = async (task) => { throw new Error(`${task} caiu no UAC`); };
const elevar = comBroker({ broker, elevate: semUac, registrar: console.log });
const ler = (key, name) => { try { return execFileSync('reg', ['query', `HKLM\\${key}`, '/v', name, '/reg:64'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return null; } };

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
    // Dois pedidos ao mesmo tempo: o serviço atende um por vez, e o segundo não pode se perder.
    const juntos = await Promise.all([broker.status(), broker.status(), broker.status()]);
    assert.deepEqual(juntos.map((s) => s.ligado), [true, true, true], JSON.stringify(juntos));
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
    const servidores = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-DnsClientServerAddress -InterfaceIndex ${ifIndex} -AddressFamily IPv4).ServerAddresses -join ','`]).toString().trim();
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
