/*
 * O aviso do Windows Update num Windows de verdade (.github/workflows/sensor-host.yml):
 *   npm run build:sensors && node sensor-host/testes/atualizacao-real.cjs
 * Nada é instalado: um evento 19 é escrito no registro do sistema com o nome do Windows Update (pede administrador, só no
 * CI), e o teste confere que o coletor avisa na hora e que a leitura direta do registro acha o mesmo evento.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const Guardiao = require('../../electron/system/drift-guardian.cjs');
const Scan = require('../../electron/system-scan.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exec = promisify(execFile);
const powershell = async (script) => (await exec(systemTool('powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true })).stdout;
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function ate(condicao, ms, oQue) {
  for (const limite = Date.now() + ms; Date.now() < limite; await espera(50)) if (condicao()) return;
  throw new Error(`não aconteceu em ${ms} ms: ${oQue}`);
}

async function principal() {
  const inicio = Date.now() - 5000;
  const linhas = [];
  const guarda = createWinEvents({ exe: path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe') }).abrir({ atual: true, aoLer: (l) => linhas.push({ ...l, chegou: Date.now() }) });
  await ate(() => linhas.length, 15000, 'a resposta do coletor');
  assert.equal(linhas[0].ok, true, 'a assinatura do registro foi aceita sem administrador a mais');

  await powershell("Write-EventLog -LogName System -Source 'Microsoft-Windows-WindowsUpdateClient' -EventId 19 -EntryType Information -Message 'Teste do Nexo'");
  await ate(() => linhas.some((l) => l.id === 19), 15000, 'o aviso do evento 19');
  const aviso = linhas.find((l) => l.id === 19);
  console.log('aviso:', JSON.stringify(aviso));
  assert.equal(Guardiao.evento(aviso).tipo, 'instalou');
  guarda.fechar();

  const cru = await powershell(Guardiao.SCRIPT(inicio));
  console.log('leitura direta:', cru.slice(0, 400));
  assert.ok(Guardiao.interpretar(JSON.parse(cru)).some((e) => e.tipo === 'instalou'), 'a leitura direta acha o mesmo evento');
  assert.deepEqual(JSON.parse(await powershell(Guardiao.SCRIPT(Date.now() + 60000))), [], 'sem eventos, a lista vem vazia');

  const { build } = Scan.interpret(JSON.parse(await powershell(Scan.readScript())));
  console.log('versão do Windows:', build);
  assert.match(build, /^\d{5}\.\d+$/);
}
principal().then(() => { console.log('ok'); process.exit(0); }, (erro) => { console.error(erro); process.exit(1); });
