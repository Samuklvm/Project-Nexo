/*
 * Cortex · ciclo forense (v0.11.19, fatia 19.2): liga a memória inteira a quem pergunta.
 *
 *  - consultar(comando, argumentos): os comandos de leitura de src/cortex/rlm/rlm-repl.cjs para a Conversa.
 *  - paginaDaMemoria(pedido): minutos e eventos crus, em páginas (src/cortex/rlm/paginas.cjs), para o servidor de telemetria.
 *  - perguntasForenses / investigarTravada: a última travada guardada vira uma investigação em passos no pensamento 24
 *    horas. A IA parte do exame pronto (macros.cjs) e olha o resto da memória se precisar.
 *  - observeWhea(avisos): os erros de hardware que a Imunidade leu do Windows entram na memória, uma vez cada um.
 *
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Investigador = require('../rlm/investigador.cjs');
const Manifesto = require('../rlm/manifesto.cjs');
const { abrirQuadro } = require('../rlm/quadro.cjs');
const { criarRepl } = require('../rlm/rlm-repl.cjs');
const { MACROS } = require('../rlm/macros.cjs');
const { pagina } = require('../rlm/paginas.cjs');
const { fmtDate, t: txt } = require('../../i18n.js');
const { DAY, MIN, finite } = require('./comum.cjs');

const AMOSTRAS_MIN = 10;
const UMA_A_CADA = 4 * 60 * MIN; // um jogo ruim pode travar muitas vezes seguidas: uma investigação por janela de 4 h
const WHEA_MAX = 300;
const ANTES_DA_PARADA = 15 * MIN;

function instalarForense(cerebro) {
  const { deps, list, log, memory, now, rotulo, safe } = cerebro;

  const investigacoes = () => list({ limit: 12 }).map((i) => ({ inv: i.inv, at: i.at, sintoma: rotulo(i.symptom), status: i.status }));
  const daImunidade = () => { const im = deps.imunidade?.(); return [...(im?.avisos || []), ...(im?.ssd || [])].filter((x) => typeof x === 'string').slice(0, 6); };
  const indice = (maxChars) => Manifesto.montar({ memory, agora: now(), investigacoes: safe('manifesto', investigacoes, []), imunidade: safe('manifesto', daImunidade, []), maxChars });
  const daConversa = criarRepl({ memory, agora: now, indice });
  const consultar = (nome, args) => daConversa.executar(nome, args);
  const paginaDaMemoria = (pedido) => { try { return pagina({ memory, agora: now() }, pedido); } catch (e) { return { erro: String(e?.message || e).slice(0, 200) }; } };

  function perguntasForenses() {
    const e = memory.events({ kind: 'incidente', from: now() - DAY, limit: 5, order: 'desc' }).find((x) => x.data?.n >= AMOSTRAS_MIN);
    if (!e) return [];
    const quando = fmtDate(e.at, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return [{ chave: `forense:${Math.floor(e.at / UMA_A_CADA)}`, tipo: 'forense', marca: 'uma', pergunta: txt('cortex.curiosidade.travada', { quando }), evento: e }];
  }
  /**
   * cortado(): a pessoa voltou, abriu um jogo ou pausou. Entre uma chamada e outra não há o que cancelar, só não seguir.
   * O quadro guarda cada passo: cortada no meio, a próxima tentativa segue dali, mesmo com outra IA.
   */
  function investigarTravada(c, { motivo, cortado = () => false, chamadas = Investigador.LIMITES.chamadas }) {
    const exame = MACROS.diagnose_stutter_chain({ memory, evento: c.evento });
    return Investigador.investigar({
      pergunta: c.pergunta, manifesto: indice(Manifesto.MAX_CHARS), pistas: [`diagnose_stutter_chain de e:${c.evento.id}: ${JSON.stringify(exame).slice(0, 2500)}`],
      memory, agora: now, indice, limites: { ...Investigador.LIMITES, chamadas }, quadro: abrirQuadro({ memory, chave: c.chave, agora: now }),
      pensar: (mensagens) => { if (cortado()) throw new Error('investigação cortada'); return deps.pensar(mensagens, { motivo }); }
    });
  }

  /** avisos: [{ at, id }] dos últimos 30 dias. Relidos a cada verificação: só entra o que ainda não está. */
  function observeWhea(avisos) {
    return safe('whea', () => {
      const lista = (Array.isArray(avisos) ? avisos : []).filter((a) => a && finite(a.at) && a.at <= now()).slice(0, WHEA_MAX).sort((a, b) => a.at - b.at);
      if (!lista.length) return 0;
      const tem = new Set(memory.events({ kind: 'whea', from: lista[0].at, to: lista.at(-1).at, limit: 5000 }).map((e) => `${e.at}:${e.data?.id}`));
      let novos = 0;
      for (const a of lista) {
        const id = finite(a.id) ? a.id : null;
        if (tem.has(`${a.at}:${id}`)) continue;
        tem.add(`${a.at}:${id}`);
        if (memory.addEvent({ kind: 'whea', at: a.at, data: { id } }) > 0) novos += 1; else log('whea', 'o aviso de hardware não gravou');
      }
      return novos;
    }, 0);
  }
  /**
   * Autópsia da tela azul (0.11.21): horas = quando o PC parou, em ms. Para cada uma, o pior dos 15 minutos antes que a
   * memória guardou: { cpuTemp, temp, mem, travadas, driver }; null onde o Nexo não estava olhando.
   */
  function antesDaParada(horas) {
    return (Array.isArray(horas) ? horas : []).slice(0, 20).map((at) => safe('antes-da-parada', () => {
      if (!finite(at)) return null;
      const de = at - ANTES_DA_PARADA;
      const minutos = memory.minutes({ from: de, to: at });
      const travadas = memory.events({ kind: 'incidente', from: de, to: at, limit: 50 }).map(cerebro.resumoDoIncidente);
      if (!minutos.length && !travadas.length) return null;
      const pico = (campo) => minutos.reduce((maior, m) => (finite(m[campo]) && !(maior >= m[campo]) ? m[campo] : maior), null);
      return { cpuTemp: pico('cpuTemp'), temp: pico('temp'), mem: pico('mem'), travadas: travadas.length, driver: travadas.findLast((x) => x.driver)?.driver || null };
    }, null));
  }
  Object.assign(cerebro, { antesDaParada, consultar, investigarTravada, observeWhea, paginaDaMemoria, perguntasForenses });
}

module.exports = { instalarForense };
