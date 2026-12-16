/*
 * Painel Admin 2.0 (0.11.17, itens 48 a 55): junta as peças de src/admin/*.js e src/routes/flags.js em rotas do painel,
 * rotas públicas (flags e canário), o cron da trava canária e a limpeza da auditoria.
 *   Painel (/painel/api/...): GET frota · GET triagem · GET sync · GET exportar?sig= · GET auditoria (só dono)
 *                            GET/POST flags · POST flags/remover · GET/POST canario · POST canario/acao
 *   Público: GET /v1/flags · GET /v1/canary
 * Permissões novas em src/http.js (CAN): 'flags' e 'canario' (dono e colaborador), 'auditoria' (dono).
 */
import { HttpError, SERVER_VERSION, json } from '../http.js';
import { RE } from '../validate.js';
import { createAudit } from '../admin/audit.js';
import { createFleet } from '../admin/fleet.js';
import { createErrorTriage } from '../admin/errors.js';
import { createSyncMonitor } from '../admin/sync-monitor.js';
import { createCanary } from '../admin/canary.js';
import { montarPacote } from '../admin/claude-export.js';
import { createFlags } from './flags.js';

/** Rotas que registram a própria auditoria (o painel não registra de novo). */
export const SELF_AUDIT = new Set(['canario', 'canario/acao']);

export function createAdmin2({ now, limit, ipKey, fetchImpl, errorDetailRows }) {
  const audit = createAudit({ now, fetchImpl });
  const fleet = createFleet({ now });
  const triagem = createErrorTriage();
  const sync = createSyncMonitor({ now });
  const canary = createCanary({ now, limit, ipKey, audit });
  const flags = createFlags({ now, limit, ipKey, audit });

  async function exportar({ env, url }) {
    const sig = url.searchParams.get('sig') || '';
    if (!RE.signature.test(sig)) throw new HttpError(400, 'Assinatura inválida.');
    const detalhe = await errorDetailRows(env, sig);
    if (!detalhe) throw new HttpError(404, 'Erro não encontrado.');
    return json(montarPacote(detalhe, { versaoServidor: SERVER_VERSION }));
  }

  const ADMIN_ROUTES = new Map([
    ['GET frota', async ({ env }) => json(await fleet.fleetData(env))],
    ['GET triagem', async ({ env, url }) => json(await triagem.triagemData(env, { status: url.searchParams.get('status'), avisos: url.searchParams.get('avisos') === '1' }))],
    ['GET sync', async ({ env }) => json(await sync.syncData(env))],
    ['GET exportar', exportar],
    ['GET auditoria', async ({ env, need }) => { need('auditoria'); return json({ entradas: await audit.listar(env, 200) }); }],
    ...flags.ADMIN_ROUTES,
    ...canary.ADMIN_ROUTES
  ]);
  const ROUTES = new Map([...flags.ROUTES, ...canary.ROUTES]);

  return {
    ADMIN_ROUTES, ROUTES, audit,
    /** Cron diário: trava ou avança os canários. */
    cron: (env) => canary.verificar(env),
    limpeza: (env) => audit.limpeza(env),
    dados: { fleetData: fleet.fleetData, triagemData: triagem.triagemData, syncData: sync.syncData, flags: flags.listarTodas, canarios: canary.listar }
  };
}
