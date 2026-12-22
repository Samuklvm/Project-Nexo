/*
 * Cortex · as receitas (v0.11.19, fatia 19.1): combinações de ajustes que o laboratório confirmou NESTE PC e que por
 * isso podem ser ditas como fato. Puro.
 *
 *  - daRodada(resultado): a combinação confirmada de uma rodada do lab, só com o que prova alguma coisa. O intervalo de
 *    confiança de 95% vem do próprio lab (bootstrap em blocos, src/lab/medicao.js).
 *  - compilar(rodadas): uma receita por combinação. Vale a medição mais nova: provada só quando ela melhorou, com o
 *    limite de baixo do intervalo acima de zero e pelo menos cinco comparações.
 *  - novidades(receitas, registros): o que mudou desde o último registro. Receita que deixou de se confirmar CAIU, e
 *    isso também é gravado: a memória só acrescenta, então quem vale é sempre o registro mais novo.
 */
'use strict';

const Lab = require('../lab.js');

const PARES_MIN = 5; // o laboratório confirma com 6; uma comparação perdida no ruído ainda serve
const finito = (v) => typeof v === 'number' && Number.isFinite(v);

/** 'minstate=100' -> { id, valor }, só se for um ajuste e um valor que o laboratório conhece. */
function ajusteDe(chave) {
  const [id, bruto, sobra] = String(chave).split('=');
  const knob = Lab.knob(id);
  const valor = Number(bruto);
  return knob && sobra === undefined && knob.values.includes(valor) ? { id, valor } : null;
}
function daRodada(resultado) {
  const c = resultado?.status === 'completed' ? resultado.combination : null;
  if (!c || !Array.isArray(c.knobs) || !c.knobs.length || c.knobs.length > 8) return null;
  const ajustes = c.knobs.map(ajusteDe);
  if (ajustes.includes(null) || !finito(c.compositeDelta)) return null;
  return {
    chave: [...c.knobs].map(String).sort((a, b) => (a < b ? -1 : 1)).join('+'), ajustes, verdict: String(c.verdict).slice(0, 20),
    delta: c.compositeDelta, baixo: finito(c.compositeLow) ? c.compositeLow : null, pares: finito(c.replicates) ? c.replicates : 0
  };
}

const provada = (c) => c.verdict === 'melhorou' && finito(c.baixo) && c.baixo > 0 && c.pares >= PARES_MIN;
/** rodadas: [{ at, combinacao }] da mais antiga para a mais nova -> [{ ...combinacao, at, provada }] */
function compilar(rodadas) {
  const porChave = new Map();
  for (const r of rodadas) if (r.combinacao?.chave) porChave.set(r.combinacao.chave, { ...r.combinacao, at: r.at, provada: provada(r.combinacao) });
  return [...porChave.values()];
}

/** O último registro de cada receita. registros: os dados gravados, do mais antigo para o mais novo. */
const vigentes = (registros) => new Map(registros.map((d) => [d.chave, d]));
/** -> { novas, cairam }: receitas a gravar agora. Medição já contada (mesmo `em`) não volta. */
function novidades(receitas, registros) {
  const ultimo = vigentes(registros);
  const mudou = receitas.filter((r) => ultimo.get(r.chave)?.em !== r.at);
  return { novas: mudou.filter((r) => r.provada), cairam: mudou.filter((r) => !r.provada && ultimo.get(r.chave)?.vale === true) };
}

/** Os ajustes por extenso, no idioma de agora: "Estado mínimo: 100%". */
const nomes = (receita) => receita.ajustes.map(({ id, valor }) => { const k = Lab.knob(id); return k ? `${k.label}: ${Lab.valueLabel(k, valor)}` : id; });

module.exports = { PARES_MIN, compilar, daRodada, nomes, novidades, vigentes };
