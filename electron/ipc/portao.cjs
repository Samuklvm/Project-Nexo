/*
 * Processo principal · drivers perigosos e o que se confere antes de instalar um driver (v0.11.21, item 60; regras em
 * electron/drivers/perigosos.cjs e electron/drivers/portao.cjs). nx.perigosos também atende a Imunidade.
 */
const { app, net } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { Worker } = require('worker_threads');
const BootGuard = require('../boot-guard.cjs');
const { createPerigosos } = require('../drivers/perigosos.cjs');
const { createPortao } = require('../drivers/portao.cjs');
const { downloadsDir } = require('../driver-download.cjs');
const { systemTool } = require('../system-path.cjs');
const { pecasDe } = require('../../src/drivers.js');

const WORKER = path.join(__dirname, '..', 'workers', 'drivers.cjs').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const MAX_BYTES = 120 * 1024 * 1024; // hoje a lista tem uns 36 MB (5 MB na rede)

module.exports = function instalar(nx) {
  async function baixar({ endereco, etag }) {
    const resposta = await net.fetch(endereco, { signal: nx.withTimeout(120000), headers: etag ? { 'If-None-Match': etag } : {} });
    if (resposta.status === 304) return { status: 304 };
    if (!resposta.ok || new URL(resposta.url).origin !== new URL(endereco).origin) throw new Error(`HTTP ${resposta.status}`);
    const partes = [];
    let total = 0;
    for await (const parte of resposta.body) {
      total += parte.length;
      if (total > MAX_BYTES) throw new Error('grande');
      partes.push(parte);
    }
    const bytes = new Uint8Array(total);
    let onde = 0;
    for (const parte of partes) { bytes.set(parte, onde); onde += parte.length; }
    return { status: 200, bytes, etag: resposta.headers.get('etag') };
  }
  const resumir = (bytes) => new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { perigosos: bytes }, transferList: [bytes.buffer] });
    worker.once('message', ({ ok, valor, erro }) => { worker.terminate().catch(() => {}); if (ok) resolve(valor); else reject(new Error(erro)); });
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('fechou')));
  });
  nx.perigosos = createPerigosos({
    baixar, resumir, fs, path, pasta: () => app.getPath('userData'), porque: () => nx.guarda.porque('drivers-perigosos'),
    coletor: async (args) => (await nx.runCode(nx.coletor, args, 120000)).stdout
  });
  nx.portao = createPortao({
    fs, path, perigosos: nx.perigosos, rodar: nx.runCode, ferramenta: systemTool, pecasDe, pnp: { ler: () => nx.pnp.ler() }, cartao: (id) => nx.cartaoDeDriver(id),
    pasta: () => path.join(path.dirname(downloadsDir(process.env, app.getPath('userData'), path)), 'driver-catalogs'),
    bitlocker: async () => (await BootGuard.check({ runPowerShell: nx.runPowerShellCode, bitlocker: nx.leituras.bitlocker })).bitlocker
  });
  /** A integridade da memória: o que a Imunidade já leu nesta abertura, ou uma pergunta curta ao Windows. */
  async function hvci() {
    const lido = nx.imunidade?.peek?.()?.drivers?.hvci;
    if (lido) return lido.running === true;
    const { stdout } = await nx.runPowerShellCode("$dg = Get-CimInstance -Namespace root\\Microsoft\\Windows\\DeviceGuard -ClassName Win32_DeviceGuard -ErrorAction Stop; if (@($dg.SecurityServicesRunning) -contains 2) { 'sim' } else { 'nao' }", 12000);
    return { sim: true, nao: false }[String(stdout || '').trim()] ?? null;
  }
  nx.registerIpcHandler('drivers:seals', async () => (process.platform === 'win32' ? nx.portao.selos({ hvci, malha: nx.flags?.valor('drivers.malha') !== false }) : {}));
};
