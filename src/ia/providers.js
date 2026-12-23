/*
 * IA na nuvem — provedores grátis além do OpenRouter (fase 2, item 5: um provedor por vez). A parte pura: o endereço,
 * o formato da chave, quais modelos do provedor servem para conversar (e em que ordem) e como ler uma falha. Sem rede.
 *
 * Fila do plano (Provedores IA, "retomada cirúrgica"): os grátis do OpenRouter primeiro; se estiverem ocupados ou a cota
 * acabar, o próximo provedor saudável, continuando da mesma frase se o anterior caiu no meio. A ordem é a do plano:
 * Groq → NVIDIA NIM → os que usam o que é enviado para treinar (Google AI Studio fora da UE/Reino Unido/EEE e o plano
 * Experiment da Mistral) por último. O anel sem treino (OpenRouter, Groq, NVIDIA) vem primeiro.
 *
 * Groq (conferido na documentação em 08/12/2026): API compatível com a da OpenAI em api.groq.com/openai/v1, chave
 * "gsk_…" criada no console (sem cartão). O limite grátis é POR MODELO (pedidos por minuto e por dia), então um modelo
 * no limite não impede o próximo. retry-after (segundos) só vem no 429; x-ratelimit-*-requests é o do dia. Por
 * padrão, o Groq não guarda o que é enviado nas respostas (só registros de problema/abuso, até 30 dias).
 *
 * NVIDIA NIM (conferido em 09/12/2026): integrate.api.nvidia.com/v1, compatível com a OpenAI, chave "nvapi-…" criada em
 * build.nvidia.com (sem cartão). O limite grátis é da CONTA (~40 pedidos por minuto somando todos os modelos): um 429
 * pausa o provedor inteiro, não só o modelo. Sem treino com o que é enviado.
 *
 * Google AI Studio / Gemini (conferido em 09/12/2026): a camada compatível com a OpenAI em
 * generativelanguage.googleapis.com/v1beta/openai, chave "AIza…" (Authorization: Bearer). O limite grátis é por modelo
 * e o do dia volta à meia-noite do Pacífico. O 429 do Gemini NÃO traz Retry-After: o tempo vem (às vezes) no corpo, em
 * RetryInfo.retryDelay ("37s") ou no texto ("Please retry in 37.2s"); sem nada disso, espera 1 min. No grátis, fora da
 * UE/Reino Unido/EEE, o Google pode usar o que é enviado para melhorar os produtos (por isso vai no fim da fila).
 *
 * Cloudflare Workers AI (conferido em 09/12/2026): api.cloudflare.com/client/v4/accounts/<conta>/ai/v1, compatível com a
 * OpenAI, com um token de API (Bearer) e o ID da conta (32 caracteres hexadecimais). A cota grátis é da conta (10 mil
 * "neurons" por dia, volta à meia-noite UTC). A lista de modelos não é a da OpenAI: vem de /ai/models/search. Sem treino.
 *
 * Z.ai (conferido em 22/12/2026): api.z.ai/api/paas/v4, compatível com a OpenAI. Só os modelos "Free" da tabela de preços
 * dela (GLM-4.7-Flash e GLM-4.5-Flash); sem endereço documentado para listar modelos. Não publica o limite grátis: vale o
 * código que vem no erro. Diz que não treina com o conteúdo da API, salvo para prevenir abuso, e processa em Singapura.
 *
 * llama.cpp local (opcional): o llama-server que a própria pessoa roda no PC, compatível com a OpenAI em
 * http://127.0.0.1:<porta>/v1. Só endereços do próprio PC (127.0.0.1/localhost): nada sai do PC. Fica no fim da fila
 * (é o mais lento), mas nunca tem cota.
 *
 * Mistral (conferido em 09/12/2026): api.mistral.ai/v1, compatível com a OpenAI. O plano grátis (Experiment) pede
 * número de telefone e aceita que o uso treine os modelos da Mistral; limites por espaço de trabalho (1 pedido/s e uma
 * cota de tokens por mês). Um 429 pausa o provedor.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./models.js'), require('./pricing-catalog.js'), [require('./providers/catalogo.js'), require('./providers/escolha-de-modelos.js')]);
  else root.NexoIaProviders = factory(root.NexoIaModels, root.NexoIaPrecos, ['catalogo', 'escolha-de-modelos'].map((nome) => root.NexoPartes[`providers/${nome}`]));
})(typeof self !== 'undefined' ? self : this, function (Models, Precos, partes) {
  const ctx = { Models, Precos };
  partes.forEach((instalar) => instalar(ctx)); // catalogo, escolha-de-modelos
  const {
    ANTHROPIC, CLOUDFLARE, GEMINI, GOOGLE_PAID, GROQ, LOCAL, MISTRAL, NVIDIA, OPENAI, PAID, QUEUE, ZAI, apiOf, byId,
    classify, classifyGroq, costUsd, extraBody, modelsFrom, modelsUrl, nextPacificMidnight, paidModel, rank,
    rankCloudflare, rankGemini, rankGroq, rankLocal, rankMistral, rankNvidia, rankZai, tokenOf
  } = ctx;

  /*
   * Anthropic: a conversa no formato da API de Mensagens. As mensagens "system" viram o campo system; as outras se
   * alternam usuário/assistente (duas seguidas do mesmo lado viram uma) e começam pelo usuário.
   * Cache (item 39): a mensagem de sistema que diz onde acaba a parte fixa (fixo, em letras) vira dois blocos: o fixo
   * (identidade e ferramentas, igual em toda pergunta) com a marca de cache e, depois, o que muda (o que o Cortex sabe
   * do PC). Repetir a parte fixa em até 5 minutos custa de 5% a 10% do preço.
   */
  const CACHE_MIN = 2000; // letras: abaixo de ~512 tokens a Anthropic nem guarda
  function anthropicBody(model, messages, maxTokens) {
    const m = paidModel(ANTHROPIC, model);
    const system = [];
    const turns = [];
    let fixo = 0;
    for (const msg of Array.isArray(messages) ? messages : []) {
      const content = String((msg && msg.content) || '');
      if (!content) continue;
      if (msg.role === 'system') { if (!system.length && msg.fixo >= CACHE_MIN) fixo = Math.min(msg.fixo, content.length); system.push(content); continue; }
      const role = msg.role === 'assistant' ? 'assistant' : 'user';
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.content += `\n\n${content}`;
      else turns.push({ role, content });
    }
    if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', content: '(continue)' });
    const body = { model: m.id, max_tokens: m.effort ? maxTokens + 1536 : maxTokens, messages: turns };
    const junto = system.join('\n\n');
    if (fixo) body.system = [{ type: 'text', text: junto.slice(0, fixo), cache_control: { type: 'ephemeral' } }, ...(junto.slice(fixo).trim() ? [{ type: 'text', text: junto.slice(fixo) }] : [])];
    else if (junto) body.system = junto;
    if (m.thinking) body.thinking = { ...m.thinking };
    if (m.effort) { body.output_config = { effort: m.effort }; body.thinking = { type: 'adaptive', display: 'summarized' }; }
    return body;
  }
  /** O motivo de fim da Anthropic no vocabulário da OpenAI que o resto do Nexo usa. */
  const anthropicFinish = (reason) => (reason === 'max_tokens' ? 'length' : reason === 'refusal' ? 'content_filter' : 'stop');

  return { GROQ, NVIDIA, CLOUDFLARE, ZAI, GEMINI, MISTRAL, LOCAL, QUEUE, OPENAI, GOOGLE_PAID, ANTHROPIC, PAID, anthropicBody, anthropicFinish, paidModel, costUsd, byId, apiOf, tokenOf, modelsUrl, modelsFrom, rank, rankGroq, rankNvidia, rankCloudflare, rankGemini, rankMistral, rankLocal, rankZai, classify, classifyGroq, nextPacificMidnight, extraBody };
});
