/*
 * A página de Drivers num Linux de verdade (roda no linux-helper.yml, como usuário comum): o lspci, o DKMS, o apt e o fwupd deste
 * PC. O fwupd traz um aparelho de teste dele (fwupd-tests) com firmware antigo, e o DKMS um módulo que ninguém compilou.
 */
'use strict';
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const { createLinuxEngine } = require('../../electron/drivers/linux-engine.cjs');
const { linuxTool } = require('../../electron/system-path.cjs');
const D = require('../../src/drivers.js');

const run = (programa, args, timeout) => new Promise((pronto) => {
  execFile(programa, args, { timeout, maxBuffer: 8 << 20 }, (erro, stdout) => pronto({ code: erro ? erro.code : 0, stdout, rodou: !erro || typeof erro.code === 'number' }));
});

(async () => {
  assert.notEqual(process.getuid(), 0, 'como usuário comum');
  const comeco = Date.now();
  const r = await createLinuxEngine({ run, readFile: fs.readFile, readDir: fs.readdir, tool: linuxTool, release: os.release }).ler();
  console.log(`leitura em ${Date.now() - comeco} ms`);
  console.dir(r, { depth: 5, maxArrayLength: 20 });
  assert.equal(r.kernel, os.release());
  assert.ok(r.pecas.length > 0 && r.pecas.every((p) => /^[0-9A-F]{4}:[0-9A-F]{4}$/.test(p.ids)), 'as peças do PC');
  assert.deepEqual(r.modulos.find((m) => m.nome === 'exemplo'), { nome: 'exemplo', versao: '1.0', neste: false, noNovo: r.kernelNovo ? false : null });
  assert.equal(r.firmware.estado, 'ok');
  const camera = r.firmware.aparelhos.find((a) => /Webcam/.test(a.nome));
  assert.ok(camera, 'o aparelho de teste do fwupd');
  assert.ok(camera.nova && camera.nova !== camera.versao, `firmware novo: ${camera.versao} → ${camera.nova}`);
  assert.equal(r.pacotes.gerenciador, 'apt');
  const pagina = D.build({ linux: r });
  const itens = pagina.groups.flatMap((g) => g.items);
  assert.equal(itens.find((x) => x.id === `lin-fw-${camera.id}`).state, 'update');
  assert.equal(itens.find((x) => x.id === 'lin-dkms-exemplo').state, r.trocado ? 'ok' : 'problem');
  console.log(itens.map((x) => `${x.state} | ${x.name} | ${x.installed?.version ?? '-'} → ${x.latest?.version ?? '-'} | ${x.comando ?? ''}`).join('\n'));
  console.log('drivers do Linux: ok');
})().catch((erro) => { console.error(erro); process.exit(1); });
