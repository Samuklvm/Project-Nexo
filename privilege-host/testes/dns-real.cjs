/*
 * O DNS de uma placa, num Windows de verdade (só no CI): node dns-real.cjs <índice da placa>
 * Pelo serviço e pelo PowerShell, a troca liga a criptografia (DoH) para os servidores certos, e desfazer não deixa nada.
 */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFile, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createBroker, comBroker } = require('../../electron/broker/broker-client.cjs');
const { netDnsBody } = require('../../electron/elevate.cjs');
const { createNetDoctor } = require('../../electron/net-doctor.cjs');
const { PUBLIC, naoMexer, servidores } = require('../../electron/net/auto-dns.cjs');
const { createDoh } = require('../../electron/net/doh.cjs');

const POWERSHELL = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
const placa = Number(process.argv[2]);
const ps = (comando) => execFileSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', comando]).toString().trim();
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const elevar = comBroker({ broker: createBroker({ net, run }), elevate: async (task) => { throw new Error(`${task} caiu no UAC`); }, registrar: console.log });

const emUso = () => ps(`(Get-DnsClientServerAddress -InterfaceIndex ${placa} -AddressFamily IPv4).ServerAddresses -join ','`);
/** Os servidores com criptografia nesta placa, como o Windows guarda: "Doh/1.1.1.1=5". */
const cripto = () => ps(String.raw`
$onde = "HKLM:\SYSTEM\CurrentControlSet\Services\Dnscache\InterfaceSpecificParameters\$((Get-NetAdapter -InterfaceIndex ${placa}).InterfaceGuid)\DohInterfaceSettings"
@(Get-ChildItem -LiteralPath $onde -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.GetValueNames().Count } | ForEach-Object { "$($_.PSParentPath -replace '.*\\')/$($_.PSChildName)=$($_.GetValue('DohFlags'))" } | Sort-Object) -join ' '`);
/** Nomes novos, e com quem o Windows abriu conexão criptografada por causa deles. */
const perguntas = () => ps(String.raw`
Clear-DnsClientCache
$n = @('www.microsoft.com', 'www.wikipedia.org', 'www.mozilla.org', 'www.debian.org' | Where-Object { Resolve-DnsName $_ -Type A -DnsOnly -ErrorAction SilentlyContinue }).Count
$c = @(Get-NetTCPConnection -RemotePort 443 -ErrorAction SilentlyContinue | Where-Object { $_.RemoteAddress -in '${PUBLIC.cloudflare.v4[0]}', '${PUBLIC.google.v4[0]}' } | ForEach-Object { "$($_.RemoteAddress) $((Get-Process -Id $_.OwningProcess).ProcessName)" }) -join ', '
"$n de 4 nomes; conexões na 443: $c"`);

function semServico(args) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-dns-'));
  const saida = path.join(pasta, 'saida.json');
  const roteiro = path.join(pasta, 'dns.ps1');
  fs.writeFileSync(roteiro, `\ufeff$NexoOut = '${saida}'\n${netDnsBody(args)}`);
  execFileSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', roteiro]);
  return JSON.parse(fs.readFileSync(saida, 'utf8').replace(/^\ufeff/, ''));
}

async function principal() {
  const medico = createNetDoctor({ dns: require('node:dns'), net, https, os, fs: fs.promises, runPowerShell: async (script) => ({ stdout: ps(script) }) });
  const info = await medico.systemInfo();
  console.log({ empresa: info.empresa, virtual: info.virtual, gateway: Boolean(info.gateway), dns: info.dnsV4?.length, naoMexer: naoMexer(info) });
  assert.equal(info.empresa, false);
  const doh = createDoh({ https, randomBytes: crypto.randomBytes });
  for (const [id, { doh: url }] of Object.entries(PUBLIC)) console.log('DoH', id, await doh(url, ['www.google.com', 'www.youtube.com', 'www.wikipedia.org']));

  const antes = emUso();
  assert.equal(cripto(), '');
  const servers = servidores();
  const conferirVolta = () => { assert.equal(emUso(), antes); assert.equal(cripto(), ''); };

  const troca = await elevar('net-dns', { ifIndex: placa, servers, doh: true });
  const peloServico = cripto();
  console.log('pelo serviço:', troca.result, emUso(), '|', peloServico, '|', perguntas());
  assert.equal((await elevar('net-dns', { ifIndex: placa, reset: true })).result.ok, true);
  conferirVolta();

  const outra = semServico({ ifIndex: placa, servers, doh: true });
  const peloPowerShell = cripto();
  console.log('sem o serviço:', outra, emUso(), '|', peloPowerShell, '|', perguntas());
  assert.equal(semServico({ ifIndex: placa, reset: true }).ok, true);
  conferirVolta();

  assert.deepEqual([troca.result.ok, troca.result.doh, outra.ok, outra.doh], [true, true, true, true]);
  assert.match(peloServico, /Doh\/1\.1\.1\.1=5 .*Doh6?\//); // NOSONAR: DNS público oficial
  assert.equal(peloPowerShell, peloServico);
}
principal().then(() => console.log('ok: dns'), (erro) => { console.error(erro); process.exit(1); });
