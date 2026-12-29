/*
 * A marca de prioridade (DSCP) nos pacotes de um jogo, num Windows de verdade (só no CI): node dscp-real.cjs
 * Um programa de mentira manda pacotes, e o próprio Windows (pktmon) mostra com que marca eles saíram pela placa.
 */
'use strict';
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SYSTEM32 = path.join(process.env.SystemRoot, 'System32');
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const PKTMON = path.join(SYSTEM32, 'PktMon.exe');
const PORTA = 39999;
const pasta = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nexo-dscp-'));
const jogo = path.join(pasta, 'nexo-jogo.exe');
const ps = (comando) => { try { return execFileSync(POWERSHELL, ['-NoProfile', '-Command', comando]).toString().trim(); } catch (erro) { return `ERRO ${String(erro.stderr || erro.message).slice(0, 300)}`; } };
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

fs.copyFileSync(process.execPath, jogo);
const CHAVE = "'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\QoS'";
const criar = (extra = '') => ps(`New-NetQosPolicy -Name 'Nexo - nexo-jogo.exe' -AppPathNameMatchCondition 'nexo-jogo.exe' -DSCPAction 46 -NetworkProfile All -IPProtocolMatchCondition Both ${extra} -ErrorAction Stop | Out-String`);
const tirar = (extra = '') => ps(`Get-NetQosPolicy ${extra} -ErrorAction SilentlyContinue | Where-Object Name -like 'Nexo - *' | Remove-NetQosPolicy -Confirm:$false`);
console.log(ps("(Get-CimInstance Win32_ComputerSystem).PartOfDomain; Get-NetConnectionProfile | Out-String; Get-NetQosPolicy | Out-String; Get-NetAdapterBinding -ComponentID ms_pacer | Out-String"));
medir('antes');
console.log(criar()); medir('regra, sem a chave');
console.log(ps("reg query HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\QoS /s"));
ps(`New-Item -Path ${CHAVE} -Force | Out-Null; New-ItemProperty -LiteralPath ${CHAVE} -Name 'Do not use NLA' -PropertyType String -Value '1' -Force | Out-Null`);
medir('chave posta depois da regra');
tirar(); console.log(criar()); medir('regra refeita com a chave');
ps('gpupdate /target:computer /force'); medir('depois do gpupdate');
tirar(); medir('regra tirada');
console.log(criar('-PolicyStore ActiveStore')); medir('regra só na memória'); tirar('-PolicyStore ActiveStore');
ps(`Remove-Item -Path ${CHAVE} -Recurse -Force`);
