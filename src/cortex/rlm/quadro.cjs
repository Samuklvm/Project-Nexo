/*
 * Cortex · o quadro de raciocínio (v0.11.19, fatia 19.2, item 26): o que uma investigação já olhou fica aqui, fora do
 * modelo. Cada passo pode cair numa IA diferente, e a pessoa pode voltar ao PC no meio: quem pega depois lê o quadro e
 * segue do mesmo ponto, sem repetir consulta nem gastar cota de novo.
 *
 *  - passos: { nome, args, visto } na ordem, com o resultado exato da consulta (é o que confere os números da resposta).
 *  - nota: a última linha de pensamento da IA anterior. Vai separada dos dados: palpite não vira fonte.
 *  - Um quadro só, o da investigação em aberto. Outra pergunta, 24 horas ou a resposta apagam.
 */
'use strict';

const META = 'cortex.quadro';
const VALE_MS = 24 * 3600000;
const NOTA_MAX = 600;

const passoValido = (p) => p && typeof p.nome === 'string' && typeof p.visto === 'string';

/** Um quadro que só vive na memória: serve a quem não precisa retomar. */
function criarQuadro(inicio = {}, gravar = () => {}) {
  const passos = (Array.isArray(inicio.passos) ? inicio.passos : []).filter(passoValido);
  const st = { passos, nota: typeof inicio.nota === 'string' ? inicio.nota : '', chamadas: Number(inicio.chamadas) || 0 };
  const salvar = () => gravar({ passos: st.passos, nota: st.nota, chamadas: st.chamadas });
  return {
    get passos() { return st.passos; },
    get nota() { return st.nota; },
    get chamadas() { return st.chamadas; },
    get lidos() { return st.passos.reduce((n, p) => n + p.visto.length, 0); },
    retomado: st.passos.length > 0,
    /** Conta uma chamada (n = -1 devolve a que foi cortada antes de responder). */
    chamou(n = 1) { st.chamadas += n; salvar(); },
    anotar({ nome, args = {}, visto, nota = '' }) {
      st.passos.push({ nome, args, visto });
      st.nota = String(nota).trim().slice(-NOTA_MAX);
      salvar();
    },
    /** O que já foi olhado, para a próxima IA. Vazio enquanto ninguém olhou nada. */
    texto: () => (st.passos.length ? `Já olhado nesta investigação:\n${st.passos.map((p) => `${p.nome} ${JSON.stringify(p.args)}\n${p.visto}`).join('\n\n')}` : ''),
    fechar: () => gravar(null)
  };
}

/** O quadro guardado da investigação `chave`, ou um novo. */
function abrirQuadro({ memory, chave, agora }) {
  let guardado = null;
  try { guardado = JSON.parse(memory.getMeta(META) || 'null'); } catch { guardado = null; }
  const vale = guardado?.chave === chave && agora() - guardado.at < VALE_MS;
  return criarQuadro(vale ? guardado : {}, (st) => memory.setMeta(META, JSON.stringify(st ? { chave, at: vale ? guardado.at : agora(), ...st } : null)));
}

module.exports = { META, abrirQuadro, criarQuadro };
