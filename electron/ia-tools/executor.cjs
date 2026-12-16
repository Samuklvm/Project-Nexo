/*
 * Executor das ferramentas da IA (0.11.17, itens 22, 25 e 26): recebe os pedidos que a resposta trouxe, confere cada
 * um contra o schema, decide pela matriz (schema.decide + a permissão do Cortex) e roda, guarda para a pessoa
 * confirmar ou recusa. Cada pedido vira uma "ação" que a Conversa guarda na fala e a tela mostra como cartão:
 *
 *   { id, tool, classe, args, estado, resumo, medido?, dados?, desfazer?, navegar?, at, motivo? }
 *   estado: feito | falhou | pendente | recusado | desfeito | bloqueado
 *
 * - leitura roda já; reversivel roda já só no "Testar sozinho"; destrutiva sempre espera o Confirmar (item 25).
 * - Mudança (reversivel/destrutiva) não roda com o Cortex no meio de um teste: a saúde do PC vem primeiro (guard).
 * - Desfazer (item 26): só ação feita que guardou a volta (desfazer); a volta passa pelo schema de novo (undoParams,
 *   quando a volta aceita mais que a ida, como o plano de energia antigo por GUID).
 * Nada aqui lê disco; a Conversa grava.
 */
'use strict';

const Schema = require('./schema.cjs');

const RUN_MS = 120000; // teto de uma ferramenta (a Imunidade pode levar ~1 min)
const RESULT_CHARS = 1500; // o que volta para a IA, por ação
const DATA_CHARS = 4000; // o que a fala guarda, por ação

/** Os dados da ação só entram inteiros e pequenos (cortar JSON no meio gera lixo); grande demais vira um aviso. */
function clampData(dados) {
  try {
    const text = JSON.stringify(dados);
    if (!text) return undefined;
    return text.length <= DATA_CHARS ? JSON.parse(text) : { aviso: 'dados grandes demais para guardar' };
  } catch { return undefined; }
}

function createExecutor({ tools = [], permission = async () => 'observar', guard = async () => null, now = Date.now, log = () => {} } = {}) {
  const byName = new Map(tools.filter(Schema.checkTool).map((t) => [t.name, t]));
  let seq = 0;
  const newId = () => { seq += 1; return `a${now().toString(36)}${seq.toString(36)}`; };

  function withTimeout(promise) {
    let timer = null;
    const cut = new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('a ação demorou demais')), RUN_MS); if (timer.unref) timer.unref(); });
    return Promise.race([promise, cut]).finally(() => clearTimeout(timer));
  }

  /** Roda a ferramenta e junta o resultado na ação. */
  async function perform(acao, tool) {
    try {
      const r = (await withTimeout(Promise.resolve(tool.run.call(tool, acao.args)))) || {};
      acao.estado = r.ok === false ? 'falhou' : 'feito';
      acao.resumo = String(r.resumo || (r.ok === false ? 'Não deu certo.' : 'Feito.')).slice(0, 300);
      if (r.medido && Number.isFinite(r.medido.valor)) acao.medido = { valor: r.medido.valor, unidade: String(r.medido.unidade || '').slice(0, 30) };
      if (r.dados && typeof r.dados === 'object') acao.dados = clampData(r.dados);
      if (r.navegar && typeof r.navegar === 'object') acao.navegar = r.navegar;
      if (acao.estado === 'feito' && r.undo && typeof tool.undo === 'function' && Schema.validate(tool.undoParams || tool.params, r.undo).ok) acao.desfazer = r.undo;
    } catch (e) {
      acao.estado = 'falhou';
      acao.resumo = `Não deu certo: ${String((e && e.message) || e).slice(0, 200)}`;
      log('ferramenta', `${acao.tool}: ${acao.resumo}`);
    }
    if (acao.dados === undefined) delete acao.dados;
    return acao;
  }

  /** Os pedidos de uma resposta -> as ações (na ordem). Depois do teto, os pedidos viram 'falhou' sem rodar. */
  async function handle(calls) {
    const perm = await Promise.resolve().then(permission).catch(() => 'observar');
    const out = [];
    for (const [i, call] of (Array.isArray(calls) ? calls : []).entries()) {
      const tool = byName.get(call && call.name);
      const acao = { id: newId(), tool: String((call && call.name) || '').slice(0, 41), classe: tool ? tool.classe : 'leitura', args: {}, estado: 'falhou', resumo: '', at: now() };
      out.push(acao);
      if (i >= Schema.MAX_CALLS) { acao.resumo = `Passou do limite de ${Schema.MAX_CALLS} ações por resposta.`; continue; }
      if (!tool) { acao.resumo = 'Essa ferramenta não existe no Nexo.'; continue; }
      if (call.error) { acao.resumo = `Pedido mal escrito (${call.error}).`; continue; }
      const v = Schema.validate(tool.params, call.args);
      if (!v.ok) { acao.resumo = `Argumentos recusados: ${v.error}.`; continue; }
      acao.args = v.value;
      if (tool.classe !== 'leitura') {
        const motivo = await Promise.resolve().then(guard).catch(() => null);
        if (motivo) { acao.estado = 'bloqueado'; acao.resumo = String(motivo).slice(0, 200); continue; }
      }
      if (Schema.decide(tool.classe, perm) === 'confirmar') { acao.estado = 'pendente'; acao.resumo = tool.classe === 'destrutiva' ? 'Esperando você confirmar.' : 'Esperando você confirmar (no "Testar sozinho" isso roda direto).'; continue; }
      // eslint-disable-next-line no-await-in-loop -- uma ação por vez, na ordem que a IA pediu (fluxos de vários passos)
      await perform(acao, tool);
    }
    return out;
  }

  /** A pessoa respondeu ao cartão: 'confirmar' roda a pendente; 'recusar' fecha; 'desfazer' volta a feita. */
  async function answer(acao, op) {
    const tool = byName.get(acao && acao.tool);
    if (!acao || !tool) throw new Error('Essa ação não existe mais.');
    if (op === 'recusar') {
      if (acao.estado !== 'pendente') throw new Error('Essa ação já foi resolvida.');
      return { ...acao, estado: 'recusado', resumo: 'Você recusou; nada mudou.' };
    }
    if (op === 'confirmar') {
      if (acao.estado !== 'pendente') throw new Error('Essa ação já foi resolvida.');
      const v = Schema.validate(tool.params, acao.args);
      if (!v.ok) throw new Error('Os argumentos dessa ação não valem mais.');
      const motivo = await Promise.resolve().then(guard).catch(() => null);
      if (motivo) return { ...acao, estado: 'bloqueado', resumo: String(motivo).slice(0, 200) };
      return perform({ ...acao, args: v.value }, tool);
    }
    if (op === 'desfazer') {
      if (acao.estado !== 'feito' || !acao.desfazer || typeof tool.undo !== 'function') throw new Error('Essa ação não tem volta guardada.');
      const v = Schema.validate(tool.undoParams || tool.params, acao.desfazer);
      if (!v.ok) throw new Error('A volta guardada não vale mais.');
      try {
        const r = (await withTimeout(Promise.resolve(tool.undo.call(tool, v.value)))) || {};
        if (r.ok === false) return { ...acao, resumo: `A volta não deu certo: ${String(r.resumo || '').slice(0, 200)}` };
        const { desfazer: _gone, ...rest } = acao;
        return { ...rest, estado: 'desfeito', resumo: `Desfeito. ${String(r.resumo || '').slice(0, 200)}`.trim() };
      } catch (e) {
        return { ...acao, resumo: `A volta não deu certo: ${String((e && e.message) || e).slice(0, 200)}` };
      }
    }
    throw new Error('Pedido desconhecido.');
  }

  /** O resultado das ações, para a IA concluir a resposta (nunca leva chave nem caminho do PC). */
  function resultsText(acoes) {
    return (acoes || []).map((a) => `- ${a.tool} → ${a.estado}: ${a.resumo}${a.medido ? ` (medido: ${a.medido.valor} ${a.medido.unidade})` : ''}${a.dados ? `\n  dados: ${JSON.stringify(a.dados).slice(0, RESULT_CHARS)}` : ''}`).join('\n');
  }

  return { answer, handle, list: () => [...byName.values()], resultsText };
}

module.exports = { createExecutor };
