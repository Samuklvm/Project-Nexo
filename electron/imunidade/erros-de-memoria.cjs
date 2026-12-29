/*
 * Erros de memória e de processador no Linux (v0.11.21, item 37), só leitura e sem senha.
 *   - EDAC: a conta do próprio kernel desde que o PC ligou (/sys/devices/system/edac/mc). Só existe com memória ECC.
 *   - rasdaemon: se a pessoa tem, o banco dele guarda cada erro com a hora (tabelas mc_event, mce_record e aer_event).
 *   - lockdown=confidentiality: o kernel fecha o canal de onde o rasdaemon lê. Sem erros anotados, isso não quer dizer "tudo bem".
 *
 *   createErrosDeMemoria({ readDir, readFile, stat, abrir }) → ler() → { corrigidos, semConserto, eventos: [{ at, de, n, grave }],
 *     anotador: 'lendo' | 'fechado' | null, trancado } ou null (nada neste PC conta esses erros)
 */
'use strict';

const BANCO = '/var/lib/rasdaemon/ras-mc_event.db';
const DIAS_30 = 30 * 86400000;
const MAX = 500;
/** [tabela, de quem é o erro, a coluna com a gravidade, a coluna com a quantidade] */
const TABELAS = Object.freeze([
  ['mc_event', 'memoria', 'err_type', 'err_count'],
  ['mce_record', 'processador', 'mcistatus_msg', null],
  ['aer_event', 'pcie', 'err_type', null]
]);
const GRAVE = /uncorrected|fatal/i;

/** "2026-12-29 17:39:00 -0300" → ms, ou null. */
function hora(texto) {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d):?(\d\d)$/.exec(String(texto || '').trim());
  const at = m ? Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : Number.NaN;
  return Number.isFinite(at) ? at : null;
}

function abrirBanco(arquivo) {
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(arquivo, { readOnly: true });
}

function createErrosDeMemoria({ readDir, readFile, stat, abrir = abrirBanco, now = Date.now } = {}) {
  const ler = async (arquivo) => { try { return String(await readFile(arquivo, 'utf8')).trim(); } catch { return null; } };
  async function contas() {
    const raiz = '/sys/devices/system/edac/mc';
    let placas;
    try { placas = (await readDir(raiz)).filter((nome) => /^mc\d+$/.test(nome)); } catch { return null; }
    if (!placas.length) return null;
    const soma = async (campo) => {
      let total = 0;
      for (const placa of placas.slice(0, 16)) total += Number(await ler(`${raiz}/${placa}/${campo}`)) || 0;
      return total;
    };
    return { corrigidos: await soma('ce_count'), semConserto: await soma('ue_count') };
  }
  async function anotados() {
    // Sem o arquivo, não há rasdaemon. O SQLite responde igual para "não existe" e "sem permissão": quem separa é o stat.
    try { await stat(BANCO); } catch (erro) { return { anotador: erro?.code === 'EACCES' ? 'fechado' : null, eventos: [] }; }
    let db;
    try { db = abrir(BANCO); } catch { return { anotador: 'fechado', eventos: [] }; }
    const eventos = [];
    let lidas = 0;
    try {
      for (const [tabela, de, gravidade, quantos] of TABELAS) {
        try {
          for (const r of db.prepare(`SELECT timestamp, ${gravidade} AS tipo${quantos ? `, ${quantos} AS n` : ''} FROM ${tabela} ORDER BY id DESC LIMIT ${MAX}`).all()) {
            const at = hora(r.timestamp);
            if (at !== null && now() - at < DIAS_30) eventos.push({ at, de, n: Math.max(1, Math.min(1e6, Number(r.n) || 1)), grave: GRAVE.test(r.tipo || '') });
          }
          lidas += 1;
        } catch { /* esta versão do rasdaemon não anota este tipo */ }
      }
    } finally { db.close(); }
    return { anotador: lidas ? 'lendo' : null, eventos: eventos.toSorted((a, b) => a.at - b.at) };
  }
  return {
    async ler() {
      const [conta, { anotador, eventos }] = await Promise.all([contas(), anotados()]);
      if (!conta && !anotador) return null;
      return { corrigidos: conta?.corrigidos ?? null, semConserto: conta?.semConserto ?? null, eventos, anotador, trancado: /\[confidentiality\]/.test(await ler('/sys/kernel/security/lockdown') || '') };
    }
  };
}

module.exports = { createErrosDeMemoria, hora };
