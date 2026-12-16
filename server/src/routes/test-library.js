/*
 * Biblioteca Global de Métodos de Teste (0.11.17, itens 30 e 31). Os métodos que a IA de um Nexo projetou e que
 * decidiram um caso são publicados aqui, anônimos, e os outros Nexos baixam os mais bem colocados para o hardware deles.
 *
 *  POST /v1/test-library                 publica (ou só vota, se o método já existe): { protocolo, hash, hw, voter, runs, decisive }
 *  POST /v1/test-library/vote            o que este PC viu de um método: { hash, hw, voter, runs, decisive }
 *  GET  /v1/test-library?hw=&sintoma=    os melhores para a classe de hardware (score bayesiano) e os revogados
 *  GET  /painel/api/biblioteca           painel: todos, com os números e o estado
 *  POST /painel/api/biblioteca/revogar   painel: revoga (ou devolve) um método; os Nexos tiram da biblioteca local
 *
 * Curadoria: o protocolo é conferido de novo aqui (mesmas regras do app, electron/forge/test-composer.cjs) e o hash
 * BLAKE3 do JSON canônico tem de bater (deduplicação: o mesmo método é uma linha só). Texto com link ou marcação é
 * recusado. Nada da pessoa entra: nem conta, nem IP (o limite diário usa o resumo do IP de sempre), nem nome do PC.
 */
import { HttpError, json, readJson } from '../http.js';
import { sha256Hex } from '../crypto.js';
import { blake3Hex } from '../blake3.js';

export const RULES = { passos: 12, rodadasMin: 3, rodadasMax: 7, rodadasTotal: 30, amostrarMin: 5, amostrarMax: 120, aCadaMax: 10, esperarMax: 300, duracaoMax: 900, segPorRodada: 20 };
const SINAIS = new Set(['tempC', 'cpuLoad']);
const ESPERAS = new Set(['sobe', 'desce', 'igual']);
const ROTULO = /^[A-Z][A-Za-z0-9_]{0,15}$/;
const BENCH = /^[a-z]{2,16}$/;
const HASH = /^[0-9a-f]{64}$/;
const HW = /^[a-z0-9|._-]{1,60}$/;
const VOTER = /^[A-Za-z0-9_-]{8,64}$/;
// eslint-disable-next-line no-control-regex
const SUJO = /[\u0000-\u001f\u007f<>]|:\/\/|www\.|javascript:/i;
const PRIOR_K = 5; // quantas execuções o placar global vale dentro da classe de hardware
const MAX_LISTA = 30;
const REVOGADOS_DIAS = 90;
const DAY = 24 * 3600 * 1000;

function byCodeUnit(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** JSON canônico: chaves em ordem, sem espaços (igual ao do app: o mesmo protocolo dá o mesmo hash). */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort(byCodeUnit).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

const exato = (o, chaves) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === chaves.length && chaves.every((k) => Object.hasOwn(o, k));
const inteiro = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const textoOk = (v, max, vazio = false) => typeof v === 'string' && v.length <= max && (vazio || v.trim().length > 0) && !SUJO.test(v) && v === v.trim();

/** Confere um protocolo já normalizado pelo app (forma exata, limites, rótulos). -> lista de erros (vazia = ok). */
export function checkProtocol(p) {
  if (!exato(p, ['versao', 'nome', 'objetivo', 'sintoma', 'passos'])) return ['formato do protocolo'];
  const erros = [];
  if (p.versao !== 1) erros.push('versão');
  if (!textoOk(p.nome, 80)) erros.push('nome');
  if (!textoOk(p.objetivo, 200, true)) erros.push('objetivo');
  if (p.sintoma !== null && !textoOk(p.sintoma, 40)) erros.push('sintoma');
  if (!Array.isArray(p.passos) || !p.passos.length || p.passos.length > RULES.passos) return [...erros, 'passos'];
  const rotulos = new Set();
  let rodadas = 0;
  let segundos = 0;
  let comparacoes = 0;
  const rotuloNovo = (r) => { if (!ROTULO.test(r || '') || rotulos.has(r)) return false; rotulos.add(r); return true; };
  p.passos.forEach((s, i) => {
    const ok = s?.op === 'bench' ? exato(s, ['op', 'bench', 'rodadas', 'rotulo']) && BENCH.test(s.bench) && inteiro(s.rodadas, RULES.rodadasMin, RULES.rodadasMax) && rotuloNovo(s.rotulo)
      : s?.op === 'amostrar' ? exato(s, ['op', 'sinal', 'segundos', 'a_cada', 'rotulo']) && SINAIS.has(s.sinal) && inteiro(s.segundos, RULES.amostrarMin, RULES.amostrarMax) && inteiro(s.a_cada, 1, Math.min(RULES.aCadaMax, s.segundos)) && rotuloNovo(s.rotulo)
        : s?.op === 'esperar' ? exato(s, ['op', 'segundos']) && inteiro(s.segundos, 1, RULES.esperarMax)
          : s?.op === 'comparar' ? exato(s, ['op', 'a', 'b', 'espera']) && rotulos.has(s.a) && rotulos.has(s.b) && s.a !== s.b && ESPERAS.has(s.espera)
            : false;
    if (!ok) { erros.push(`passo ${i + 1}`); return; }
    if (s.op === 'bench') { rodadas += s.rodadas; segundos += s.rodadas * RULES.segPorRodada; }
    if (s.op === 'amostrar' || s.op === 'esperar') segundos += s.segundos;
    if (s.op === 'comparar') comparacoes += 1;
  });
  if (!comparacoes) erros.push('sem comparação');
  if (rodadas > RULES.rodadasTotal) erros.push('rodadas demais');
  if (segundos > RULES.duracaoMax) erros.push('demorado demais');
  return erros;
}

/**
 * Score bayesiano por hardware: a fração de execuções que decidiram o caso nesta classe, puxada para a média global do
 * método (que por sua vez parte de 1/2) com o peso de PRIOR_K execuções. Pouca execução na classe = vale o global.
 */
export function bayesScore({ runsAll = 0, decisiveAll = 0, runsHw = 0, decisiveHw = 0 }) {
  const mu = (decisiveAll + 1) / (runsAll + 2);
  return (decisiveHw + PRIOR_K * mu) / (runsHw + PRIOR_K);
}

export function createTestLibrary({ ipKey, limit, now, adminSession }) {
  const voterOf = async (env, voter) => `v:${(await sha256Hex(`${env.SESSION_SECRET}|biblioteca|${voter}`)).slice(0, 24)}`;

  /** Lê e confere o voto (hash, classe, PC, números). */
  function voto(body) {
    const hash = String(body?.hash || '');
    const hw = String(body?.hw || '');
    const voter = String(body?.voter || '');
    if (!HASH.test(hash)) throw new HttpError(400, 'Hash inválido.');
    if (!HW.test(hw)) throw new HttpError(400, 'Classe de hardware inválida.');
    if (!VOTER.test(voter)) throw new HttpError(400, 'Código do PC inválido.');
    const runs = Number(body?.runs);
    const decisive = Number(body?.decisive);
    if (!inteiro(runs, 1, 50) || !inteiro(decisive, 0, runs)) throw new HttpError(400, 'Números inválidos.');
    return { hash, hw, voter, runs, decisive };
  }
  async function gravarVoto(env, v) {
    await env.DB.prepare(`INSERT INTO test_method_votes (hash, hw, voter, runs, decisive, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(hash, hw, voter) DO UPDATE SET runs = excluded.runs, decisive = excluded.decisive, at = excluded.at`)
      .bind(v.hash, v.hw, await voterOf(env, v.voter), v.runs, v.decisive, now()).run();
  }

  async function publish(request, env) {
    await limit(env, `${await ipKey(request, env)}:biblioteca-publica`, 20);
    const body = await readJson(request);
    const v = voto(body);
    const p = body?.protocolo;
    const erros = checkProtocol(p);
    if (erros.length) throw new HttpError(400, `Protocolo recusado: ${erros.slice(0, 4).join(', ')}.`);
    const canon = canonical(p);
    if (blake3Hex(canon) !== v.hash) throw new HttpError(400, 'O hash não bate com o protocolo.');
    if (v.decisive < 1) throw new HttpError(400, 'Só entra método que já decidiu um caso.');
    const cur = await env.DB.prepare('SELECT revoked FROM test_methods WHERE hash = ?').bind(v.hash).first();
    if (cur?.revoked) throw new HttpError(410, 'Este método foi revogado.');
    if (!cur) await env.DB.prepare('INSERT OR IGNORE INTO test_methods (hash, protocol, name, symptom, created_at) VALUES (?, ?, ?, ?, ?)').bind(v.hash, canon, p.nome, p.sintoma, now()).run();
    await gravarVoto(env, v);
    return json({ ok: true, hash: v.hash, novo: !cur });
  }

  async function vote(request, env) {
    await limit(env, `${await ipKey(request, env)}:biblioteca-voto`, 200);
    const v = voto(await readJson(request));
    const cur = await env.DB.prepare('SELECT revoked FROM test_methods WHERE hash = ?').bind(v.hash).first();
    if (!cur) throw new HttpError(404, 'Método desconhecido.');
    if (cur.revoked) throw new HttpError(410, 'Este método foi revogado.');
    await gravarVoto(env, v);
    return json({ ok: true });
  }

  async function list(request, env, url) {
    await limit(env, `${await ipKey(request, env)}:biblioteca-lista`, 200);
    const hw = url.searchParams.get('hw') || '';
    if (hw && !HW.test(hw)) throw new HttpError(400, 'Classe de hardware inválida.');
    const sintoma = url.searchParams.get('sintoma') || null;
    const rows = (await env.DB.prepare(`SELECT m.hash, m.protocol, m.symptom, COALESCE(SUM(v.runs), 0) AS runs_all, COALESCE(SUM(v.decisive), 0) AS dec_all,
      COALESCE(SUM(CASE WHEN v.hw = ? THEN v.runs ELSE 0 END), 0) AS runs_hw, COALESCE(SUM(CASE WHEN v.hw = ? THEN v.decisive ELSE 0 END), 0) AS dec_hw,
      COUNT(DISTINCT v.voter) AS pcs FROM test_methods m LEFT JOIN test_method_votes v ON v.hash = m.hash
      WHERE m.revoked = 0 GROUP BY m.hash ORDER BY m.created_at DESC LIMIT 500`).bind(hw, hw).all()).results || [];
    const itens = rows.filter((r) => Number(r.dec_all) > 0 && (!sintoma || r.symptom === sintoma)).map((r) => ({
      hash: r.hash, protocolo: JSON.parse(r.protocol), runs: Number(r.runs_all), decisivas: Number(r.dec_all), hwRuns: Number(r.runs_hw), pcs: Number(r.pcs),
      score: Math.round(bayesScore({ runsAll: Number(r.runs_all), decisiveAll: Number(r.dec_all), runsHw: Number(r.runs_hw), decisiveHw: Number(r.dec_hw) }) * 1000) / 1000
    })).sort((a, b) => b.score - a.score || b.pcs - a.pcs || (a.hash < b.hash ? -1 : 1)).slice(0, MAX_LISTA);
    const revogados = ((await env.DB.prepare('SELECT hash FROM test_methods WHERE revoked = 1 AND revoked_at >= ? LIMIT 200').bind(now() - REVOGADOS_DIAS * DAY).all()).results || []).map((r) => r.hash);
    return json({ hw: hw || null, itens, revogados });
  }

  async function adminList(request, env) {
    const admin = await adminSession(request, env);
    if (!admin?.can('ver')) throw new HttpError(401, 'Entre pelo painel.');
    const rows = (await env.DB.prepare(`SELECT m.hash, m.name, m.symptom, m.created_at, m.revoked, m.revoked_at, m.revoked_reason,
      COALESCE(SUM(v.runs), 0) AS runs, COALESCE(SUM(v.decisive), 0) AS decisive, COUNT(DISTINCT v.voter) AS pcs
      FROM test_methods m LEFT JOIN test_method_votes v ON v.hash = m.hash GROUP BY m.hash ORDER BY m.created_at DESC LIMIT 300`).all()).results || [];
    return json({ itens: rows });
  }

  async function revoke(request, env, url) {
    // Mesma defesa do resto do painel contra pedido de outro site (CSRF): cabeçalho próprio e a mesma origem.
    const origin = request.headers.get('origin');
    if (request.headers.get('x-nexo-painel') !== '1' || (origin && origin !== url.origin)) throw new HttpError(403, 'Pedido recusado.');
    const admin = await adminSession(request, env);
    if (!admin) throw new HttpError(401, 'Entre pelo painel.');
    if (!admin.can('status')) throw new HttpError(403, 'Seu papel não pode revogar métodos.');
    const body = await readJson(request);
    const hash = String(body?.hash || '');
    if (!HASH.test(hash)) throw new HttpError(400, 'Hash inválido.');
    const revogar = body?.revogar !== false;
    const motivo = typeof body?.motivo === 'string' ? body.motivo.slice(0, 200) : null;
    const done = await env.DB.prepare('UPDATE test_methods SET revoked = ?, revoked_at = ?, revoked_reason = ? WHERE hash = ?')
      .bind(revogar ? 1 : 0, revogar ? now() : null, revogar ? motivo : null, hash).run();
    if (!done.meta?.changes) throw new HttpError(404, 'Método desconhecido.');
    return json({ ok: true, hash, revogado: revogar });
  }

  /** Limpeza do cron: voto parado há dois anos sai (o método fica, com o placar dos votos que sobraram). */
  const limpeza = (env, at) => [env.DB.prepare('DELETE FROM test_method_votes WHERE at < ?').bind(at - 730 * DAY)];

  const ROUTES = new Map([
    ['POST /v1/test-library', publish],
    ['POST /v1/test-library/vote', vote],
    ['GET /v1/test-library', list],
    ['GET /painel/api/biblioteca', adminList],
    ['POST /painel/api/biblioteca/revogar', revoke]
  ]);
  return { ROUTES, limpeza };
}
