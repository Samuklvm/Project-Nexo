/*
 * Acerto de primeira das habilidades e dos pedidos à IA (0.11.19, fatia 19.3, item 48).
 *
 *  - Habilidade (SKILL.md): acertou quando a IA abriu a receita e as medições que ela pediu em seguida rodaram todas, sem
 *    pedido recusado nem falha (quem julga é ia-tools/loop.cjs). Um 👎 da pessoa, ou refazer a mesma pergunta, vira erro;
 *    um 👍 nunca conserta uma falha técnica. A nota é do texto atual: mudou o SKILL.md, a contagem recomeça.
 *  - Pedido com contrato (ask com esquema): acertou quando a resposta já veio inteira no formato combinado.
 *
 * Guarda só nome, hora e acerto em ia-qualidade.json: nem pergunta, nem resposta. Fica neste PC. Com menos de MINIMO
 * usos não há taxa: 1 de 1 não é 100%.
 */
'use strict';

const Esquema = require('../../src/ia/esquema-json.cjs');

const JANELA = 60; // usos lembrados por item
const MINIMO = 5;
const NOME = /^[a-z][a-z0-9-]{2,49}$/;
const TIPOS = ['habilidade', 'pedido'];

const valido = (u) => Boolean(u) && TIPOS.includes(u.tipo) && NOME.test(u.nome || '') && Number.isFinite(u.at) && typeof u.ok === 'boolean';
const acertou = (u) => u.ok && !u.reprovada;

function criarQualidade({ fs, path, dir, now = Date.now, log = () => {} }) {
  const arquivo = path.join(dir, 'ia-qualidade.json');
  let usos = null;
  let gravando = Promise.resolve();

  async function abrir() {
    if (usos) return;
    let lido = null;
    try { lido = JSON.parse(await fs.readFile(arquivo, 'utf8')); } catch { /* ainda não existe, ou estragou: recomeça */ }
    usos ||= (Array.isArray(lido?.usos) ? lido.usos : []).filter(valido);
  }
  function gravar() {
    gravando = gravando.then(() => fs.writeFile(arquivo, JSON.stringify({ usos }), 'utf8')).catch((e) => log('ia-qualidade', String(e?.message || e)));
    return gravando;
  }

  async function anotar(tipo, nome, ok, { at = now(), versao = '' } = {}) {
    const uso = { tipo, nome, at, ok, ...(versao ? { versao: String(versao).slice(0, 16) } : {}) };
    if (!valido(uso)) return;
    await abrir();
    const mesmo = (u) => u.tipo === tipo && u.nome === nome;
    const antes = usos.filter((u) => mesmo(u) && (u.versao || '') === (uso.versao || ''));
    usos = [...usos.filter((u) => !mesmo(u)), ...antes.slice(1 - JANELA), uso];
    await gravar();
  }

  /** A pessoa reprovou (👎 ou refez a mesma pergunta) a resposta dada em `at`, ou voltou atrás no 👎. */
  async function reprovar(at, sim = true) {
    await abrir();
    const daResposta = usos.filter((u) => u.tipo === 'habilidade' && u.at === at);
    if (!daResposta.length) return;
    for (const u of daResposta) { if (sim) u.reprovada = true; else delete u.reprovada; }
    await gravar();
  }

  /** -> { habilidade: [{ nome, usos, acertos, taxa }], pedido: [...] }; taxa null enquanto há poucos usos. */
  async function resumo() {
    await abrir();
    const doTipo = (tipo) => [...new Set(usos.filter((u) => u.tipo === tipo).map((u) => u.nome))].sort((a, b) => a.localeCompare(b)).map((nome) => {
      const dele = usos.filter((u) => u.tipo === tipo && u.nome === nome);
      const acertos = dele.filter(acertou).length;
      return { nome, usos: dele.length, acertos, taxa: dele.length >= MINIMO ? acertos / dele.length : null };
    });
    return { minimo: MINIMO, habilidade: doTipo('habilidade'), pedido: doTipo('pedido') };
  }
  return { anotar, reprovar, resumo };
}

/** Parte do createIa: toda pergunta com contrato conta se a primeira resposta veio inteira no formato. */
function instalar(ctx) {
  const qualidade = criarQualidade(ctx);
  const { ask } = ctx;
  ctx.ask = async (mensagens, opcoes = {}) => {
    const out = await ask(mensagens, opcoes);
    const nome = opcoes.esquema?.title;
    if (nome) {
      const lido = Esquema.lerComEsquema(out.text, opcoes.esquema);
      void qualidade.anotar('pedido', nome, lido.ok && !lido.cortado);
    }
    return out;
  };
  ctx.qualidade = qualidade;
}

module.exports = { JANELA, MINIMO, criarQualidade, instalar };
