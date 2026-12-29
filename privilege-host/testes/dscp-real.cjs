/*
 * A marca de prioridade (DSCP) nos pacotes de um jogo, num Windows de verdade (só no CI): node dscp-real.cjs
 * Um programa de mentira manda pacotes, e o próprio Windows (pktmon) mostra com que marca eles saíram pela placa.
 */
'use strict';
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Actions = require('../../electron/optimizer-actions.cjs');
const { gameStateScript } = require('../../electron/optimizer-system.cjs');

const SYSTEM32 = path.join(process.env.SystemRoot, 'System32');
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const PKTMON = path.join(SYSTEM32, 'PktMon.exe');
const PORTA = 39999;
const pasta = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nexo-dscp-'));
const jogo = path.join(pasta, 'jogo-de-teste.exe');
const ps = (comando) => { try { return execFileSync(POWERSHELL, ['-NoProfile', '-EncodedCommand', Buffer.from(`$ProgressPreference = 'SilentlyContinue'; ${comando}`, 'utf16le').toString('base64')]).toString().trim(); } catch (erro) { return `ERRO ${String(erro.stderr || erro.message).slice(0, 300)}`; } };
const pktmon = (...args) => spawnSync(PKTMON, args, { encoding: 'utf8' }).stdout;

/** As marcas dos pacotes IPv4 da porta do teste numa captura pcapng: { '46': 20 }. */
function marcas(arquivo) {
  const tudo = fs.readFileSync(arquivo);
  const conta = {};
  for (let i = 0; i + 12 <= tudo.length; i += tudo.readUInt32LE(i + 4)) {
    if (tudo.readUInt32LE(i) !== 6) continue;
    const quadro = tudo.subarray(i + 28, i + 28 + tudo.readUInt32LE(i + 20));
    const ip = quadro.indexOf(Buffer.from([0x08, 0x00, 0x45])) + 2;
    if (ip < 2 || quadro[ip + 9] !== 17 || quadro.readUInt16BE(ip + 22) !== PORTA) continue;
    const dscp = quadro[ip + 1] >> 2;
    conta[dscp] = (conta[dscp] || 0) + 1;
  }
  return conta;
}

function medir(nome) {
  const etl = path.join(pasta, 'x.etl');
  const pcap = path.join(pasta, 'x.pcapng');
  for (const f of [etl, pcap]) fs.rmSync(f, { force: true });
  pktmon('filter', 'remove');
  pktmon('filter', 'add', 'nexo', '-t', 'UDP', '-p', String(PORTA));
  const comeco = pktmon('start', '--capture', '--comp', 'nics', '--pkt-size', '128', '--file-name', etl);
  spawnSync(jogo, ['-e', `const s=require('dgram').createSocket('udp4');let n=0;const t=setInterval(()=>{s.send('oi',${PORTA},'1.1.1.1');if(++n===20){clearInterval(t);setTimeout(()=>s.close(),200)}},20)`]);
  pktmon('stop');
  const conv = pktmon('etl2pcap', etl, '--out', pcap);
  const achadas = fs.existsSync(pcap) ? marcas(pcap) : `sem captura: ${comeco} ${conv}`;
  console.log(nome, JSON.stringify(achadas));
  return achadas;
}

/** Só esta marca apareceu, e a captura pegou quase todos os pacotes (o pktmon vê cada um em mais de um ponto). */
function so(achadas, marca) {
  assert.deepEqual(Object.keys(achadas), [String(marca)]);
  assert.ok(achadas[marca] >= 15, JSON.stringify(achadas));
}

fs.copyFileSync(process.execPath, jogo);
const JOGO = { name: 'Jogo', exe: jogo, exeName: 'jogo-de-teste.exe' };
const estado = () => JSON.parse(ps(gameStateScript(JOGO)));
/** O passo do "Otimizar este PC", como o lote com permissão roda. */
function passo(on, nla) {
  const mudanca = Actions.validateChange({ id: 'c1', kind: 'qos', exe: JOGO.exeName, on, nla, ...(on ? {} : { revert: true }) });
  const saida = ps(['$r = @{ done = @(); failed = @() }', ...Actions.BATCH_PRELUDE, Actions.batchStep(mudanca), '$r | ConvertTo-Json -Compress'].join('\n'));
  assert.deepEqual(JSON.parse(saida), { failed: [], done: ['c1'] }, saida);
}

const antes = estado();
console.log(antes);
assert.equal(antes.qos, false);
assert.equal(antes.alheia, false, 'um PC sem regra de ninguém');
so(medir('antes'), 0);
passo(true, antes.nla);
assert.equal(estado().qos, true);
so(medir('com a prioridade, sem reiniciar'), 46);
passo(false, antes.nla);
so(medir('desfeita'), 0);
assert.deepEqual(estado(), antes, 'o PC volta exatamente ao que era');
ps("New-NetQosPolicy -Name 'Da empresa' -IPDstPortMatchCondition 40000 -DSCPAction 10 -NetworkProfile All");
assert.equal(estado().alheia, true, 'quem já tem regra de rede fica como está');
ps("Remove-NetQosPolicy -Name 'Da empresa' -Confirm:$false");
console.log('ok');
