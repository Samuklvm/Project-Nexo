/*
 * Perguntar à IA: parte de electron/ia.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { ehCredito } = require('./quota-guard.cjs');

module.exports = function instalar(ctx) {
  const {
    Models, PAID, Providers, QUEUE, Stream, THOUGHT_MAX, TRY_MODELS, anyProvider, byok, countUse, freeOf, iaError,
    invalidOf, keys, load, log, now, paidAllowed, persistentOf, provPub, rankedOf, recommend, redact,
    refreshKeyInfo, refreshModels, refreshProviderModels, savePublic, serve, streamChat, tr, utcDay,
    OPENROUTER, disjuntor, explicitos, medir, ordenarFila, ordenarRota, paraAnel, rotear, tokensPara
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
   * Se todos caírem depois de já ter texto, a resposta parcial volta com incomplete: true (nada do que a pessoa já leu
   * some). Cancelar: erro 'cancelado' com o texto que já tinha chegado em partial.
   */
  async function ask(messages, { signal, maxTokens = 400, onStep = null, onDelta = null, onThought = null, prefer = null, freeOnly = false, intencao = null, origem = 'conversa', imagem = false, privado = false, fundo = freeOnly } = {}) {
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
    const local = fundo ? null : ctx.acharLocal();
    if (!ctx.secret && !anyProvider(fundo)) await local;
    if (!ctx.secret && !anyProvider(fundo)) throw iaError('Conecte o OpenRouter (ou outro provedor grátis) primeiro, em Ajustes, Conexões.', 'desconectado');
    const clean = (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({ role: ['system', 'user', 'assistant'].includes(m && m.role) ? m.role : 'user', content: redact(String((m && m.content) || '')).slice(0, 12000) }));
    if (!clean.length) throw iaError('Pergunta vazia.');
    const rota = rotear(clean, { intencao, origem, imagem });
    const rOpts = { fundo, privado };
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
      return { model, messages: paraAnel(to, msgs), max_tokens: max, stream: true, ...Providers.extraBody(to, model, max) };
    };
    const attempt = async (model, via, to) => {
      tried.push(model);
      const resuming = shown.length > 0;
      let kind = tried.length > 1 ? 'trocando' : 'perguntando';
      if (resuming) kind = 'retomando';
      else if (via === 'pago') kind = 'pago';
      step({ step: kind, model, via, n: tried.length });
      const think = Stream.createThinkFilter();
      const gate = Stream.createWordGate();
      const before = shown;
      let pending = resuming ? '' : null; // continuação guardada até dar para achar a repetição
      let wrote = false;
      let thinkingSaid = false;
      const t = { t0: now(), ttft: 0, tokens: 0 }; // telemetria viva (health-meter)
      const push = (visible, final = false) => {
        let add = visible;
        if (pending !== null) {
          pending += add;
          if (!final && pending.length < Stream.RESUME_HOLD) return;
          add = Stream.joinResume(before, pending);
          pending = null;
        }
        const out = final ? gate.feed(add) + gate.flush() : gate.feed(add);
        if (out) { if (!wrote) { wrote = true; writers.push(model); } emit(out); }
      };
      const onHidden = (type, text) => {
        if (!t.ttft) t.ttft = now();
        thought += text.length;
        think.hide(text);
        if (type === 'raciocinio') addThought(text);
        if (!thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
      };
      const onContent = (text) => {
        if (!t.ttft) t.ttft = now();
        const h0 = think.hidden.length;
        const visible = think.feed(text);
        if (think.hidden.length > h0) addThought(think.hidden.slice(h0));
        if (think.thinking && !thinkingSaid && !wrote) { thinkingSaid = true; step({ step: 'pensando', model, via, n: tried.length }); }
        if (visible) push(visible);
      };
      const r = await streamChat(body(model, resuming ? Stream.resumeMessages(clean, redact(before)) : clean, to), { signal, onContent, onHidden, to });
      if (r.ok) {
        push(think.flush(), true);
        t.tokens = r.usage && Number(r.usage.completion_tokens) > 0 ? Number(r.usage.completion_tokens) : Math.ceil((shown.length - before.length) / 4);
        if (shown.trim() && shown !== before) {
          medir(to, model, rota, r, t);
          countUse(to);
          if (to && to.paid) {
            const u = r.usage || {};
            const spent = Providers.costUsd(to, model, { inTokens: Number.isFinite(u.prompt_tokens) ? u.prompt_tokens : undefined, outTokens: Number.isFinite(u.completion_tokens) ? u.completion_tokens : undefined, inChars: clean.reduce((n, m) => n + m.content.length, 0) + before.length, outChars: shown.length - before.length });
            const b = byok();
            b.spentUsd = Math.round((b.spentUsd + spent) * 1e6) / 1e6;
            costUsd = Math.round((costUsd + spent) * 1e6) / 1e6;
            if (Number.isFinite(u.prompt_tokens) || Number.isFinite(u.completion_tokens)) {
              const t = tokensUsed || { in: 0, out: 0 };
              tokensUsed = { in: t.in + (Number(u.prompt_tokens) || 0), out: t.out + (Number(u.completion_tokens) || 0) };
            }
          }
          await savePublic();
          return { done: true, model, via, finish: r.finish };
        }
        medir(to, model, rota, { ...r, ok: false }, t);
        return { failure: { kind: 'ocupado', retryOther: true, stop: false } }; // resposta vazia: outro modelo
      }
      // Caiu: o pedaço que ainda estava segurado (meia palavra) fica de fora; o que a pessoa já viu continua.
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
    const run = async (model, via, to = null) => {
      lastVia = via;
      const had = shown.length;
      const lastWriter = writers[writers.length - 1];
      let out;
      try { out = await attempt(model, via, to); } catch (e) {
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
    // 4) Chaves pagas de outros provedores (OpenAI, Google, Anthropic), só com o teto local do mês ainda com folga.
    const tryPaid = async (p) => {
      done.add(p.id);
      const b = byok();
      if (!keys[p.id] || invalidOf[p.id] || !(b.capUsd > 0)) return null;
      const m = ctx.pagoEscolhido(p, b.model[p.id]); // só IDs que o provedor lista (item 68)
      const g = provPub(p.id);
      if (!m || g.pausedUntil > now() || Number(g.limited[m.id]) > now()) return null;
      // O pior caso desta resposta (tudo o que vai + o limite de saída) precisa caber no que sobra do teto.
      const worst = Providers.costUsd(p, m.id, { inChars: clean.reduce((n, x) => n + x.content.length, 0) + shown.length, outTokens: tokens + 1536 });
      if (b.spentUsd + worst > b.capUsd) return null;
      const out = await run(m.id, 'pago', p);
      if (out.done) { await savePublic(); return out; }
      const f = out.failure;
      if (f.kind === 'chave') invalidOf[p.id] = true;
      if (f.kind === 'limite') g.pausedUntil = now() + Math.max(60000, f.waitMs);
      if (f.kind === 'limite-modelo') g.limited[m.id] = now() + Math.max(60000, f.waitMs);
      return null;
    };

    // 0) O provedor escolhido para esta conversa (0.11.16) vai primeiro; se ele não der conta, segue a fila de sempre.
    // freeOnly (0.11.16): o pensamento em repouso do Cortex nunca gasta chave paga (pula o preferido pago e os passos 3 e 4).
    const preferred = prefer ? QUEUE.find((p) => p.id === prefer) || (freeOnly ? null : PAID.find((p) => p.id === prefer)) : null;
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
    await savePublic();
    const asked = QUEUE.filter((p) => serve(p, fundo) || stops[p.id]); // com stops: a IA local que caiu agora já saiu das chaves

    const partial = () => (shown.trim() ? finish({ via: lastVia, incomplete: true }) : null);
    if (stop && (stop.kind === 'chave' || stop.kind === 'sem-credito')) {
      if (partial()) return partial();
      throw iaError(stop.kind === 'chave' ? 'O OpenRouter recusou a chave. Conecte de novo.' : 'A conta do OpenRouter está com crédito negativo, e isso bloqueia até os modelos grátis. Resolva no site do OpenRouter.', stop.kind);
    }
    // 3) Pago: só se a pessoa ligou, com teto, e se os grátis (OpenRouter e Groq) não deram conta.
    if (!freeOnly && ctx.secret && await paidAllowed().catch(() => false)) {
      const twin = ranked.map((m) => Models.paidTwin(ctx.pub.models.list, m.id)).find(Boolean);
      if (twin) {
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
        if (stops[p.id] && stops[p.id].kind === 'chave') throw iaError(`O ${p.name} recusou a chave. Cole uma chave nova em Ajustes, Conexões.`, 'chave');
        if (!rankedOf(p).length) throw iaError(`Não achei nenhum modelo de conversa no ${p.name} agora. Tente de novo mais tarde.`, 'sem-modelo');
        throw iaError(`Os modelos grátis do ${p.name} estão ocupados ou no limite agora. Tente de novo em alguns minutos.`, 'ocupado');
      }
      const refused = asked.filter((p) => stops[p.id] && stops[p.id].kind === 'chave');
      if (refused.length === asked.length) throw iaError(`${refused.map((p) => p.name).join(' e ')} recusaram a chave. Cole chaves novas em Ajustes, Conexões.`, 'chave');
      throw iaError(`Os provedores grátis (${asked.map((p) => p.name).join(', ')}) estão ocupados ou no limite agora. Tente de novo em alguns minutos.`, 'ocupado');
    }
    const names = asked.map((p) => p.name);
    const alsoOthers = names.length ? ` ${names.length === 1 ? `O ${names[0]} também não conseguiu` : `${names.join(', ')} também não conseguiram`} responder agora.` : '';
    if (stop && stop.kind === 'cota-diaria' && stop.limitSource) throw iaError(tr('system.ia.limiteDaChave', { outros: alsoOthers }, `A sua chave do OpenRouter chegou no limite de gasto que você ou a sua equipe definiu. Aumente o limite no site do OpenRouter ou espere ele voltar.${alsoOthers}`), 'cota-diaria');
    if (stop && stop.kind === 'cota-diaria') throw iaError(`A cota grátis de hoje no OpenRouter acabou. Ela volta à meia-noite (horário universal, 21 h em Brasília).${alsoOthers}`, 'cota-diaria');
    if (stop && stop.kind === 'por-minuto') throw iaError(`Muitas perguntas em pouco tempo. Espere um minuto e tente de novo.${alsoOthers}`, 'por-minuto');
    if (!ranked.length && !names.length) throw iaError('Não achei nenhum modelo grátis no OpenRouter agora. Tente de novo mais tarde.', 'sem-modelo');
    throw iaError(`Os modelos grátis estão todos ocupados agora. Tente de novo em instantes.${names.length ? ` (Tentei também: ${names.join(', ')}.)` : ''}`, 'ocupado');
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
      keyHint: p.keyHint,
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
