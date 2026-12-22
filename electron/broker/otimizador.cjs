/*
 * O lote do "Otimizar este PC" pelo serviço do Nexo (v0.11.18, item 59): o ponto de restauração, os ajustes do Raio-X e
 * os do otimizador, cada um pelo verbo dele. O que o serviço não faz (a prioridade de rede do jogo) ou recusou vai num
 * lote só, com uma permissão do Windows só.
 *
 * createLote({ broker, elevate, registrar }) → lote(args, options), com a mesma resposta do elevate('optimizer-batch'):
 *   { declined, code, result: { ok, note, failed, done, restore } }
 *   `declined` diz só do que sobrou para o UAC: o que o serviço já fez continua em `done`.
 */
'use strict';

const Actions = require('../optimizer-actions.cjs');
const { VERBOS } = require('./verbos.cjs');

const VERBO = 'optimizer-set';
const SO_NO_UAC = new Set(['qos']);
const lista = (valor) => (Array.isArray(valor) ? valor.map(String) : []);

/** Só os campos que o serviço lê: o app não manda o "revert" nem nada que sobre. */
function paraServico({ revert, ...passo }) { return passo; }

function createLote({ broker, elevate, registrar = () => {} }) {
  /** → { r } quando o serviço respondeu, { incerto } quando o pedido saiu e a resposta não veio, {} quando não foi feito. */
  async function tentar(verb, args) {
    try { return { r: await broker.pedir(verb, args) }; } catch (erro) {
      registrar(`otimizador, ${verb}: ${String(erro.message).replace(/\s+/g, ' ').slice(0, 200)}`);
      return erro.enviado && !erro.recusado ? { incerto: erro.message } : {};
    }
  }

  return async function lote(args = {}, options = {}) {
    const changes = (args.changes || []).map(Actions.validateChange); // argumento inválido lança aqui, antes de qualquer pedido
    const registry = args.registry || [];
    const raioX = VERBOS['registry-tweaks'];
    const pedidoRaioX = registry.length ? raioX.montar({ changes: registry }) : null;
    const { verbos } = await broker.status();
    if (!verbos.includes(VERBO)) return elevate('optimizer-batch', args, options);

    const result = { ok: true, note: '', failed: [], done: [], restore: null };
    if (args.restorePoint) {
      const ponto = VERBOS['restore-point'];
      const { verb, args: descricao } = ponto.montar(args);
      const { r, incerto } = await tentar(verb, descricao);
      // O ponto vem antes de tudo: se o serviço não pôde nem tentar, o lote inteiro segue pelo caminho de sempre.
      if (!r && !incerto) return elevate('optimizer-batch', args, options);
      result.restore = r ? ponto.ler(r) : { ok: false, created: false, note: incerto };
    }

    const sobra = { changes: changes.filter((change) => SO_NO_UAC.has(change.kind)), registry: [] };
    if (pedidoRaioX) {
      const { r, incerto } = await tentar(pedidoRaioX.verb, pedidoRaioX.args);
      if (r) result.failed.push(...raioX.ler(r).failed);
      else if (incerto) result.failed.push(...registry.map((change) => change.id));
      else sobra.registry = registry;
    }
    const doServico = changes.filter((change) => !SO_NO_UAC.has(change.kind));
    if (doServico.length) {
      const { r, incerto } = await tentar(VERBO, { changes: doServico.map(paraServico) });
      if (r) { result.done.push(...lista(r.done)); result.failed.push(...lista(r.failed)); }
      else if (incerto) result.failed.push(...doServico.map((change) => change.id));
      else sobra.changes = changes;
    }
    if (!sobra.changes.length && !sobra.registry.length) return { declined: false, code: 0, result, via: 'servico' };

    const answer = await elevate('optimizer-batch', { ...args, restorePoint: false, ...sobra }, options)
      .catch((erro) => ({ code: 1, result: { ok: false, note: erro.message } }));
    const daSobra = answer?.result;
    result.done.push(...lista(daSobra?.done));
    result.failed.push(...(daSobra?.ok ? lista(daSobra.failed) : [...sobra.changes, ...sobra.registry].map((change) => change.id)));
    result.note = String(daSobra?.note || '');
    return { declined: Boolean(answer?.declined), code: answer?.code ?? 1, result, via: 'servico' };
  };
}

module.exports = { createLote, VERBO };
