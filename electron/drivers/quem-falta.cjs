/*
 * Quem ainda precisa ser perguntado ao Catálogo da Microsoft (v0.11.21, item 57), depois do fabricante do PC e do Windows Update.
 *   paraOCatalogo({ devices, others, missing, latest }) → [{ key, hwids, compat, instalado }]
 *     peça sem driver    → quando nem o pacote do fabricante do PC nem o Windows Update têm um para ela
 *     peça com driver    → só quando o Windows Update está desligado ou não respondeu: aí o Catálogo responde no lugar dele
 * A chave da peça sem driver é a do cartão dela ("nome-código"); a das outras é "driver:" e o nome.
 */
'use strict';
const Oem = require('../../src/oem.js');

const SEM_DRIVER = 28;
const daMicrosoft = (d) => /^microsoft/i.test(d.provider || '');
const chaveDe = (d) => `driver:${d.name}`;

/** 'perguntando' enquanto não há resposta nenhuma; 'calado' quando está desligado, falhou ou nem existe aqui. */
function estadoDoWindows(wu) {
  if (wu?.at && !wu.erro) return 'respondeu';
  return wu?.pending ? 'perguntando' : 'calado';
}
const temArquivo = (peca, wu) => (wu?.drivers ?? []).some((o) => o.url && (peca.hwids ?? []).some((id) => id === o.hwid || Oem.hwidRank(id, o.hwid) > 0));

function paraOCatalogo({ devices = [], others = [], missing = [], latest = {} }) {
  const wu = latest.windowsUpdate;
  const estado = estadoDoWindows(wu);
  if (estado === 'perguntando') return [];
  const comDriver = estado === 'calado' && wu ? [...devices, ...others].filter((d) => d.cls !== 'DISPLAY' && !daMicrosoft(d)) : [];
  const orfas = missing.filter((m) => m.code === SEM_DRIVER);
  const cobertas = new Set(Oem.matchPackages([...orfas, ...comDriver], latest.oem?.packages || []).flatMap((m) => m.devices));
  const pedir = (d, key, instalado) => ({ key, hwids: d.hwids, compat: d.compat, instalado });
  return [
    ...orfas.filter((m) => !cobertas.has(m) && !temArquivo(m, wu)).map((m) => pedir(m, `${m.name}-${m.ids || ''}`, null)),
    ...comDriver.filter((d) => !cobertas.has(d)).map((d) => pedir(d, chaveDe(d), { nota: d.nota, version: d.version, date: d.date }))
  ];
}

module.exports = { paraOCatalogo };
