/*
 * Motor de política das ações da IA (0.11.18, fatia 18.5c). Junta as anotações do MCP com a matriz de confirmação e
 * guarda, por conversa, duas marcas:
 *   contaminada  a conversa leu conteúdo que veio de fora do Nexo (nome de programa aberto, ideia tirada da internet, uma imagem…).
 *                Quem escreveu esse texto pode ter posto uma ordem nele.
 *   pessoal      a conversa leu dado da pessoa (sessões, programas que abrem com o PC…).
 *
 * Contaminada + dado pessoal + ação que muda ou manda algo para fora é a "tríade letal": o texto de um estranho usando a
 * IA para mexer no PC ou levar dados embora. A regra aqui é mais dura que a tríade: numa conversa contaminada nada que
 * mude o PC ou saia dele roda sem a pessoa confirmar, nem no "Testar sozinho".
 *
 * Padrão pessimista: ferramenta sem anotação conta como mudança destrutiva e aberta ao mundo. Puro: sem disco, sem rede.
 */
'use strict';

const { decide } = require('../ia-tools/schema.cjs');

const PIOR_CASO = Object.freeze({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
const NOMES = Object.keys(PIOR_CASO);

/** As anotações completas: o que não foi dito (ou não é sim/não) vale o pior caso. */
function anotacoes(dadas) {
  const out = { ...PIOR_CASO };
  for (const nome of NOMES) if (dadas && typeof dadas[nome] === 'boolean') out[nome] = dadas[nome];
  if (out.readOnlyHint && dadas?.destructiveHint === undefined) out.destructiveHint = false; // só leitura nunca destrói
  return out;
}

const PESO = { leitura: 0, reversivel: 1, destrutiva: 2 };
/** A classe que vale: a mais grave entre a que a ferramenta declara e a que as anotações dizem. */
function classeDe(tool) {
  const a = anotacoes(tool && tool.anotacoes);
  const dita = a.readOnlyHint ? 'leitura' : a.destructiveHint ? 'destrutiva' : 'reversivel';
  const propria = Object.hasOwn(PESO, tool?.classe) ? tool.classe : 'destrutiva';
  return PESO[dita] > PESO[propria] ? dita : propria;
}

/** Uma ação que manda algo para fora do PC (abrir um endereço): mudança com openWorldHint. */
const saiDoPc = (tool) => { const a = anotacoes(tool?.anotacoes); return !a.readOnlyHint && a.openWorldHint; };

const novaSessao = () => ({ contaminada: false, pessoal: false });

/** Marca a sessão com o que uma ferramenta que RODOU trouxe para a conversa. */
function marcar(sessao, tool) {
  if (!sessao || !tool) return sessao;
  const a = anotacoes(tool.anotacoes);
  if (a.openWorldHint && tool.traz !== false) sessao.contaminada = true;
  if (tool.pessoal === true) sessao.pessoal = true;
  return sessao;
}

/** As marcas de uma conversa guardada, pelas ações que já rodaram nela (o que a IA ainda pode estar lembrando). */
function sessaoDe(msgs, porNome) {
  const sessao = novaSessao();
  for (const m of Array.isArray(msgs) ? msgs : []) {
    if (m?.imagem) sessao.contaminada = true; // o texto dentro de uma imagem é de quem fez a imagem
    for (const acao of Array.isArray(m?.acoes) ? m.acoes : []) {
      if (acao.estado !== 'feito' && acao.estado !== 'desfeito') continue;
      const tool = porNome(acao.tool);
      if (tool) marcar(sessao, tool); else sessao.contaminada = true; // ferramenta que não existe mais: pior caso
    }
  }
  return sessao;
}

/**
 * O que fazer com um pedido: { decisao: 'auto' | 'confirmar', classe, motivo }.
 * motivo: null | 'classe' (a matriz de sempre) | 'contaminada' | 'triade' | 'saida'
 */
function avaliar(tool, permission, sessao = novaSessao()) {
  const classe = classeDe(tool);
  if (classe === 'leitura') return { decisao: 'auto', classe, motivo: null };
  if (sessao.contaminada) return { decisao: 'confirmar', classe, motivo: sessao.pessoal ? 'triade' : 'contaminada' };
  if (sessao.pessoal && saiDoPc(tool)) return { decisao: 'confirmar', classe, motivo: 'saida' };
  const decisao = decide(classe, permission);
  return { decisao, classe, motivo: decisao === 'confirmar' ? 'classe' : null };
}

module.exports = { PIOR_CASO, anotacoes, avaliar, classeDe, marcar, novaSessao, sessaoDe };
