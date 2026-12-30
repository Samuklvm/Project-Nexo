/*
 * "Procurar de novo" e voltar ao driver anterior num Windows de verdade (.github/workflows/sensor-host.yml): guarda os pacotes de uma peça do próprio
 * PC do GitHub, do mesmo jeito que a instalação guarda, e reinstala o driver dela à força, com os mesmos scripts do app. O
 * Windows recusa a restauração comum desse mesmo pacote (código 259), e é por isso que a volta precisa da instalação forçada.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pacotesDas } = require('../../electron/drivers/anterior.cjs');
const { guardarAnterior, stampName } = require('../../electron/driver-backup.cjs');
const { TASKS } = require('../../electron/elevate/servicos-e-ajustes.cjs');
const { comoAdministrador, escolherPeca, ler } = require('./administrador.cjs');

async function principal() {
  // "Procurar de novo": o Windows aceita o pedido, e as peças que já funcionavam continuam funcionando.
  const antes = (await ler()).filter((a) => a.problema === 0).length;
  const procurou = await comoAdministrador(TASKS['driver-scan']());
  console.log('procurar de novo:', JSON.stringify(procurou));
  assert.deepEqual([procurou.ok, procurou.code], [true, 0]);
  const lista = await ler();
  assert.ok(lista.filter((a) => a.problema === 0).length >= antes, 'nenhuma peça parou');
  const deFora = lista.filter((a) => /^oem\d+\.inf$/i.test(String(a.inf)));
  console.log(deFora.map((a) => `${a.classe} | ${a.nome} | ${a.inf} | ${a.versao}`).join('\n') || 'nenhum driver de fora neste PC');
  const peca = escolherPeca(deFora);
  if (!peca) { console.log('Sem peça para testar aqui.'); return; }
  const infs = pacotesDas(lista, [peca.nome]);
  const root = path.join(await fs.realpath(os.tmpdir()), 'Nexo', 'Drivers anteriores');
  const dest = path.join(root, stampName(new Date()));
  await fs.mkdir(root, { recursive: true });
  await comoAdministrador(`${guardarAnterior({ dest, root, infs })}\n'{}' | Set-Content -LiteralPath $NexoOut -Encoding UTF8`);
  const guardados = (await fs.readdir(dest, { recursive: true })).filter((nome) => /\.inf$/i.test(nome));
  console.log(`${peca.nome}: ${infs.join(', ')} → ${guardados.join(', ')}`);
  assert.ok(guardados.length >= 1);
  const comum = await comoAdministrador(TASKS['driver-restore']({ dir: dest, root }));
  console.log('restauração comum:', JSON.stringify(comum));
  const inicio = Date.now();
  const volta = await comoAdministrador(TASKS['driver-rollback']({ dir: dest, root }));
  console.log(`volta (${Date.now() - inicio} ms):`, JSON.stringify(volta));
  assert.equal(volta.ok, true, volta.note);
  const depois = (await ler()).find((a) => a.nome === peca.nome);
  assert.deepEqual([depois.versao, depois.problema], [peca.versao, 0], 'a peça segue funcionando com o driver guardado');
}

principal().catch((erro) => { console.error(erro); process.exitCode = 1; });
