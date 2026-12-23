/*
 * Memória do Cortex · a busca nas travadas guardadas (v0.11.20, item 46). O blackbox_incidents é o espelho dos incidentes
 * da Caixa-Preta; aqui o texto de cada um (o motivo, o jogo, os sinais e quem apareceu na hora) entra num índice FTS5, e
 * "já travou por causa do driver de rede?" acha a travada de três meses atrás.
 *
 * O índice pode ser refeito a qualquer hora: ao abrir, entra o que ainda não está nele. Sem FTS5 no SQLite, ou com a
 * pergunta em japonês, coreano ou chinês (sem espaço entre as palavras), a conta é feita aqui, sobre as mais novas.
 */
'use strict';

const { MOTIVO } = require('../caixapreta.js');

const OLHAR = 500;
const PALAVRA_MIN = 3;
const lista = (v) => (Array.isArray(v) ? v : []);
const chato = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function textoDoIncidente(data) {
  const d = data && typeof data === 'object' ? data : {};
  const sinais = lista(d.sinais).flatMap((s) => [s?.id, s?.texto]);
  const quem = lista(d.marcas).filter((m) => m?.comum !== true).map((m) => m?.quem);
  return [d.nome, d.motivo, MOTIVO[d.motivo], ...sinais, ...quem].filter((x) => typeof x === 'string' && x).join('. ').slice(0, 4000);
}

/** ctx: { db, parse }. bigramas(texto): os pares de caracteres das escritas sem espaço (canonico.cjs). */
function instalarBusca({ db, parse }, bigramas) {
  let q = null;
  try {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS busca_incidentes USING fts5(texto, tokenize='unicode61 remove_diacritics 2')");
    q = {
      por: db.prepare('INSERT OR REPLACE INTO busca_incidentes (rowid, texto) VALUES (?, ?)'),
      achar: db.prepare('SELECT rowid AS evento FROM busca_incidentes WHERE busca_incidentes MATCH ? ORDER BY bm25(busca_incidentes), rowid DESC LIMIT ?')
    };
    for (const r of db.prepare('SELECT evento, data FROM blackbox_incidents WHERE evento NOT IN (SELECT rowid FROM busca_incidentes)').all()) q.por.run(r.evento, textoDoIncidente(parse(r.data)));
  } catch { q = null; }
  const novas = db.prepare('SELECT evento, data FROM blackbox_incidents ORDER BY at DESC LIMIT ?');

  function contando(termos, limite) {
    if (!termos.length) return [];
    return novas.all(OLHAR).map((r) => { const texto = chato(textoDoIncidente(parse(r.data))); return { evento: r.evento, n: termos.filter((t) => texto.includes(t)).length }; })
      .filter((r) => r.n > 0).sort((a, b) => b.n - a.n || b.evento - a.evento).slice(0, limite);
  }
  /** Os ids dos eventos 'incidente' que mais combinam com a pergunta, o melhor primeiro. */
  function buscar(pergunta, limite = 5) {
    const lim = Math.max(1, Math.min(50, Math.floor(limite)));
    const pares = bigramas(pergunta);
    const palavras = [...new Set(chato(pergunta).match(/[a-z0-9\u0400-\u04ff]+/g) || [])].filter((w) => w.length >= PALAVRA_MIN).slice(0, 24);
    if (!q || pares.length) return contando([...pares, ...palavras], lim).map((r) => Number(r.evento));
    if (!palavras.length) return [];
    return q.achar.all(palavras.map((w) => `"${w}"*`).join(' OR '), lim).map((r) => Number(r.evento));
  }
  return { buscar, indexar: (evento, data) => { q?.por.run(evento, textoDoIncidente(data)); } };
}

module.exports = { instalarBusca, textoDoIncidente };
