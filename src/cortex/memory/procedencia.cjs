/*
 * Memória do Cortex · o carimbo de origem (v0.11.20, fatia 20.3; as regras são de ../ppmf.cjs).
 *
 * O que o Cortex tira de outras lembranças (reflexão, lembrança) sai daqui com data.proc = { classe, raiz }: a origem mais
 * fraca entre quem escreveu e as fontes (data.folhas), e a raiz do recibo delas. O carimbo é sempre posto aqui: se quem
 * grava mandar um pronto, ele é trocado. Os outros registros não precisam: o tipo deles já diz a origem.
 */
'use strict';

const Ppmf = require('../ppmf.cjs');

const DERIVADOS = new Set(['reflexao', 'lembranca']);

module.exports = function instalar(ctx) {
  /** 'registro:12' ou 'evento:7' -> { linha, classe } ou null (não existe mais) */
  function lerFonte(nome) {
    const [tipo, id] = String(nome).split(':');
    const evento = tipo === 'evento';
    const linha = evento ? ctx.evento(Number(id)) : ctx.registro(Number(id));
    return linha ? { linha, classe: Ppmf.classeDe(linha, { evento }) } : null;
  }
  const folhasDe = (nomes) => nomes.map((nome) => { const f = lerFonte(nome); return f && Ppmf.folha(nome, f.linha); });

  function carimbar(kind, data) {
    const { proc: _fora, ...resto } = data;
    const nomes = Array.isArray(resto.folhas) ? resto.folhas : [];
    const fontes = nomes.map(lerFonte);
    const inteiras = nomes.length > 0 && fontes.every(Boolean);
    const classes = fontes.map((f) => f?.classe || 'LLM_INFERENCE'); // fonte que ninguém acha não dá força a nada
    const raiz = inteiras ? Ppmf.raizDe(folhasDe(nomes)) : null;
    return { ...resto, proc: { classe: Ppmf.derivar(Ppmf.classeDe({ kind, data: resto }), classes), ...(raiz ? { raiz } : {}) } };
  }

  const gravar = ctx.record;
  ctx.record = function record(kind, opcoes = {}) {
    if (!DERIVADOS.has(kind) || !opcoes.data || typeof opcoes.data !== 'object') return gravar(kind, opcoes);
    return gravar(kind, { ...opcoes, data: ctx.seguro(() => carimbar(kind, opcoes.data), { ...opcoes.data, proc: { classe: 'LLM_INFERENCE' } }) });
  };

  ctx.procedencia = {
    /** As fontes de um registro ainda são as mesmas? -> 'confere' | 'mudou' | 'sem-recibo' */
    conferir(registro) {
      const raiz = registro?.data?.proc?.raiz;
      if (!raiz) return 'sem-recibo';
      const folhas = folhasDe(registro.data.folhas);
      return folhas.every(Boolean) && Ppmf.raizDe(folhas) === raiz ? 'confere' : 'mudou';
    },
    /** A prova de que o registro usou aquela fonte, guardada como bloco que não muda. -> o hash dela ou null */
    provar(registro, fonte) {
      const i = registro?.data?.folhas?.indexOf(fonte) ?? -1;
      if (i < 0 || ctx.procedencia.conferir(registro) !== 'confere') return null;
      const json = JSON.stringify({ registro: registro.id, fonte, ...Ppmf.recibo(folhasDe(registro.data.folhas), i) });
      const hash = Ppmf.hash(json);
      ctx.seguro(() => ctx.canonico.bloco(hash, 'recibo', json), false);
      return hash;
    }
  };
};
