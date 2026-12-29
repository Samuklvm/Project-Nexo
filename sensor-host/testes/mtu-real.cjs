/*
 * Pacotes que não podem ser divididos num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/mtu-real.cjs
 * A nuvem do GitHub não deixa ping sair: aqui se confere a resposta do próprio Windows e a troca do tamanho, com volta. O
 * buraco de verdade é provado no Linux (tests/helpers/mtu-real.cjs), com a mesma procura.
 */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { netMtuBody } = require('../../electron/elevate.cjs');
const { PUBLIC } = require('../../electron/net/auto-dns.cjs');
const { createMtu, criarEnvio, sondarPeloColetor } = require('../../electron/net/mtu-qos.cjs');
const { createNetDoctor } = require('../../electron/net-doctor.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const POWERSHELL = systemTool('powershell');
const ps = (texto) => execFileSync(POWERSHELL, ['-NoProfile', '-Command', texto], { encoding: 'utf8' }).trim();
const sondar = sondarPeloColetor(async (args) => execFileSync(path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe'), args, { encoding: 'utf8', windowsHide: true, timeout: 20000 }));
const DESTINO = PUBLIC.cloudflare.v4[0];

function trocar(args) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-mtu-'));
  const saida = path.join(pasta, 'saida.json');
  const roteiro = path.join(pasta, 'mtu.ps1');
  fs.writeFileSync(roteiro, `\ufeff$NexoOut = '${saida}'\n${netMtuBody(args)}`);
  execFileSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', roteiro]);
  return JSON.parse(fs.readFileSync(saida, 'utf8').replace(/^\ufeff/, ''));
}

async function principal() {
  const medico = createNetDoctor({ dns: require('node:dns'), net: require('node:net'), https: require('node:https'), os, fs: fs.promises, runPowerShell: async (script) => ({ stdout: ps(script) }) });
  const { ifIndex, mtu } = await medico.systemInfo();
  console.log({ mtu });
  assert.ok(Number.isInteger(mtu) && mtu >= 1280);
  assert.deepEqual(await sondar('127.0.0.1', [1280, 1500]), ['ok', 'ok']); // NOSONAR: este PC
  console.log('internet:', await sondar(DESTINO, [1280, mtu, mtu + 1]));
  assert.equal((await sondar(DESTINO, [mtu + 1]))[0], 'grande', 'o próprio Windows avisa o que não cabe na placa');
  console.log('procura inteira:', await createMtu({ sondar, enviar: criarEnvio({ https: require('node:https'), url: 'https://speed.cloudflare.com/__up' }) }).medir(mtu, [PUBLIC.cloudflare.v4[0], PUBLIC.google.v4[0]]));
  try {
    assert.equal(trocar({ ifIndex, mtu: 1400 }).ok, true);
    assert.equal((await medico.systemInfo()).mtu, 1400);
    assert.equal((await sondar(DESTINO, [1401]))[0], 'grande');
  } finally { assert.equal(trocar({ ifIndex, mtu }).ok, true); }
  assert.equal((await medico.systemInfo()).mtu, mtu);
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
