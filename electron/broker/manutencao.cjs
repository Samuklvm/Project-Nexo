/*
 * As manutenções do Cortex pelo serviço de ajustes (v0.11.18, item 59): conferir os arquivos do sistema (sfc) e
 * otimizar uma unidade (defrag), com o PC parado e sem janela de permissão. O serviço só aceita com a permissão que a
 * pessoa deu ao ligar o "Testar sozinho" (modo-sozinho.cjs), e para sozinho se o Nexo sumir.
 *
 * createManutencao({ broker }) →
 *   rodar(skill, unidade)  → { ok, code, resumo } ou { ok: false, cortada: true }
 *   parar()                → pede o corte do que este Nexo começou → havia algo rodando?
 *   cpuUsada(skill)        → segundos de CPU que o trabalho do Windows usou em 5 s (null: não sei)
 */
'use strict';

const Salas = require('../../src/cortex/salas.cjs');

const FERRAMENTA = { sfc: 'sfc', 'otimizar-unidade': 'defrag' };
const ENTRE_PERGUNTAS_MS = 2000;
const AMOSTRA_MS = 5000;
const MAX_FALHAS = 10;

function createManutencao({ broker, esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  let atual = null;
  const cortar = (trabalho) => broker.pedir('job-stop', { id: trabalho.id }).catch(() => {});

  async function acompanhar(trabalho) {
    for (let falhas = 0; ;) {
      await esperar(ENTRE_PERGUNTAS_MS);
      try {
        const r = await broker.pedir('job-status', { id: trabalho.id });
        if (r.running !== true) return r;
        falhas = 0;
      } catch (erro) {
        falhas += 1;
        // Recusado: o serviço reiniciou e não conhece mais o trabalho.
        if (erro.recusado || falhas === MAX_FALHAS) throw erro;
      }
    }
  }

  async function rodar(skill, unidade) {
    const trabalho = { id: null, cortada: false };
    atual = trabalho;
    try {
      const letra = String(unidade || '').toUpperCase();
      ({ id: trabalho.id } = await broker.pedir('job-start', { tool: FERRAMENTA[skill], ...(skill === 'sfc' ? {} : { drive: letra }) }));
      if (trabalho.cortada) await cortar(trabalho); // a pessoa voltou enquanto o pedido ia
      const { code, output } = await acompanhar(trabalho);
      if (trabalho.cortada) return { ok: false, cortada: true };
      return { ok: code === 0, code: Number.isInteger(code) ? code : null, resumo: Salas.toolText(Buffer.from(String(output || ''), 'base64')) };
    } catch (erro) {
      return trabalho.cortada ? { ok: false, cortada: true } : { ok: false, resumo: String(erro.message).slice(0, 300) };
    } finally { if (atual === trabalho) atual = null; }
  }

  async function parar() {
    if (!atual) return false;
    atual.cortada = true;
    if (atual.id) await cortar(atual);
    return true;
  }

  async function cpuUsada(skill) {
    if (!broker) return null;
    const ler = async () => (await broker.pedir('work-cpu', { tool: FERRAMENTA[skill] })).work;
    try {
      const a = await ler();
      await esperar(AMOSTRA_MS);
      return Salas.workCpuUsed({ a, b: await ler() });
    } catch { return null; }
  }

  return { cpuUsada, parar, rodar };
}

module.exports = { createManutencao };
