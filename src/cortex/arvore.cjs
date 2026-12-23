/*
 * Cortex · a árvore das reflexões (v0.11.19, fatia 19.1). Puro.
 *
 *   nível 1  o que ele tira dos fatos: conclusões, testes, achados (as reflexões que já existiam)
 *   nível 2  o que várias reflexões do nível 1 têm em comum
 *   nível 3  o que ele sabe deste PC: o que sobra de várias do nível 2
 *
 * Cada reflexão guarda as de baixo de onde saiu (refs) e as folhas: os registros e eventos medidos lá no fim, para
 * qualquer frase poder ser conferida no dado. A certeza nunca passa da certeza da fonte mais fraca (elo mais fraco).
 */
'use strict';

const Lembrancas = require('./lembrancas.js');
const { numerosConferem } = require('./agenda.cjs');

/** nível -> quantas reflexões novas de baixo ele espera, e a importância com que é lembrado. */
const NIVEIS = Object.freeze({ 2: { filhas: 4, importancia: 7 }, 3: { filhas: 3, importancia: 8 } });
const SEM_FONTE = 0.3; // frase da IA que não disse de onde tirou
const MAX_FOLHAS = 40;
const MAX_FILHAS = 12;

const nivelDe = (r) => (NIVEIS[r?.data?.nivel] ? r.data.nivel : 1);

/** A certeza (0 a 1) de um registro: o que um teste decidiu vale mais do que o que só andou junto. */
function certezaDe({ kind, data } = {}) {
  const d = data || {};
  if (Number.isFinite(d.certeza)) return Math.min(1, Math.max(0, d.certeza));
  if (kind === 'conclusao') {
    const v = d.verdict || {};
    if (v.status === 'apoiada') return 0.95;
    if (v.refuted?.length) return 0.85;
    return v.status === 'correlacionada' ? 0.6 : 0.4;
  }
  return { retificacao: 0.9, replay: 0.8, colateral: 0.7, lembranca: 0.6, pensamento: 0.5, descoberta: 0.3 }[kind] ?? SEM_FONTE;
}

/** O evento medido que gerou a pergunta desta chave, como folha. */
function eventoDe(chave) {
  const evento = /^(?:surpresa|pos-jogo):(\d+)$/.exec(chave || '');
  return evento ? [`evento:${evento[1]}`] : [];
}
/** As folhas de um registro: as dele, se já é uma reflexão; senão ele mesmo e o evento medido que o gerou. */
function folhasDe(r) {
  if (r.kind === 'reflexao') return r.data?.folhas?.length ? r.data.folhas : (r.data?.refs || []).map((id) => `registro:${id}`);
  return [`registro:${r.id}`, ...eventoDe(r.data?.chave)];
}

/** Uma reflexão nova e os registros que ela cita → o que é guardado com ela. fontes: os registros que ela podia citar. */
function comFontes({ texto, refs = [], importancia }, fontes, nivel = 1) {
  const porId = new Map(fontes.map((r) => [r.id, r]));
  const citadas = [...new Set(refs)].map((id) => porId.get(id)).filter(Boolean).slice(0, MAX_FILHAS);
  return {
    texto,
    nivel,
    refs: citadas.map((r) => r.id),
    folhas: [...new Set(citadas.flatMap(folhasDe))].slice(0, MAX_FOLHAS),
    certeza: citadas.length ? Math.min(...citadas.map(certezaDe)) : SEM_FONTE,
    importancia: importancia || NIVEIS[nivel]?.importancia || 6
  };
}

/** O próximo galho a crescer: as filhas que nenhuma reflexão do nível de cima leu ainda. -> { nivel, filhas } ou null. */
function galho(reflexoes) {
  for (const nivel of [3, 2]) {
    const lida = reflexoes.reduce((ate, r) => (nivelDe(r) === nivel ? Math.max(ate, r.data.ate || 0) : ate), 0);
    const filhas = reflexoes.filter((r) => nivelDe(r) === nivel - 1 && r.id > lida && r.data?.refs?.length);
    if (filhas.length >= NIVEIS[nivel].filhas) return { nivel, filhas: filhas.slice(-MAX_FILHAS) };
  }
  return null;
}

const PERGUNTA = Object.freeze({
  2: 'O que essas reflexões têm em comum? Diga até 2 padrões que só aparecem quando você as junta.',
  3: 'O que dá para afirmar sobre este PC, no geral, a partir desses padrões? Diga até 2 frases que valham por semanas.'
});
function pedidoSintese({ nivel, filhas }) {
  const linhas = filhas.map((r, i) => `${i + 1}. ${Lembrancas.textoDe(r.kind, r.data)} [certeza ${Math.round(certezaDe(r) * 100)}%]`);
  return [
    { role: 'system', content: Lembrancas.SISTEMA },
    { role: 'user', content: `Reflexões que já fiz:\n${linhas.join('\n')}\n\n${PERGUNTA[nivel]} Uma por linha, começando com "- ", no máximo 200 caracteres, sem calcular números novos e citando pelo menos duas reflexões entre parênteses no fim (ex.: "(1, 3)"). Se elas não têm nada em comum, responda exatamente [NADA].` }
  ];
}
/** -> as reflexões prontas para guardar: cada uma citando duas ou mais filhas e sem número inventado. */
function lerSintese(resposta, { nivel, filhas }) {
  const fonte = filhas.map((r) => Lembrancas.textoDe(r.kind, r.data)).join('\n');
  return Lembrancas.lerReflexao(resposta, filhas).slice(0, 2)
    .filter((r) => new Set(r.refs).size >= 2 && numerosConferem(r.texto, fonte))
    .map((r) => ({ ...comFontes(r, filhas, nivel), ate: filhas.at(-1).id }));
}

module.exports = { NIVEIS, certezaDe, comFontes, eventoDe, folhasDe, galho, lerSintese, nivelDe, pedidoSintese };
