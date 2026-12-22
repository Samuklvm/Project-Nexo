/*
 * A Conversa lendo a memória inteira do Cortex (0.11.19, fatia 19.2): os comandos de src/cortex/rlm/rlm-repl.cjs como
 * ações da memory.query. Só leitura. O sub_llm_map fica de fora: aqui quem lê já é a IA da conversa.
 *
 * O que volta tem nome de jogo e de programa: as ações entram marcadas como dado da pessoa e texto de fora (acoes.cjs).
 */
'use strict';

const { t } = require('../../src/i18n.js');
const { CAMPOS } = require('../../src/cortex/rlm/rlm-repl.cjs');
const { MACROS } = require('../../src/cortex/rlm/macros.cjs');

const REF = { type: 'string', maxLength: 30 };
const DIAS = { type: 'integer', minimum: 1, maximum: 3650 };
const MINUTOS = { type: 'integer', minimum: 0, maximum: 1440 };
/** ferramenta: [descrição, schema, comando]. O comando recebe os mesmos argumentos. */
const COMANDOS = Object.freeze({
  memoria_mapa: ['O índice da memória do PC, com um ponteiro por linha ([e:812], [r:93], [m:2026-12-20]). Com ref, abre o original.', { properties: { ref: REF } }, 'inspect_manifest'],
  memoria_trecho: ['A linha do tempo em volta de um ponteiro ou de uma hora (AAAA-MM-DD HH:MM); antes e depois em minutos.', { properties: { em: REF, antes: MINUTOS, depois: MINUTOS }, required: ['em'] }, 'slice_timeline'],
  memoria_procurar: ['Procura na memória inteira por assunto.', { properties: { pergunta: { type: 'string', maxLength: 200 } }, required: ['pergunta'] }, 'fts5_query'],
  memoria_registros: ['Eventos e registros com um texto, ao pé da letra, de um tipo (sessao, incidente, lentidao, surpresa, diario, whea).', { properties: { texto: { type: 'string', maxLength: 80 }, tipo: { type: 'string', maxLength: 40 }, dias: DIAS } }, 'grep_logs'],
  memoria_conta: ['Média, 95%, maior valor e correlação de uma medida, contados sobre todos os minutos guardados.', { properties: { campo: { type: 'string', enum: CAMPOS }, com: { type: 'string', enum: CAMPOS }, dias: DIAS }, required: ['campo'] }, 'compute_stats'],
  memoria_exame: ['Exame pronto: o gargalo de uma sessão, calor e erros de hardware, ou o que veio antes de uma travada (ref opcional).', { properties: { nome: { type: 'string', enum: Object.keys(MACROS) }, ref: REF, dias: DIAS }, required: ['nome'] }, 'macro']
});

function createLeiturasDaMemoria({ consultar }) {
  return Object.entries(COMANDOS).map(([name, [description, params, comando]]) => ({
    name, classe: 'leitura', description, params, longa: true,
    async run(args = {}) {
      const dados = await consultar(comando, args);
      return { ok: !dados?.erro, resumo: t(dados?.erro ? 'system.ia.leitura.semMemoria' : 'system.ia.leitura.pronta'), dados };
    }
  }));
}

module.exports = { createLeiturasDaMemoria };
