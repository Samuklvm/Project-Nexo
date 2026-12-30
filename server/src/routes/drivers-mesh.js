/*
 * Lista compartilhada de drivers (0.11.21, fatia 21.5): quando uma versão de driver dá problema em vários PCs com a mesma peça, os
 * outros ficam sabendo antes de instalar.
 *
 *  POST /v1/drivers-mesh          { voter, relatos: [{ peca, versao, resultado, guid }] }, só de quem ligou a telemetria
 *  GET  /v1/cdn/drivers.json      { v: 1, ruins: [{ peca, versao, pcs, ruins }], catalogo: [{ peca, guids }] }, o que vira arquivo na CDN
 *
 *  - resultado: 'bom' (uma semana sem problema), 'voltou' (a pessoa pôs o anterior), 'tela' (a tela apagou e o Nexo voltou),
 *    'parou' (o Windows não ligou a peça) ou 'travou' (o driver de vídeo parou de responder na primeira semana).
 *  - Uma versão só entra em `ruins` com problema em MIN_PCS PCs diferentes e numa fatia que não parece acaso (ruim()).
 *  - `catalogo` são os pacotes do Catálogo da Microsoft que deram certo naquela peça. O app nunca confia neles: abre a página da
 *    Microsoft e confere tudo de novo. Endereço de arquivo não entra aqui, nem vindo do app.
 *  - A lista é refeita uma vez por dia (compilar) e o texto não leva horário: sem mudança, a ETag da CDN não muda.
 */
import { DAY, HttpError, json, readJson } from '../http.js';
import { sha256Hex } from '../crypto.js';

export const MIN_PCS = 3;
const PISO = 0.05;
const Z = 1.645; // 95% de um lado só
const MAX_RELATOS = 20;
const MAX_LISTA = 2000;
const MAX_GUIDS = 3;
const GUARDA_DIAS = 180;
/** O modelo do chip, e nada além: cada pedaço tem no máximo 4 letras ou números, então um número de série não passa. */
export const PECA = /^(?:ACPI\\[A-Z]{3,4}[0-9A-F]{4}|[A-Z]{2,10}\\[A-Z]{2,6}_[0-9A-Z]{2,4}(?:&[A-Z]{2,6}_[0-9A-Z]{2,4}){0,4})$/;
export const VERSAO = /^\d[\w.,-]{0,39}$/;
const RESULTADOS = new Set(['bom', 'voltou', 'tela', 'parou', 'travou']);
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const VOTER = /^[A-Za-z0-9_-]{8,64}$/;
const VAZIA = '{"v":1,"ruins":[],"catalogo":[]}';

/** O menor valor provável da fatia de PCs com problema (limite inferior de Wilson) passa do piso? */
export function ruim(ruins, pcs) {
  if (ruins < MIN_PCS || pcs < ruins) return false;
  const p = ruins / pcs;
  const z2 = Z * Z;
  return (p + z2 / (2 * pcs) - Z * Math.sqrt((p * (1 - p) + z2 / (4 * pcs)) / pcs)) / (1 + z2 / pcs) >= PISO;
}

function relato(r) {
  const guid = r?.guid ?? null;
  if (!PECA.test(String(r?.peca)) || !VERSAO.test(String(r?.versao)) || !RESULTADOS.has(r?.resultado) || (guid !== null && !GUID.test(String(guid)))) throw new HttpError(400, 'Relato inválido.');
  return { peca: r.peca, versao: r.versao, resultado: r.resultado, guid };
}

export function createDriversMesh({ ipKey, limit, now }) {
  async function receber(request, env) {
    // Dois envios por dia de cada endereço: uma pessoa só não consegue se passar por vários PCs numa tacada.
    await limit(env, `${await ipKey(request, env)}:malha`, 2);
    const body = await readJson(request);
    if (!VOTER.test(String(body?.voter))) throw new HttpError(400, 'Código do PC inválido.');
    if (!Array.isArray(body.relatos) || !body.relatos.length || body.relatos.length > MAX_RELATOS) throw new HttpError(400, 'Relatos inválidos.');
    const relatos = body.relatos.map((r) => relato(r));
    const voter = `v:${(await sha256Hex(`${env.SESSION_SECRET}|malha|${body.voter}`)).slice(0, 24)}`;
    await env.DB.batch(relatos.map((r) => env.DB.prepare(`INSERT INTO driver_mesh (peca, versao, voter, resultado, guid, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(peca, versao, voter) DO UPDATE SET resultado = excluded.resultado, guid = excluded.guid, at = excluded.at`).bind(r.peca, r.versao, voter, r.resultado, r.guid, now())));
    return json({ ok: true, recebidos: relatos.length });
  }

  /** Uma vez por dia: a lista inteira, em texto. */
  async function compilar(env) {
    const { results: versoes = [] } = await env.DB.prepare(`SELECT peca, versao, COUNT(*) AS pcs, SUM(resultado != 'bom') AS ruins FROM driver_mesh
      GROUP BY peca, versao HAVING ruins >= ? ORDER BY peca, versao LIMIT ?`).bind(MIN_PCS, MAX_LISTA).all();
    const { results: pacotes = [] } = await env.DB.prepare(`SELECT peca, guid, COUNT(*) AS pcs, SUM(resultado != 'bom') AS ruins FROM driver_mesh WHERE guid IS NOT NULL
      GROUP BY peca, guid HAVING pcs - ruins >= ? ORDER BY peca, pcs DESC, guid LIMIT ?`).bind(MIN_PCS, MAX_LISTA).all();
    const catalogo = new Map();
    for (const { peca, guid, pcs, ruins } of pacotes) {
      const guids = catalogo.get(peca) ?? [];
      if (guids.length < MAX_GUIDS && !ruim(ruins, pcs)) catalogo.set(peca, [...guids, guid]);
    }
    const texto = JSON.stringify({
      v: 1, ruins: versoes.filter((v) => ruim(v.ruins, v.pcs)).map(({ peca, versao, pcs, ruins }) => ({ peca, versao, pcs, ruins })),
      catalogo: [...catalogo].map(([peca, guids]) => ({ peca, guids }))
    });
    await env.DB.prepare('INSERT INTO driver_mesh_lista (id, texto, at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET texto = excluded.texto, at = excluded.at').bind(texto, now()).run();
  }

  async function lista(request, env) {
    await limit(env, `cdn:${(await ipKey(request, env)).slice(3)}`, 200);
    const pronta = await env.DB.prepare('SELECT texto FROM driver_mesh_lista WHERE id = 1').first();
    return json(JSON.parse(pronta?.texto ?? VAZIA));
  }

  const limpeza = (env, at) => [env.DB.prepare('DELETE FROM driver_mesh WHERE at < ?').bind(at - GUARDA_DIAS * DAY)];
  return { ROUTES: new Map([['POST /v1/drivers-mesh', receber], ['GET /v1/cdn/drivers.json', lista]]), compilar, limpeza };
}
