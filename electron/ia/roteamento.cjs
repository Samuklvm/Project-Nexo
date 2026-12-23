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
const { limites } = require('./midstream-resume.cjs');
const { createProfiler, fortesEFracos } = require('./profiler.cjs');
const { createRouter, scrubDuplo, anelDe, tokensPara } = require('./router.cjs');
const { classificar } = require('./intent-classifier.cjs');
const { refinar } = require('./failover.cjs');
const { createDiscovery } = require('./discovery-api.cjs');
const { criarOrcamentoFundo, diaDe } = require('./orcamento-fundo.cjs');

const OPENROUTER = Object.freeze({ id: 'openrouter', name: 'OpenRouter', trains: false });

module.exports = function instalar(ctx) {
  const { now, redact, user, fetch, QUEUE, Stream, streamChat } = ctx;
  const quota = createQuotaGuard({ now });
  const health = createHealthMeter({ now });
  const disjuntor = createCircuitBreaker({ now });
  let profiler = null;
  let router = null;
  let orcamento = null; // quanto das IAs grátis o trabalho de fundo pode usar (0.11.19)
  const scrub2 = scrubDuplo(redact, user);

  /** Uma pergunta curta a um modelo grátis exato (micro-benchmark do perfilador). Nunca chave paga. -> texto */
  async function perguntarModelo(provedorId, modelo, messages) {
    const to = provedorId === 'openrouter' ? null : QUEUE.find((p) => p.id === provedorId);
    if (provedorId !== 'openrouter' && !to) throw new Error('provedor desconhecido');
    const think = Stream.createThinkFilter();
    let texto = '';
    const r = await ctx.governar(2, { conta: false }, (signal) => streamChat({ model: modelo, messages: paraAnel(to, messages), max_tokens: tokensPara(modelo, 200), stream: true }, {
      signal, onContent: (t) => { texto += think.feed(t); }, onHidden: () => {}, to
    }));
    texto += think.flush();
    contar(to || OPENROUTER, modelo, r, { entrada: messages.reduce((n, m) => n + String(m.content).length, 0) / 4, tokens: texto.length / 4 }, null);
    return r && r.ok ? texto.trim() : '';
  }

  /** Cria (uma vez, depois do load) com o que estava guardado. */
  function pronto() {
    if (router) return;
    const g = ctx.pub.roteamento || {};
    health.carregar(g.saude);
    quota.carregar(g.quarentena);
    orcamento = criarOrcamentoFundo({ now, estado: g.orcamento, uso: g.usoDela });
    profiler = createProfiler({ health, now, estado: g.perfis, perguntarModelo });
    router = createRouter({ profiler, health, quota, now, estado: g.bandit });
  }
  function guardar() {
    if (!router) return;
    ctx.pub.roteamento = { saude: health.snapshot(), perfis: profiler.snapshot(), bandit: router.snapshot(), quarentena: quota.snapshot(), orcamento: orcamento.snapshot(), usoDela: orcamento.usoDela() };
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

  /**
   * Os modelos do provedor na ordem do roteador. fundo: só os que ainda têm folga (15% da cota e a metade da pessoa) para
   * um pedido de `tokens`, começando pelo menos usado hoje. apoio: grátis a pedido da pessoa, até 80% do limite.
   */
  function ordenar(provedor, modelos, rota, opcoes = {}) {
    if (!opcoes.fundo && !opcoes.apoio) return naOrdem(provedor, modelos, rota, opcoes);
    pronto();
    const cabem = (Array.isArray(modelos) ? modelos : []).filter((m) => orcamento.pode(provedor.id, m.id, opcoes.tokens, { apoio: !opcoes.fundo }) && (!provedor.local || !opcoes.fundo || ctx.localCabe(m.id)));
    if (!opcoes.fundo) return naOrdem(provedor, cabem, rota, opcoes);
    return orcamento.rodizio(naOrdem(provedor, cabem, rota, opcoes), (m) => ({ provedor: provedor.id, modelo: m.id }));
  }
  function naOrdem(provedor, modelos, rota, { fundo = false, privado = false } = {}) {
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

  /** Só pedido grátis que chegou ao provedor conta no orçamento; os cabeçalhos dele corrigem os limites que a gente supõe. */
  function contar(p, modelo, r, t, cota) {
    if (t.pago || !(r && (r.ok || r.status > 0 || r.midStream))) return;
    orcamento.registrar(p.id, modelo, (t.entrada || 0) + (t.tokens || 0), { pessoa: t.pessoa === true });
    if (p.id !== 'groq' || !cota) return; // no Groq, "requests" é o limite do dia e "tokens" o do minuto; nos outros varia
    const de = (nome) => cota.pares.find((x) => x.nome === nome)?.limite;
    orcamento.informar(p.id, modelo, { rpd: de('requests'), tpm: de('tokens') });
  }
  /** O OpenRouter conta as perguntas grátis do dia na própria chave: vale mais que a conta daqui. */
  function lerChave() {
    const { daily, at } = ctx.keyInfo || {};
    if (daily?.limit > 0) orcamento.informar('openrouter', '', { rpd: daily.limit, usados: diaDe('openrouter', at) === diaDe('openrouter', now()) ? daily.used : 0 });
  }
  /** Os modelos que o trabalho de fundo pode usar agora: sem conta em quarentena, e a IA deste PC só com ele livre. */
  const daNuvem = () => semQuarentena(catalogo().filter((c) => !c.provedor.local));
  const doFundo = () => semQuarentena(catalogo().filter((c) => !c.provedor.local || (ctx.serve(c.provedor, true) && ctx.localCabe(c.modelo.id))));
  const semQuarentena = (lista) => lista
    .filter((c) => !quota.emQuarentena(c.provedor.id, c.modelo.id) && !(c.provedor === OPENROUTER && ctx.pub.exhaustedUntil > now()));
  /** Um provedor conectado ainda não disse que modelos tem: não dá para contar o que sobra. */
  const faltaLista = () => (Boolean(ctx.secret) && !ctx.pub.models) || QUEUE.some((p) => !p.local && ctx.keys[p.id] && !ctx.provPub(p.id).models);
  /** Quantos pensamentos de fundo ainda cabem hoje nas IAs grátis conectadas, e quando a cota renova. null: não sei. */
  function folga() {
    if (!ctx.loaded || faltaLista()) return null;
    pronto();
    lerChave();
    const nuvem = orcamento.folga(daNuvem().map(deQuem));
    if (nuvem.ciclos > 0) return nuvem;
    ctx.acharLocal().catch((e) => ctx.log('ia', e)); // a cota acabou: vale ver se este PC tem uma IA (no máximo a cada 10 min)
    const [daqui] = QUEUE.filter((p) => p.local && ctx.keys[p.id]);
    if (daqui && !ctx.provPub(daqui.id).models) return null;
    const local = doFundo().filter((c) => c.provedor.local);
    return local.length ? orcamento.folga(local.map(deQuem)) : nuvem;
  }
  const deQuem = (c) => ({ provedor: c.provedor.id, modelo: c.modelo.id });
  /** Nenhuma IA grátis da internet aceita mais trabalho de fundo hoje (ou não há nenhuma conectada). */
  function semCotaNaNuvem() {
    pronto();
    lerChave();
    return !faltaLista() && !(orcamento.folga(daNuvem().map(deQuem)).ciclos > 0);
  }
  /**
   * A cota de hoje está no fim (menos de um quarto em todas as IAs grátis que podem responder), ou só sobrou a deste PC,
   * que lê pouco por vez: a conversa vai resumida. preferida: o provedor que a pessoa escolheu para a conversa.
   */
  function cotaBaixa(preferida = null) {
    pronto();
    lerChave();
    const todas = semQuarentena(catalogo());
    const dela = todas.filter((c) => c.provedor.id === preferida);
    const nuvem = (dela.length ? dela : todas).filter((c) => !c.provedor.local);
    if (!nuvem.length) return todas.some((c) => c.provedor.local);
    return nuvem.every((c) => orcamento.usado(c.provedor.id, c.modelo.id) > 0.75);
  }
  /**
   * O rodízio entre provedores no trabalho de fundo: quem vai antes desta vez, ou null para seguir a fila de sempre (o
   * OpenRouter na frente). Só disputa provedor da nuvem que não treina com as perguntas; os outros seguem no fim da fila.
   */
  function vezDoFundo(tokens) {
    pronto();
    lerChave();
    const cands = doFundo().filter((c) => !c.provedor.local && anelDe(c.provedor) !== 'com-treino').map((c) => ({ provedor: c.provedor.id, modelo: c.modelo.id }))
      .filter((c) => orcamento.pode(c.provedor, c.modelo, tokens) && quota.pode(c.provedor, c.modelo, { fundo: true }) && disjuntor.pode(c.provedor));
    const [vez] = orcamento.rodizio(cands);
    return vez && vez.provedor !== 'openrouter' ? vez.provedor : null;
  }

  /** Para o enxame (enxame.cjs): quem do fundo aguenta um pedido deste tamanho agora, do menos usado ao mais usado. */
  function candidatosDoFundo(tokens) {
    pronto();
    lerChave();
    const cabem = doFundo().filter((c) => orcamento.pode(c.provedor.id, c.modelo.id, tokens) && quota.pode(c.provedor.id, c.modelo.id, { fundo: true }) && disjuntor.pode(c.provedor.id));
    return orcamento.rodizio(cabem, (c) => ({ provedor: c.provedor.id, modelo: c.modelo.id }));
  }
  const sobraDoFundo = (c, tokens) => orcamento.sobra(c.provedor.id, c.modelo.id, tokens);

  /** Depois de cada tentativa. r: o resultado do streamChat; t: { t0, ttft, tokens }. -> a falha refinada (ou null). */
  function medir(provedor, modelo, rota, r, t, falha = null) {
    pronto();
    const p = provedor || OPENROUTER;
    const c = quota.observar(p.id, modelo, r && r.headers);
    disjuntor.registrar(p.id, r);
    contar(p, modelo, r, t, c);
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

  /** Os prazos de uma tentativa (midstream-resume.cjs), com o tempo que este modelo costuma levar para começar. */
  function esperaDe(provedor, modelo, { curto, pensa }) {
    pronto();
    const s = curto ? health.ler((provedor || OPENROUTER).id, modelo) : null;
    return limites({ curto, pensa, ttft: s ? s.ttft : null, timeoutMs: ctx.timeoutMs, idleMs: ctx.idleMs });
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
  const raioXAgora = () => ({ ...raioX(catalogo()), local: ctx.localResumo() });
  /** Micro-benchmark de até 2 modelos grátis que ainda não foram medidos (o perfilador limita a 6 por dia). */
  async function perfilar() {
    pronto();
    let medidos = 0;
    for (const c of catalogo().filter((x) => !x.provedor.local || (ctx.serve(x.provedor, true) && ctx.localCabe(x.modelo.id)))) {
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
  Object.assign(ctx, { candidatosDoFundo, sobraDoFundo, disjuntor, esperaDe, liberar, quarentenaDa, rotear, ordenarRota: ordenar, ordenarFila, medir, paraAnel, explicitos, folga, cotaBaixa, semCotaNaNuvem, vezDoFundo, raioXRota: raioX, raioXAgora, perfilar, tokensPara, discovery, OPENROUTER, perguntarModelo, profilerDe });
};
