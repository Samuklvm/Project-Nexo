/*
 * A história do Windows Update num Windows de verdade (.github/workflows/sensor-host.yml):
 *   node sensor-host/testes/historico-real.cjs
 * Só leitura: o script da Imunidade roda como no app, e os nomes dos campos são conferidos com o que o próprio Windows
 * declara para cada evento (o idioma e a versão não mudam esses nomes).
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { streamScript } = require('../../electron/deep-scan.cjs');
const Update = require('../../electron/imunidade/windows-update.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exec = promisify(execFile);
const powershell = async (script) => (await exec(systemTool('powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })).stdout;
const definicoes = async (provedor, ids) => JSON.parse(await powershell(`ConvertTo-Json -Compress -InputObject @((Get-WinEvent -ListProvider '${provedor}').Events | Where-Object { @(${ids.join(',')}) -contains $_.Id } | ForEach-Object { @{ id = [int]$_.Id; canal = $_.LogLink.LogName; campos = $_.Template; texto = $_.Description } })`));

async function principal() {
  const doUpdate = await definicoes('Microsoft-Windows-WindowsUpdateClient', [19, 20, 43, 44]);
  for (const id of [19, 20, 43, 44]) {
    const versoes = doUpdate.filter((e) => e.id === id);
    assert.ok(versoes.some((e) => e.canal === 'System' && /name="updateTitle"/.test(e.campos)), `evento ${id}: ${JSON.stringify(versoes)}`);
  }
  assert.ok(doUpdate.some((e) => e.id === 20 && /name="errorCode"/.test(e.campos)), 'a falha traz o código');
  const daManutencao = await definicoes('Microsoft-Windows-TaskScheduler', Array.from({ length: 16 }, (_, i) => 800 + i));
  for (const e of daManutencao) console.log(e.id, e.canal, String(e.texto).slice(0, 160));
  const acorda = daManutencao.find((e) => e.id === 808);
  assert.equal(acorda?.canal, 'Microsoft-Windows-TaskScheduler/Maintenance');
  assert.match(acorda.texto, /wake/i, 'o 808 é o pedido para acordar o PC');

  let linha = null;
  await streamScript({ spawnFn: spawn, script: Update.HISTORICO_SCRIPT, env: {}, timeoutMs: 120000, onLine: (l) => { if (l.trim().startsWith('{')) linha = l; } }).done;
  const cru = JSON.parse(linha);
  const lido = Update.interpretar(cru);
  console.log('eventos crus:', JSON.stringify(cru.wu).slice(0, 700));
  console.log('eventos:', JSON.stringify(lido.eventos.slice(0, 5)), 'acordam:', lido.acordam);
  assert.ok('wu' in cru && 'manutencao' in cru);
  const cbs = await Update.lerCbs(path.join(process.env.SystemRoot, 'Logs', 'CBS', 'CBS.log'));
  console.log('erros no CBS.log:', cbs.length, JSON.stringify(cbs.slice(-3)));
  assert.ok(cbs.every((e) => e.at > 0 && /^0x[0-9a-f]{8}$/.test(e.codigo)));
}
principal().then(() => { console.log('ok'); process.exit(0); }, (erro) => { console.error(erro); process.exit(1); });
