/*
 * Cortex · a Caixa de Vidro (v0.11.18, fatia 18.5d): conta ao vivo o que o Cortex faz, em 8 estados. Só observa: nada
 * aqui muda uma decisão, e uma falha ao contar nunca derruba o motor.
 *
 * Em vez de espalhar avisos pelos ciclos, três pontos por onde tudo passa contam sozinhos:
 *   memory.record    todo pensamento, conclusão, reflexão e lembrança que o Cortex grava;
 *   cerebro.active   todo teste, medição e manutenção (entrou = começou, virou null = voltou a vigiar);
 *   deps.pensar      toda pergunta à IA nos ciclos 24/7 (o raciocínio chega ao vivo pelo processo principal);
 *                    pensarEmGrupo e desempatar (0.11.19) são a mesma coisa com várias IAs, ou com a IA paga.
 *
 * Os eventos saem por deps.viver(evento), no formato de src/cortex/live-stream.js.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

/** O passo do pensamento → [estado, codigo]. O texto é o que o narrador já escreveu. */
const PASSOS = Object.freeze({
  notei: ['SURPRESA_DETECTADA', 'notei'],
  suspeito: ['RACIOCINANDO_LIVRE', 'suspeito'],
  coordenador: ['RACIOCINANDO_LIVRE', 'coordenador'],
  resultado: ['VERIFICANDO_CRITICOS', 'resultado'],
  necessidade: ['VERIFICANDO_CRITICOS', 'necessidade'],
  metodo: ['VERIFICANDO_CRITICOS', 'metodo'],
  pedido: ['TESTANDO_HIPOTESE', 'pedido'],
  conclusao: ['CONSOLIDANDO_MEMORIA', 'conclusao'],
  arquivada: ['CONSOLIDANDO_MEMORIA', 'arquivada'],
  ritmo: ['VIGILANCIA_LOCAL', 'ritmo'],
  pausa: ['VIGILANCIA_LOCAL', 'pausa'],
  interrompido: ['VIGILANCIA_LOCAL', 'interrompido'],
  'espera-fim': ['VIGILANCIA_LOCAL', 'espera-fim']
});
/** Um plano diz o que vem a seguir: lembrar, esperar, medir ou mexer. */
const PLANOS = Object.freeze({ lembrar: 'RECUPERANDO_MEMORIA', esperar: 'VIGILANCIA_LOCAL', medir: 'TESTANDO_HIPOTESE', intervir: 'TESTANDO_HIPOTESE' });
/** O trabalho pesado em andamento (cerebro.active.type) → estado. */
const TRABALHOS = Object.freeze({
  medir: 'TESTANDO_HIPOTESE', intervir: 'TESTANDO_HIPOTESE', referencia: 'TESTANDO_HIPOTESE', metodo: 'TESTANDO_HIPOTESE',
  proposta: 'TESTANDO_HIPOTESE', analise: 'EXECUTANDO_FERRAMENTA', saude: 'EXECUTANDO_FERRAMENTA'
});
/** O papel de cada pergunta do enxame (ciclos/enxame.cjs). */
const FASES = Object.freeze({
  grupo: { estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.grupo' },
  conferente: { estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.conferente' },
  desempate: { estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.desempate' }
});
const GUARDADOS = Object.freeze({ reflexao: 'reflexao', lembranca: 'lembranca', retificacao: 'retificacao', replay: 'replay', receita: 'receita' });

/** (O passo vai junto só para o processo principal recontar a frase no idioma da tela: a linha do tempo não o guarda.)
 * O evento que um registro da memória vira, ou null quando ele não conta nada de novo (números, crenças, provas). */
function doRegistro(kind, { inv = null, data = {} } = {}, rotulo = (k) => k) {
  const d = data || {};
  if (GUARDADOS[kind]) return { estado: 'CONSOLIDANDO_MEMORIA', codigo: GUARDADOS[kind], inv, texto: d.texto || d.text || null };
  if (kind !== 'pensamento') return null;
  const passo = d.step || {};
  if (passo.type === 'plano') return { estado: PLANOS[passo.prediction?.action] || 'RACIOCINANDO_LIVRE', codigo: 'plano', inv, texto: d.text, passo };
  const [estado, codigo] = PASSOS[passo.type] || ['RACIOCINANDO_LIVRE', 'pensamento'];
  const cortes = passo.type === 'conclusao' ? (passo.verdict?.refuted || []).map((k) => rotulo(k)) : null;
  return { estado, codigo, inv, texto: d.text, cortes, passo };
}

function criarMente({ viver, now = Date.now, rotulo = (k) => k } = {}) {
  const ligada = typeof viver === 'function';
  let seq = 0;
  const contar = (evento) => { if (ligada && evento) try { viver(evento); } catch { /* quem olha não derruba quem pensa */ } };
  const vigiar = () => contar({ estado: 'VIGILANCIA_LOCAL' });

  /** A mesma memória, com o record contando o que gravou. Os outros métodos seguem os dela, sempre os de agora. */
  function espiar(memory) {
    if (!ligada) return memory;
    return Object.create(memory, {
      record: {
        value: (kind, opcoes) => {
          const id = memory.record(kind, opcoes);
          if (id > 0) try { contar(doRegistro(kind, opcoes, rotulo)); } catch { /* registro sem forma de evento */ }
          return id;
        }
      }
    });
  }

  /** cerebro.active vira uma propriedade que avisa: cada trabalho pesado aparece ao começar e some ao terminar. */
  function vigiarTrabalho(cerebro) {
    if (!ligada) return;
    let atual = cerebro.active ?? null;
    Object.defineProperty(cerebro, 'active', {
      enumerable: true,
      configurable: true,
      get: () => atual,
      set: (novo) => {
        const antes = atual;
        atual = novo;
        if (novo && novo !== antes) contar({ estado: TRABALHOS[novo.type] || 'EXECUTANDO_FERRAMENTA', codigo: `trabalho.${novo.type}`, inv: novo.inv ?? null, dados: { alvo: rotulo(String(novo.alvo || novo.skill || '')) } });
        else if (!novo && antes) vigiar();
      }
    });
  }

  /**
   * deps.pensar com nome e trace: o app manda o raciocínio ao vivo para este trace enquanto a IA responde. fase: o papel
   * desta pergunta no enxame; o motivo só aparece na primeira, para a linha do tempo dizer por que ele perguntou.
   */
  function acompanhar(pensar) {
    if (!ligada || typeof pensar !== 'function') return pensar;
    return async (mensagens, { motivo = 'pensar', fase = null, ...opcoes } = {}) => {
      seq += 1;
      const trace = `ia-${now().toString(36)}-${seq}`;
      if (!fase || fase === 'grupo') contar({ estado: 'RACIOCINANDO_LIVRE', codigo: `ia.${motivo}`, trace });
      if (fase) contar({ ...FASES[fase], trace });
      try {
        const resposta = await pensar(mensagens, { ...opcoes, trace });
        contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.conferindo', trace });
        return resposta;
      } catch (e) {
        contar({ estado: 'VIGILANCIA_LOCAL', codigo: 'ia.falhou', trace });
        throw e;
      }
    };
  }

  /** As dependências do app com as perguntas à IA à vista. Uma que falta continua faltando. */
  function acompanharTudo(origem) {
    const perguntas = ['pensar', 'pensarEmGrupo', 'desempatar'].filter((nome) => typeof origem[nome] === 'function');
    return perguntas.length ? Object.create(origem, Object.fromEntries(perguntas.map((nome) => [nome, { value: acompanhar(origem[nome]) }]))) : origem;
  }

  return { acompanhar, acompanharTudo, contar, espiar, vigiar, vigiarTrabalho };
}

module.exports = { GUARDADOS, PASSOS, PLANOS, TRABALHOS, criarMente, doRegistro };
