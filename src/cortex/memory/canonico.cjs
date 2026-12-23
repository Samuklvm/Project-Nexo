/*
 * Memória do Cortex · schema canônico (v0.11.18, itens 19 e 21).
 *
 * Aplica electron/db/schema.sql no memoria.db (user_version 2) e mantém as tabelas novas em dia sem mexer nas
 * eternas: cada registro e evento que já era gravado ganha um espelho na tabela certa, na mesma transação.
 *   'previsao'                → calibration_predictions (o banco calcula a nota de Brier por gatilho)
 *   'laboratorio' e 'rodada'  → lab_experiments
 *   evento 'incidente'        → blackbox_incidents (e o índice de busca dele, busca-incidentes.cjs)
 *   registro com texto        → episodic_events (uma visão sobre os registros e o índice de busca: o texto não é
 *                               copiado) e, se tiver japonês/coreano/chinês, o índice auxiliar episodic_cjk
 * Na primeira abertura com o schema novo, o que já existia é copiado uma vez (meta canonico_v).
 * As tabelas do Gêmeo Digital, dos blocos, da Forja, das cotas e do livro-caixa ficam prontas com as funções de
 * gravar e ler aqui; quem as alimenta chega nas fatias de cada parte.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { instalarBusca } = require('./busca-incidentes.cjs');

const SCHEMA_SQL = path.join(__dirname, '..', '..', '..', 'electron', 'db', 'schema.sql');
const VERSAO = 2;
const LAB = new Set(['laboratorio', 'rodada']);
// Hiragana, katakana, ideogramas CJK (e extensão A), hangul: escritas sem espaço entre as palavras
const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]/u;
const TRECHOS_CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]+/gu;

/** Os pares de caracteres de cada trecho CJK (um caractere sozinho vira ele mesmo). */
function bigramas(texto) {
  const out = new Set();
  for (const trecho of String(texto || '').match(TRECHOS_CJK) || []) {
    const c = [...trecho];
    if (c.length === 1) out.add(c[0]);
    for (let i = 0; i + 1 < c.length; i += 1) out.add(c[i] + c[i + 1]);
  }
  return [...out];
}

module.exports = function instalar(ctx) {
  const { db, parse, textoDe } = ctx;
  db.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'));
  try {
    db.exec(ctx.fts
      ? 'CREATE VIEW IF NOT EXISTS episodic_events AS SELECT r.id, r.at, r.kind, r.inv, r.ref, b.texto FROM registros r JOIN busca b ON b.rowid = r.id'
      : 'CREATE VIEW IF NOT EXISTS episodic_events AS SELECT id, at, kind, inv, ref, NULL AS texto FROM registros WHERE 0');
  } catch { /* a visão já existe com a outra forma: continua valendo */ }

  const q = {
    previsao: db.prepare('INSERT OR IGNORE INTO calibration_predictions (registro, at, p, y, origem) VALUES (?, ?, ?, ?, ?)'),
    lab: db.prepare('INSERT OR IGNORE INTO lab_experiments (registro, at, kind, data) VALUES (?, ?, ?, ?)'),
    incidente: db.prepare('INSERT OR IGNORE INTO blackbox_incidents (evento, at, motivo, jogo, sinais, data) VALUES (?, ?, ?, ?, ?, ?)'),
    cjk: db.prepare('INSERT OR IGNORE INTO episodic_cjk (gram, id) VALUES (?, ?)'),
    no: db.prepare('INSERT INTO digital_twin_nodes (id, kind, label, data, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, label = excluded.label, data = excluded.data, at = excluded.at'),
    aresta: db.prepare('INSERT INTO digital_twin_edges (src, dst, kind, weight, data, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(src, dst, kind) DO UPDATE SET weight = excluded.weight, data = excluded.data, at = excluded.at'),
    esquecer: db.prepare('DELETE FROM digital_twin_edges WHERE kind = ? AND at < ?'),
    bloco: db.prepare('INSERT OR IGNORE INTO memory_blocks (hash, kind, bytes, data, at) VALUES (?, ?, ?, ?, ?)'),
    lerBloco: db.prepare('SELECT hash, kind, bytes, data, at FROM memory_blocks WHERE hash = ?'),
    artefato: db.prepare("INSERT INTO forge_artifacts (id, kind, hash, status, data, at) VALUES (?, ?, ?, COALESCE(?, 'rascunho'), ?, ?) ON CONFLICT(id) DO UPDATE SET hash = excluded.hash, status = excluded.status, data = excluded.data, atualizado = excluded.at"),
    cota: db.prepare('INSERT INTO model_pool_quotas (provedor, modelo, janela, usado, limite, reinicia_em, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(provedor, modelo, janela) DO UPDATE SET usado = excluded.usado, limite = excluded.limite, reinicia_em = excluded.reinicia_em, at = excluded.at'),
    gasto: db.prepare('INSERT INTO ai_budget_ledger (at, provedor, modelo, tokens_in, tokens_out, custo_micro, motivo) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    gastoDesde: db.prepare('SELECT COALESCE(SUM(custo_micro), 0) AS total FROM ai_budget_ledger WHERE at >= ?'),
    calibracao: db.prepare('SELECT COUNT(brier) AS n, AVG(brier) AS brier FROM calibration_predictions WHERE at >= ?')
  };

  let travadas = null; // a busca nasce depois da cópia do histórico: até lá, ela mesma pega o que faltar
  const finito = (v) => typeof v === 'number' && Number.isFinite(v);

  function espelharRegistro(id, at, kind, data) {
    if (kind === 'previsao' && data && finito(data.p) && data.p >= 0 && data.p <= 1) {
      const y = data.y === 0 || data.y === 1 ? data.y : null;
      q.previsao.run(id, at, data.p, y, data.action ? String(data.action).slice(0, 60) : null);
    }
    if (LAB.has(kind)) q.lab.run(id, at, kind, JSON.stringify(data ?? {}));
    const texto = textoDe(kind, data);
    if (texto && CJK.test(texto)) for (const g of bigramas(texto)) q.cjk.run(g, id);
  }

  function espelharEvento(id, at, kind, data) {
    if (kind !== 'incidente' || !data || typeof data.motivo !== 'string') return;
    const { changes } = q.incidente.run(id, at, data.motivo, data.jogo === true ? 1 : 0, JSON.stringify(Array.isArray(data.sinais) ? data.sinais : []), JSON.stringify(data));
    if (changes) travadas?.indexar(id, data);
  }

  // O espelho nunca derruba a gravação eterna: se falhar, o registro fica e a cópia de abertura refaz depois.
  const seguroEspelho = (fn) => { try { fn(); } catch { ctx.canonicoFalhas = (ctx.canonicoFalhas || 0) + 1; } };
  const recordOriginal = ctx.record;
  ctx.record = function record(kind, opcoes = {}) {
    const id = recordOriginal(kind, opcoes);
    if (id > 0) seguroEspelho(() => espelharRegistro(id, ctx.now(), kind, opcoes.data));
    return id;
  };
  const addEventOriginal = ctx.addEvent;
  ctx.addEvent = function addEvent(evento = {}) {
    const id = addEventOriginal(evento);
    if (id > 0) seguroEspelho(() => espelharEvento(id, Number.isFinite(Number(evento.at)) ? Number(evento.at) : ctx.now(), String(evento.kind), evento.data));
    return id;
  };

  /** Copia uma vez o que já existia antes do schema canônico (em lotes, numa transação só). */
  function copiarHistorico() {
    const feito = db.prepare("SELECT value FROM meta WHERE key = 'canonico_v'").get();
    if (feito && Number(feito.value) >= 1) return 0;
    let n = 0;
    ctx.transacao(() => {
      for (const r of db.prepare("SELECT id, at, kind, data FROM registros WHERE kind IN ('previsao', 'laboratorio', 'rodada', 'lembranca', 'reflexao', 'replay', 'retificacao', 'colateral', 'pensamento', 'descoberta')").iterate()) {
        espelharRegistro(r.id, r.at, r.kind, parse(r.data));
        n += 1;
      }
      for (const e of db.prepare("SELECT id, at, kind, data FROM eventos WHERE kind = 'incidente'").iterate()) {
        espelharEvento(e.id, e.at, e.kind, parse(e.data));
        n += 1;
      }
      db.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('canonico_v', '1')");
      if (db.prepare('PRAGMA user_version').get().user_version < VERSAO) db.exec(`PRAGMA user_version = ${VERSAO}`);
    });
    return n;
  }
  copiarHistorico();
  travadas = instalarBusca(ctx, bigramas);

  /** Busca CJK: os registros que têm todos os pares de caracteres da pergunta, os mais novos primeiro. */
  function buscarCjk(texto, limite = 30) {
    const gramas = bigramas(texto);
    if (!gramas.length) return [];
    const sql = `SELECT id FROM episodic_cjk WHERE gram IN (${gramas.map(() => '?').join(',')}) GROUP BY id HAVING COUNT(DISTINCT gram) = ? ORDER BY id DESC LIMIT ?`;
    return db.prepare(sql).all(...gramas, gramas.length, Math.max(1, Math.min(200, limite))).map((r) => Number(r.id));
  }

  const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
  ctx.canonico = {
    versao: () => db.prepare('PRAGMA user_version').get().user_version,
    temCjk: (texto) => CJK.test(String(texto || '')),
    buscarCjk,
    buscarIncidentes: travadas.buscar,
    no: (id, { kind, label = null, data = null } = {}) => q.no.run(String(id), String(kind), label, json(data), ctx.now()),
    aresta: (src, dst, { kind = 'liga', weight = null, data = null } = {}) => q.aresta.run(String(src), String(dst), String(kind), finito(weight) ? weight : null, json(data), ctx.now()),
    /** Tira as arestas deste tipo que a última conta não viu mais (gravadas antes de `antes`). */
    esquecerArestas: (kind, antes) => Number(q.esquecer.run(String(kind), Math.floor(Number(antes) || 0)).changes),
    bloco: (hash, kind, dados) => {
      const buf = Buffer.isBuffer(dados) ? dados : Buffer.from(String(dados));
      return Number(q.bloco.run(String(hash).toLowerCase(), String(kind), buf.length, buf, ctx.now()).changes) === 1;
    },
    lerBloco: (hash) => q.lerBloco.get(String(hash).toLowerCase()) || null,
    artefato: (id, { kind, hash = null, status = null, data = null } = {}) => q.artefato.run(String(id), String(kind), hash, status, json(data), ctx.now()),
    cota: (provedor, modelo, janela, { usado = 0, limite = null, reiniciaEm = null } = {}) => q.cota.run(String(provedor), String(modelo), String(janela), Math.max(0, Math.floor(usado)), finito(limite) ? limite : null, finito(reiniciaEm) ? reiniciaEm : null, ctx.now()),
    gasto: ({ provedor, modelo = null, tokensIn = 0, tokensOut = 0, custoMicro = 0, motivo = null } = {}) => Number(q.gasto.run(ctx.now(), String(provedor), modelo, Math.max(0, Math.floor(tokensIn)), Math.max(0, Math.floor(tokensOut)), Math.max(0, Math.floor(custoMicro)), motivo).lastInsertRowid),
    gastoDesde: (desde) => Number(q.gastoDesde.get(Math.floor(Number(desde) || 0)).total),
    calibracao: (desde = 0) => { const r = q.calibracao.get(Math.floor(Number(desde) || 0)); return { n: Number(r.n), brier: r.brier === null ? null : Number(r.brier) }; },
    falhas: () => ctx.canonicoFalhas || 0
  };
  ctx.bigramas = bigramas;
};
