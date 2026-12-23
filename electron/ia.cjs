/*
 * IA na nuvem (fatia 1): a conexão com o OpenRouter, com a conta da própria pessoa.
 *
 *  - Conectar: OAuth PKCE no navegador (o OpenRouter cria uma chave só para o Nexo e devolve para um servidor de
 *    loopback em localhost, porta aleatória, que vive só durante o login) ou colar uma chave (sk-or-…), grátis ou paga.
 *  - A chave fica cifrada no cofre do sistema (safeStorage) em ia.bin. Sem cofre, ela vale só até fechar o app: nunca
 *    vai para o disco em texto puro. A chave nunca sai do processo principal (a tela só vê "conectado").
 *  - Modelos: a lista pública do OpenRouter, guardada por 1 h (pela CDN do Nexo quando dá, ia/catalogo.cjs); o Nexo recomenda o melhor grátis (src/ia/models.js) e,
 *    a cada uso, confere se ele continua grátis. Se deixou de ser, troca e avisa.
 *  - Cota: falha do provedor por trás do modelo (429 do pool compartilhado, 5xx, demora) pula para o PRÓXIMO modelo
 *    sem repetir o mesmo (repetir queima a cota do dia). O limite do dia da conta para tudo até a meia-noite UTC.
 *  - Modelos pagos: desligados por padrão. Ligados, só entram quando os grátis não respondem, e só enquanto o gasto do
 *    mês na conta estiver abaixo do teto que a pessoa escolheu. Aviso: essa parte ainda vai mudar em versões futuras.
 *  - Privacidade: antes de sair do PC, todo texto passa pelo mesmo redator do registro de erros (pasta pessoal, nome
 *    de usuário, e-mails, tokens e chaves) e ainda esconde IPs e endereços MAC.
 *  - Ao vivo (fatia 3): a resposta vem em streaming (SSE) e chega à tela palavra por palavra (onDelta). Raciocínio
 *    (delta.reasoning, <think>…</think>) e chamadas de ferramenta ficam num buffer invisível: nunca aparecem nem vão
 *    para o histórico. Se o modelo cai NO MEIO da resposta (erro dentro do fluxo, conexão cortada, 30 s sem nada), o
 *    próximo modelo recebe o que já foi escrito e continua da mesma frase (src/ia/stream.js tira o que ele repetir).
 *    A tela não perde nada do que já mostrou.
 *  - Groq (fatia 5, o primeiro provedor grátis além do OpenRouter): chave colada (gsk_…), cifrada em ia-groq.bin. É o
 *    próximo da fila: entra quando os grátis do OpenRouter não respondem (ou sozinho, sem OpenRouter), também no meio
 *    de uma resposta, continuando da mesma frase. O limite grátis do Groq é por modelo: um modelo no limite fica de lado
 *    até o retry-after e o próximo modelo do Groq tenta (src/ia/providers.js).
 *  - 0.11.15: NVIDIA NIM, Google AI Studio (Gemini) e Mistral entram na mesma fila, nessa ordem depois do Groq (a ordem
 *    do plano: os que não treinam com o que é enviado primeiro). Cada um tem a própria chave cifrada (ia-<id>.bin), os
 *    próprios modelos e o próprio jeito de limitar (por modelo ou pela conta inteira).
 *  - 0.11.17 (fatia 17.5): login 1-clique em ia/openrouter-oauth.cjs; a fila passa a ser ordenada pelo roteador
 *    (ia/roteamento.cjs: intenção local, perfil de 5 eixos, telemetria viva, cota Zero-429, failover sem retry cego e
 *    anel de privacidade), com o Raio-X na tela de Ajustes.
 *  - 0.11.18 (fatia 18.5): a IA que já roda neste PC entra sozinha no fim da fila (ia/local-discovery.cjs) e um provedor
 *    fora do ar vai para o fim em vez de atrasar cada pergunta (ia/circuit-breaker.cjs).
 *  - 0.11.19 (fatia 19.3): quem pergunta tem prioridade (ia/governador.cjs), e a IA deste PC só trabalha no fundo com ele
 *    livre (ia/local-quando.cjs).
 *  - 0.11.18 (fatia 18.6): o teto das chaves pagas virou um disjuntor com pré-voo, reserva e aviso (ia/teto-gasto.cjs).
 */
const Models = require('../src/ia/models.js');
const Stream = require('../src/ia/stream.js');
const Providers = require('../src/ia/providers.js');
const { criarFalhas } = require('./ia/falhas.cjs');
const { createOpenRouterOAuth } = require('./ia/openrouter-oauth.cjs');
const { criarTeto } = require('./ia/teto-gasto.cjs');
const { makeRedactor } = require('./scrubber.cjs');

const API = 'https://openrouter.ai/api/v1';
const KEY_RE = /^sk-or-[A-Za-z0-9_-]{20,200}$/;
const MODELS_TTL = 3600000; // a lista de modelos vale 1 h
const KEY_INFO_TTL = 300000; // o resumo da chave (cota do dia, gasto) vale 5 min
const TRY_MODELS = 3; // modelos grátis tentados por pergunta antes de desistir
const THOUGHT_MAX = 8000; // o raciocínio guardado por resposta (o "Pensou por N s" da Conversa)
const HEADERS = { 'HTTP-Referer': 'https://nexodevicecare.vercel.app', 'X-Title': 'Nexo Device Care' };
const QUEUE = Providers.QUEUE; // a fila depois do OpenRouter: Groq → NVIDIA → Cloudflare → Gemini → Mistral → llama.cpp
const PAID = Providers.PAID; // chaves pagas de outros provedores, com teto local (só depois de todos os grátis)
const ALL = [...QUEUE, ...PAID];

/** O cliente oficial da Anthropic (o pacote só é carregado quando alguém usa uma chave dela). */
function anthropicSdk(options) {
  const sdk = require('@anthropic-ai/sdk');
  const Anthropic = sdk.default || sdk;
  return new Anthropic(options);
}

// As partes de createIa (electron/ia/), instaladas na ordem do código original.
const Governador = require('./ia/governador.cjs');

const PARTES = [
  require('./ia/chaves-e-estado.cjs'), require('./ia/placa-local.cjs').instalar, require('./ia/llamacpp-llguidance.cjs').instalar, Governador.instalar, require('./ia/provedores.cjs'),
  require('./ia/roteamento.cjs'), require('./ia/local-discovery.cjs').instalar, require('./ia/perguntar.cjs'), Governador.envolver,
  require('./ia/qualidade.cjs').instalar, require('./ia/enxame.cjs').instalar, require('./ia/two-stage.cjs').instalar,
  require('./ia/vision-bridge.cjs').instalar, require('./ia/conexoes.cjs')
];

function createIa({ fs, path, dir, fetch, safeStorage, openExternal, createServer, randomBytes, anthropic = anthropicSdk, home = '', user = '', now = Date.now, timeoutMs = 60000, idleMs = 30000, attemptMs = 120000, log = () => {}, aoTeto = () => {}, estadoPC = () => null, memoriaDaPlaca = async () => null, encerrarTravado = async () => false, catalogoCdn = () => null, governo = {}, tr = (_chave, _vars, texto) => texto }) {
  const { falha, frase } = criarFalhas(tr);
  const ctx = {}; // as partes (electron/ia/) leem e escrevem aqui
  Object.assign(ctx, {
    ALL, API, HEADERS, KEY_INFO_TTL, KEY_RE, MODELS_TTL, Models, PAID, Providers,
    QUEUE, Stream, THOUGHT_MAX, TRY_MODELS, anthropic, attemptMs, createServer, dir, falha, fetch, frase, fs, home,
    catalogoCdn, encerrarTravado, estadoPC, idleMs, log, makeRedactor, memoriaDaPlaca, now, opcoesDoGoverno: governo, openExternal, path, randomBytes, safeStorage, timeoutMs,
    user
  });
  ctx.oauth = createOpenRouterOAuth({ createServer, openExternal, fetch, textos: { ok: () => frase('login.abaOk'), erro: () => frase('login.abaErro') }, ...(randomBytes ? { randomBytes } : {}) });
  ctx.teto = criarTeto({ byok: () => ctx.byok(), now, avisar: aoTeto });
  PARTES.forEach((instalar) => instalar(ctx)); // na ordem de PARTES
  const {
    ask, connectOAuth, connectedNow, disconnect, disconnectProvider, dismissChange, exportKeys, redact, refreshAll, setByok,
    setKey, setPaid, setProviderKey, state, test
  } = ctx;
  return {
    state, connectedNow, connectOAuth, setKey, disconnect, setPaid,
    setProviderKey, disconnectProvider, setByok,
    setGroqKey: (value) => setProviderKey('groq', value),
    disconnectGroq: () => disconnectProvider('groq'),
    refreshModels: refreshAll, ask, duasEtapas: ctx.duasEtapas, enxame: ctx.enxame, desempatar: ctx.desempatar, verImagem: ctx.verImagem, test, dismissChange, _redact: redact,
    exportKeys, // cofre de contas (electron/sync/vault-accounts.cjs)
    // 17.5: Raio-X do Leque de IAs, micro-benchmark e descoberta de plataformas
    raioX: async () => { await ctx.load(); return { ...ctx.raioXAgora(), qualidade: await ctx.qualidade.resumo() }; },
    qualidade: ctx.qualidade, // 0.11.19: acerto de primeira das habilidades e dos pedidos com contrato
    perfilar: async () => { await ctx.load(); const r = await ctx.perfilar(); await ctx.savePublic(); return r; },
    descobrir: () => ctx.discovery.varrer(),
    cotaBaixa: (preferida) => ctx.cotaBaixa(preferida), // 0.11.19: a conversa vai resumida para a cota render
    jogoAbriu: () => ctx.jogoAbriu(), // 0.11.20: a IA deste PC devolve a memória da placa
    folga: () => ctx.folga(), // 0.11.19: quantos pensamentos do Cortex ainda cabem hoje na cota grátis
    importKey: (id, value) => (id === 'openrouter' ? setKey(value) : setProviderKey(id, value))
  };
}

module.exports = { createIa, KEY_RE };
