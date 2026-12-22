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
 * Até I18N_PARALELO pedidos (padrão 3) andam ao mesmo tempo: a pausa vale para todos juntos, então o limite por minuto
 * é o mesmo; o que se ganha é não ficar parado esperando cada resposta.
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
const PARALELO = Math.max(1, Math.trunc(Number(process.env.I18N_PARALELO)) || 3);
const TENTATIVAS = 4;
const RESPOSTA_MS = 150000; // um modelo sobrecarregado às vezes segura o pedido por minutos: depois disso, desiste dele
const VOLTAS = 6; // quantas vezes um modelo sobrecarregado volta para o fim da fila
const dormir = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** A cota do dia acabou, o modelo listado não atende esta chave ou está sobrecarregado: segue no próximo da fila. */
class CotaEsgotada extends Error {
  constructor(message, passageiro = false) { super(message); this.passageiro = passageiro; }
}

/** Ordem dos modelos Gemini: os "lite" (cota diária maior) primeiro, os estáveis antes de preview e "latest". */
/** Versões mais novas antes (a lista pode trazer modelos antigos que já não atendem chaves novas). */
const peso = (id) => (/lite/i.test(id) ? 0 : 2) + (/preview|latest/i.test(id) ? 1 : 0);
const versao = (id) => Number((/(\d+(?:\.\d+)?)/.exec(id) || [])[1] || 0);
const geminis = (ids) => ids.filter((id) => /flash/i.test(id) && !/image|tts|audio|live|thinking|exp/i.test(id)).sort((a, b) => peso(a) - peso(b) || versao(b) - versao(a));
const bilhoes = (id) => Number(/(?<!\d)(\d+)b/i.exec(id)?.[1] || 0);
/** Reserva final: os Gemma têm cota grátis própria na mesma chave. Os maiores primeiro. */
const gemmas = (ids) => ids.filter((id) => /^gemma-\d.*-it$/i.test(id)).sort((a, b) => versao(b) - versao(a) || bilhoes(b) - bilhoes(a));

// Cada provedor dá uma lista de modelos: se a cota grátis do dia de um acaba, a rodada segue no próximo.
const PROVIDERS = [
  { env: 'GEMINI_API_KEY', api: 'https://generativelanguage.googleapis.com/v1beta/openai', pick: (ids) => [...geminis(ids).slice(0, 12), ...gemmas(ids).slice(0, 2)] },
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

let proximaVez = 0;
/** Fila única dos pedidos: cada um reserva a sua vez, com a pausa entre eles, mesmo com vários andando juntos. */
async function esperarVez() {
  const vez = Math.max(Date.now(), proximaVez);
  proximaVez = vez + PAUSA_MS;
  if (vez > Date.now()) await dormir(vez - Date.now());
}

/** Quanto esperar depois de um 429/503: o retryDelay que a API manda, senão 15 s, 30 s, 60 s. */
function espera(texto, tentativa) {
  const pedido = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(texto);
  return pedido ? Math.ceil(Number(pedido[1]) * 1000) + 1000 : 15000 * 2 ** tentativa;
}

/** O corpo do pedido. Os Gemma não aceitam papel de sistema nem JSON obrigatório: a ordem vai junto do texto. */
function corpo(model, messages) {
  if (!/^gemma/i.test(model)) return { model, messages, temperature: 0.2, response_format: { type: 'json_object' } };
  return { model, messages: [{ role: 'user', content: messages.map((m) => m.content).join('\n\n') }], temperature: 0.2 };
}

/** Um pedido só. Sem resposta a tempo (rede ou modelo que segura o pedido) volta como 503: o lote troca de modelo. */
async function chamar(provider, messages) {
  try {
    const res = await fetch(`${provider.api}/chat/completions`, {
      method: 'POST', headers: { ...provider.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo(provider.model, messages)),
      signal: AbortSignal.timeout(RESPOSTA_MS)
    });
    return { ok: res.ok, status: res.status, texto: await res.text() };
  } catch (e) {
    return { ok: false, status: 503, texto: `sem resposta: ${e.message}` };
  }
}

async function ask(provider, messages) {
  for (let tentativa = 0; ; tentativa += 1) {
    await esperarVez();
    const { ok, status, texto } = await chamar(provider, messages);
    if (ok) return JSON.parse(texto).choices?.[0]?.message?.content || '';
    if (status === 429 && /PerDay|per day|daily/i.test(texto)) throw new CotaEsgotada(`${nomeDe(provider)}: a cota grátis do dia acabou.`);
    if (status === 404) throw new CotaEsgotada(`${nomeDe(provider)}: o modelo não está disponível para esta chave.`);
    // Sobrecarga (503) que não passa numa segunda tentativa: troca de modelo em vez de insistir no mesmo.
    if (status === 503 && tentativa >= 1) throw new CotaEsgotada(`${nomeDe(provider)}: o modelo está sobrecarregado agora.`, true);
    if ((status === 429 || status === 503) && tentativa + 1 < TENTATIVAS) {
      const ms = espera(texto, tentativa);
      console.warn(`${provider.env}: ${status}, nova tentativa em ${Math.round(ms / 1000)} s.`);
      await dormir(ms);
      continue;
    }
    throw new Error(`${provider.env}: ${status} ${texto.slice(0, 300)}`);
  }
}

/** Um pedido que falhou por rede/limite volta vazio; só a cota do dia esgotada interrompe a rodada. */
const pedir = (provider, messages) => ask(provider, messages).catch((e) => {
  if (e instanceof CotaEsgotada) throw e;
  console.warn(e.message);
  return null;
});

/** Os modelos da rodada: quando um esgota, todos os pedidos seguintes vão para o próximo da fila. */
function criarFonte(fila) {
  let atual = fila.shift();
  const voltas = new Map();
  return {
    get atual() { return atual; },
    /** Troca o modelo que falhou. -> false se não sobrou nenhum. */
    trocar(usado, erro) {
      if (usado !== atual) return true; // outro pedido já trocou
      const ja = voltas.get(usado) || 0;
      if (erro.passageiro && ja < VOLTAS) { voltas.set(usado, ja + 1); fila.push(usado); }
      if (!fila.length) return false;
      atual = fila.shift();
      console.warn(`${erro.message} Seguindo por ${nomeDe(atual)}.`);
      return true;
    }
  };
}

/** Um lote: o pedido e, para a chave que não passou na conferência, mais uma tentativa só dela. */
async function traduzirLote(provider, lang, items, glossary) {
  const resposta = await pedir(provider, core.prompt(lang, items, glossary));
  if (resposta === null) return { ok: {}, falhas: items.length }; // o lote inteiro fica para a próxima rodada
  const { ok, falhas } = core.accept(items, resposta, lang);
  let perdidas = 0;
  for (const key of falhas) {
    const one = items.filter((it) => it.key === key);
    const veio = (await pedir(provider, core.prompt(lang, one, glossary))) || '';
    const again = core.accept(one, veio, lang);
    Object.assign(ok, again.ok);
    if (again.falhas.length) { perdidas += 1; console.warn(`${lang}: ${key} não passou na conferência; fica para a próxima. Veio: ${veio.slice(0, 200) || 'nada'}`); }
  }
  return { ok, falhas: perdidas };
}

/** Traduz os lotes de um idioma, PARALELO por vez. -> { translated, falhas, parou } */
async function traduzirIdioma(fonte, lang, traduzir, glossary) {
  const lotes = [];
  for (let i = 0; i < traduzir.length; i += BATCH) lotes.push(traduzir.slice(i, i + BATCH));
  const saida = { translated: {}, falhas: 0, parou: '' };
  const trabalhar = async () => {
    while (lotes.length && !saida.parou) {
      if (Date.now() > PRAZO) { saida.parou = 'o prazo desta rodada acabou.'; return; } // grava o que já veio e encerra
      const items = lotes.shift();
      const provider = fonte.atual;
      try {
        const lote = await traduzirLote(provider, lang, items, glossary);
        Object.assign(saida.translated, lote.ok);
        saida.falhas += lote.falhas;
      } catch (e) {
        if (!(e instanceof CotaEsgotada) || !fonte.trocar(provider, e)) { saida.parou = e.message; return; }
        lotes.unshift(items); // o mesmo lote vai para o próximo modelo
      }
    }
  };
  await Promise.all(Array.from({ length: PARALELO }, trabalhar));
  return saida;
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
  const fila = await listarModelos();
  const reserva = fila.slice(1).map((x) => x.model).join(', ');
  const fonte = criarFonte(fila);
  if (!fonte.atual) { console.error('i18n: defina GEMINI_API_KEY, GROQ_API_KEY ou OPENROUTER_API_KEY (grátis) para traduzir.'); process.exitCode = 1; return; }
  console.log(`i18n: traduzindo por ${nomeDe(fonte.atual)}${reserva ? `; reserva: ${reserva}` : ''}.`);
  let falhas = 0;
  let parou = '';
  for (const [lang, p] of Object.entries(plan)) {
    const rodada = parou ? { translated: {}, falhas: 0, parou } : await traduzirIdioma(fonte, lang, p.traduzir, state.glossary);
    falhas += rodada.falhas;
    parou = rodada.parou;
    core.writeLang(DIR, state, lang, rodada.translated);
  }
  const hashes = core.writeHashes(DIR, state);
  const resto = core.pending(core.plan(core.load(DIR)));
  console.log(`i18n: pronto (${Object.keys(hashes).length} chaves em dia${resto ? `, ${resto} ainda pendente(s)` : ''}).`);
  if (parou) console.warn(`i18n: ${parou} O que foi traduzido ficou gravado; a próxima rodada continua daqui.`);
  // Pendência não é erro do script: o workflow grava o progresso e o teste de paridade continua cobrando o resto.
  if (resto && process.env.GITHUB_ACTIONS) console.log(`::warning::i18n: ${resto} tradução(ões) ainda pendente(s)${falhas ? ` (${falhas} falharam nesta rodada)` : ''}.`);
}

main().catch((e) => { console.error(`i18n: ${e.message}`); process.exitCode = 1; });
