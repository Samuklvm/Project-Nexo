#!/usr/bin/env node
/*
 * npm run i18n:sync — mantém os 9 idiomas em dia com locales/pt-BR/ sem gastar um token do Claude (0.11.17, 17.2).
 *
 *   npm run i18n:sync -- --dry-run   mostra o que mudou (chaves novas/alteradas e órfãs) e não grava nada.
 *   npm run i18n:sync                traduz só o diff por uma API grátis e grava os 9 idiomas + locales/.hashes.json.
 *
 * Chave grátis por variável de ambiente, nesta ordem: GEMINI_API_KEY (Google AI Studio), GROQ_API_KEY,
 * OPENROUTER_API_KEY (só modelos :free). O modelo é descoberto pela lista do próprio provedor (I18N_MODEL troca).
 * Toda resposta passa pela conferência (mesmas chaves, {placeholders} e tags); a chave que falhar tenta de novo
 * sozinha, uma vez, e se falhar de novo fica para a próxima rodada (o teste de paridade avisa).
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('./i18n-sync-core.cjs');
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');
const BATCH = 40;

const PROVIDERS = [
  { env: 'GEMINI_API_KEY', api: 'https://generativelanguage.googleapis.com/v1beta/openai', pick: (ids) => ids.find((id) => /flash/i.test(id) && !/image|tts|audio|live|thinking|exp/i.test(id)) },
  { env: 'GROQ_API_KEY', api: 'https://api.groq.com/openai/v1', pick: (ids) => ids.find((id) => /llama-3\.3-70b|gpt-oss-120b|qwen/i.test(id)) || ids.find((id) => !/whisper|guard|tts/i.test(id)) },
  { env: 'OPENROUTER_API_KEY', api: 'https://openrouter.ai/api/v1', pick: (ids) => ids.find((id) => id.endsWith(':free') && /llama|gemma|qwen|mistral|deepseek/i.test(id)) }
];

async function chooseProvider() {
  for (const p of PROVIDERS) {
    const key = process.env[p.env];
    if (!key) continue;
    const headers = { Authorization: `Bearer ${key}` };
    const res = await fetch(`${p.api}/models`, { headers });
    if (!res.ok) { console.warn(`${p.env}: a lista de modelos respondeu ${res.status}; tentando o próximo.`); continue; }
    const ids = ((await res.json()).data || []).map((m) => String(m.id || '').replace(/^models\//, '')).filter(Boolean);
    const model = process.env.I18N_MODEL || p.pick(ids);
    if (model) return { ...p, headers, model };
  }
  return null;
}

async function ask(provider, messages) {
  const res = await fetch(`${provider.api}/chat/completions`, {
    method: 'POST', headers: { ...provider.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: provider.model, messages, temperature: 0.2, response_format: { type: 'json_object' } })
  });
  if (!res.ok) throw new Error(`${provider.env}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).choices?.[0]?.message?.content || '';
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const state = core.load(DIR);
  const plan = core.plan(state);
  for (const [lang, p] of Object.entries(plan)) {
    if (p.traduzir.length || p.orfas.length) console.log(`${lang}: ${p.traduzir.length} para traduzir, ${p.orfas.length} órfã(s)`);
  }
  if (!core.pending(plan)) { console.log('i18n: nada a fazer, os 10 idiomas estão em dia.'); return; }
  if (dry) { console.log('i18n: --dry-run, nada gravado.'); process.exitCode = 0; return; }
  const provider = await chooseProvider();
  if (!provider) { console.error('i18n: defina GEMINI_API_KEY, GROQ_API_KEY ou OPENROUTER_API_KEY (grátis) para traduzir.'); process.exitCode = 1; return; }
  console.log(`i18n: traduzindo por ${provider.env.replace('_API_KEY', '').toLowerCase()} (${provider.model}).`);
  let falhas = 0;
  for (const [lang, p] of Object.entries(plan)) {
    const translated = {};
    for (let i = 0; i < p.traduzir.length; i += BATCH) {
      const items = p.traduzir.slice(i, i + BATCH);
      const first = core.accept(items, await ask(provider, core.prompt(lang, items, state.glossary)).catch((e) => { console.warn(e.message); return ''; }));
      Object.assign(translated, first.ok);
      for (const key of first.falhas) { // nova tentativa só na chave que falhou
        const one = items.filter((it) => it.key === key);
        const again = core.accept(one, await ask(provider, core.prompt(lang, one, state.glossary)).catch(() => ''));
        Object.assign(translated, again.ok);
        if (again.falhas.length) { falhas += 1; console.warn(`${lang}: ${key} não passou na conferência; fica para a próxima.`); }
      }
    }
    core.writeLang(DIR, state, lang, translated);
  }
  const hashes = core.writeHashes(DIR, state);
  console.log(`i18n: pronto (${Object.keys(hashes).length} chaves em dia${falhas ? `, ${falhas} pendente(s)` : ''}).`);
  if (falhas) process.exitCode = 1;
}

main().catch((e) => { console.error(`i18n: ${e.message}`); process.exitCode = 1; });
