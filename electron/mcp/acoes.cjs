/*
 * As ações que a IA pode pedir, arrumadas nas 12 meta-ferramentas (0.11.18, fatia 18.5c). O modelo vê só as 12, com a
 * assinatura curta de cada ação; o schema completo vem pelo tools.discover ou junto com um pedido recusado.
 *
 *   ação: [ferramenta de verdade, marcas]     as marcas viram as anotações do MCP (policy-engine.cjs):
 *     le       não muda nada
 *     muda     muda com volta guardada
 *     apaga    mexe em processo, permissão ou sistema
 *     fora     traz texto que alguém de fora escreveu, ou manda algo para fora
 *     pessoal  traz dado da pessoa para a conversa
 *     so-ida   manda para fora sem trazer nada de volta (abrir um site): não contamina a conversa
 */
'use strict';

const ACOES = {
  'app.navigate': { abrir: ['app_abrir', 'le'] },
  'app.settings': {
    permissao: ['cortex_permissao', 'apaga'], modos: ['cortex_modos', 'muda'], sync: ['sync_estado', 'le'], conexoes: ['conexoes_estado', 'le']
  },
  'cortex.investigate': {
    estado: ['cortex_estado', 'le'], testar_agora: ['cortex_testar_agora', 'muda'], parar: ['cortex_parar', 'le'],
    propostas: ['otimizador_propostas', 'le'], descobertas: ['cortex_descobertas', 'le fora']
  },
  'lab.benchmark': { medir: ['lab_medir', 'le'], situacao: ['lab_situacao', 'le'] },
  'drivers.inspect': { verificar: ['drivers_verificar', 'le'] },
  'sessions.query': { listar: ['sessoes_listar', 'le pessoal'], biblioteca: ['biblioteca_resumo', 'le pessoal'] },
  'health.maintain': {
    imunidade: ['imunidade_verificar', 'le'], rede: ['rede_diagnosticar', 'le'], unidades: ['pc_unidades', 'le'],
    limpeza: ['limpeza_previa', 'le'], inicializacao: ['pc_inicializacao', 'le pessoal fora']
  },
  'jarvis.pc': {
    abrir_app: ['pc_abrir_app', 'muda'], focar_app: ['pc_focar_app', 'le'], fechar_app: ['pc_fechar_app', 'apaga'],
    abrir_site: ['pc_abrir_site', 'muda fora so-ida'], abrir_pasta: ['pc_abrir_pasta', 'le'], processos: ['pc_processos', 'le pessoal fora'],
    contexto: ['pc_contexto', 'le pessoal fora'], agora: ['pc_agora', 'le'], volume: ['pc_volume', 'muda'], energia: ['pc_energia', 'muda'], brilho: ['pc_brilho', 'muda']
  },
  'forge.manage': { pedidos: ['forja_pedidos', 'le'] },
  'memory.query': {
    mapa: ['memoria_mapa', 'le pessoal fora'], trecho: ['memoria_trecho', 'le pessoal fora'], procurar: ['memoria_procurar', 'le pessoal fora'],
    registros: ['memoria_registros', 'le pessoal fora'], conta: ['memoria_conta', 'le'], exame: ['memoria_exame', 'le pessoal'],
    travadas: ['memoria_travadas', 'le'], erros: ['memoria_erros', 'le fora'], copias: ['memoria_copias', 'le'], laboratorio: ['memoria_laboratorio', 'le']
  },
  'ui.inspect_state': { agora: ['nexo_agora', 'le'] },
  // Fatia 19.3: detalhar olha as ações acima; as outras abrem os servidores internos (mcp-host.cjs) e as habilidades.
  'tools.discover': {
    detalhar: ['nexo_descobrir', 'le'], procurar: ['mcp_discover', 'le'], schema: ['mcp_inspect_schema', 'le'], chamar: ['mcp_invoke', 'le pessoal fora'],
    ler: ['mcp_read_resource', 'le pessoal fora'], digerir: ['mcp_digerir', 'le pessoal fora'], habilidade: ['nexo_habilidade', 'le'], fala: ['nexo_fala', 'le']
  }
};

/** ferramenta -> { meta, acao, marcas } */
const POR_FERRAMENTA = new Map();
for (const [meta, acoes] of Object.entries(ACOES)) {
  for (const [acao, [nome, marcas]] of Object.entries(acoes)) POR_FERRAMENTA.set(nome, { meta, acao, marcas: new Set(marcas.split(' ')) });
}

/** A ferramenta com as anotações do MCP. Fora da tabela, ela fica sem anotação e o motor usa o pior caso. */
function anotar(tool) {
  const lugar = POR_FERRAMENTA.get(tool?.name);
  if (!lugar) return tool;
  const { marcas } = lugar;
  return {
    ...tool, pessoal: marcas.has('pessoal'), traz: !marcas.has('so-ida'),
    anotacoes: { readOnlyHint: marcas.has('le'), destructiveHint: marcas.has('apaga'), openWorldHint: marcas.has('fora') }
  };
}

const intervalo = (r) => (r.minimum !== undefined && r.maximum !== undefined ? `${r.minimum} a ${r.maximum}` : { string: 'texto', boolean: 'true|false', integer: 'número', number: 'número', object: '{…}' }[r.type] || r.type);
/** A assinatura curta de uma ação: volume(acao: subir|descer|mudo, passos?: 1 a 25). */
function assinatura(acao, params) {
  const pedidos = new Set(params?.required || []);
  const args = Object.entries(params?.properties || {}).map(([k, r]) => `${k}${pedidos.has(k) ? '' : '?'}: ${Array.isArray(r.enum) ? r.enum.join('|') : intervalo(r)}`);
  return `${acao}(${args.join(', ')})`;
}

module.exports = { ACOES, POR_FERRAMENTA, anotar, assinatura };
