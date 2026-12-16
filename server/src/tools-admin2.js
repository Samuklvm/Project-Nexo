/*
 * Ferramentas do conector do Claude para o Painel Admin 2.0 (0.11.17, item 55): frota, triagem com regressões,
 * Sync 2.0 + Biblioteca Global, flags e canários. Todas só de leitura e só agregados (nada de e-mail, conta, PC,
 * uid nem quem mudou o quê: o "updated_by" das flags e canários fica de fora).
 */
import { STATUSES } from './validate.js';
import { ToolError } from './mcp.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const vazio = { type: 'object', properties: {}, additionalProperties: false };

export function createTools2({ fleetData, triagemData, syncData, flags, canarios }) {
  return [
    {
      name: 'nexo_frota',
      title: 'Saúde da frota',
      description: 'DAU/WAU/MAU exatos por PC, stickiness (DAU/MAU), crash-free rate dos últimos 7 dias no total e por versão (PCs sem erro / PCs ativos) e a distribuição de hardware da telemetria (sistemas, processadores, placas de vídeo, memória, núcleos, Hz das telas).',
      inputSchema: vazio, annotations: READ,
      run: async (_args, { env }) => fleetData(env)
    },
    {
      name: 'nexo_triagem',
      title: 'Triagem de erros por versão',
      description: 'Erros agrupados por assinatura × versão × status, com PCs e ocorrências por versão. "regressao" marca erro corrigido na versão X que voltou numa versão igual ou mais nova: comece por esses. Filtro opcional de status; avisos=true inclui os avisos dos vigias.',
      inputSchema: { type: 'object', properties: { status: { type: 'string', enum: [...STATUSES] }, avisos: { type: 'boolean' } }, additionalProperties: false },
      annotations: READ,
      run: async ({ status, avisos } = {}, { env }) => {
        if (status !== undefined && status !== null && !STATUSES.has(status)) throw new ToolError(`Status inválido. Use: ${[...STATUSES].join(', ')}.`);
        return triagemData(env, { status: status || null, avisos: avisos === true, limite: 100 });
      }
    },
    {
      name: 'nexo_sync',
      title: 'Sync 2.0 e Biblioteca Global',
      description: 'Saúde do Sync 2.0 (só envelopes cifrados): registros e bytes em 24 h, contas ativas em 7 dias, PCs por status, aprovações pendentes há mais de 1 dia, checksums fora do formato e o atraso de propagação (PCs aprovados atrás do último registro, em faixas e p50/p90). Mais o ranking dos métodos mais decisivos da Biblioteca Global de Métodos de Teste.',
      inputSchema: vazio, annotations: READ,
      run: async (_args, { env }) => syncData(env, { top: 10 })
    },
    {
      name: 'nexo_flags',
      title: 'Feature flags e canários',
      description: 'As feature flags / kill switches (ligada, rollout em %, recorte de versão e sistema, nota) e os rollouts canários (versão, estágio 5/25/100%, rodando/travado/concluído, motivo da trava). Só leitura: mudar é pelo painel.',
      inputSchema: vazio, annotations: READ,
      run: async (_args, { env }) => {
        const [lista, canais] = await Promise.all([flags(env), canarios(env)]);
        return {
          flags: lista.map(({ updated_by: _quem, ...f }) => ({ ...f, enabled: f.enabled === 1 })),
          canarios: canais.map(({ updated_by: _quem, ...c }) => c)
        };
      }
    }
  ];
}
