/*
 * IA na nuvem (fatia 2): a sala Conversa do Cortex — a parte com disco. As regras puras (identidade, pacote do que o
 * Cortex sabe, histórico, HTML) ficam em src/ia/conversa.js; a ida até o modelo é o ia.ask do electron/ia.cjs (rodízio
 * dos grátis, redator, cota).
 *
 *  - Várias conversas (como no app do Claude): conversa.json (pasta de dados do app) guarda até 60 conversas, cada uma
 *    com até 200 falas, e qual está aberta. Fica só neste PC. O arquivo da versão de uma conversa só (v1, { msgs }) vira
 *    a primeira conversa sozinho.
 *  - Cada pergunta leva as últimas falas DAQUELA conversa (sem as linhas de erro) e o pacote de AGORA: a memória continua
 *    fora do modelo.
 *  - Uma pergunta por vez no app inteiro: outra enquanto a primeira não voltou é recusada. cancel() corta a que está no ar.
 *  - Erro vira uma linha 'erro' na conversa (a tela mostra), com o mesmo texto do ia.cjs; ela nunca vai para o modelo.
 *  - O título nasce da primeira pergunta; renomear troca. Apagar some com a conversa.
 *  - rate(id, i, voto): 'bom' | 'ruim' | null numa resposta do Cortex (o 👍/👎 da tela). Fica no histórico; as fases
 *    seguintes usam isso para o Cortex aprender com as respostas ruins.
 *  - preview(): o pacote exato que iria agora, para a pessoa ver o que sai do PC antes de perguntar.
 *  - Ao vivo (fatia 3): send(..., { onDelta }) repassa cada pedaço da resposta enquanto ela é escrita. Se um modelo cai
 *    no meio, o próximo continua da mesma frase; a fala guarda quem escreveu (writers) e onde trocou (resumed). Parar no
 *    meio guarda o que já tinha chegado (parada: true); todos os modelos caindo no meio guardam a parte escrita
 *    (incompleta: true). Nada do que a pessoa já leu some.
 *
 *  - 0.11.16: send(..., { onThought }) repassa o raciocínio (a fala guarda em pensamento, só para a pessoa abrir) e
 *    { refazer: true } troca a última pergunta (e a resposta dela) pela nova. fixar(id) põe a conversa no topo da
 *    lista, escolher(id, provedor) faz a conversa perguntar primeiro a um provedor conectado e exportar(id) devolve a
 *    conversa em Markdown (main.cjs pergunta onde salvar).
 *
 *  - 0.11.17 (itens 22 e 26): com { executor }, a IA controla o app e o PC por ferramentas (electron/ia-tools/). A
 *    resposta guarda as ações (acoes: os cartões) e acao(id, i, actionId, op) confirma, recusa ou desfaz uma delas.
 *    O antigo atalho local (commandOf + local()) saiu: nenhuma regex de frase decide ação.
 *
 *  - 0.11.19: send(..., { imagem }) leva uma imagem que a pessoa anexou à ponte visual (electron/ia/vision-bridge.cjs) antes
 *    de perguntar. Na fala fica o texto lido (imagem: { resumo, textos… }), nunca a imagem.
 *  - Quando nenhuma IA responde (nem a local), quem responde é o quadro offline (src/ia/offline-blackboard.js), só com o que
 *    está guardado neste PC: via 'offline', com o motivo da queda. Linha 'erro' ficou só para cancelar e para a imagem.
 *
 *  - ponto(id, op, alvo) (0.11.19): 'voltar' tira a conversa a partir de uma pergunta e guarda o trecho por 30 dias
 *    (conversa-pontos.cjs), 'trazer' põe de volta, 'desfazer' reverte os ajustes feitos nele e 'resumir' faz a IA ler só um
 *    resumo do que veio antes (conversa-resumo.cjs). A pessoa continua vendo tudo.
 *
 * Quase toda chamada devolve a mesma visão: { atual, convs: [{ id, titulo, at, n, fixada }], conv: { id, titulo, msgs, modelo,
 * pontos, resumoAte }, busy }.
 * context(): o que o Cortex sabe agora, no formato do packText (main.cjs junta). Leitura que falha manda o que deu.
 */
'use strict';

const { t: txt } = require('../src/i18n.js');
const Conversa = require('../src/ia/conversa.js');
const Offline = require('../src/ia/offline-blackboard.js');
const { askWithTools } = require('./ia-tools/loop.cjs');
const Fontes = require('./ia/fontes-da-fala.cjs');
const Cove = require('./ia/verify-cove.cjs');
const { familiaDe } = require('./ia/enxame.cjs');
const { createPontos } = require('./conversa-pontos.cjs');
const { CURTO, TETO, podarPacote, resumir, tokens } = require('./conversa-resumo.cjs');

const MAX_CONVS = 60;
const PREFER_RE = /^[a-z][a-z0-9-]{1,29}$/; // id de provedor (groq, anthropic…); 'auto' ou vazio = a fila de sempre
const TITLE_MAX = 80;

function createConversa({ fs, path, dir, ia, context = async () => ({}), localeName = () => '', executor = null, permission = async () => 'observar', now = Date.now, log = () => {} }) {
  const FILE = () => path.join(dir, 'conversa.json');
  let convs = []; // mais recente primeiro
  let atual = null;
  let loaded = false;
  let busy = null; // { controller, id, history }
  let seq = 0;
  let writing = Promise.resolve();
  let preferNova = null; // o provedor escolhido numa conversa que ainda não nasceu (antes da primeira pergunta)

  const pontos = createPontos({ fs, path, dir, now, log });

  const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const titleFrom = (q) => { const t = clip(q, TITLE_MAX); return t.length < String(q || '').trim().length ? `${t.slice(0, TITLE_MAX - 1)}…` : t; };
  const newId = () => { seq += 1; return `c${now().toString(36)}${seq.toString(36)}`; };
  const cleanConv = (c) => {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !/^[a-z0-9]{2,40}$/i.test(c.id)) return null;
    const msgs = Conversa.cleanHistory(c.msgs);
    const out = { id: c.id, titulo: clip(c.titulo, TITLE_MAX) || txt('system.ia.conversa.titulo'), criada: Number.isFinite(c.criada) ? c.criada : 0, at: Number.isFinite(c.at) ? c.at : 0, msgs };
    if (c.fixada === true) out.fixada = true;
    if (typeof c.modelo === 'string' && PREFER_RE.test(c.modelo)) out.modelo = c.modelo;
    if (Number.isInteger(c.resumoAte) && c.resumoAte > 0 && c.resumoAte <= msgs.length) out.resumoAte = c.resumoAte;
    return out;
  };
  const find = (id) => convs.find((c) => c.id === id) || null;
  // As fixadas no topo (a mais recente primeiro), depois as outras.
  const sortConvs = () => { convs.sort((a, b) => (b.fixada ? 1 : 0) - (a.fixada ? 1 : 0) || b.at - a.at || (a.id < b.id ? 1 : -1)); };
  // Passou do teto: sai a mais antiga que não está fixada.
  const trim = () => { while (convs.length > MAX_CONVS) { const i = convs.map((c) => !c.fixada).lastIndexOf(true); convs.splice(i < 0 ? convs.length - 1 : i, 1); } };

  async function load() {
    if (loaded) return;
    loaded = true;
    await pontos.carregar();
    let data = null;
    try { data = JSON.parse(await fs.readFile(FILE(), 'utf8')); } catch { data = null; }
    if (data && Array.isArray(data.convs)) {
      convs = data.convs.map(cleanConv).filter(Boolean).slice(0, MAX_CONVS);
      atual = typeof data.atual === 'string' && find(data.atual) ? data.atual : null;
    } else if (data && Array.isArray(data.msgs)) { // v1: uma conversa só
      const msgs = Conversa.cleanHistory(data.msgs);
      if (msgs.length) {
        const first = msgs.find((m) => m.role === 'user');
        convs = [{ id: newId(), titulo: titleFrom(first ? first.text : txt('system.ia.conversa.titulo')), criada: msgs[0].at || 0, at: msgs[msgs.length - 1].at || 0, msgs }];
        atual = convs[0].id;
      }
    }
    sortConvs();
  }
  /** Grava em fila (duas gravações nunca se cruzam) e por arquivo temporário (queda no meio não estraga o histórico). */
  function save() {
    const data = JSON.stringify({ v: 2, atual, convs });
    writing = writing.then(async () => {
      const tmp = `${FILE()}.tmp`;
      await fs.writeFile(tmp, data, 'utf8');
      await fs.rename(tmp, FILE());
    }).catch((e) => log('conversa', `não gravou o histórico: ${e && e.message}`, 'aviso'));
    return writing;
  }
  function view() {
    const c = find(atual);
    return {
      atual,
      convs: convs.map((x) => ({ id: x.id, titulo: x.titulo, at: x.at, n: x.msgs.length, ...(x.fixada ? { fixada: true } : {}) })),
      conv: c ? { id: c.id, titulo: c.titulo, msgs: c.msgs.slice(), modelo: c.modelo || null, pontos: pontos.resumo(c), resumoAte: c.resumoAte || 0 } : { id: null, titulo: txt('system.ia.conversa.nova'), msgs: [], modelo: preferNova },
      busy: busy ? busy.id : null
    };
  }

  /** Guarda só as últimas falas; o que aponta para uma posição da conversa desce junto. */
  function aparar(c) {
    const n = c.msgs.length - Conversa.LIMITS.stored;
    if (n <= 0) return;
    c.msgs = c.msgs.slice(n);
    pontos.deslocar(c.id, n);
    if (c.resumoAte > n) c.resumoAte -= n; else delete c.resumoAte;
  }

  async function sabido(extra = null) {
    try { return (await context(extra || {})) || {}; } catch (e) { log('conversa', `contexto: ${e && e.message}`, 'aviso'); return {}; }
  }
  /**
   * A resposta como a pessoa vai ler (0.11.20): sem os endereços das lembranças, sem a frase que apontou para uma que não
   * existe e sem o que o PC, perguntado agora, desmentiu. A conferência que falha ou demora deixa a resposta como veio.
   */
  async function conferida(out, acoes, { messages, signal, onStep, aoConferir, poupar }) {
    const { texto, comFonte, cortes } = Fontes.separar(String(out.text).trim(), Fontes.enderecosEm(messages, acoes));
    const pode = !poupar && !out.incomplete && typeof executor?.ler === 'function' && typeof ia.enxame === 'function';
    const r = pode ? await Cove.conferir(texto, {
      ler: executor.ler, acoes, comFonte, evitar: [familiaDe(out.model)], signal,
      grupo: (msgs, opcoes) => ia.enxame(msgs, { ...opcoes, daPessoa: true }),
      aoComecar: () => { onStep?.({ step: 'conferindo' }); aoConferir?.({ comecou: true }); }
    }).catch((e) => { if (!signal.aborted) log('conversa', `sem conferência: ${e?.message || e}`, 'aviso'); return null; }) : null;
    const todos = [...cortes, ...(r?.cortes || [])];
    if (todos.length) aoConferir?.({ cortes: todos.map((x) => x.texto) });
    return { texto: (r ? r.texto : texto) || (todos.length ? txt('system.ia.conversa.tudoCaiu') : ''), conferencia: r || todos.length ? { n: r?.n || 0, cortes: todos } : null };
  }
  /** O último degrau da queda: a resposta montada só com a memória deste PC. */
  function semIa(e, { ctx, question, history, started }) {
    const kind = String((e && e.kind) || 'erro');
    if (kind === 'erro') log('conversa', `sem IA: ${e && e.message}`, 'aviso'); // falha sem nome pode ser defeito nosso
    const anterior = history.filter((m) => m.role === 'user').at(-1);
    const { text } = Offline.responder({ ctx, pergunta: question, anterior: anterior ? anterior.text : '' });
    return { role: 'assistant', text: text.slice(0, Conversa.LIMITS.answer), at: now(), via: 'offline', ms: now() - started, motivo: Offline.motivoDe(kind), detalhe: String((e && e.message) || '').slice(0, 300) };
  }

  /** Abre uma conversa (sem id: a que estava aberta). */
  async function get(id) {
    await load();
    if (typeof id === 'string' && find(id)) { atual = id; await save(); }
    return view();
  }

  /** Nova conversa: só abre uma em branco (ela nasce de verdade na primeira pergunta, como no Claude). */
  async function nova() { await load(); atual = null; preferNova = null; await save(); return view(); }

  /** Uma pergunta na conversa id (sem id ou id desconhecido: começa uma nova). -> { ...view, reply } */
  async function send(id, text, { onStep = null, onDelta = null, onThought = null, refazer = false, extra = null, imagem = null, aoConferir = null } = {}) {
    await load();
    const question = String(text || '').trim().slice(0, Conversa.LIMITS.question);
    if (!question) throw new Error(txt('system.ia.conversa.escreva'));
    if (busy) throw new Error(txt('system.ia.conversa.respondendo'));
    const started = now();
    let vista = null; // o que foi lido na imagem (0.11.19): só o texto é guardado, a imagem não
    let c = typeof id === 'string' ? find(id) : null;
    if (!c) {
      c = { id: newId(), titulo: titleFrom(question), criada: started, at: started, msgs: [] };
      if (preferNova) { c.modelo = preferNova; preferNova = null; }
      convs.unshift(c);
      trim();
    } else if (refazer) {
      // Editar a última pergunta: ela e o que veio depois (a resposta ou o erro) saem; a nova entra no lugar.
      const last = c.msgs.map((m) => m.role).lastIndexOf('user');
      // A mesma pergunta de novo diz que a resposta não serviu; com outro texto, foi a pergunta que mudou.
      if (last >= 0 && c.msgs[last].text === question && c.msgs[last + 1]) void ia.qualidade?.reprovar(c.msgs[last + 1].at);
      if (last >= 0) { vista = c.msgs[last].imagem || null; pontos.cortar(c, last); void pontos.gravar(); }
    }
    atual = c.id;
    const controller = new AbortController();
    const history = c.msgs.slice();
    busy = { controller, id: c.id, history };
    const fala = { role: 'user', text: question, at: started, ...(vista ? { imagem: vista } : {}) };
    c.msgs.push(fala);
    c.at = started;
    const desde = c.resumoAte || 0;
    aparar(c);
    sortConvs();
    void save();
    let reply;
    let ctx = null;
    try {
      if (imagem) { vista = await ia.verImagem(imagem, question, { signal: controller.signal, onStep }); fala.imagem = vista; }
      if (typeof onStep === 'function') try { onStep({ step: 'juntando' }); } catch { /* a tela é opcional */ }
      ctx = await sabido({ ...(extra || {}), pergunta: question });
      const curto = Boolean(ia.cotaBaixa?.(c.modelo || null));
      const pack = Conversa.packText(ctx);
      const valendo = pontos.acoesDe(c.id);
      let resumidas = 0;
      const messages = Conversa.buildMessages({
        pack: curto ? podarPacote(pack, question) : pack, history, question, imagem: vista, localeName: localeName(), desde, valendo, limites: curto ? CURTO : null,
        resumir: ({ falas, quadro }) => { resumidas = falas.length; return resumir({ falas, pergunta: question, teto: TETO - tokens(quadro) }); }
      });
      const perm = executor ? await Promise.resolve().then(permission).catch(() => 'observar') : 'observar';
      const sessao = executor?.sessaoDe ? executor.sessaoDe([...history, { acoes: valendo }, fala]) : undefined;
      // Uma lembrança tirada da internet é texto de um estranho: com ela no pedido, nada muda o PC sem o sim da pessoa.
      if (sessao && ctx.lembrancas?.some((l) => l.origem === 'EXTERNAL_WEB')) sessao.contaminada = true;
      const vivo = Fontes.criarFiltro(onDelta);
      const { out, acoes, receitas = [] } = await askWithTools({ ask: ia.ask, messages, executor, permission: perm, sessao, signal: controller.signal, maxTokens: 800, onStep, onDelta: vivo.feed, onThought, prefer: c.modelo || null });
      vivo.flush();
      const { texto: full, conferencia } = await conferida(out, acoes, { messages, signal: controller.signal, onStep, aoConferir, poupar: curto });
      reply = { role: 'assistant', text: full.slice(0, Conversa.LIMITS.answer), at: now(), model: out.model, via: out.via, ms: now() - started };
      // O raciocínio fica guardado só para a pessoa abrir ("Pensou por N s"); o buildMessages nunca o manda de volta.
      if (out.reasoning) { reply.pensamento = String(out.reasoning).slice(0, Conversa.LIMITS.thought); reply.pensouMs = out.thinkMs; }
      if (out.costUsd > 0) reply.custoUsd = out.costUsd;
      if (out.tokens) reply.tokens = out.tokens;
      if (Array.isArray(out.writers) && out.writers.length > 1) reply.writers = out.writers.slice(0, 4);
      if (Array.isArray(out.resumed) && out.resumed.length) reply.resumed = out.resumed.length;
      // Cortada pelo teto de tokens (truncated) ou pelo limite guardado: aparece como incompleta, nunca como inteira.
      if (out.incomplete || out.truncated || full.length > Conversa.LIMITS.answer) reply.incompleta = true;
      if (acoes.length) reply.acoes = acoes;
      if (conferencia) reply.conferencia = conferencia;
      if (!reply.incompleta) for (const r of receitas) void ia.qualidade?.anotar('habilidade', r.nome, r.ok, { at: reply.at, versao: r.versao });
      if (resumidas) reply.resumidas = resumidas;
    } catch (e) {
      const cut = controller.signal.aborted;
      const partial = cut && e && typeof e.partial === 'string' ? Fontes.separar(e.partial).texto : '';
      if (partial) {
        reply = { role: 'assistant', text: partial.slice(0, Conversa.LIMITS.answer), at: now(), parada: true, ms: now() - started };
        if (e.reasoning) { reply.pensamento = String(e.reasoning).slice(0, Conversa.LIMITS.thought); reply.pensouMs = e.thinkMs; }
      } else if (!cut && ctx) reply = semIa(e, { ctx, question, history, started });
      else reply = { role: 'erro', text: cut ? txt('system.ia.conversa.cancelada') : String((e && e.message) || txt('system.ia.conversa.semResposta')).slice(0, 300), at: now(), kind: cut ? 'cancelada' : String((e && e.kind) || 'erro') };
    } finally {
      if (busy && busy.controller === controller) busy = null;
    }
    const still = find(c.id); // pode ter sido apagada enquanto esperava
    if (still) {
      still.msgs.push(reply);
      aparar(still);
      still.msgs = Conversa.cleanHistory(still.msgs);
      still.at = reply.at;
      sortConvs();
    }
    await save();
    return { ...view(), reply: Conversa.cleanHistory([reply])[0] };
  }

  /** O cartão de uma ação: 'confirmar' | 'recusar' | 'desfazer'. A ação resolvida volta para a mesma fala. */
  async function acao(id, index, actionId, op) {
    await load();
    if (!executor) throw new Error(txt('system.ia.conversa.semAcoes'));
    const c = find(id);
    const i = Number(index);
    const m = c && Number.isInteger(i) && i >= 0 && i < c.msgs.length ? c.msgs[i] : null;
    const at = m && Array.isArray(m.acoes) ? m.acoes.findIndex((a) => a.id === actionId) : -1;
    if (at < 0) throw new Error(txt('system.ia.acao.sumiu'));
    const next = await executor.answer(m.acoes[at], op);
    const still = find(id); // pode ter sido apagada enquanto a ação rodava
    if (still && still.msgs[i] === m) {
      m.acoes = m.acoes.map((a, k) => (k === at ? next : a));
      still.msgs = Conversa.cleanHistory(still.msgs);
      await save();
    }
    return { ...view(), acao: Conversa.cleanAcoes([next])[0] || null };
  }

  /** Voltar atrás, trazer de volta, desfazer os ajustes de um trecho e resumir o começo. */
  async function ponto(id, op, alvo) {
    await load();
    const c = find(id);
    if (!c) throw new Error(txt('system.ia.conversa.sumiu'));
    if (busy) throw new Error(txt('system.ia.conversa.respondendo'));
    const extra = {};
    if (op === 'voltar') {
      const i = Number(alvo);
      if (c.msgs[i]?.role !== 'user') throw new Error(txt('system.ia.conversa.respostaSumiu'));
      extra.texto = c.msgs[i].text; // volta para a caixa, para a pessoa escrever de outro jeito
      pontos.cortar(c, i);
    } else if (op === 'trazer') {
      if (!pontos.trazer(c, alvo)) throw new Error(txt('system.ia.conversa.pontoSumiu'));
    } else if (op === 'desfazer') {
      if (!executor) throw new Error(txt('system.ia.conversa.semAcoes'));
      extra.desfeitos = await pontos.desfazer(c.id, alvo, executor.answer);
    } else if (op === 'resumir') {
      const ultima = c.msgs.map((m) => m.role).lastIndexOf('user');
      if (alvo === true && ultima > 0) c.resumoAte = ultima; else delete c.resumoAte;
    } else throw new Error(txt('system.ia.conversa.pontoSumiu'));
    await Promise.all([save(), pontos.gravar()]);
    return { ...view(), ...extra };
  }
  /** Uma fala inteira da conversa que está sendo respondida, para a IA que só recebeu o resumo dela. */
  function fala(n) {
    const m = Conversa.cleanHistory(busy ? busy.history : find(atual)?.msgs, { erros: false })[Number(n) - 1];
    return m ? { fala: Number(n), de: m.role === 'user' ? 'pessoa' : 'resposta', texto: m.text.slice(0, 3000) } : { erro: 'Essa fala não existe nesta conversa.' };
  }

  function cancel() {
    if (!busy) return false;
    busy.controller.abort();
    return true;
  }

  async function apagar(id) {
    await load();
    if (busy && busy.id === id) cancel();
    convs = convs.filter((c) => c.id !== id);
    if (atual === id) atual = null;
    pontos.apagarDa(id);
    await Promise.all([save(), pontos.gravar()]);
    return view();
  }

  async function renomear(id, titulo) {
    await load();
    const c = find(id);
    const t = clip(titulo, TITLE_MAX);
    if (!c) throw new Error(txt('system.ia.conversa.sumiu'));
    if (!t) throw new Error(txt('system.ia.conversa.escrevaNome'));
    c.titulo = t;
    await save();
    return view();
  }

  async function rate(id, index, voto) {
    await load();
    const c = find(id);
    const i = Number(index);
    if (!c || !Number.isInteger(i) || i < 0 || i >= c.msgs.length || c.msgs[i].role !== 'assistant') throw new Error(txt('system.ia.conversa.respostaSumiu'));
    if (voto === 'bom' || voto === 'ruim') c.msgs[i].voto = voto; else delete c.msgs[i].voto;
    void ia.qualidade?.reprovar(c.msgs[i].at, voto === 'ruim');
    await save();
    return view();
  }

  async function preview() { return { pack: Conversa.packText(await sabido()), identity: Conversa.IDENTITY }; }

  async function fixar(id, on) {
    await load();
    const c = find(id);
    if (!c) throw new Error(txt('system.ia.conversa.sumiu'));
    if (on) c.fixada = true; else delete c.fixada;
    sortConvs();
    await save();
    return view();
  }

  /** O provedor que a conversa pergunta primeiro ('auto' ou vazio: a fila de sempre). Sem id: a conversa nova. */
  async function escolher(id, prefer) {
    await load();
    const value = typeof prefer === 'string' && prefer !== 'auto' && PREFER_RE.test(prefer) ? prefer : null;
    const c = typeof id === 'string' ? find(id) : null;
    if (!c) preferNova = value;
    else if (value) c.modelo = value; else delete c.modelo;
    if (c) await save();
    return view();
  }

  async function exportar(id) {
    await load();
    const c = find(id);
    if (!c || !c.msgs.length) throw new Error(txt('system.ia.conversa.vazia'));
    return { titulo: c.titulo, markdown: Conversa.toMarkdown(c, now()) };
  }

  return { get, nova, send, acao, ponto, fala, cancel, apagar, renomear, rate, preview, fixar, escolher, exportar };
}

module.exports = { createConversa };
