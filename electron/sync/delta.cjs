/*
 * Sync 2.0: protocolo delta (itens 8 e 10). Em vez de mandar a cópia inteira de 1 MB a cada vez, cada seção vira
 * registros pequenos (`seção/chave`) e só vai o que mudou desde o último envio.
 *
 * Regras de cada seção:
 *  - 'chaves': cada chave do objeto é um registro (preferências: mudar a cor não reenvia o resto);
 *  - 'lista': cada item da lista é um registro, pelo id dele (sessões, atividades, histórico da Conversa). Item que
 *    sai da lista daqui (limite de 10 sessões) NÃO apaga nos outros PCs: listas se juntam;
 *  - 'inteiro': a seção é um registro só (perfil).
 * Memória do Cortex (memoria.db): lembranças, reflexões, conclusões, relações, propostas, retificações e ajustes saem
 * pelo id do registro (que nunca muda: a memória é eterna), com cursor por PC. A memória de outro PC fica guardada à
 * parte (seção `memoria`, com o PC de origem no id) e não se mistura com a deste PC.
 */
'use strict';
const crypto = require('node:crypto');

const short = (text) => crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 16);
const byNewest = (field) => (a, b) => (Number(b?.[field]) || 0) - (Number(a?.[field]) || 0);

/** Como cada seção vira registros. `categoria`: o grupo que a pessoa liga ou desliga (sync seletivo). */
const RULES = {
  preferencias: { tipo: 'chaves', categoria: 'preferencias' },
  preferenciasapp: { tipo: 'chaves', categoria: 'preferencias' },
  perfil: { tipo: 'inteiro', categoria: 'perfil' },
  sessoes: { tipo: 'lista', categoria: 'sessoes', chave: (item) => (typeof item?.id === 'string' && item.id ? item.id.slice(0, 80) : null), ordem: byNewest('startedAt'), max: 50 },
  atividade: { tipo: 'lista', categoria: 'atividade', chave: (item) => (item && typeof item.title === 'string' && Number.isFinite(item.timestamp) ? short(`${item.timestamp}|${item.title}`) : null), ordem: byNewest('timestamp'), max: 60 },
  conversa: { tipo: 'lista', categoria: 'conversa', chave: (item) => (item && typeof item.text === 'string' && Number.isFinite(item.at) ? short(`${item.at}|${item.role}|${item.text}`) : null), ordem: (a, b) => (a.at || 0) - (b.at || 0), max: 400 },
  cortexajustes: { tipo: 'chaves', categoria: 'memoria' },
  memoria: { tipo: 'memoria', categoria: 'memoria' }
};
const CATEGORIES = ['preferencias', 'perfil', 'sessoes', 'atividade', 'conversa', 'memoria', 'cofre'];
/** Padrão do sync seletivo: tudo liga, menos o cofre de contas (a pessoa escolhe de propósito). */
const DEFAULT_CATEGORIES = Object.fromEntries(CATEGORIES.map((name) => [name, name !== 'cofre']));
const SECTION_RE = /^[a-z][a-z0-9]{1,23}$/;
const KEY_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

const ruleOf = (section) => RULES[section] || { tipo: 'inteiro', categoria: 'preferencias' };
const allowed = (section, categories = DEFAULT_CATEGORIES) => SECTION_RE.test(section) && categories[ruleOf(section).categoria] === true;

/** Uma seção vira [{ id, section, key, value }]. */
function flatten(section, value) {
  const rule = ruleOf(section);
  if (rule.tipo === 'chaves') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    return Object.keys(value).filter((key) => KEY_RE.test(key) && value[key] !== undefined).map((key) => ({ id: `${section}/${key}`, section, key, value: value[key] }));
  }
  if (rule.tipo === 'lista') {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const out = [];
    for (const item of value) {
      const key = rule.chave(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ id: `${section}/${key}`, section, key, value: item });
    }
    return out;
  }
  if (rule.tipo === 'memoria') return [];
  return value === undefined ? [] : [{ id: `${section}/_`, section, key: '_', value }];
}

/** Registros (de todos os PCs) voltam a ser a seção, já juntos. */
function unflatten(section, records) {
  const rule = ruleOf(section);
  const live = records.filter((record) => !record.deleted);
  const keyOf = (record) => record.id.slice(section.length + 1);
  if (rule.tipo === 'chaves') return Object.fromEntries(live.map((record) => [keyOf(record), record.value]));
  if (rule.tipo === 'lista') return live.map((record) => record.value).sort(rule.ordem).slice(0, rule.max);
  if (rule.tipo === 'memoria') return live.map((record) => record.value);
  const whole = live.find((record) => keyOf(record) === '_');
  return whole ? whole.value : null;
}

/**
 * Grava neste PC o que mudou nas seções recebidas da tela. Só o que mudou ganha carimbo e vai para a fila.
 * Devolve quantos registros mudaram.
 */
function captureSections({ store, hlc, sections, origin, categories = DEFAULT_CATEGORIES }) {
  let changed = 0;
  store.tx(() => {
    for (const [section, value] of Object.entries(sections || {})) {
      if (!allowed(section, categories)) continue;
      for (const record of flatten(section, value)) if (store.putLocal({ id: record.id, section, value: record.value, hlc: () => hlc.tick() }, { origin })) changed += 1;
    }
  });
  return changed;
}

/** O que a tela aplica: cada seção permitida, junta (todos os PCs). */
function mergedSections(store, categories = DEFAULT_CATEGORIES) {
  const out = {};
  for (const section of Object.keys(store.sections())) {
    if (!allowed(section, categories) || ruleOf(section).tipo === 'memoria') continue;
    out[section] = unflatten(section, store.section(section));
  }
  return out;
}

/* ---------- Memória do Cortex (memoria.db, só leitura) ---------- */
const MEMORY_KINDS = ['lembranca', 'reflexao', 'conclusao', 'relacao', 'proposta', 'retificacao', 'ajuste'];
/** Leitor de memoria.db em modo só leitura (WAL deixa ler enquanto o Cortex grava). */
function createMemoryReader({ file, DatabaseSync = require('node:sqlite').DatabaseSync, exists = () => true }) {
  let db = null;
  const open = () => {
    if (db) return db;
    if (!exists(file)) return null;
    db = new DatabaseSync(file, { readOnly: true });
    return db;
  };
  return {
    since(lastId, limit = 300) {
      const handle = open();
      if (!handle) return [];
      const marks = MEMORY_KINDS.map(() => '?').join(',');
      return handle.prepare(`SELECT id, at, kind, inv, ref, prev, data FROM registros WHERE id > ? AND kind IN (${marks}) ORDER BY id LIMIT ?`).all(Number(lastId) || 0, ...MEMORY_KINDS, limit)
        .map((row) => { let data = null; try { data = JSON.parse(row.data); } catch { data = null; } return { id: Number(row.id), at: Number(row.at), kind: row.kind, inv: row.inv, ref: row.ref, prev: row.prev, data }; });
    },
    close() { try { db?.close(); } catch { /* fechado */ } db = null; }
  };
}

/** Copia para o sync o que a memória ganhou desde o último cursor. Devolve quantos registros entraram. */
function captureMemory({ store, hlc, reader, origin, deviceId, categories = DEFAULT_CATEGORIES, limit = 300 }) {
  if (categories.memoria !== true || !reader) return 0;
  const cursor = Number(store.cursor('memoria:registros', 0)) || 0;
  const rows = reader.since(cursor, limit);
  if (!rows.length) return 0;
  store.tx(() => {
    for (const row of rows) store.putLocal({ id: `memoria/${deviceId}.${row.id}`, section: 'memoria', value: { ...row, pc: deviceId }, hlc: () => hlc.tick() }, { origin });
    store.setCursor('memoria:registros', rows[rows.length - 1].id);
  });
  return rows.length;
}

module.exports = { RULES, CATEGORIES, DEFAULT_CATEGORIES, MEMORY_KINDS, ruleOf, allowed, flatten, unflatten, captureSections, mergedSections, createMemoryReader, captureMemory };
