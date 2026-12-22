/*
 * Roteamento: parte de electron/ia.cjs (fatia 17.5). Junta a guarda de cota, a telemetria viva, o perfilador, o
 * classificador de intenção e o roteador, e dá à fila (perguntar.cjs) o que ela precisa:
 *   rotear(mensagens, opções)    -> a intenção do pedido (< 2 ms, local)
 *   ordenar(provedor, modelos)   -> os modelos daquele provedor na ordem do roteador
 *   ordenarFila(fila)            -> os provedores da fila na ordem do roteador
 *   medir(...)                   -> depois de cada tentativa: saúde, cota, recompensa do bandit
 *   paraAnel(provedor, msgs)     -> o texto que vai para um provedor Com-Treino passa pelo redator duplo
 *   raioX()                      -> o que o "Raio-X do Leque de IAs" mostra
 * O estado (bandit, saúde, sondas) vive em ctx.pub e é gravado com o resto (savePublic).
 */
const { createQuotaGuard } = require('./quota-guard.cjs');
const { createCircuitBreaker } = require('./circuit-breaker.cjs');
const { createHealthMeter } = require('./health-meter.cjs');
const { createProfiler, fortesEFracos } = require('./profiler.cjs');
const { createRouter, scrubDuplo, anelDe, tokensPara } = require('./router.cjs');
const { classificar } = require('./intent-classifier.cjs');
const { refinar } = require('./failover.cjs');
const { createDiscovery } = require('./discovery-api.cjs');

const OPENROUTER = Object.freeze({ id: 'openrouter', name: 'OpenRouter', trains: false });

module.exports = function instalar(ctx) {
  const { now, redact, user, fetch, QUEUE, Stream, streamChat } = ctx;
  const quota = createQuotaGuard({ now });
  const health = createHealthMeter({ now });
  const disjuntor = createCircuitBreaker({ now });
  let profiler = null;
  let router = null;
  const scrub2 = scrubDuplo(redact, user);

  /** Uma pergunta curta a um modelo grátis exato (micro-benchmark do perfilador). Nunca chave paga. -> texto */
  async function perguntarModelo(provedorId, modelo, messages) {
    const to = provedorId === 'openrouter' ? null : QUEUE.find((p) => p.id === provedorId);
    if (provedorId !== 'openrouter' && !to) throw new Error('provedor desconhecido');
    const think = Stream.createThinkFilter();
    let texto = '';
    const r = await streamChat({ model: modelo, messages: paraAnel(to, messages), max_tokens: tokensPara(modelo, 200), stream: true }, {
      onContent: (t) => { texto += think.feed(t); }, onHidden: () => {}, to
    });
    texto += think.flush();
    return r && r.ok ? texto.trim() : '';
  }

  /** Cria (uma vez, depois do load) com o que estava guardado. */
  function pronto() {
    if (router) return;
    const g = ctx.pub.roteamento || {};
    health.carregar(g.saude);
    quota.carregar(g.quarentena);
    profiler = createProfiler({ health, now, estado: g.perfis, perguntarModelo });
    router = createRouter({ profiler, health, quota, now, estado: g.bandit });
  }
  function guardar() {
    if (!router) return;
    ctx.pub.roteamento = { saude: health.snapshot(), perfis: profiler.snapshot(), bandit: router.snapshot(), quarentena: quota.snapshot() };
  }

  /** A intenção do pedido: a última mensagem da pessoa (ou a dada pela etapa). */
  function rotear(mensagens, { intencao = null, origem = 'conversa', imagem = false } = {}) {
    pronto();
    if (intencao) return { intencao, confianca: 1, explicita: true };
    const ultima = [...(mensagens || [])].reverse().find((m) => m && m.role === 'user');
    return classificar(ultima ? ultima.content : '', { imagem, origem });
  }

  /** Sem evidência (nenhuma medida e intenção vaga), a ordem do catálogo fica como está. */
  const temEvidencia = (provedor, modelos, rota) => rota.explicita || rota.confianca >= 0.5 || modelos.some((m) => health.ler(provedor.id, m.id));

  /** Os modelos do provedor na ordem do roteador (fundo: respeita os 15% de folga da cota). */
  function ordenar(provedor, modelos, rota, { fundo = false, privado = false } = {}) {
    pronto();
    const lista = Array.isArray(modelos) ? modelos : [];
    if (!lista.length) return lista;
    const cands = lista.map((m) => ({ provedor, modelo: m }));
    const ord = router.ordenar(cands, { intencao: rota.intencao, fundo, privado });
    if (!temEvidencia(provedor, lista, rota)) {
      const ok = new Set(ord.map((c) => c.modelo.id)); // só tira os bloqueados (cota, privacidade)
      return lista.filter((m) => ok.has(m.id));
    }
    return ord.map((c) => c.modelo);
  }

  /** Os provedores da fila: os Zero-Treino seguem na frente; dentro de cada anel, quem tem o melhor modelo vai antes. */
  function ordenarFila(fila, rota, { privado = false, melhores = () => [] } = {}) {
    pronto();
    const notas = new Map();
    for (const p of fila) {
      if (privado && anelDe(p) === 'com-treino') { notas.set(p.id, -1); continue; }
      const ms = melhores(p);
      const ord = ms.length ? router.ordenar(ms.slice(0, 3).map((m) => ({ provedor: p, modelo: m })), { intencao: rota.intencao }) : [];
      notas.set(p.id, ord.length && ms.some((m) => health.ler(p.id, m.id)) ? ord[0].score : null);
    }
    const idx = new Map(fila.map((p, i) => [p.id, i]));
    return fila.filter((p) => notas.get(p.id) !== -1).sort((a, b) => {
      const anel = Number(anelDe(a) === 'com-treino') - Number(anelDe(b) === 'com-treino');
      if (anel) return anel;
      const na = notas.get(a.id);
      const nb = notas.get(b.id);
      if (na !== null && nb !== null && na !== nb) return nb - na;
      return idx.get(a.id) - idx.get(b.id);
    });
  }

  /** Depois de cada tentativa. r: o resultado do streamChat; t: { t0, ttft, tokens }. -> a falha refinada (ou null). */
  function medir(provedor, modelo, rota, r, t, falha = null) {
    pronto();
    const p = provedor || OPENROUTER;
    const c = quota.observar(p.id, modelo, r && r.headers);
    disjuntor.registrar(p.id, r);
    const ok = Boolean(r && r.ok);
    const ttft = t.ttft ? t.ttft - t.t0 : null;
    health.registrar(p.id, modelo, { ok, ttftMs: ttft, tokens: t.tokens, duracaoMs: now() - t.t0, status: r ? r.status : 0, finish: r && r.finish, cota: c ? c.frac : undefined });
    router.recompensar(rota.intencao, p.id, modelo, ok, ttft);
    let f = null;
    if (!ok && falha) {
      const entrada = { status: r && r.status, body: r && r.json, timeout: r && r.timeout };
      quota.falhou(p.id, modelo, { status: entrada.status, headers: r && r.headers, body: entrada.body });
      f = refinar(falha, entrada, { plataforma: p.id, now: now() });
    }
    guardar();
    return f;
  }

  /** As mensagens para um provedor Com-Treino passam pelo redator mais uma vez (e sem vestígio do nome de usuário). */
  const paraAnel = (provedor, msgs) => (provedor && anelDe(provedor) === 'com-treino' ? msgs.map((m) => ({ ...m, content: scrub2(m.content) })) : msgs);

  /** O OpenRouter só com nomes explícitos ":free" na frente (nada de roteadores automáticos ou apelidos). */
  const explicitos = (lista) => [...lista.filter((m) => String(m.id).endsWith(':free')), ...lista.filter((m) => !String(m.id).endsWith(':free'))];

  /** O que o Raio-X mostra: cada modelo medido, perfil, pontos fortes/fracos, TTFT, cota e a última escolha. */
  function raioX(catalogo = []) {
    pronto();
    const modelos = catalogo.slice(0, 40).map(({ provedor, modelo }) => {
      const perfil = profiler.perfil(provedor.id, modelo);
      const s = health.ler(provedor.id, modelo.id);
      return {
        provedor: provedor.id, provedorNome: provedor.name, modelo: modelo.id, nome: modelo.name || modelo.id, anel: anelDe(provedor), perfil,
        ...fortesEFracos(perfil),
        ttftMs: s && Number.isFinite(s.ttft) ? Math.round(s.ttft) : null, tps: s && Number.isFinite(s.tps) ? s.tps : null,
        sucesso: s ? s.sucesso : null, n: s ? s.n : 0, cota: quota.fracDe(provedor.id, modelo.id), quarentena: quota.emQuarentena(provedor.id, modelo.id)
      };
    });
    return { modelos, ultima: router.ultimaEscolha(), cotas: quota.estado() };
  }

  /** Os modelos grátis em uso agora: os do OpenRouter (se conectado) e os de cada provedor da fila conectado. */
  function catalogo() {
    const out = [];
    if (ctx.secret && ctx.pub.models) for (const m of ctx.recommend().slice(0, 8)) out.push({ provedor: OPENROUTER, modelo: m });
    for (const p of QUEUE) if (ctx.keys[p.id]) for (const m of ctx.freeOf(p).slice(0, 4)) out.push({ provedor: p, modelo: m });
    return out;
  }
  const raioXAgora = () => raioX(catalogo());
  /** Micro-benchmark de até 2 modelos grátis que ainda não foram medidos (o perfilador limita a 6 por dia). */
  async function perfilar() {
    pronto();
    let medidos = 0;
    for (const c of catalogo()) {
      if (medidos >= 2) break;
      if (!profiler.precisaSondar(c.provedor.id, c.modelo.id)) continue;
      const r = await profiler.sondar(c.provedor.id, c.modelo); // eslint-disable-line no-await-in-loop -- um por vez
      if (!r) break;
      medidos += 1;
    }
    guardar();
    return { medidos };
  }
  const discovery = createDiscovery({ fetch, now });
  /** Chave nova ou teste pedido pela pessoa: o provedor recomeça sem quarentena e com o disjuntor fechado. */
  function liberar(id) { pronto(); quota.liberar(id); disjuntor.normalizar(id); guardar(); }
  const quarentenaDa = (id) => { pronto(); return quota.quarentenaDa(id); };
  function profilerDe() { pronto(); return profiler; }
  Object.assign(ctx, { disjuntor, liberar, quarentenaDa, rotear, ordenarRota: ordenar, ordenarFila, medir, paraAnel, explicitos, raioXRota: raioX, raioXAgora, perfilar, tokensPara, discovery, OPENROUTER, perguntarModelo, profilerDe });
};
