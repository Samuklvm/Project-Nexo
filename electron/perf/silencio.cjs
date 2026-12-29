/*
 * O PC mais quieto nas horas que a pessoa escolheu (v0.11.21, item 7; a grade está em src/silencio.js). Nelas o Nexo põe o
 * modo de energia que mais economiza: o processador esquenta menos, e as ventoinhas giram menos. O modo de antes é anotado
 * ANTES da troca e volta no fim da hora, quando um jogo abre, quando um teste vai medir o PC e quando o Nexo fecha.
 *
 *   createSilencio({ modo, ler, gravar, ocupado, jogando, aoMudar }) → { conferir(), folga(), agora(), guardar(), ver(), aoSair() }
 *     modo      → { LEVE, ler() → { modo, porque }, por(modo) → deu certo?, porJa(modo) } (electron/ipc/silencio.cjs)
 *                 porque: null, ou por que este PC não pode agora: bateria, economia, plano, sem-leitura, ja
 *     ler()     → { ligado, grade, antes, desistiu } ou nada; gravar(estado)
 *       antes     o modo a devolver (o Nexo mudou); null se está tudo como a pessoa deixou
 *       desistiu  a pessoa trocou o modo no meio: até esse horário o Nexo não tenta de novo
 *     ocupado() → um teste está medindo o PC: nada muda agora
 *     jogando() → há um jogo aberto: o PC fica no modo de sempre
 */
'use strict';

const Silencio = require('../../src/silencio.js');

const MINUTO = 60000;
const DE_NOVO_MS = 5 * MINUTO; // na bateria ou no meio de um jogo: confere de vez em quando
const MAX_ESPERA_MS = 60 * MINUTO; // o relógio do PC pode ser acertado no meio
const SEMPRE = 0; // uma grade sem fim: a desistência vale até ela mudar

function createSilencio({ modo, ler, gravar, ocupado = () => false, jogando = () => false, aoMudar = () => {}, agora = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const guardado = ler() || {};
  const estado = { ligado: guardado.ligado === true, grade: Silencio.limpar(guardado.grade), antes: typeof guardado.antes === 'string' ? guardado.antes : null, desistiu: Number.isFinite(guardado.desistiu) ? guardado.desistiu : null };
  let porque = null;
  let relogio = null;
  let fila = Promise.resolve();
  const emFila = (tarefa) => { const feita = fila.then(tarefa); fila = feita.catch(() => {}); return feita; };
  const anotar = (novo) => { Object.assign(estado, novo); gravar({ ...estado }); };

  const naHora = () => estado.ligado && Silencio.ativo(estado.grade, agora());
  const fim = () => Silencio.proximaTroca(estado.grade, agora());
  const ver = () => ({ ligado: estado.ligado, grade: estado.grade, agora: naHora(), quieto: estado.antes !== null, porque, muda: estado.ligado ? fim() : null });

  /** Devolve o modo de antes. Quem trocou de modo no meio manda: aí só a anotação sai, e o Nexo espera a próxima vez. */
  async function devolver() {
    if (estado.antes === null) return;
    const lido = await modo.ler();
    if (lido.modo === null) return; // sem leitura, fica anotado para a próxima conferência
    if (lido.modo !== modo.LEVE) { anotar({ antes: null, desistiu: naHora() ? fim() ?? SEMPRE : null }); return; }
    if (await modo.por(estado.antes)) anotar({ antes: null });
  }
  async function aquietar() {
    if (estado.desistiu !== null && estado.desistiu === (fim() ?? SEMPRE)) { porque = 'pessoa'; return; }
    const lido = await modo.ler();
    porque = lido.modo === null ? 'sem-leitura' : lido.porque;
    if (porque) return;
    anotar({ antes: lido.modo, desistiu: null });
    if (await modo.por(modo.LEVE)) return;
    anotar({ antes: null });
    porque = 'recusado';
  }
  function marcar() {
    clearTimer(relogio);
    relogio = null;
    if (!estado.ligado && estado.antes === null) return;
    const pendente = naHora() !== (estado.antes !== null);
    const falta = (fim() ?? Infinity) - agora();
    relogio = setTimer(() => { void conferir(); }, Math.max(1000, Math.min(falta + 500, pendente ? DE_NOVO_MS : MAX_ESPERA_MS)));
    relogio?.unref?.();
  }

  const conferir = () => emFila(async () => {
    try {
      if (ocupado()) return;
      const quer = naHora() && !jogando();
      if (!quer) { porque = naHora() ? 'jogo' : null; await devolver(); }
      else if (estado.antes === null) await aquietar();
    } finally { marcar(); aoMudar(ver()); }
  });

  return {
    conferir, ver,
    /** É hora de silêncio? (para quem ia fazer barulho por conta própria: ventoinhas, modo de energia no máximo, testes) */
    agora: naHora,
    /** Um teste vai medir o PC: ele começa no modo de sempre, e o silêncio volta depois. */
    folga: () => emFila(async () => { await devolver(); marcar(); }),
    guardar({ ligado, grade }) {
      const nova = Silencio.limpar(grade);
      anotar({ ligado: ligado === true && nova !== Silencio.VAZIA, grade: nova, desistiu: null });
      return conferir().then(ver);
    },
    /** O Nexo está fechando: na hora, sem esperar a fila. A anotação só sai se o modo voltou. */
    aoSair() {
      clearTimer(relogio);
      if (estado.antes !== null && modo.porJa(estado.antes)) anotar({ antes: null });
    }
  };
}

module.exports = { createSilencio };
