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
 * Os planos grátis limitam pedidos por minuto: há uma pausa entre pedidos (I18N_PAUSE_MS, padrão 7 s), o 429/503 espera
 * o tempo que a API pede e tenta de novo, e a cota do dia esgotada encerra a rodada guardando o que já foi traduzido.
 * I18N_MAX_MIN limita os minutos da rodada: no fim do prazo ela também guarda o que fez (o robô grava antes do corte do CI).
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('./i18n-sync-core.cjs');
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');
const BATCH = 60;
const PAUSA_MS = Number(process.env.I18N_PAUSE_MS) || 7000;
const PRAZO = Number(process.env.I18N_MAX_MIN) > 0 ? Date.now() + Number(process.env.I18N_MAX_MIN) * 60000 : Infinity;
const TENTATIVAS = 4;
const dormir = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** A cota do dia acabou, o modelo listado não atende esta chave ou está sobrecarregado: segue no próximo da fila. */
class CotaEsgotada extends Error {}

/** Ordem dos modelos Gemini: os "lite" (cota diária maior) primeiro, os estáveis antes de preview e "latest". */
/** Versões mais novas antes (a lista pode trazer modelos antigos que já não atendem chaves novas). */
const peso = (id) => (/lite/i.test(id) ? 0 : 2) + (/preview|latest/i.test(id) ? 1 : 0);
const versao = (id) => Number((/(\d+(?:\.\d+)?)/.exec(id) || [])[1] || 0);
const geminis = (ids) => ids.filter((id) => /flash/i.test(id) && !/image|tts|audio|live|thinking|exp/i.test(id)).sort((a, b) => peso(a) - peso(b) || versao(b) - versao(a));

// Cada provedor dá uma lista de modelos: se a cota grátis do dia de um acaba, a rodada segue no próximo.
const PROVIDERS = [
  { env: 'GEMINI_API_KEY', api: 'https://generativelanguage.googleapis.com/v1beta/openai', pick: (ids) => geminis(ids).slice(0, 6) },
  { env: 'GROQ_API_KEY', api: 'https://api.groq.com/openai/v1', pick: (ids) => ids.filter((id) => /llama-3\.3-70b|gpt-oss-120b|qwen/i.test(id)).slice(0, 3) },
  { env: 'OPENROUTER_API_KEY', api: 'https://openrouter.ai/api/v1', pick: (ids) => ids.filter((id) => id.endsWith(':free') && /llama|gemma|qwen|mistral|deepseek/i.test(id)).slice(0, 3) }
];

/** Todos os modelos grátis usáveis, na ordem em que serão tentados. */
async function listarModelos() {
  const fila = [];
  for (const p of PROVIDERS) {
    const key = process.env[p.env];
    if (!key) continue;
    const headers = { Authorization: `Bearer ${key}` };
    const res = await fetch(`${p.api}/models`, { headers });
    if (!res.ok) { console.warn(`${p.env}: a lista de modelos respondeu ${res.status}; tentando o próximo.`); continue; }
    const ids = ((await res.json()).data || []).map((m) => String(m.id || '').replace(/^models\//, '')).filter(Boolean);
    const modelos = process.env.I18N_MODEL ? [process.env.I18N_MODEL] : p.pick(ids);
    for (const model of modelos) fila.push({ ...p, headers, model });
  }
  return fila;
}

const nomeDe = (provider) => `${provider.env.replace('_API_KEY', '').toLowerCase()} (${provider.model})`;

let ultimoPedido = 0;

/** Quanto esperar depois de um 429/503: o retryDelay que a API manda, senão 15 s, 30 s, 60 s. */
function espera(texto, tentativa) {
  const pedido = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(texto);
  return pedido ? Math.ceil(Number(pedido[1]) * 1000) + 1000 : 15000 * 2 ** tentativa;
}

async function ask(provider, messages) {
  for (let tentativa = 0; ; tentativa += 1) {
    const falta = ultimoPedido + PAUSA_MS - Date.now();
    if (falta > 0) await dormir(falta);
    ultimoPedido = Date.now();
    const res = await fetch(`${provider.api}/chat/completions`, {
      method: 'POST', headers: { ...provider.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: provider.model, messages, temperature: 0.2, response_format: { type: 'json_object' } })
    });
    if (res.ok) return (await res.json()).choices?.[0]?.message?.content || '';
    const texto = await res.text();
    if (res.status === 429 && /PerDay|per day|daily/i.test(texto)) throw new CotaEsgotada(`${nomeDe(provider)}: a cota grátis do dia acabou.`);
    if (res.status === 404) throw new CotaEsgotada(`${nomeDe(provider)}: o modelo não está disponível para esta chave.`);
    // Sobrecarga (503) que não passa numa segunda tentativa: troca de modelo em vez de insistir no mesmo.
    if (res.status === 503 && tentativa >= 1) throw new CotaEsgotada(`${nomeDe(provider)}: o modelo está sobrecarregado agora.`);
    if ((res.status === 429 || res.status === 503) && tentativa + 1 < TENTATIVAS) {
      const ms = espera(texto, tentativa);
      console.warn(`${provider.env}: ${res.status}, nova tentativa em ${Math.round(ms / 1000)} s.`);
      await dormir(ms);
      continue;
    }
    throw new Error(`${provider.env}: ${res.status} ${texto.slice(0, 300)}`);
  }
}

/** Um pedido que falhou por rede/limite volta vazio; só a cota do dia esgotada interrompe a rodada. */
const pedir = (provider, messages) => ask(provider, messages).catch((e) => {
  if (e instanceof CotaEsgotada) throw e;
  console.warn(e.message);
  return null;
});

async function main() {
  const dry = process.argv.includes('--dry-run');
  const state = core.load(DIR);
  const plan = core.plan(state);
  for (const [lang, p] of Object.entries(plan)) {
    if (p.traduzir.length || p.orfas.length) console.log(`${lang}: ${p.traduzir.length} para traduzir, ${p.orfas.length} órfã(s)`);
  }
  if (!core.pending(plan)) { console.log('i18n: nada a fazer, os 10 idiomas estão em dia.'); return; }
  if (dry) { console.log('i18n: --dry-run, nada gravado.'); process.exitCode = 0; return; }
  const fila = await listarModelos();
  let provider = fila.shift();
  if (!provider) { console.error('i18n: defina GEMINI_API_KEY, GROQ_API_KEY ou OPENROUTER_API_KEY (grátis) para traduzir.'); process.exitCode = 1; return; }
  console.log(`i18n: traduzindo por ${nomeDe(provider)}${fila.length ? `; reserva: ${fila.map((x) => x.model).join(', ')}` : ''}.`);
  let falhas = 0;
  let parou = '';
  for (const [lang, p] of Object.entries(plan)) {
    const translated = {};
    for (let i = 0; i < p.traduzir.length && !parou; i += BATCH) {
      if (Date.now() > PRAZO) { parou = 'o prazo desta rodada acabou.'; continue; } // grava o que já veio e encerra
      const items = p.traduzir.slice(i, i + BATCH);
      try {
        const resposta = await pedir(provider, core.prompt(lang, items, state.glossary));
        if (resposta === null) { falhas += items.length; continue; } // o lote inteiro fica para a próxima rodada
        const first = core.accept(items, resposta);
        Object.assign(translated, first.ok);
        for (const key of first.falhas) { // nova tentativa só na chave que não passou na conferência
          const one = items.filter((it) => it.key === key);
          const again = core.accept(one, (await pedir(provider, core.prompt(lang, one, state.glossary))) || '');
          Object.assign(translated, again.ok);
          if (again.falhas.length) { falhas += 1; console.warn(`${lang}: ${key} não passou na conferência; fica para a próxima.`); }
        }
      } catch (e) {
        if (!(e instanceof CotaEsgotada) || !fila.length) { parou = e.message; continue; } // grava o que já veio e encerra
        provider = fila.shift(); // a cota do dia deste modelo acabou: o mesmo lote vai para o próximo
        console.warn(`${e.message} Seguindo por ${nomeDe(provider)}.`);
        i -= BATCH;
      }
    }
    core.writeLang(DIR, state, lang, translated);
  }
  const hashes = core.writeHashes(DIR, state);
  const resto = core.pending(core.plan(core.load(DIR)));
  console.log(`i18n: pronto (${Object.keys(hashes).length} chaves em dia${resto ? `, ${resto} ainda pendente(s)` : ''}).`);
  if (parou) console.warn(`i18n: ${parou} O que foi traduzido ficou gravado; a próxima rodada continua daqui.`);
  // Pendência não é erro do script: o workflow grava o progresso e o teste de paridade continua cobrando o resto.
  if (resto && process.env.GITHUB_ACTIONS) console.log(`::warning::i18n: ${resto} tradução(ões) ainda pendente(s)${falhas ? ` (${falhas} falharam nesta rodada)` : ''}.`);
}

main().catch((e) => { console.error(`i18n: ${e.message}`); process.exitCode = 1; });
