/*
 * IA na nuvem (fatia 2): a sala Conversa do Cortex — a parte com disco. As regras puras (identidade, pacote do que o
 * Cortex sabe, histórico, HTML) ficam em src/ia/conversa.js; a ida até o modelo é o ia.ask do electron/ia.cjs (rodízio
 * dos grátis, redator, cota).
 *
 *  - Histórico em conversa.json (pasta de dados do app), no máximo 200 falas. Fica só neste PC. Cada pergunta leva as
 *    últimas falas (sem as linhas de erro) e o pacote de AGORA: a memória continua fora do modelo.
 *  - Uma pergunta por vez: outra enquanto a primeira não voltou é recusada. cancel() corta a que está no ar.
 *  - Erro vira uma linha 'erro' no histórico (a tela mostra), com o mesmo texto do ia.cjs; ela nunca vai para o modelo.
 *  - preview(): o pacote exato que iria agora, para a pessoa ver o que sai do PC antes de perguntar.
 *
 * context(): o que o Cortex sabe agora, no formato do packText (main.cjs junta). Leitura que falha manda o que deu.
 */
'use strict';

const Conversa = require('../src/ia/conversa.js');

function createConversa({ fs, path, dir, ia, context = async () => ({}), now = Date.now, log = () => {} }) {
  const FILE = () => path.join(dir, 'conversa.json');
  let msgs = [];
  let loaded = false;
  let busy = null; // AbortController da pergunta no ar
  let writing = Promise.resolve();

  async function load() {
    if (loaded) return;
    loaded = true;
    try { msgs = Conversa.cleanHistory(JSON.parse(await fs.readFile(FILE(), 'utf8')).msgs); } catch { msgs = []; }
  }
  /** Grava em fila (duas gravações nunca se cruzam) e por arquivo temporário (queda no meio não estraga o histórico). */
  function save() {
    const data = JSON.stringify({ v: 1, msgs });
    writing = writing.then(async () => {
      const tmp = `${FILE()}.tmp`;
      await fs.writeFile(tmp, data, 'utf8');
      await fs.rename(tmp, FILE());
    }).catch((e) => log('conversa', `não gravou o histórico: ${e && e.message}`, 'aviso'));
    return writing;
  }
  const view = () => ({ msgs: msgs.slice(), busy: Boolean(busy) });

  async function pack() {
    let ctx = {};
    try { ctx = (await context()) || {}; } catch (e) { log('conversa', `contexto: ${e && e.message}`, 'aviso'); }
    return Conversa.packText(ctx);
  }

  async function get() { await load(); return view(); }

  /** Uma pergunta. -> { ...view, reply } com a fala nova (assistant ou erro). onStep: o que a tela mostra enquanto espera. */
  async function send(text, { onStep = null } = {}) {
    await load();
    const question = String(text || '').trim().slice(0, Conversa.LIMITS.question);
    if (!question) throw new Error('Escreva uma pergunta.');
    if (busy) throw new Error('Ainda estou respondendo a pergunta anterior.');
    const controller = new AbortController();
    busy = controller;
    const started = now();
    const history = msgs.slice();
    msgs.push({ role: 'user', text: question, at: started });
    msgs = msgs.slice(-Conversa.LIMITS.stored);
    save();
    let reply;
    try {
      if (typeof onStep === 'function') try { onStep({ step: 'juntando' }); } catch { /* a tela é opcional */ }
      const messages = Conversa.buildMessages({ pack: await pack(), history, question });
      const out = await ia.ask(messages, { signal: controller.signal, maxTokens: 800, onStep });
      reply = { role: 'assistant', text: String(out.text).trim().slice(0, Conversa.LIMITS.answer), at: now(), model: out.model, via: out.via, ms: now() - started };
    } catch (e) {
      const cut = controller.signal.aborted;
      reply = { role: 'erro', text: cut ? 'Pergunta cancelada.' : String((e && e.message) || 'A IA não respondeu agora.').slice(0, 300), at: now(), kind: cut ? 'cancelada' : String((e && e.kind) || 'erro') };
    } finally {
      if (busy === controller) busy = null;
    }
    msgs.push(reply);
    msgs = Conversa.cleanHistory(msgs);
    await save();
    return { ...view(), reply: Conversa.cleanHistory([reply])[0] };
  }

  function cancel() {
    if (!busy) return false;
    busy.abort();
    return true;
  }

  async function clear() {
    await load();
    cancel();
    msgs = [];
    await save();
    return view();
  }

  async function preview() { return { pack: await pack(), identity: Conversa.IDENTITY }; }

  return { get, send, cancel, clear, preview };
}

module.exports = { createConversa };
