/*
 * O arquivo .nexotrace (v0.11.20, item 42): uma travada da Caixa-Preta num JSON que dá para mandar a quem ajuda, sem nada
 * que diga de quem é o PC. Puro: quem chama lê a memória e grava o arquivo.
 *
 * Vai: as medidas segundo a segundo, as marcas, os sinais, as peças do PC e o nome do jogo e dos drivers.
 * Não vai: data e hora, nome do PC e da pessoa, pastas, números de série e os outros programas, que viram "programa 1",
 * "programa 2" (o mesmo programa tem sempre o mesmo número). Só os que costumam estar em toda investigação ficam.
 */
'use strict';

const FORMATO = 'nexotrace';
const VERSAO = 1;
const COLUNAS = Object.freeze(['s', 'fps', 'worstMs', 'cpu', 'gpu', 'dwmCpu', 'dwmGpu', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr', 'idadeSonda']);
/** Nestas marcas, "quem" é um driver, um núcleo ou uma geração de PCIe: não é programa da pessoa. */
const QUEM_E_PECA = new Set(['irq', 'driver-soma', 'irq-nucleo', 'softirq-disco', 'softirq-rede', 'softirq-outro', 'conexao-lenta', 'usb-lento']);
const CONHECIDOS = new Set(['audiodg', 'csrss', 'discord', 'dwm', 'explorer', 'gamebar', 'gamescope', 'lsass', 'medal', 'msi afterburner', 'msiafterburner', 'msmpeng', 'nvcontainer', 'nvidia app', 'nvidia overlay',
  'nvidia share', 'obs64', 'overwolf', 'presentmon', 'registry', 'rtss', 'searchindexer', 'services', 'steam', 'steamwebhelper', 'svchost', 'system', 'tiworker', 'wmiprvse', 'xorg']);
const DO_INCIDENTE = Object.freeze(['de', 'para', 'quadroMs', 'quadroHaMs', 'silencioMs', 'n']);

const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);
const semExe = (nome) => String(nome).trim().toLowerCase().replace(/\.exe$/, '');
/** Endereço de rede e número de série escritos corridos, como em enx001122aabbcc. */
const semNumeros = (texto) => texto.replace(/[0-9a-f]{12,64}/gi, '#');

/** linha: o que linhaDoTempo devolve. pc: { sistema, processador, nucleos, memoriaGb, placas }. redigir: o de scrubber.cjs. */
function montar({ linha, pc = {}, nexo = '', leia = '', redigir = String }) {
  const limpo = (v) => semNumeros(redigir(String(v))).slice(0, 120);
  const { dados: d, passos } = linha.cru;
  const outros = new Map();
  function quem(m) {
    if (m.quem === null || m.quem === undefined) return null;
    const nome = semExe(m.quem);
    if (QUEM_E_PECA.has(m.tipo) || nome.endsWith('.sys') || CONHECIDOS.has(nome)) return limpo(m.quem);
    if (d.nome && nome === semExe(d.nome)) return 'jogo';
    if (!outros.has(nome)) outros.set(nome, `programa ${outros.size + 1}`);
    return outros.get(nome);
  }
  const quais = COLUNAS.filter((c) => c === 's' || linha.linhas.some((l) => finito(l[c])));
  return {
    formato: FORMATO, versao: VERSAO, nexo, leia,
    pc: { sistema: limpo(pc.sistema || ''), processador: limpo(pc.processador || ''), nucleos: pc.nucleos ?? null, memoriaGb: pc.memoriaGb ?? null, placas: lista(pc.placas) },
    travada: { motivo: d.motivo, emJogo: d.jogo === true, jogo: d.nome ? limpo(d.nome) : null, ...Object.fromEntries(DO_INCIDENTE.filter((k) => finito(d[k])).map((k) => [k, d[k]])) },
    sinais: lista(d.sinais).map((s) => ({ id: s.id, valor: finito(s.valor) ? s.valor : null })),
    marcas: lista(d.marcas).map((m) => ({ tipo: m.tipo, antesMs: m.antesMs, vezes: m.vezes, valor: finito(m.valor) ? m.valor : null, quem: quem(m), comum: m.comum === true, exata: m.exata === true })),
    placa: d.placa ? Object.fromEntries(Object.entries(d.placa).filter(([, v]) => finito(v))) : null,
    antes: lista(passos),
    colunas: quais,
    linhas: linha.linhas.map((l) => quais.map((c) => (finito(l[c]) ? l[c] : null))) // sem leitura é null, nunca 0
  };
}

module.exports = { COLUNAS, CONHECIDOS, FORMATO, VERSAO, montar };
