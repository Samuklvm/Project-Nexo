/*
 * Cortex · a Caixa de Vidro (v0.11.18, fatia 18.5d): conta ao vivo o que o Cortex faz, em 8 estados. Só observa: nada
 * aqui muda uma decisão, e uma falha ao contar nunca derruba o motor.
 *
 * Em vez de espalhar avisos pelos ciclos, três pontos por onde tudo passa contam sozinhos:
 *   memory.record    todo pensamento, conclusão, reflexão e lembrança que o Cortex grava;
 *   cerebro.active   todo teste, medição e manutenção (entrou = começou, virou null = voltou a vigiar);
 *   deps.pensar      toda pergunta à IA nos ciclos 24/7 (o raciocínio chega ao vivo pelo processo principal).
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

  /** deps.pensar com nome e trace: o app manda o raciocínio ao vivo para este trace enquanto a IA responde. */
  function acompanhar(pensar) {
    if (!ligada || typeof pensar !== 'function') return pensar;
    return async (mensagens, { motivo = 'pensar' } = {}) => {
      seq += 1;
      const trace = `ia-${now().toString(36)}-${seq}`;
      contar({ estado: 'RACIOCINANDO_LIVRE', codigo: `ia.${motivo}`, trace });
      try {
        const texto = await pensar(mensagens, { trace });
        contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.conferindo', trace });
        return texto;
      } catch (e) {
        contar({ estado: 'VIGILANCIA_LOCAL', codigo: 'ia.falhou', trace });
        throw e;
      }
    };
  }

  return { acompanhar, contar, espiar, vigiar, vigiarTrabalho };
}

module.exports = { GUARDADOS, PASSOS, PLANOS, TRABALHOS, criarMente, doRegistro };
