/*
 * Sync 2.0: cofre de contas logadas (item 14). As chaves que a pessoa já conectou num PC (OpenRouter, Groq, NVIDIA NIM,
 * Google AI Studio, Cloudflare, Mistral, GitHub Models, Cohere, Anthropic/OpenAI BYOK...) e o login da Steam viajam
 * cifrados com uma subchave só do cofre (registros kind 'cofre', tabela vault_blobs no servidor). Só PC aprovado e com
 * a categoria "Cofre de contas" ligada recebe.
 *
 * Ao chegar num PC, cada chave passa pela mesma validação de quando a pessoa cola (o provedor confere a chave): chave
 * velha ou revogada não entra. Chave que a pessoa já tem neste PC não é trocada. O login Google de cada PC não viaja:
 * é ele que dá acesso ao cofre.
 */
const { t } = require('../../src/i18n.js');

'use strict';

/**
 * Contas. ia: { exportKeys(), importKey(id, key) }. steam: { get() → { steamId, personaName, pass, apiKey }, set(value) }.
 * Devolve as fontes que existem neste PC.
 */
function sourcesFrom({ ia = null, steam = null } = {}) {
  const list = [];
  if (ia?.exportKeys) {
    list.push({
      prefix: 'ia',
      label: t('sincronia.chavesIa'),
      async read() { return Object.entries(await ia.exportKeys()).map(([id, value]) => ({ id: `cofre/ia.${id}`, value: { provider: id, key: value.key, connectedAt: value.connectedAt || null } })); },
      async write(record, mine) {
        const provider = String(record.value?.provider || '');
        if (!/^[a-z0-9-]{2,24}$/.test(provider) || typeof record.value?.key !== 'string') return 'invalido';
        if (mine.has(provider)) return 'ja-tinha';
        await ia.importKey(provider, record.value.key);
        return 'importado';
      },
      async existing() { return new Set(Object.keys(await ia.exportKeys())); }
    });
  }
  if (steam?.get) {
    list.push({
      prefix: 'steam',
      label: 'Steam',
      async read() { const s = await steam.get(); return s?.pass && s.steamId ? [{ id: 'cofre/steam', value: { steamId: s.steamId, personaName: s.personaName || 'Steam', pass: s.pass, apiKey: s.apiKey || null } }] : []; },
      async write(record, mine) {
        if (!/^7656119\d{10}$/.test(String(record.value?.steamId || '')) || typeof record.value?.pass !== 'string') return 'invalido';
        if (mine.has('steam')) return 'ja-tinha';
        await steam.set(record.value);
        return 'importado';
      },
      async existing() { const s = await steam.get(); return new Set(s?.pass ? ['steam'] : []); }
    });
  }
  return list;
}

/** Copia para o cofre (store, kind 'cofre') as contas deste PC. Devolve quantas mudaram. */
async function captureAccounts({ engine, sources }) {
  const records = [];
  for (const source of sources) {
    // eslint-disable-next-line no-await-in-loop -- poucas fontes
    records.push(...await source.read().catch(() => []));
  }
  return records.length ? engine.captureVault(records) : 0;
}

/**
 * Traz do cofre as contas que este PC ainda não tem. Uma falha (chave recusada pelo provedor) não para as outras.
 * Devolve [{ id, result }] para a tela contar ("2 contas novas, 1 recusada").
 */
async function applyAccounts({ store, sources, open }) {
  const out = [];
  const records = [];
  for (const record of store.section('cofre').filter((r) => !r.deleted)) {
    try { records.push({ ...record, value: open(record) }); } catch { out.push({ id: record.id, result: 'nao-abriu' }); }
  }
  for (const source of sources) {
    // eslint-disable-next-line no-await-in-loop -- uma fonte por vez
    const mine = await source.existing().catch(() => new Set());
    for (const record of records.filter((r) => r.id.startsWith(`cofre/${source.prefix}`))) {
      let result;
      // eslint-disable-next-line no-await-in-loop -- cada chave é conferida pelo provedor
      try { result = await source.write(record, mine); } catch (error) { result = `recusado: ${String(error?.message || error).slice(0, 120)}`; }
      out.push({ id: record.id, result });
    }
  }
  return out;
}

/** Resumo sem segredo nenhum (para a tela): quais contas estão no cofre e de onde vieram. */
function summary(store) {
  return store.section('cofre').filter((record) => !record.deleted).map((record) => ({
    id: record.id, conta: record.id === 'cofre/steam' ? 'steam' : record.id.replace(/^cofre\/ia\./, ''), de: record.origin
  }));
}

module.exports = { sourcesFrom, captureAccounts, applyAccounts, summary };
