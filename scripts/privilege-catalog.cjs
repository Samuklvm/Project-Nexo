#!/usr/bin/env node
/*
 * Gera privilege-host/catalogo.json: a lista fechada do que o serviço com permissão de sistema aceita gravar em HKLM.
 * Sai do catálogo do Raio-X e do ajuste de IPv6 do diagnóstico de rede. Rode depois de mudar o catálogo;
 * tests/privilege-host.test.cjs falha se o arquivo ficar para trás.
 */
const fs = require('node:fs');
const path = require('node:path');
const { TWEAKS } = require('../electron/system-scan.cjs');
const { daRede } = require('../electron/snapshots/registro.cjs');

const ARQUIVO = path.join(__dirname, '..', 'privilege-host', 'catalogo.json');

function montar() {
  const entradas = [...TWEAKS.flatMap((tweak) => tweak.entries), ...daRede('preferir-ipv4')].filter((entry) => entry.hive === 'HKLM');
  const valores = new Map(entradas.map(({ key, name, type }) => [`${key}\n${name}`.toLowerCase(), { key, name, type: type === 'dword' ? 'dword' : 'sz' }]));
  const linhas = [...valores.values()].map((valor) => `    ${JSON.stringify(valor)}`);
  return `{\n  "gerado": "scripts/privilege-catalog.cjs",\n  "valores": [\n${linhas.join(',\n')}\n  ]\n}\n`;
}

module.exports = { ARQUIVO, montar };
if (require.main === module) { fs.writeFileSync(ARQUIVO, montar()); console.log(`catalogo.json: ${JSON.parse(montar()).valores.length} valores`); }
