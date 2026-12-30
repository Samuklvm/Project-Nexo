/* Parte da ponte simulada (dev/mock-bridge.js), carregada logo depois dela pela dev/preview.html. Não entra no instalador. */
// ---- 0.5.0 (simulado): biblioteca, laboratório, Atlas, conta e segundo plano. Nomes de jogos inventados.
(function () {
  const cover = (title, hue, shape) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='900'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${hue},70%,55%)'/><stop offset='1' stop-color='hsl(${hue + 40},60%,12%)'/></linearGradient><radialGradient id='s' cx='.7' cy='.3' r='.6'><stop offset='0' stop-color='hsl(${hue + 180},90%,75%)' stop-opacity='.9'/><stop offset='1' stop-color='hsl(${hue + 180},90%,75%)' stop-opacity='0'/></radialGradient></defs><rect width='600' height='900' fill='url(#g)'/><circle cx='420' cy='260' r='${shape}' fill='url(#s)'/><path d='M0 700 L160 560 L300 650 L460 500 L600 620 L600 900 L0 900Z' fill='hsl(${hue + 20},50%,8%)' opacity='.85'/><text x='40' y='800' font-family='Segoe UI,Arial' font-weight='800' font-size='58' fill='white'>${title}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  const day = 86400000; const now = Date.now();
  let quieto = { ligado: false, grade: '0'.repeat(168), agora: false, quieto: false, porque: null, muda: null };
  const portatil = new URLSearchParams(location.search).has('notebook');
  const redeLinux = { placa: 'enp5s0', fila: portatil ? { estado: 'nao', porque: 'notebook' } : { estado: 'pode', porque: '' }, envio: portatil ? { estado: 'pode', porque: '' } : { estado: 'nao', porque: 'fila' }, avisos: { estado: 'pode', porque: '' } };
  const games = [
    ['Aurora Drift', 'steam', 'Steam', 205, 140, 1], ['Cinder Vale', 'steam', 'Steam', 18, 200, 3], ['Hollow Signal', 'epic', 'Epic Games', 280, 0, 6], ['Neon Tide', 'steam', 'Steam', 320, 180, 9],
    ['Lumen Protocol', 'xbox', 'Xbox', 160, 160, 0], ['Starfall Tactics', 'gog', 'GOG', 45, 0, 14], ['Pale Harbor', 'steam', 'Steam', 190, 120, 30], ['Ironbloom', 'ea', 'EA', 10, 0, 0],
    ['Velvet Circuit', 'steam', 'Steam', 300, 220, 2], ['Rift Runner', 'riot', 'Riot', 0, 0, 1], ['Moss & Meteor', 'manual', 'Adicionado por você', 110, 0, 0], ['Echoes of Kaur', 'ubisoft', 'Ubisoft', 25, 150, 60]
  ].map(([name, source, sourceLabel, hue, shape, daysAgo], index) => ({ id: `${source}-${index}`, name, source, sourceLabel, hue, sizeBytes: (8 + index * 7) * 1e9, lastPlayed: daysAgo ? now - daysAgo * day : null,
    cover: shape ? cover(name, hue, shape) : null, icon: null, canLaunch: source !== 'xbox' && index % 4 !== 3, installed: index % 4 !== 3, coverSource: shape ? (source === 'steam' ? 'cache local da Steam' : 'pasta do jogo') : null }));
  const sessions = JSON.parse(localStorage.getItem('nexo-sessions-v1') || '[]');
  if (!sessions.length) {
    const t = now - 2 * day;
    localStorage.setItem('nexo-sessions-v1', JSON.stringify([{ id: 's1', name: 'Aurora Drift', gameId: 'steam-0', auto: true, startedAt: t, endedAt: t + 3600e3, profile: 'jogos', timeline: [{ s: 0, cpu: 30, maxCore: 60, mem: 55, gpu: 96 }, { s: 3600, cpu: 32, maxCore: 64, mem: 57, gpu: 97 }], fpsSeries: [88, 91, 86, 90],
      report: { conclusion: 'A placa de vídeo foi o limite em 94% do tempo: o processador tem folga.', findings: [], game: { name: 'Aurora Drift' }, fps: { avgFps: 89, p1LowFps: 61, p01LowFps: 48, frameMs: { p50: 11.2, p99: 16.4 }, stutterCount: 3, hasBusy: true, gpuBoundShare: 0.94, cpuBoundShare: 0.04 }, meta: { durationS: 3600, hasFps: true, hasGpuSensor: true }, foreground: [], background: {}, limits: 'Simulado.' } }]));
  }
  const LINUX = window.__nexoPlatform === 'linux';
  const ESPACO = () => (LINUX ? NexoLab.LINUX_SPACE : NexoLab.SPACE);
  const ADOTADO = { name: 'Ajustes do Linux', itens: [{ arquivo: '/proc/sys/vm/page-cluster', antes: '3', depois: '0', ficava: false }, { disco: 'zram0', antes: 'zstd', depois: 'lz4' }] };
  const listeners = { lab: new Set(), settings: new Set() };
  const settings = { autoSession: false, arrumarJogo: true, arrumarCriacao: true, limparEspera: true, dnsReserva: true, placaFria: true, nvidiaStudio: false, pedirGameMode: false, tray: false, openAtLogin: false, onlineCovers: false, packaged: true, platform: 'win32' };
  let account = { configured: true, configSource: 'build', encrypted: true, profile: null, avatar: null };
  let cancelled = false;
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const reboot = { state: null, history: [], listeners: new Set(), busy: false };
  const rebootView = () => {
    const { state } = reboot;
    const action = state && state.status === 'running' ? NexoRebootTest.nextAction(state, { bootAt: state.armedAt - 1, now: Date.now() }).type : 'idle';
    return { supported: true, state, action, busy: reboot.busy, restartAt: null, permissions: state ? NexoRebootTest.permissionCount(state.order, state.admin) : 0, preview: state && state.boots.length >= 2 ? NexoRebootTest.verdict(state) : null, history: reboot.history };
  };
  /** Prévia: simula um boot do teste com reinício (etapas, medição e veredito) sem reiniciar nada. */
  async function simulateBoot() {
    let { state } = reboot;
    if (!state || state.status !== 'running') return;
    reboot.busy = true;
    const config = state.order[state.step];
    const steps = ['Esperando o Windows terminar de ligar (120 s)', 'Esperando o processador sossegar (12%)', 'Medindo o processador em repouso', 'Teste ritmo de quadros (rodada 2 de 3)', 'Teste disco (rodada 3 de 3)'];
    for (const [index, text] of steps.entries()) {
      reboot.listeners.forEach((cb) => cb({ stage: 'medindo', text, pct: Math.round((index / steps.length) * 100), step: state.step, steps: state.order.length, config }));
      // eslint-disable-next-line no-await-in-loop -- simula as etapas uma depois da outra, como no teste real
      await wait(500);
    }
    const gain = config === 'B' ? 1.06 : 1;
    const jitter = () => 1 + (Math.random() - 0.5) * 0.02;
    const metrics = { desktop: 9.4 / gain * jitter(), boot: 21 * jitter(), idleCpu: 2.4 / gain * jitter(), memUsed: 4.1 / (config === 'B' ? 1.04 : 1) * jitter(), processes: Math.round((config === 'B' ? 196 : 214) * jitter()), services: Math.round((config === 'B' ? 92 : 104) * jitter()) };
    for (const mode of NexoRebootTest.BENCHES) metrics[mode] = (mode === 'frames' || mode === 'latency' ? 1000 * gain : 1000) * jitter();
    state = NexoRebootTest.recordBoot(state, { bootAt: Date.now() - 200000, metrics, rounds: {}, quiet: true, viaRunOnce: true }, Date.now());
    const next = NexoRebootTest.nextAction(state, { bootAt: 0, now: Date.now() });
    if (next.type === 'switch') state = NexoRebootTest.markSwitched(state, next.config, Date.now());
    if (next.type === 'finish') {
      const result = NexoRebootTest.verdict(state);
      state = { ...state, status: 'done', phase: 'done', result, kept: result.keep, applied: result.keep, finishedAt: Date.now() };
      reboot.history.unshift(state);
    }
    reboot.state = { ...state, armedAt: Date.now() };
    reboot.busy = false;
    reboot.listeners.forEach((cb) => cb({ stage: next.type === 'finish' ? 'pronto' : 'aguardando', text: '', pct: 100 }));
  }
  // Contas: Steam encontrada neste PC; "Entrar com a Steam" simula o login oficial.
  const conn = { steam: { installed: true, connected: false, steamId: null, personaName: null, avatar: null, hasKey: false, owned: null, signedIn: false, visible: null, loginAvailable: true,
    detected: [{ steamId: '76561198000000001', personaName: 'Viajante', avatar: null, mostRecent: true }] }, xbox: { configured: false, connected: false }, discord: { configured: true, enabled: false, showGame: true, showNexo: false, ready: false } };
  // IA na nuvem (OpenRouter): conectar simula o navegador; "Testar" responde depois de um instante.
  const iaState = { connected: false, source: null, persistent: true, vault: true, invalid: false, key: null, recommended: null, alternatives: [], freeCount: 0, modelsAt: null, changed: null, exhaustedUntil: 0, usedToday: 0,
    paid: { on: false, capUsd: 0 },
    ready: false, groq: null, providers: [] };
  // A fila depois do OpenRouter (0.11.15): Groq → NVIDIA NIM → Google AI Studio → Mistral.
  const MOCK_PROV = [
    { id: 'groq', name: 'Groq', trains: false, re: /^gsk_[A-Za-z0-9]{20,200}$/, model: { id: 'openai/gpt-oss-120b', name: 'openai/gpt-oss-120b', reasons: [{ c: 'params', n: 120 }, { c: 'contextK', n: 131 }, { c: 'groqFast' }] }, alternatives: [{ id: 'qwen/qwen3.8-27b', name: 'qwen/qwen3.8-27b' }] },
    { id: 'nvidia', name: 'NVIDIA NIM', trains: false, re: /^nvapi-[A-Za-z0-9_-]{20,200}$/, model: { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', name: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', reasons: [{ c: 'params', n: 253 }, { c: 'nvidiaHost' }, { c: 'nvidiaNoTrain' }] }, alternatives: [{ id: 'meta/llama-3.3-70b-instruct', name: 'meta/llama-3.3-70b-instruct' }] },
    { id: 'cloudflare', name: 'Cloudflare Workers AI', trains: false, re: /^[a-f0-9]{32}:[A-Za-z0-9_-]{35,80}$/, model: { id: '@cf/openai/gpt-oss-120b', name: 'openai/gpt-oss-120b', reasons: [{ c: 'params', n: 120 }, { c: 'cfHost' }, { c: 'cfNoTrain' }] }, alternatives: [{ id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'meta/llama-3.3-70b-instruct-fp8-fast' }] },
    { id: 'zai', name: 'Z.ai', trains: false, re: /^[A-Za-z0-9._-]{24,200}$/, model: { id: 'glm-4.7-flash', name: 'glm-4.7-flash', reasons: [{ c: 'zaiFree' }, { c: 'zaiNoTrain' }] }, alternatives: [{ id: 'glm-4.5-flash', name: 'glm-4.5-flash' }] },
    { id: 'gemini', name: 'Google AI Studio', trains: true, re: /^AIza[A-Za-z0-9_-]{30,60}$/, model: { id: 'gemini-2.5-flash', name: 'gemini-2.5-flash', reasons: [{ c: 'flash' }, { c: 'contextM', n: 1 }] }, alternatives: [{ id: 'gemini-2.5-flash-lite', name: 'gemini-2.5-flash-lite' }] },
    { id: 'mistral', name: 'Mistral', trains: true, re: /^[A-Za-z0-9]{32}$/, model: { id: 'mistral-medium-latest', name: 'mistral-medium-latest', reasons: [{ c: 'contextK', n: 131 }, { c: 'tools' }, { c: 'mistralEu' }] }, alternatives: [{ id: 'mistral-small-latest', name: 'mistral-small-latest' }] },
    { id: 'llamacpp', name: 'llama.cpp', trains: false, re: /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}\/?$/, model: { id: 'qwen3-8b-q4_k_m.gguf', name: 'qwen3-8b-q4_k_m.gguf', reasons: [{ c: 'local' }, { c: 'noQuota' }] }, alternatives: [] }
  ];
  iaState.providers = MOCK_PROV.map(({ re, model, alternatives, ...p }) => ({ ...p, connected: false, persistent: true, invalid: false, model: null, alternatives: [], modelCount: 0, limitedUntil: 0, usedToday: 0 }));
  iaState.groq = iaState.providers[0];
  iaState.byok = { capUsd: 0, spentUsd: 0, month: new Date().toISOString().slice(0, 7), nivel: 'desligado', fracao: 0, tokensHoje: 0, tokensDia: 0, desempate: false };
  // Modelos, preços e contas saem do catálogo e do simulador de verdade (dev/build-preview.cjs carrega os dois).
  const paidModels = (inicio) => NexoIaPrecos.MODELOS.filter((m) => m.id.startsWith(inicio)).map((m) => {
    const p = NexoIaPrecos.precoEm(m, Date.now()), virada = NexoIaPrecos.proximaVirada(m, Date.now());
    return { id: m.id, label: m.label, in: p.in, out: p.out, mes: Object.fromEntries(Object.keys(NexoIaSimulador.PERFIS).map((k) => [k, NexoIaSimulador.simular(m, k, Date.now())])), ...(virada ? { virada } : {}) };
  });
  iaState.paidKeys = [{ id: 'openai', name: 'OpenAI', inicio: 'gpt-' }, { id: 'googlepago', name: 'Google Gemini API', inicio: 'gemini-' }, { id: 'anthropic', name: 'Anthropic (Claude)', inicio: 'claude-' }]
    .map(({ inicio, ...k }) => { const models = paidModels(inicio); return { ...k, connected: false, persistent: true, invalid: false, model: models[0].id, models }; });
  const iaReady = () => { iaState.ready = iaState.connected || iaState.providers.some((p) => p.connected); };
  const provOn = async (id, key) => {
    await wait(400);
    const paidKey = iaState.paidKeys.find((k) => k.id === id);
    if (paidKey) { if (String(key || '').trim().length < 20) throw new Error('Chave curta demais.'); paidKey.connected = true; return JSON.parse(JSON.stringify(iaState)); }
    const m = MOCK_PROV.find((p) => p.id === id);
    const st = iaState.providers.find((p) => p.id === id);
    if (!m || !m.re.test(String(key || '').trim())) throw new Error(`Isso não parece uma chave do ${m ? m.name : id}.`);
    Object.assign(st, { connected: true, model: m.model, alternatives: m.alternatives, modelCount: 1 + m.alternatives.length });
    iaReady(); return JSON.parse(JSON.stringify(iaState));
  };
  const provOff = (id) => { const pk = iaState.paidKeys.find((k) => k.id === id); if (pk) { pk.connected = false; return JSON.parse(JSON.stringify(iaState)); } return provOffQueue(id); };
  const provOffQueue = (id) => { Object.assign(iaState.providers.find((p) => p.id === id), { connected: false, model: null, alternatives: [], modelCount: 0 }); iaReady(); return JSON.parse(JSON.stringify(iaState)); };
  const iaOn = () => Object.assign(iaState, { connected: true, source: 'oauth', key: { freeTier: true, daily: { used: 3, limit: 50, remaining: 47 }, usageMonthly: 0, limitRemaining: null },
    visao: { id: 'nvidia/nemotron-3.5-super-vl:free', name: 'NVIDIA: Nemotron 3.5 Super VL (free)' },
    recommended: { id: 'nvidia/nemotron-3-super-120b-a12b:free', name: 'NVIDIA: Nemotron 3 Super (free)', reasons: [{ c: 'tools' }, { c: 'json' }, { c: 'contextK', n: 262 }, { c: 'params', n: 120 }] },
    alternatives: [{ id: 'google/gemma-4-31b-it:free', name: 'Google: Gemma 4 31B (free)' }, { id: 'qwen/qwen3-coder:free', name: 'Qwen3 Coder (free)' }], freeCount: 23, modelsAt: Date.now() });
  const sentido = { id: 'bekko-v1-a8m-256', nome: 'bekko-embedding-v1-a8m', bytes: 164400000, instalado: false, baixando: false, pct: 0, erro: null };
  if (/[?&]ia\b/.test(location.search)) { iaOn(); iaReady(); }
  Object.assign(window.nexoDesktop, {
    iaGet: async () => JSON.parse(JSON.stringify(iaState)),
    iaConnect: async () => { await wait(900); iaOn(); iaReady(); return JSON.parse(JSON.stringify(iaState)); },
    iaSetKey: async () => { await wait(400); iaOn(); iaReady(); iaState.source = 'manual'; return JSON.parse(JSON.stringify(iaState)); },
    iaDisconnect: async () => { Object.assign(iaState, { connected: false, source: null, key: null }); iaReady(); return JSON.parse(JSON.stringify(iaState)); },
    iaSentido: async () => { if (sentido.baixando && (sentido.pct += 9) >= 100) Object.assign(sentido, { baixando: false, instalado: true, pct: 100 }); return { ...sentido }; },
    iaSentidoAquecer: async () => {},
    iaSentidoBaixar: async () => ({ ...Object.assign(sentido, { baixando: true, pct: 4 }) }),
    iaSentidoCancelar: async () => ({ ...Object.assign(sentido, { baixando: false }) }),
    iaSentidoRemover: async () => ({ ...Object.assign(sentido, { instalado: false, pct: 0 }) }),
    iaSetGroqKey: (key) => provOn('groq', key),
    iaDisconnectGroq: async () => provOff('groq'),
    iaSetProviderKey: (id, key) => provOn(id, key),
    iaRaioX: async () => ({
      ultima: null,
      local: { nome: 'Ollama', modelos: 2, carregados: [], placa: { modelo: 'llama3.1:8b', usa: 6.4e9, tem: 6.9e9, conversa: 5120, naPlaca: 32, camadas: 32, cedeu: ['lote', 'conversa'] }, devolvida: { em: Date.now() - 3600000, bytes: 5.4e9, modelos: ['llama3.1:8b'] } },
      modelos: [{ provedor: 'zai', provedorNome: 'Z.ai', modelo: 'glm-4.7-flash', nome: 'glm-4.7-flash', anel: 'zero-treino', fortes: ['ferramentas'], fracos: ['velocidade'], ttftMs: 910, sucesso: 0.93, n: 14, cota: 0.8 }],
      qualidade: { minimo: 5, habilidade: [{ nome: 'pc-lento', usos: 12, acertos: 10, taxa: 10 / 12 }, { nome: 'travadas-em-jogo', usos: 3, acertos: 3, taxa: null }], pedido: [{ nome: 'descoberta', usos: 9, acertos: 8, taxa: 8 / 9 }] }
    }),
    iaDisconnectProvider: async (id) => provOff(id),
    iaSetByok: async (patch) => { const b = iaState.byok; if (Number.isFinite(patch.capUsd)) b.capUsd = patch.capUsd; if (Number.isFinite(patch.tokensDia)) b.tokensDia = patch.tokensDia; if (typeof patch.desempate === 'boolean') b.desempate = patch.desempate; b.fracao = b.capUsd > 0 ? b.spentUsd / b.capUsd : 0; b.nivel = b.capUsd > 0 ? 'livre' : 'desligado'; for (const [k, v] of Object.entries(patch.model || {})) { const pk = iaState.paidKeys.find((x) => x.id === k); if (pk) pk.model = v; } return JSON.parse(JSON.stringify(iaState)); },
    iaSetPaid: async (p) => { iaState.paid = { on: p.on ?? iaState.paid.on, capUsd: Number.isFinite(p.capUsd) ? p.capUsd : iaState.paid.capUsd }; return JSON.parse(JSON.stringify(iaState)); },
    iaRefreshModels: async () => { await wait(500); iaState.modelsAt = Date.now(); return JSON.parse(JSON.stringify(iaState)); },
    iaDismissChange: async () => { iaState.changed = null; return JSON.parse(JSON.stringify(iaState)); },
    iaTest: async () => {
      await wait(1200);
      const first = iaState.connected ? null : iaState.providers.find((p) => p.connected);
      if (iaState.key) { iaState.usedToday += 1; iaState.key.daily.used += 1; } else if (first) first.usedToday += 1;
      return { text: 'Conexão funcionando: estou pronto para ajudar a cuidar do seu PC.', model: first ? first.model.id : iaState.recommended.id, via: first ? first.id : 'gratis', ms: 1180, state: JSON.parse(JSON.stringify(iaState)) };
    }
  });
  // Sala Conversa: várias conversas; responde depois de um instante, mostrando os passos (juntando → perguntando → trocando).
  const conv = { convs: [], atual: null, busy: null, seq: 0 };
  const stepHandlers = new Set();
  const deltaHandlers = new Set();
  const thoughtHandlers = new Set();
  const stepTo = (s) => { for (const fn of stepHandlers) fn(s); };
  const cview = () => { const c = conv.convs.find((x) => x.id === conv.atual); return { atual: conv.atual, convs: conv.convs.map((x) => ({ id: x.id, titulo: x.titulo, at: x.at, n: x.msgs.length, ...(x.fixada ? { fixada: true } : {}) })).sort((a, b) => (b.fixada ? 1 : 0) - (a.fixada ? 1 : 0)), conv: c ? { id: c.id, titulo: c.titulo, msgs: c.msgs.slice(), modelo: c.modelo || null, resumoAte: c.resumoAte || 0, pontos: (c.pontos || []).filter((p) => p.de <= c.msgs.length).map((p) => ({ id: p.id, de: p.de, n: p.msgs.length, ate: Date.now() + 30 * 86400000, ajustes: p.ajustes })) } : { id: null, titulo: 'Nova conversa', msgs: [], modelo: null }, busy: conv.busy }; };
  const seedAt = Date.now();
  conv.convs.push({ id: 'cmock1', titulo: 'Por que o jogo travou ontem à noite?', at: seedAt - 86400000, msgs: [{ role: 'user', text: 'Por que o jogo travou ontem à noite?', at: seedAt - 86400000 }, { role: 'assistant', text: 'Ainda é **suspeita**: o disco estava cheio na hora.', at: seedAt - 86390000, model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis', ms: 4100 }] });
  conv.convs.push({ id: 'cmock2', titulo: 'Vale trocar o plano de energia?', at: seedAt - 3 * 86400000, msgs: [{ role: 'user', text: 'Vale trocar o plano de energia?', at: seedAt - 3 * 86400000 }] });
  Object.assign(window.nexoDesktop, {
    conversaGet: async (id) => { if (id && conv.convs.some((c) => c.id === id)) conv.atual = id; return cview(); },
    conversaNew: async () => { conv.atual = null; return cview(); },
    conversaSend: async (id, text, options) => {
      let c = conv.convs.find((x) => x.id === id);
      if (!c) { conv.seq += 1; c = { id: `cnovo${conv.seq}`, titulo: text.slice(0, 80), at: Date.now(), msgs: [] }; conv.convs.unshift(c); }
      else if (options?.refazer) { const last = c.msgs.map((m) => m.role).lastIndexOf('user'); if (last >= 0) c.msgs = c.msgs.slice(0, last); }
      conv.atual = c.id; conv.busy = c.id; const at = Date.now(); const fala = { role: 'user', text, at }; c.msgs.push(fala); c.at = at;
      if (options?.imagem) {
        stepTo({ step: 'olhando', model: iaState.visao.id, via: 'gratis' }); await wait(900);
        fala.imagem = { modelo: iaState.visao.id, tipo: 'erro', programa: 'Hollow Knight', resumo: 'Uma janela de erro por cima do jogo, com um código.', textos: ['The application was unable to start correctly (0xc000007b)'], medidas: [{ nome: 'FPS', valor: '58' }] };
      }
      stepTo({ step: 'juntando' }); await wait(500);
      if (!iaState.connected && !(iaState.providers || []).some((p) => p.connected)) { // 0.11.19: sem IA, responde com o que mediu
        const semIa = { role: 'assistant', at: Date.now(), via: 'offline', ms: 520, motivo: 'desconectado', detalhe: 'Nenhuma IA conectada.', text: 'A memória está 91% ocupada agora. Quando ela enche, o sistema passa a usar o disco no lugar, e tudo fica mais lento.\n\n- A verificação completa de 13/12 notou: memória lenta e disco cheio.\n- O processador no limite: estou investigando desde 21/12.\n\nIsso é pista, não prova: só um teste confirma a causa.\n\nPara procurar a causa, rode a verificação completa em Análise e otimização.' };
        c.msgs.push(semIa); conv.busy = null; return { ...cview(), reply: semIa };
      }
      stepTo({ step: 'perguntando', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis' }); await wait(700);
      stepTo({ step: 'pensando', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis' });
      // 0.11.16: o raciocínio chega antes ("Pensando… N s") e fica recolhido em "Pensou por N s".
      const why = 'A pessoa quer saber o que já investiguei. Olho a memória: duas investigações abertas.\n\nA do processador foi provada por teste; a da memória ainda é suspeita. Vale sugerir o Laboratório.';
      const thinkAt = Date.now();
      for (const piece of why.split(/(?=\s)/)) { for (const fn of thoughtHandlers) fn({ add: piece }); await wait(window.__mockThinkMs ?? 60); }
      // Fatia 3: a resposta chega palavra por palavra; no meio o Nemotron "cai" e o Gemma continua da mesma frase.
      const full = 'Até agora eu tenho **2 investigações** neste PC:\n\n- Lentidão do processador na terça: **provado** por teste que era o plano de energia.\n- Memória cheia à noite: ainda é **suspeita** (o Chrome aparece junto, mas não testei).\n\nSe quiser, a sala `Laboratório` pode testar a segunda com o PC parado. <script>alert(1)</script>';
      const words = full.split(/(?=\s)/);
      const cut = Math.floor(words.length * 0.45);
      for (let i = 0; i < words.length; i += 1) {
        if (i === cut) { stepTo({ step: 'retomando', model: 'google/gemma-4-31b-it:free', via: 'gratis' }); await wait(window.__mockSwapMs ?? 1400); }
        for (const fn of deltaHandlers) fn({ add: words[i] });
        await wait(window.__mockWordMs ?? 45);
      }
      const reply = { role: 'assistant', at: Date.now(), model: 'google/gemma-4-31b-it:free', via: 'gratis', ms: Date.now() - at, writers: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free'], resumed: 1, text: full, pensamento: why, pensouMs: Date.now() - thinkAt, conferencia: { n: 3, cortes: [{ texto: 'A memória está em 83% agora.', tool: 'pc_agora' }] } };
      c.msgs.push(reply); conv.busy = null; return { ...cview(), reply };
    },
    conversaControl: async (id, text, answer) => {
      let c = conv.convs.find((x) => x.id === id);
      if (!c) { conv.seq += 1; c = { id: `cnovo${conv.seq}`, titulo: text.slice(0, 80), at: Date.now(), msgs: [] }; conv.convs.unshift(c); }
      conv.atual = c.id; const at = Date.now(); const reply = { role: 'assistant', text: answer, at, model: 'Nexo', via: 'local' };
      c.msgs.push({ role: 'user', text, at }, reply); c.at = at; return { ...cview(), reply };
    },
    conversaCancel: async () => ({ ok: false }),
    conversaDelete: async (id) => { conv.convs = conv.convs.filter((c) => c.id !== id); if (conv.atual === id) conv.atual = null; return cview(); },
    conversaRename: async (id, t) => { const c = conv.convs.find((x) => x.id === id); if (c) c.titulo = t; return cview(); },
    conversaRate: async (id, i, voto) => { const c = conv.convs.find((x) => x.id === id); if (c?.msgs[i]) { if (voto) c.msgs[i].voto = voto; else delete c.msgs[i].voto; } return cview(); },
    conversaPreview: async () => ({ pack: 'PC: sistema Windows_NT 10.0.26100, processador AMD Ryzen 7 5800X3D (16 threads), 32 GB de RAM.\nAgora: processador 12%, memória 48%.\nCortex: memória desde 01/11; 28 dias observando; 1 relação provada por teste.', identity: '' }),
    onConversaStep: (fn) => { stepHandlers.add(fn); return () => stepHandlers.delete(fn); },
    onConversaDelta: (fn) => { deltaHandlers.add(fn); return () => deltaHandlers.delete(fn); },
    onConversaThought: (fn) => { thoughtHandlers.add(fn); return () => thoughtHandlers.delete(fn); },
    conversaPin: async (id, on) => { const c = conv.convs.find((x) => x.id === id); if (c) { if (on) c.fixada = true; else delete c.fixada; } return cview(); },
    conversaModel: async (id, prefer) => { const c = conv.convs.find((x) => x.id === id); if (c) c.modelo = prefer === 'auto' ? null : prefer; return cview(); },
    conversaPonto: async (id, op, alvo) => {
      const c = conv.convs.find((x) => x.id === id);
      const p = (c.pontos || []).find((x) => x.id === alvo);
      if (op === 'voltar') { const texto = c.msgs[alvo].text; c.pontos = [{ id: `p${Date.now()}`, de: alvo, msgs: c.msgs.slice(alvo), ajustes: 1 }]; c.msgs = c.msgs.slice(0, alvo); return { ...cview(), texto }; }
      if (op === 'trazer') { c.msgs = [...c.msgs.slice(0, p.de), ...p.msgs]; c.pontos = []; }
      if (op === 'desfazer') { p.ajustes = 0; return { ...cview(), desfeitos: { feitos: 1, falhas: 0 } }; }
      if (op === 'resumir') c.resumoAte = alvo ? c.msgs.map((m) => m.role).lastIndexOf('user') : 0;
      return cview();
    },
    conversaExport: async () => ({ ok: true, file: 'C:\\Users\\voce\\Documents\\cortex-conversa.md' }),
    conversaOpenLink: async () => ({ ok: true })
  });
  Object.assign(window.nexoDesktop, {
    getConnections: async () => JSON.parse(JSON.stringify(conn)),
    connectSteam: async (id) => { Object.assign(conn.steam, { connected: true, steamId: id, personaName: 'Viajante' }); return JSON.parse(JSON.stringify(conn)); },
    disconnectSteam: async () => { Object.assign(conn.steam, { connected: false, signedIn: false, steamId: null, personaName: null, owned: null, visible: null }); return JSON.parse(JSON.stringify(conn)); },
    signInSteam: async () => { await wait(800); Object.assign(conn.steam, { connected: true, signedIn: true, steamId: '76561198000000001', personaName: 'Viajante', owned: 214, visible: true }); return JSON.parse(JSON.stringify(conn)); },
    setSteamKey: async () => JSON.parse(JSON.stringify(conn)),
    scanGames: async () => { await wait(500); return games; }, listGames: async () => games, launchGame: async () => ({ ok: true }), revealGame: async () => ({ ok: true }),
    setGameCover: async () => ({ canceled: true }), addGame: async () => ({ canceled: true }), removeManualGame: async () => ({ games }), onGamesUpdated: () => () => {},
    loadTestNetwork: async () => {
      for (const [sentido, mbps] of [['parada', null], ['download', 312], ['envio', 148]]) { listeners.carga?.({ sentido, mbps, passo: 1, de: 10 }); await wait(700); }
      return {
        medida: { at: Date.now(), bytes: 512e6, parada: { ping: 14 }, download: { ping: 96, mbps: 312, rpm: 610 }, envio: { ping: 168, mbps: 148, rpm: 402 } },
        nivel: 'problema', titulo: 'O ping sobe quando a internet está cheia', medido: '', sobe: 154, limites: { download: 280, envio: 133 }, anterior: { at: Date.now() - 86400000, sobe: 171 },
        conselho: 'Quem resolve isso é o roteador: ligue nele o controle de fila (aparece como SQM, Smart Queue ou QoS) com limite de 280 Mbps de download e 133 Mbps de envio, e teste de novo. Se ele não tiver, limite a velocidade dos downloads enquanto alguém joga.'
      };
    },
    creatorCaches: async () => {
      await wait(500);
      return {
        edicao: [
          { id: 'adobe', nome: 'Adobe (Premiere, After Effects, Media Encoder)', aberto: false, arquivos: 4210, bytes: 61e9, parados: { arquivos: 2874, bytes: 38.4e9 }, exemplos: [{ nome: 'casamento_cam2 48000.cfa', bytes: 1.9e9, dias: 212 }, { nome: 'viagem_drone.mpgindex', bytes: 640e6, dias: 141 }], lugares: [{ pasta: 'C:\\Users\\voce\\AppData\\Roaming\\Adobe\\Common\\Media Cache Files', disco: 'C:\\', uso: 0.91 }] },
          { id: 'resolve', nome: 'DaVinci Resolve', aberto: true, arquivos: 930, bytes: 22e9, parados: { arquivos: 120, bytes: 6e9 }, exemplos: [], lugares: [{ pasta: 'D:\\CacheClip', disco: 'D:\\', uso: 0.44 }] }
        ],
        pesados: [
          { id: 'huggingface', nome: 'Hugging Face', pasta: 'C:\\Users\\voce\\.cache\\huggingface', bytes: 48e9, parcial: false, variavel: 'HF_HOME', mudada: false, inteira: true, comando: 'setx HF_HOME "D:\\caches\\huggingface"' },
          { id: 'nuget', nome: 'NuGet', pasta: 'D:\\caches\\nuget', bytes: 7.2e9, parcial: true, variavel: 'NUGET_PACKAGES', mudada: true, inteira: false, comando: null }
        ],
        devDrive: window.__nexoPlatform === 'linux' ? null : { drives: [{ letra: 'E', tamanho: 214e9, confiavel: false }], defender: { rapido: false, antigo: false }, empresa: false, cabe: true },
        compilacao: window.__nexoPlatform === 'linux' ? { cache: null, sugerir: 'ccache', disco: 'segura', espera: 23, tmpfs: { pasta: '/tmp', livre: 9e9 } } : null
      };
    },
    cleanCreatorCache: async () => { await wait(500); return { ok: true, arquivos: 2874, bytes: 38.4e9 }; },
    linuxNetwork: async () => (window.__nexoPlatform === 'linux' ? redeLinux : null),
    testLinuxNetwork: async (peca) => {
      await wait(1500);
      const item = { peca, placa: 'enp5s0', boot: '0f3f2c6e-1111-4222-8333-444455556666', ...(peca === 'fila' ? { tipo: 'cake', mbps: 133.2 } : { antes: { ligado: true, us: 3 } }) };
      if (peca !== 'avisos') Object.assign(redeLinux[peca], { estado: 'ligada', item });
      if (peca === 'envio') return { ficou: true, item, resumo: 'Com o envio cheio, o ping subia 154 ms. Com o BBR, sobe 18 ms.' };
      return peca === 'fila' ? { ficou: true, item, resumo: 'Com o envio cheio, o ping subia 154 ms. Com a fila organizada, sobe 9 ms.' } : { ficou: false, item, resumo: 'Ping até o roteador: 0,31 ms antes, 0,29 ms sem a espera da placa.' };
    },
    undoLinuxNetwork: async ({ peca }) => { Object.assign(redeLinux[peca], { estado: 'pode', item: null }); return { ok: true }; },
    stopNetworkLoadTest: async () => ({ ok: true }), onNetworkLoadStep: (cb) => { listeners.carga = cb; return () => {}; },
    gpuCooling: async () => ({ servico: true, ultimo: { nome: 'Hollow Knight: Silksong', em: Date.now(), aberto: true, motivo: null, calor: 64, giro: 63, pico: 70 } }),
    quietHours: async () => quieto, onQuietHours: () => () => {},
    saveQuietHours: async ({ ligado, grade }) => { quieto = { ligado, grade, agora: false, quieto: false, porque: null, muda: ligado ? Date.now() + 5 * 3600000 : null }; return quieto; },
    gameTuning: async () => ({ disponivel: true, servico: true, ultimo: { nome: 'Hollow Knight: Silksong', em: Date.now(), aberto: true, nucleos: 'cache', fundo: 6, abas: 14, energia: 'subiu', memoria: 2.4 * 1024 ** 3 } }),
    getSettings: async () => ({ ...settings, ...(/[?&]loja/.test(location.search) ? { packaged: true, loja: true } : {}) }), setSettings: async (patch) => { Object.assign(settings, patch); listeners.settings.forEach((cb) => cb({ ...settings })); return { ...settings }; },
    onSettingsChanged: (cb) => { listeners.settings.add(cb); return () => listeners.settings.delete(cb); }, onWatchGame: () => () => {}, currentWatchedGame: async () => null,
    // Página do jogo: loja, conquistas e novidades de exemplo (o formato que o processo principal devolve).
    getGameDetails: async (id) => {
      if (!settings.onlineCovers) return { consent: false };
      await wait(300);
      const game = games.find((item) => item.id === id) || games[0];
      const shot = (hue) => cover(game.name, hue, 120);
      return {
        consent: true, appid: 1234560, matched: game.source !== 'steam',
        store: { appid: 1234560, description: `${game.name} é um jogo de exemplo da prévia.`, about: 'Texto longo da loja, só para a prévia.', developers: ['Estúdio Exemplo'], publishers: ['Editora Exemplo'], release: '12 de mar. de 2024', comingSoon: false,
          genres: ['Ação', 'Aventura', 'Indie', 'RPG'], price: 'R$ 59,99', recommendations: 12345, achievementsTotal: 3, controller: 'partial', screenshots: [{ thumb: shot(30), full: shot(30) }, { thumb: shot(200), full: shot(200) }],
          categories: ['Um jogador', 'Conquistas da Steam'], requirements: { minimum: 'SO: Windows 10\nMemória: 8 GB', recommended: 'SO: Windows 11\nMemória: 16 GB' }, header: shot(260), metacritic: 64 },
        achievements: { state: 'ok', unlocked: 1, total: 3, list: [
          { name: 'Primeiros passos', description: 'Termine o tutorial.', icon: shot(120), achieved: true, unlockedAt: Date.now() - 3 * 86400000, percent: 71.5, hidden: false },
          { name: 'Raridade', description: 'Algo difícil.', icon: null, achieved: false, unlockedAt: null, percent: 2.4, hidden: false },
          { name: 'Segredo', description: '', icon: null, achieved: false, unlockedAt: null, percent: null, hidden: true }] },
        news: [{ kind: 'atualizacao', date: Date.now() - 86400000, source: 'Steam', title: 'Atualização 1.2', summary: 'Correções e desempenho.', url: 'https://store.steampowered.com/news/' },
          { kind: 'noticia', date: null, source: 'Blog', title: 'Notícia', summary: 'Algo aconteceu.', url: null }]
      };
    },
    getFpsAccess: async () => ({ platform: 'win32', inToken: false, member: false, admin: false, ready: false, needsRelogin: false }),
    grantFpsAccess: async () => ({ ok: true, changed: true, declined: false, access: { platform: 'win32', inToken: false, member: true, admin: false, ready: false, needsRelogin: true } }), revokeFpsAccess: async () => ({ ok: true }),
    getSystemFacts: async () => ({ platform: 'win32', memory: [{ speed: 3600, configured: 2666, capacity: 16e9 }, { speed: 3600, configured: 2666, capacity: 16e9 }], displays: [{ name: 'NVIDIA GeForce RTX 4060', current: 60, max: 165 }], hags: 2, build: 26200, mpo: 5, ssds: [{ letra: 'C', inicio: 290455552, tamanho: 1e12, livre: 9e10 }, { letra: 'D', inicio: 1048576, tamanho: 2e12, livre: 9e11 }], gameMode: 1, capture: 1, vbs: 2, hvci: true }),
    getAccount: async () => account, signIn: async () => { await wait(600); account = { ...account, profile: { name: 'Sam Exemplo', email: 'voce@exemplo.com', signedInAt: Date.now() } }; return account; },
    signOut: async () => { account = { ...account, profile: null }; return account; }, importOAuthConfig: async () => account,
    getLabStatus: async () => ({ running: false, pending: false, platform: 'win32', space: NexoLab.SPACE }),
    scanSystem: async () => { await wait(500); return { supported: true, scannedAt: Date.now(), ...window.__scanPreview }; },
    reportError: (payload) => { (window.__errors = window.__errors || []).push(payload); },
    listErrors: async () => ({ total: 3, dir: 'C:\\Users\\<usuário>\\AppData\\Roaming\\nexo-device-care\\logs', groups: [
      { signature: 'a1', level: 'erro', source: 'interface', message: "Cannot read properties of undefined (reading 'devices')", context: '{"tela":"hardware"}', count: 2, firstAt: Date.now() - 3600000, lastAt: Date.now() - 60000, versions: ['0.8.1'], stack: "TypeError: Cannot read properties of undefined (reading 'devices')\n    at renderSensorExplorer (view-hardware.js:62:20)" },
      { signature: 'b2', level: 'aviso', source: 'ipc', message: 'Você recusou a permissão do Windows; os ajustes do sistema não foram aplicados.', context: '{"acao":"scan:apply"}', count: 1, firstAt: Date.now() - 7200000, lastAt: Date.now() - 7200000, versions: ['0.8.1'], stack: '' }] }),
    exportErrors: async () => 'Nexo Device Care 0.8.1 (win32) · 3 ocorrência(s)',
    // Servidor do Nexo na prévia: sincronização e telemetria desligadas até a pessoa ligar, erros sempre ligados; um "outro PC" de exemplo para trazer dados.
    ...(() => {
      const cloud = { sync: false, telemetry: false, errors: true, errorEmail: true, asked: false, count: true, lastPulseDay: new Date().toISOString().slice(0, 10), connected: false, admin: false, lastSyncAt: null };
      const view = () => ({ configured: true, ...cloud, email: cloud.connected ? account.profile?.email || null : null, deviceId: 'pc-previa0001' });
      const other = { deviceId: 'pc-notebook01', name: 'NOTEBOOK-SALA', sections: ['atividade', 'perfil', 'preferencias', 'preferenciasapp', 'sessoes'], size: 48210, appVersion: '0.9.0', updatedAt: Date.now() - 5 * 3600000, current: false };
      return {
        cloudStatus: async () => view(),
        cloudSet: async (patch) => { for (const key of ['telemetry', 'errorEmail', 'asked', 'count']) if (typeof patch[key] === 'boolean') { cloud[key] = patch[key]; } return view(); },
        cloudConnect: async () => { if (!account.profile) { throw new Error('Entre com o Google primeiro.'); } await wait(700); Object.assign(cloud, { connected: true, sync: true, admin: new URLSearchParams(location.search).has('admin') }); return view(); },
        cloudDisconnect: async () => { Object.assign(cloud, { connected: false, sync: false, admin: false }); return view(); },
        cloudDeleteRemote: async () => { await wait(400); Object.assign(cloud, { connected: false, sync: false, admin: false, lastSyncAt: null }); return view(); },
        cloudPush: async (sections) => { await wait(300); cloud.lastSyncAt = Date.now(); window.__pushed = sections; return { ok: true, size: JSON.stringify(sections).length }; },
        cloudDevices: async () => ({ devices: [{ ...other }, { deviceId: 'pc-previa0001', name: 'ESTE-PC', sections: ['atividade', 'perfil', 'preferencias', 'sessoes'], size: 12000, appVersion: '0.9.0', updatedAt: cloud.lastSyncAt || Date.now(), current: true }] }),
        cloudPull: async (_id, only) => { await wait(500); const all = { perfil: 'jogos', preferencias: { effects: 'full', liveRate: 'balanced' }, atividade: [{ title: 'Raio-X aplicado', detail: '3 ajustes no NOTEBOOK-SALA', timestamp: Date.now() - 4 * 3600000 }], sessoes: [] }; return { deviceId: other.deviceId, name: other.name, sections: Object.fromEntries(Object.entries(all).filter(([name]) => !only?.length || only.includes(name))) }; },
        cloudForget: async () => ({ ok: true }),
        cloudTelemetry: async (usage) => { window.__telemetry = usage; return { sent: cloud.telemetry }; },
        cloudSendErrors: async () => ({ sent: 0 }),
        cloudAdmin: async () => ({ ok: true })
      };
    })(),
    clearErrors: async () => ({ ok: true }), openErrorFolder: async () => ({ ok: true }),
    listCopies: async () => [{ id: '20261221-120000-000-raio-x', at: Date.now() - 2 * 3600000, origem: 'raio-x', itens: 3 }], openCopiesFolder: async () => ({ ok: true }),
    applyTweaks: async () => { await wait(600); return { ok: true, failed: [], after: null }; },
    // Teste com reinício na prévia: o motor de verdade (src/reboot-test.js); "reiniciar" simula um boot medido.
    rebootStatus: async () => rebootView(),
    rebootStart: async (options) => { reboot.state = NexoRebootTest.createPlan({ ...options, now: Date.now() - 10 }); return rebootView(); },
    rebootRestart: async () => { void simulateBoot(); return { ok: true }; },
    rebootAbortRestart: async () => ({ ok: true }),
    rebootContinue: async () => rebootView(),
    rebootCancel: async () => { if (reboot.state) { reboot.state = { ...reboot.state, status: 'cancelled', kept: 'A', applied: 'A', finishedAt: Date.now(), result: reboot.state.boots.length >= 2 ? NexoRebootTest.verdict(reboot.state) : null }; reboot.history.unshift(reboot.state); } return rebootView(); },
    rebootAck: async () => { if (reboot.state) { reboot.state.journaled = true; } return { ok: true }; },
    onRebootProgress: (cb) => { reboot.listeners.add(cb); return () => reboot.listeners.delete(cb); },
    onRebootStatus: () => () => {}, onRebootShow: () => () => {},
    labPreflight: async ({ senha } = {}) => ({ platform: LINUX ? 'linux' : 'win32', onBattery: false, tempC: 47, cpuLoad: 9, pending: false, knobs: Object.fromEntries(ESPACO().map((knob) => [knob.id, { available: knob.id !== 'boostpol' && (senha === true || !knob.senha), current: knob.values[0] }])) }),
    cancelLab: async () => { cancelled = true; return { ok: true }; }, recoverLab: async () => ({ recovered: false }), onLabRecovered: () => () => {},
    onLabEvent: (cb) => { listeners.lab.add(cb); return () => listeners.lab.delete(cb); },
    // Cortex: as funções vêm do cortexMock (no começo deste arquivo).
    undoLab: async () => ({ ok: true }),
    adoptLab: async () => (LINUX ? ADOTADO : { guid: 'x', name: 'Nexo — Ajustado (simulado)', before: { guid: 'a', name: 'Equilibrado' } }),
    // Prévia: o motor de verdade (src/lab.js) com um PC simulado, rápido, para ver a interface como ela é.
    runLab: async (options) => {
      cancelled = false;
      const emit = (event) => listeners.lab.forEach((cb) => cb(event));
      const baseline = Object.fromEntries(ESPACO().map((knob) => [knob.id, knob.values[knob.values.length - 1]]));
      let config = { ...baseline };
      let seed = 3;
      const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.012; };
      const effect = (bench) => {
        let gain = 1;
        if (['burst', 'latency'].includes(bench) && config.minstate === 100) gain *= 1.07;
        if (bench === 'latency' && config.idlestatemax === 1) gain *= 1.12;
        if (bench === 'disk' && config.aspm === 0) gain *= 1.09;
        if (bench === 'single' && config.boostmode === 2) gain *= 1.04;
        if (bench === 'multi' && config.boostmode === 2) gain *= 0.95;
        if (bench === 'aperto' && config.zramtipo === 0) gain *= 1.12;
        return gain;
      };
      const system = {
        now: () => Date.now(), sleep: (ms) => wait(Math.min(ms, 30)),
        preflight: async () => ({ platform: LINUX ? 'linux' : 'win32', onBattery: false, tempC: 47, cpuLoad: 9, pending: false, hybrid: false, knobs: Object.fromEntries(ESPACO().map((knob) => [knob.id, { available: true, current: baseline[knob.id] }])) }),
        createRestorePoint: async () => { await wait(300); return { ok: true, created: true }; },
        begin: async () => { await wait(200); }, readConfig: async () => ({ ...baseline }),
        apply: async (changes) => { for (const change of changes) config[change.id] = change.value; },
        bench: async (bench) => { await wait(25); if (cancelled) { throw new NexoLab.GuardError('cancelado', 'Você cancelou o teste.'); } return 100 * effect(bench) * (1 + noise()); },
        sample: async () => ({ tempC: 55, onBattery: false, cpuLoad: 20 }), errorEventsSince: async () => 0,
        restore: async () => { config = { ...baseline }; await wait(200); return { ok: true }; },
        adopt: async (cfg) => (LINUX ? ADOTADO : { guid: 'adj', name: 'Nexo — Ajustado (simulado)', before: { guid: 'a', name: 'Equilibrado' }, config: cfg }),
        finish: async () => {}
      };
      const result = await NexoLab.run(system, { ...options, limits: { budgetMs: (options.budgetMin || 30) * 60000 }, emit: (event) => emit(event.type === 'done' ? { type: 'done' } : event) });
      return result;
    },
    openStoreUrl: async () => ({ ok: true })
  });
})();
// ---- Linux (simulado): abra dev/preview.html?linux
if (window.__nexoPlatform === 'linux') {
  Object.assign(window.nexoDesktop, {
    getLabStatus: async () => ({ running: false, pending: false, platform: 'linux', space: NexoLab.LINUX_SPACE }),
    getFpsStatus: async () => ({ available: true, source: 'mangohud', name: 'MangoHud', platform: 'linux', launchOption: 'MANGOHUD_CONFIG="output_folder=/home/voce/.config/Nexo Device Care/mangohud,autostart_log=1,log_interval=0" mangohud %command%' }),
    getFpsAccess: async () => ({ platform: 'linux', ready: true, inToken: true, member: false, admin: false, needsRelogin: false }),
    listPowerPlans: async () => [{ guid: 'power-saver', name: 'Economia de energia', active: false }, { guid: 'balanced', name: 'Equilibrado', active: true }, { guid: 'performance', name: 'Desempenho', active: false }],
    getSystemFacts: async () => ({ platform: 'linux', gpuDriver: 'amdgpu', session: 'wayland', kernel: '6.11.5', powerProfile: 'balanced', ppd: true, mangohud: true, gamemode: false, governor: 'powersave' }),
    listDrives: async () => [{ driveLetter: '/', name: '/ (sistema)', fileSystem: 'btrfs', sizeBytes: 953e9, usedBytes: 512e9, freeBytes: 441e9, usedPercent: 54 }, { driveLetter: '/mnt/Jogos', name: '/mnt/Jogos', fileSystem: 'ext4', sizeBytes: 2e12, usedBytes: 1.1e12, freeBytes: 0.9e12, usedPercent: 55 }]
  });
}
