/*
 * Executor das ferramentas da IA (0.11.17, itens 22, 25 e 26): recebe os pedidos que a resposta trouxe, confere cada
 * um contra o schema, decide pela política (electron/mcp/policy-engine.cjs: a matriz, a permissão do Cortex e o que a
 * conversa já leu) e roda, guarda para a pessoa confirmar ou recusa. Cada pedido vira uma "ação" que a Conversa guarda na fala e a tela mostra como cartão:
 *
 *   { id, tool, classe, args, estado, resumo, medido?, dados?, desfazer?, navegar?, at, motivo? }
 *   estado: feito | falhou | pendente | recusado | desfeito | bloqueado
 *
 * - leitura roda já; reversivel roda já só no "Testar sozinho"; destrutiva sempre espera o Confirmar (item 25).
 * - Mudança (reversivel/destrutiva) não roda com o Cortex no meio de um teste: a saúde do PC vem primeiro (guard).
 * - Desfazer (item 26): só ação feita que guardou a volta (desfazer); a volta passa pelo schema de novo (undoParams,
 *   quando a volta aceita mais que a ida, como o plano de energia antigo por GUID).
 * - As regras fixas do app (hooks.cjs) valem antes de rodar e no que volta para a IA (0.11.19).
 * Nada aqui lê disco; a Conversa grava.
 */
'use strict';

const { t } = require('../../src/i18n.js');
const Schema = require('./schema.cjs');
const Politica = require('../mcp/policy-engine.cjs');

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

function createExecutor({ tools = [], permission = async () => 'observar', guard = async () => null, hooks = null, now = Date.now, log = () => {} } = {}) {
  const byName = new Map(tools.filter(Schema.checkTool).map((t) => [t.name, t]));
  let seq = 0;
  const newId = () => { seq += 1; return `a${now().toString(36)}${seq.toString(36)}`; };

  function withTimeout(promise) {
    let timer = null;
    const cut = new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(t('system.ia.acao.demorou'))), RUN_MS); if (timer.unref) timer.unref(); });
    return Promise.race([promise, cut]).finally(() => clearTimeout(timer));
  }

  /** Roda a ferramenta e junta o resultado na ação. */
  async function perform(acao, tool) {
    try {
      const r = (await withTimeout(Promise.resolve(tool.run.call(tool, acao.args)))) || {};
      acao.estado = r.ok === false ? 'falhou' : 'feito';
      acao.resumo = String(r.resumo || t(r.ok === false ? 'system.ia.acao.falhou' : 'system.ia.acao.feita')).slice(0, 300);
      if (r.medido && Number.isFinite(r.medido.valor)) acao.medido = { valor: r.medido.valor, unidade: String(r.medido.unidade || '').slice(0, 30) };
      if (r.dados && typeof r.dados === 'object') acao.dados = clampData(hooks ? await hooks.depois({ ferramenta: acao.tool, args: acao.args, dados: r.dados }) : r.dados);
      if (r.navegar && typeof r.navegar === 'object') acao.navegar = r.navegar;
      if (acao.estado === 'feito' && r.undo && typeof tool.undo === 'function' && Schema.validate(tool.undoParams || tool.params, r.undo).ok) acao.desfazer = r.undo;
    } catch (e) {
      acao.estado = 'falhou';
      acao.resumo = t('system.ia.acao.falhouPor', { motivo: String((e && e.message) || e).slice(0, 200) });
      log('ferramenta', `${acao.tool}: ${acao.resumo}`);
    }
    if (acao.dados === undefined) delete acao.dados;
    return acao;
  }

  /** Por que esta ação espera a pessoa (o texto do cartão). */
  const ESPERA = {
    contaminada: () => t('system.ia.politica.contaminada'),
    triade: () => t('system.ia.politica.triade'),
    saida: () => t('system.ia.politica.saida')
  };
  const espera = (motivo, classe) => (ESPERA[motivo] ? ESPERA[motivo]() : t(classe === 'destrutiva' ? 'system.ia.acao.espera' : 'system.ia.acao.esperaReversivel'));

  const permissao = () => Promise.resolve().then(permission).catch(() => 'observar');
  const nova = (nome, tool) => ({ id: newId(), tool: String(nome || '').slice(0, 41), classe: tool ? Politica.classeDe(tool) : 'leitura', args: {}, estado: 'falhou', resumo: '', at: now() });
  /** Um pedido que nem chegou a rodar. dica: o que a IA precisa para acertar (não é guardada). */
  const recusada = (nome, resumo, dica = null) => ({ ...nova(nome, byName.get(nome)), resumo, ...(dica ? { dica } : {}) });
  /** Os argumentos contra o schema: { ok, value } | { ok: false, error }. */
  const conferir = (nome, args) => { const tool = byName.get(nome); return tool ? Schema.validate(tool.params, args) : { ok: false, error: 'essa ação não está disponível aqui' }; };

  /** Um pedido com argumentos já conferidos: a política decide se roda agora, espera a pessoa ou fica bloqueado. */
  async function um(nome, args, { sessao, permissao: perm = 'observar' } = {}) {
    const tool = byName.get(nome);
    const acao = nova(nome, tool);
    acao.args = args;
    const d = Politica.avaliar(tool, perm, sessao);
    const barrado = hooks && await hooks.antes({ ferramenta: nome, args, classe: d.classe });
    if (barrado) return Object.assign(acao, { estado: 'bloqueado', resumo: barrado });
    if (d.classe !== 'leitura') {
      const motivo = await Promise.resolve().then(guard).catch(() => null);
      if (motivo) return Object.assign(acao, { estado: 'bloqueado', resumo: String(motivo).slice(0, 200) });
    }
    if (d.decisao === 'confirmar') return Object.assign(acao, { estado: 'pendente', resumo: espera(d.motivo, d.classe) });
    await perform(acao, tool);
    Politica.marcar(sessao, tool); // mesmo a que falhou pode ter trazido texto de fora na mensagem
    return acao;
  }

  /** Os pedidos de uma resposta -> as ações (na ordem). Depois do teto, os pedidos viram 'falhou' sem rodar. */
  async function handle(calls, { sessao = Politica.novaSessao() } = {}) {
    const perm = await permissao();
    const out = [];
    for (const [i, call] of (Array.isArray(calls) ? calls : []).entries()) {
      const nome = call && call.name;
      if (i >= Schema.MAX_CALLS) { out.push(recusada(nome, t('system.ia.acao.limite', { n: Schema.MAX_CALLS }))); continue; }
      if (!byName.has(nome)) { out.push(recusada(nome, t('system.ia.acao.naoExiste'))); continue; }
      if (call.error) { out.push(recusada(nome, t('system.ia.acao.malEscrito'), `Pedido mal escrito (${call.error}).`)); continue; }
      const v = conferir(nome, call.args);
      if (!v.ok) { out.push(recusada(nome, t('system.ia.acao.argumentos'), `Argumentos recusados: ${v.error}.`)); continue; }
      // eslint-disable-next-line no-await-in-loop -- uma ação por vez, na ordem que a IA pediu (fluxos de vários passos)
      out.push(await um(nome, v.value, { sessao, permissao: perm }));
    }
    return out;
  }

  /** A pessoa respondeu ao cartão: 'confirmar' roda a pendente; 'recusar' fecha; 'desfazer' volta a feita. */
  async function answer(acao, op) {
    const tool = byName.get(acao && acao.tool);
    if (!acao || !tool) throw new Error(t('system.ia.acao.sumiu'));
    if (op === 'recusar') {
      if (acao.estado !== 'pendente') throw new Error(t('system.ia.acao.resolvida'));
      return { ...acao, estado: 'recusado', resumo: t('system.ia.acao.recusou') };
    }
    if (op === 'confirmar') {
      if (acao.estado !== 'pendente') throw new Error(t('system.ia.acao.resolvida'));
      const v = Schema.validate(tool.params, acao.args);
      if (!v.ok) throw new Error(t('system.ia.acao.argumentosVelhos'));
      const motivo = (hooks && await hooks.antes({ ferramenta: acao.tool, args: v.value, classe: acao.classe })) || await Promise.resolve().then(guard).catch(() => null);
      if (motivo) return { ...acao, estado: 'bloqueado', resumo: String(motivo).slice(0, 200) };
      return perform({ ...acao, args: v.value }, tool);
    }
    if (op === 'desfazer') {
      if (acao.estado !== 'feito' || !acao.desfazer || typeof tool.undo !== 'function') throw new Error(t('system.ia.acao.semVolta'));
      const v = Schema.validate(tool.undoParams || tool.params, acao.desfazer);
      if (!v.ok) throw new Error(t('system.ia.acao.voltaVelha'));
      try {
        const r = (await withTimeout(Promise.resolve(tool.undo.call(tool, v.value)))) || {};
        if (r.ok === false) return { ...acao, resumo: t('system.ia.acao.voltaFalhou', { motivo: String(r.resumo || '').slice(0, 200) }) };
        const { desfazer: _gone, ...rest } = acao;
        return { ...rest, estado: 'desfeito', resumo: t('system.ia.acao.desfeito', { resumo: String(r.resumo || '').slice(0, 200) }).trim() };
      } catch (e) {
        return { ...acao, resumo: t('system.ia.acao.voltaFalhou', { motivo: String((e && e.message) || e).slice(0, 200) }) };
      }
    }
    throw new Error(t('system.ia.acao.pedidoDesconhecido'));
  }

  /** O resultado das ações, para a IA concluir a resposta (nunca leva chave nem caminho do PC). */
  function resultsText(acoes) {
    return (acoes || []).map((a) => `- ${a.tool} → ${a.estado}: ${a.resumo}${a.medido ? ` (medido: ${a.medido.valor} ${a.medido.unidade})` : ''}${a.dica ? `\n  como corrigir: ${a.dica}` : ''}${a.dados ? `\n  dados: ${JSON.stringify(a.dados).slice(0, a.tool === 'nexo_descobrir' || byName.get(a.tool)?.longa ? DATA_CHARS : RESULT_CHARS)}` : ''}`).join('\n');
  }

  return {
    answer, conferir, ferramenta: (nome) => byName.get(nome) || null, handle, list: () => [...byName.values()], permissao, recusada, resultsText,
    sessaoDe: (msgs) => Politica.sessaoDe(msgs, (nome) => byName.get(nome)), um
  };
}

module.exports = { createExecutor };
