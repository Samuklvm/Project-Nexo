/*
 * Perguntar à IA: parte de electron/ia.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { ehCredito } = require('./quota-guard.cjs');
const { lerUso } = require('./teto-gasto.cjs');
const Precos = require('../../src/ia/pricing-catalog.js');
const Retomada = require('./midstream-resume.cjs');
const { pensa } = require('./router.cjs');

module.exports = function instalar(ctx) {
  const {
    Models, PAID, Providers, QUEUE, Stream, THOUGHT_MAX, TRY_MODELS, anyProvider, byok, countUse, falha, frase, freeOf,
    invalidOf, keys, load, log, now, paidAllowed, persistentOf, provPub, rankedOf, recommend, redact,
    refreshKeyInfo, refreshModels, refreshProviderModels, savePublic, serve, streamChat, utcDay,
    OPENROUTER, disjuntor, esperaDe, explicitos, medir, ordenarFila, ordenarRota, paraAnel, rotear, teto, tokensPara
  } = ctx;
  /*
   * Uma pergunta, ao vivo. -> { text, model, via, tried, writers, resumed, thought, incomplete? }
   * messages: [{ role, content }] — o conteúdo passa pelo redator antes de sair do PC.
   * onStep({ step: 'perguntando' | 'trocando' | 'pago' | 'pensando' | 'retomando', model, via, n }): avisa cada modelo
   * tentado, quando ele está raciocinando (antes do texto) e quando um modelo caiu no meio e o próximo vai continuar.
   * onDelta(texto): o que entra a mais na resposta visível (só palavras inteiras; nunca encolhe).
   * prefer: id de um provedor conectado (groq, anthropic…) que a conversa escolheu; ele vai antes da fila de sempre.
   * onThought(texto): o raciocínio que chega (do campo reasoning ou das tags <think>), para o "Pensando…" da tela.
   *   Volta inteiro em reasoning (até THOUGHT_MAX) e o tempo pensando em thinkMs. Nunca entra na resposta visível.
   * intencao/origem/imagem (17.5): a etapa da tarefa (jarvis, reflexao, visao…); sem intencao, o classificador local
   *   decide pela última mensagem. O roteador ordena modelos e provedores por ela. privado: só provedores Zero-Treino.
   *   fundo (padrão = freeOnly): trabalho em segundo plano não usa modelo com menos de 15% da cota.
   * esquema: o formato do JSON esperado (o contrato de src/ia/esquema-json.cjs); a IA deste PC pode obrigar o modelo a ele.
   * soPago: só as chaves pagas com teto, sem passar pelos grátis (o desempate do enxame.cjs).
   * Se todos caírem depois de já ter texto, a resposta parcial volta com incomplete: true (nada do que a pessoa já leu
   * some). Cancelar: erro 'cancelado' com o texto que já tinha chegado em partial.
   */
  async function ask(messages, { signal, maxTokens = 400, onStep = null, onDelta = null, onThought = null, prefer = null, freeOnly = false, intencao = null, origem = 'conversa', imagem = false, privado = false, fundo = freeOnly, soPago = false, esquema = null } = {}) {
    // fixo: onde acaba a parte igual em toda pergunta (o cache do provedor pago usa); o redator passa em cada lado.
    const limpar = (m) => {
      const texto = String((m && m.content) || '');
      const fixo = m && m.role === 'system' && m.fixo > 0 ? redact(texto.slice(0, m.fixo)) : '';
      return { content: (fixo + redact(fixo ? texto.slice(m.fixo) : texto)).slice(0, 12000), ...(fixo ? { fixo: fixo.length } : {}) };
    };
    const step = (data) => { if (typeof onStep === 'function') try { onStep(data); } catch { /* a tela é opcional */ } };
    let reasoning = ''; // o raciocínio que a pessoa pode abrir depois ("Pensou por N s")
    let thinkAt = 0;
    let thinkEnd = 0;
    const addThought = (add) => {
      if (!add) return;
      if (!thinkAt) thinkAt = now();
      const room = THOUGHT_MAX - reasoning.length;
      if (room <= 0) return;
      const piece = add.slice(0, room);
      reasoning += piece;
      if (typeof onThought === 'function') try { onThought(piece); } catch { /* a tela é opcional */ }
    };
    await load();
    // A IA local que já roda neste PC: procurada em paralelo; só espera por ela quem não tem outra.
    const local = ctx.acharLocal();
    if (!ctx.secret && !anyProvider(fundo)) await local;
    if (!ctx.secret && !anyProvider(fundo)) throw ctx.localEspera(fundo) ? falha('localEspera', null, 'ocupado') : falha('desconectado', null, 'desconectado');
    const clean = (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m && m.role) ? m.role : 'user', ...limpar(m) }));
    if (!clean.length) throw falha('perguntaVazia');
    const rota = rotear(clean, { intencao, origem, imagem });
    // O fundo (0.11.19) só usa a parte dele da cota e reveza entre os provedores: orcamento-fundo.cjs.
    const entrada = Math.ceil(clean.reduce((n, m) => n + m.content.length, 0) / 4);
    const rOpts = { fundo, apoio: freeOnly && !fundo, privado, tokens: entrada + maxTokens };
    if (fundo && ctx.secret) await refreshKeyInfo(false).catch(() => null);
    const escolhido = prefer || (fundo ? ctx.vezDoFundo(rOpts.tokens) : null);
    let ranked = [];
    if (ctx.secret) { await refreshModels(false).catch((e) => log('ia', e)); ranked = ordenarRota(OPENROUTER, explicitos(recommend()), rota, rOpts); }
    const tried = [];
    const writers = []; // modelos que escreveram parte da resposta, na ordem
    const resumed = []; // { from, to, at }: onde um modelo caiu e o outro continuou
    let shown = ''; // a resposta visível até agora (só cresce)
    let lastVia = 'gratis';
    let thought = 0; // caracteres de raciocínio/ferramentas guardados no buffer invisível
    let costUsd = 0; // o que esta resposta custou nas chaves pagas (0 nas grátis)
    let tokensUsed = null; // { in, out } quando o provedor pago informa
    const emit = (add) => {
      if (!add) return;
      if (thinkAt && !thinkEnd) thinkEnd = now();
      shown += add;
      if (typeof onDelta === 'function') try { onDelta(add); } catch { /* a tela é opcional */ }
    };
    const tokens = Math.max(16, Math.min(4000, Math.round(maxTokens)));
    // Piso de max_tokens para modelos que pensam (<think>), só nos grátis (o teto das pagas conta cada token).
    const body = (model, msgs, to) => {
      const max = to && to.paid ? tokens : tokensPara(model, tokens);
      const vao = to && to.sdk ? msgs : msgs.map(({ role, content }) => ({ role, content })); // "fixo" é só do Nexo
      return { model, messages: paraAnel(to, vao), max_tokens: max, stream: true, ...Providers.extraBody(to, model, max) };
    };
    const lentos = []; // grátis que não deram sinal a tempo: o primeiro ganha outra chance, com calma, se ninguém responder
    const attempt = async (model, via, to, reserva, comCalma) => {
      tried.push(model);
      const resuming = shown.length > 0;
      let kind = tried.length > 1 ? 'trocando' : 'perguntando';
      if (resuming) kind = 'retomando';
      else if (via === 'pago') kind = 'pago';
      step({ step: kind, model, via, n: tried.length });
      const think = Stream.createThinkFilter();
      const before = shown;
      const ponto = resuming ? Retomada.pontoDeRetomada(before) : null; // parou dentro de um bloco de código?
      const gate = Retomada.criarPortao({ codigo: Boolean(ponto), noComeco: !resuming });
      // Prazo curto só com alguém lendo e outro grátis para tentar: o fundo não gasta cota trocando à toa.
      const curto = !fundo && !comCalma && via !== 'pago' && !(to && (to.local || to.paid));
      const espera = esperaDe(to, model, { curto, pensa: pensa(model) });
      let pending = resuming ? '' : null; // continuação guardada até dar para achar a repetição
      let wrote = false;
      let thinkingSaid = false;
      let recebido = ''; // tudo o que chegou, visível ou não: é o que a chave paga cobra
      const t = { t0: now(), ttft: 0, tokens: 0, entrada, pago: via === 'pago', pessoa: !fundo }; // telemetria viva (health-meter)
      const push = (visible, final = false) => {
        let add = visible;
        if (pending !== null) {
          pending += add;
          if (!final && pending.length < Stream.RESUME_HOLD) return;
          add = Retomada.emendar(before, pending);
          pending = null;
        }
        const out = final ? gate.feed(add) + gate.flush() : gate.feed(add);
        if (out) { if (!wrote) { wrote = true; writers.push(model); } emit(out); }
      };
      const onHidden = (type, text) => {
        if (!t.ttft) t.ttft = now();
        thought += text.length;
        recebido += text;
        think.hide(text);
        if (type === 'raciocinio') addThought(text);
        if (!thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
      };
      const onContent = (text) => {
        if (!t.ttft) t.ttft = now();
        recebido += text;
        const h0 = think.hidden.length;
        const visible = think.feed(text);
        if (think.hidden.length > h0) addThought(think.hidden.slice(h0));
        if (think.thinking && !thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
        if (visible) push(visible);
      };
      const enviadas = resuming ? Stream.resumeMessages(clean, redact(before), Retomada.avisoDeCodigo(ponto)) : clean;
      /** Troca a reserva do teto pelo gasto de verdade (ou pela estimativa, se o provedor não informou). */
      const cobrar = (usage) => {
        if (!reserva) return;
        const u = lerUso(usage);
        const inTexto = enviadas.map((m) => m.content).join('\n');
        const outTexto = recebido;
        const spent = Providers.costUsd(to, model, { ...u, inTexto, outTexto }, now());
        const tk = { in: u.inTokens ?? Precos.estimarTokens(inTexto, model), out: u.outTokens ?? Precos.estimarTokens(outTexto, model) };
        teto.conciliar(reserva, spent, tk.in + tk.out);
        costUsd = Math.round((costUsd + spent) * 1e6) / 1e6;
        if (u.inTokens !== undefined || u.outTokens !== undefined) tokensUsed = { in: (tokensUsed ? tokensUsed.in : 0) + (u.inTokens || 0), out: (tokensUsed ? tokensUsed.out : 0) + (u.outTokens || 0) };
      };
      let r;
      try { r = await streamChat(body(model, enviadas, to), { signal, onContent, onHidden, to, espera, esquema }); } catch (e) {
        cobrar(null); // cancelada no meio: o provedor cobra o que já processou
        await savePublic();
        throw e;
      }
      if (r.ok || recebido) cobrar(r.usage);
      else if (reserva) teto.soltar(reserva);
      if (r.ok) {
        push(think.flush(), true);
        t.tokens = r.usage && Number(r.usage.completion_tokens) > 0 ? Number(r.usage.completion_tokens) : Math.ceil((shown.length - before.length) / 4);
        if (shown.trim() && shown !== before) {
          medir(to, model, rota, r, t);
          countUse(to);
          await savePublic();
          return { done: true, model, via, finish: r.finish };
        }
        medir(to, model, rota, { ...r, ok: false }, t);
        return { failure: { kind: 'ocupado', retryOther: true, stop: false } }; // resposta vazia: outro modelo
      }
      // Caiu: o que ainda estava segurado (meia palavra, meio pedido de ferramenta) fica de fora; o que a pessoa já viu
      // continua.
      if (r.parado === 'sem-resposta' && curto) lentos.push({ model, via, to });
      const input = { status: r.status, headers: r.headers, body: r.json, timeout: r.timeout };
      const bruto = to ? Providers.classify(to, input, now()) : Models.classifyFailure(input);
      const f = medir(to, model, rota, r, t, bruto) || bruto; // failover.cjs: limit_source, 402/403, jitter, sem status
      log('ia', `${to ? `${to.name} ` : ''}${model}: ${f.kind} (${r.status})${r.midStream ? ' no meio da resposta' : ''}`, 'aviso');
      return { failure: f };
    };
    const finish = (out) => {
      const thinkMs = thinkAt ? Math.max(0, (thinkEnd || now()) - thinkAt) : 0;
      return {
        text: shown.trim(), model: writers.length ? writers[writers.length - 1] : out.model, via: out.via, tried: [...tried], writers: [...writers], resumed: [...resumed], thought,
        reasoning: reasoning.trim(), thinkMs, intencao: rota.intencao,
        ...(costUsd > 0 ? { costUsd } : {}), ...(tokensUsed ? { tokens: tokensUsed } : {}),
        ...(out.incomplete ? { incomplete: true } : {}), ...(out.finish === 'length' ? { truncated: true } : {}),
      };
    };
    const run = async (model, via, to = null, reserva = null, comCalma = false) => {
      lastVia = via;
      const had = shown.length;
      const lastWriter = writers[writers.length - 1];
      let out;
      try { out = await attempt(model, via, to, reserva, comCalma); } catch (e) {
        if (e && e.kind === 'cancelado') { e.partial = shown.trim(); e.reasoning = reasoning.trim(); e.thinkMs = thinkAt ? (thinkEnd || now()) - thinkAt : 0; }
        throw e;
      }
      if (had && (out.done || shown.length > had)) resumed.push({ from: lastWriter, to: model, at: had });
      return out;
    };

    // 2) O resto da fila, na ordem do plano: Groq → NVIDIA NIM → Gemini → Mistral. Groq e Gemini limitam por modelo
    // (o próximo modelo do mesmo provedor tenta); NVIDIA e Mistral limitam a conta (pausa o provedor inteiro).
    const stops = {}; // id -> o motivo de ele não ter respondido
    const done = new Set(); // provedores já tentados nesta pergunta (o preferido da conversa vai antes e não repete)
    const tryQueue = async (p) => {
      done.add(p.id);
      if (p.local) await local;
      if (!serve(p, fundo)) return null;
      if (invalidOf[p.id]) { stops[p.id] = { kind: 'chave' }; return null; }
      await refreshProviderModels(p, false).catch((e) => log('ia', e));
      const g = provPub(p.id);
      const free = ordenarRota(p, freeOf(p), rota, rOpts);
      if (!free.length) { stops[p.id] = { kind: 'limite' }; return null; }
      for (const m of free.slice(0, p.tries)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez
        const out = await run(m.id, p.id, p);
        if (out.done) { await savePublic(); return out; }
        const f = out.failure;
        if (f.kind === 'limite-modelo') g.limited[m.id] = now() + Math.max(60000, f.waitMs);
        if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs);
        if (f.kind === 'modelo' && g.models) g.models = { ...g.models, at: 0 };
        if (f.kind === 'chave') invalidOf[p.id] = true;
        if (p.local && f.semStatus) ctx.perderLocal();
        stops[p.id] = f.stop ? f : { kind: 'limite' };
        if (f.stop || f.kind === 'limite') break;
      }
      return null;
    };
    /** O texto que vai e o limite de saída (com a folga de quem pensa antes). */
    const piorCaso = () => ({ texto: `${clean.map((m) => m.content).join('\n')}${shown}`, maxTokens: tokens + 1536 });
    // 4) Chaves pagas de outros provedores (OpenAI, Google, Anthropic), só com o teto local do mês ainda com folga.
    const tryPaid = async (p) => {
      done.add(p.id);
      const b = byok();
      if (!keys[p.id] || invalidOf[p.id] || !(b.capUsd > 0)) return null;
      const m = ctx.pagoEscolhido(p, b.model[p.id]); // só IDs que o provedor lista (item 68)
      const g = provPub(p.id);
      if (!m || g.pausedUntil > now() || Number(g.limited[m.id]) > now()) return null;
      // O pior caso desta resposta precisa caber no que sobra do teto; até ela chegar, o valor fica reservado.
      const reserva = teto.reservar(Precos.preVoo(m, piorCaso(), now()));
      if (!reserva) return null;
      const out = await run(m.id, 'pago', p, reserva);
      if (out.done) { await savePublic(); return out; }
      const f = out.failure;
      if (f.kind === 'chave') invalidOf[p.id] = true;
      if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs);
      if (f.kind === 'limite-modelo') g.limited[m.id] = now() + Math.max(60000, f.waitMs);
      return null;
    };

    if (soPago) {
      for (const p of PAID) {
        const out = await tryPaid(p); // eslint-disable-line no-await-in-loop -- um provedor por vez
        if (out) return finish(out);
      }
      throw falha('desconectado', null, 'desconectado');
    }
    // 0) O provedor escolhido para esta conversa (0.11.16) vai primeiro; se ele não der conta, segue a fila de sempre.
    // freeOnly (0.11.16): o pensamento em repouso do Cortex nunca gasta chave paga (pula o preferido pago e os passos 3 e 4).
    const preferred = escolhido ? QUEUE.find((p) => p.id === escolhido) || (freeOnly ? null : PAID.find((p) => p.id === escolhido)) : null;
    if (preferred && keys[preferred.id] && !(privado && preferred.trains)) {
      const out = QUEUE.includes(preferred) ? await tryQueue(preferred) : await tryPaid(preferred);
      if (out) return finish(out);
    }

    // 1) Os grátis do OpenRouter (se conectado).
    let stop = null;
    const adiados = []; // fora do ar há pouco (disjuntor): só se ninguém mais responder
    const pausa = ctx.secret ? ctx.quarentenaDa('openrouter') : null; // o limite da chave ou o crédito acabou antes
    const tentarOpenRouter = async () => {
      for (const m of ranked.slice(0, TRY_MODELS)) {
        // eslint-disable-next-line no-await-in-loop -- um modelo por vez: o próximo só se este falhar
        const out = await run(m.id, 'gratis');
        if (out.done) return out;
        if (out.failure.kind === 'modelo') ctx.pub.models = ctx.pub.models ? { ...ctx.pub.models, at: 0 } : null; // atualiza a lista na próxima
        if (out.failure.stop) { stop = out.failure; break; }
      }
      if (stop && stop.incerto) {
        // Um 429 sem cabeçalhos não diz se é o limite do minuto ou o do dia; o /key conta quantas perguntas grátis sobram.
        const { daily } = (await refreshKeyInfo(true).catch(() => null)) || {};
        if (daily && daily.remaining > 0) stop = { ...stop, kind: 'por-minuto' };
      }
      if (stop && stop.kind === 'cota-diaria') { ctx.pub.exhaustedUntil = stop.quarentenaAte || Models.nextUtcMidnight(now()); await savePublic(); }
      return null;
    };
    if (pausa) stop = { kind: ehCredito(pausa.fonte) ? 'sem-credito' : 'cota-diaria', limitSource: pausa.fonte };
    else if (ctx.secret && ctx.pub.exhaustedUntil > now()) stop = { kind: 'cota-diaria' };
    else if (ctx.secret && !disjuntor.pode('openrouter')) adiados.push(tentarOpenRouter);
    else if (ctx.secret) {
      const out = await tentarOpenRouter();
      if (out) return finish(out);
    }

    // 2) O resto da fila (o preferido já foi), na ordem do roteador (Zero-Treino na frente).
    for (const p of ordenarFila(QUEUE, rota, { privado, melhores: (q) => (keys[q.id] ? freeOf(q) : []) })) {
      if (done.has(p.id)) continue;
      if (!disjuntor.pode(p.id)) { adiados.push(() => tryQueue(p)); continue; }
      // eslint-disable-next-line no-await-in-loop -- um provedor por vez
      const out = await tryQueue(p);
      if (out) return finish(out);
    }
    for (const tentar of adiados) {
      const out = await tentar(); // eslint-disable-line no-await-in-loop -- um provedor por vez
      if (out) return finish(out);
    }
    if (lentos.length) {
      const [l] = lentos;
      const out = await run(l.model, l.via, l.to, null, true);
      if (out.done) return finish(out);
    }
    await savePublic();
    const asked = QUEUE.filter((p) => serve(p, fundo) || stops[p.id]); // com stops: a IA local que caiu agora já saiu das chaves

    const partial = () => (shown.trim() ? finish({ via: lastVia, incomplete: true }) : null);
    if (stop && (stop.kind === 'chave' || stop.kind === 'sem-credito')) {
      if (partial()) return partial();
      throw falha(stop.kind === 'chave' ? 'chaveRecusadaOpenrouter' : 'semCredito', null, stop.kind);
    }
    // 3) Pago: só se a pessoa ligou, com teto, e se os grátis (OpenRouter e Groq) não deram conta.
    if (!freeOnly && ctx.secret && ctx.pub.paid.on) {
      const twin = ranked.map((m) => Models.paidTwin(ctx.pub.models.list, m.id)).find(Boolean);
      // O preço do OpenRouter vem por token; o teto dele é conferido no gasto do mês que a própria conta informa.
      const pior = twin ? Precos.preVoo({ in: twin.prompt * 1e6, out: twin.completion * 1e6 }, piorCaso(), now()).usd : 0;
      if (twin && await paidAllowed(pior).catch(() => false)) {
        const out = await run(twin.id, 'pago');
        if (out.done) return finish(out);
      }
    }
    // 4) As chaves pagas que ainda não foram (o preferido já foi).
    for (const p of freeOnly ? [] : PAID) {
      if (done.has(p.id)) continue;
      // eslint-disable-next-line no-await-in-loop -- um provedor por vez
      const out = await tryPaid(p);
      if (out) return finish(out);
    }
    await savePublic();
    if (partial()) return partial();
    if (!ctx.secret) {
      if (asked.length === 1) {
        const p = asked[0];
        if (stops[p.id] && stops[p.id].kind === 'chave') throw falha('chaveRecusada', { name: p.name }, 'chave');
        if (!rankedOf(p).length) throw falha('semModelo', { name: p.name }, 'sem-modelo');
        throw falha('ocupado', { name: p.name }, 'ocupado');
      }
      const refused = asked.filter((p) => stops[p.id] && stops[p.id].kind === 'chave');
      if (refused.length === asked.length) throw falha('chavesRecusadas', { names: refused.map((p) => p.name).join(', ') }, 'chave');
      throw falha('ocupados', { names: asked.map((p) => p.name).join(', ') }, 'ocupado');
    }
    const names = asked.map((p) => p.name);
    /** A frase do motivo e, se alguém mais foi tentado, quem também não conseguiu. */
    const comOutros = (id, kind) => { const e = falha(id, null, kind); if (names.length) e.message += ` ${frase('outros', { names: names.join(', ') })}`; return e; };
    if (stop && stop.kind === 'cota-diaria' && stop.limitSource) throw comOutros('limiteDaChave', 'cota-diaria');
    if (stop && stop.kind === 'cota-diaria') throw comOutros('cotaDoDia', 'cota-diaria');
    if (stop && stop.kind === 'por-minuto') throw comOutros('porMinuto', 'por-minuto');
    if (!ranked.length && !names.length) throw falha('semModeloOpenrouter', null, 'sem-modelo');
    throw comOutros('todosOcupados', 'ocupado');
  }

  /** O resumo de um provedor da fila para a tela (sem a chave). */
  function providerState(p) {
    const g = provPub(p.id);
    const ranked = rankedOf(p);
    const free = freeOf(p);
    const nextModel = ranked.map((m) => Number(g.limited[m.id]) || 0).filter((t) => t > now()).sort((a, b) => a - b)[0] || 0;
    const paused = g.pausedUntil > now() ? g.pausedUntil : 0;
    return {
      id: p.id,
      name: (keys[p.id] && keys[p.id].nome) || p.name, // a IA local achada sozinha diz qual é: Ollama, LM Studio…
      auto: Boolean(keys[p.id] && keys[p.id].auto),
      trains: p.trains,
      connected: Boolean(keys[p.id]),
      persistent: Boolean(keys[p.id]) && Boolean(persistentOf[p.id] || keys[p.id].auto),
      invalid: Boolean(invalidOf[p.id]),
      model: free[0] ? { id: free[0].id, name: free[0].name, reasons: free[0].reasons } : null,
      alternatives: free.slice(1, 3).map((m) => ({ id: m.id, name: m.name })),
      modelCount: ranked.length,
      limitedUntil: paused || (ranked.length && !free.length ? nextModel : 0),
      usedToday: g.count && g.count.day === utcDay(now()) ? g.count.n : 0
    };
  }
  Object.assign(ctx, { ask, providerState });
};
