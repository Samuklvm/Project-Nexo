/*
 * O que a IA deste PC sabe fazer (v0.11.19, fatia 19.3, item 39): qual programa está atendendo naquele endereço, que
 * modelos ele tem, o tamanho de cada um e qual já está na memória. É o que separa "tem uma IA local" de "tem um modelo
 * pequeno, já carregado, que dá para usar agora" (local-quando.cjs).
 *
 *  - Só leitura, só neste PC (127.0.0.1 ou localhost) e com 250 ms por pergunta. Nada carrega nem descarrega modelo.
 *  - Cada programa responde numa porta própria do jeito dele, e uns imitam os outros (o KoboldCpp responde como Ollama e
 *    como llama.cpp): quem decide é o sinal que só aquele programa dá, do mais específico ao mais comum.
 *  - Jan e GPT4All só têm a lista comum de modelos: dá para usar, sem saber o que está carregado.
 */
'use strict';

const PRAZO_MS = 250;
const LOCAIS = new Set(['127.0.0.1', 'localhost']);
const TAMANHO = /(?:^|[^a-z0-9.])e?(?:(\d{1,2})x)?(\d{1,4}(?:\.\d{1,2})?)([bm])(?![a-z0-9])/g;

/** O tamanho em bilhões de parâmetros escrito num nome: "qwen3:8b" -> 8, "mixtral-8x7b" -> 56, "gemma-270m" -> 0.27, sem número -> 0. */
function tamanhoDe(texto) {
  let maior = 0;
  for (const [, vezes, numero, letra] of String(texto || '').toLowerCase().matchAll(TAMANHO)) {
    maior = Math.max(maior, (Number(vezes) || 1) * Number(numero) * (letra === 'm' ? 0.001 : 1));
  }
  return maior;
}
const modelo = (id, tamanho, carregado) => ({ id: String(id), b: tamanhoDe(tamanho) || tamanhoDe(id), carregado });

/** Como reconhecer cada programa: os endereços que ele responde e o que se lê deles. null: não é ele. */
const PROGRAMAS = Object.freeze([
  {
    id: 'koboldcpp', caminhos: ['/api/extra/version', '/v1/models'],
    ler: ([versao, lista]) => (versao?.result === 'KoboldCpp' ? { versao: versao.version, precisaChave: versao.protected === true, modelos: (lista?.data || []).map((m) => modelo(m.id, '', true)) } : null)
  },
  {
    id: 'lmstudio', caminhos: ['/api/v0/models'],
    ler: ([lista]) => (Array.isArray(lista?.data) && lista.data.some((m) => m?.state) ? { modelos: lista.data.filter((m) => m?.type !== 'embeddings').map((m) => modelo(m.id, '', m.state === 'loaded')) } : null)
  },
  {
    id: 'ollama', caminhos: ['/api/tags', '/api/ps'],
    ler: ([lista, vivos]) => {
      if (!Array.isArray(lista?.models)) return null;
      const naMemoria = new Set((vivos?.models || []).map((m) => m?.name || m?.model));
      return { modelos: lista.models.filter((m) => m && !m.remote_host && !m.remote_model).map((m) => modelo(m.name || m.model, m.details?.parameter_size, naMemoria.has(m.name || m.model))) };
    }
  },
  {
    id: 'llamacpp', caminhos: ['/props', '/v1/models'],
    // O llama-server só sobe com o modelo já na memória; o nome do arquivo diz o tamanho quando o apelido não diz.
    ler: ([props, lista]) => (typeof props?.build_info === 'string' && props.default_generation_settings ? { versao: props.build_info, modelos: (lista?.data || []).map((m) => modelo(m.id, String(props.model_path || '').split(/[\\/]/).at(-1), true)) } : null)
  }
]);
/** Sem sinal próprio: a porta de fábrica é a única pista. */
const PORTAS = Object.freeze({ 1337: 'jan', 4891: 'gpt4all' });

/** -> { programa, versao?, precisaChave, modelos: Map(id -> { id, b, carregado }) } ou null se o endereço não é deste PC. */
async function sondarCapacidades(fetch, endereco) {
  let base;
  try { base = new URL(endereco); } catch { return null; }
  if (!LOCAIS.has(base.hostname)) return null;
  const lidos = new Map(); // cada endereço é lido uma vez só, mesmo que dois programas o usem
  const ler = (caminho) => {
    if (!lidos.has(caminho)) {
      lidos.set(caminho, (async () => {
        const r = await fetch(`${base.origin}${caminho}`, { signal: AbortSignal.timeout(PRAZO_MS) });
        return r.ok ? r.json() : null;
      })().catch(() => null));
    }
    return lidos.get(caminho);
  };
  const achados = await Promise.all(PROGRAMAS.map(async (p) => {
    try { const r = p.ler(await Promise.all(p.caminhos.map(ler))); return r && { ...r, programa: p.id }; } catch { return null; } // resposta torta: não é ele
  }));
  const a = achados.find(Boolean) || { programa: PORTAS[base.port] || 'outro', modelos: [] };
  return { programa: a.programa, ...(a.versao ? { versao: String(a.versao).slice(0, 40) } : {}), precisaChave: a.precisaChave === true, modelos: new Map(a.modelos.map((m) => [m.id, m])) };
}

module.exports = { PRAZO_MS, sondarCapacidades, tamanhoDe };
