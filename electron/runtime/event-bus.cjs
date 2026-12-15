/*
 * Barramento de eventos interno, tipado e de mão única (v0.11.17, item 6).
 *
 * As camadas, na ordem em que a informação corre:
 *   sensores → caixa-preta → imunidade → cortex → sync → ui → runtime
 * Cada tópico tem uma camada dona: só ela publica nele. Só quem vem DEPOIS da dona pode assinar o tópico, então nada
 * volta rio acima (a UI nunca manda no Cortex pelo barramento; para isso existem os pedidos de IPC com as travas).
 * "runtime" fica no fim: os serviços que guardam ou reagem a tudo (ex.: o state-persist) escutam qualquer camada.
 *
 * Cada carga é conferida pelo tipo do tópico antes de sair; carga inválida não é entregue (vira registro). Quem
 * assina recebe uma cópia congelada (ninguém mexe no que o outro recebeu), e o erro de um assinante não chega nos
 * outros nem em quem publicou.
 */

const LAYERS = Object.freeze(['sensores', 'caixa-preta', 'imunidade', 'cortex', 'sync', 'ui', 'runtime']);
const rank = (layer) => LAYERS.indexOf(layer);

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => v === null || finite(v);
const str = (v, max = 200) => typeof v === 'string' && v.length <= max;
const PERMISSIONS = ['observar', 'pedir', 'sozinho'];

/** Os tópicos conhecidos: dono e a conferência da carga. Tópico fora daqui não existe. */
const TOPICS = Object.freeze({
  // Uma leitura dos sensores (o que já vai para a tela a cada tique): números ou null quando o sensor não respondeu.
  'sensores:amostra': { from: 'sensores', check: (p) => isObj(p) && finite(p.t) && ['cpu', 'memory', 'gpu'].every((k) => numOrNull(p[k] ?? null)) },
  // Um evento guardado pela caixa-preta (travada, pico, marca da pessoa).
  'caixa-preta:evento': { from: 'caixa-preta', check: (p) => isObj(p) && finite(p.t) && str(p.kind, 40) },
  // Um alerta da Imunidade (calor, disco, driver), com o nível.
  'imunidade:alerta': { from: 'imunidade', check: (p) => isObj(p) && str(p.id, 60) && ['info', 'aviso', 'critico'].includes(p.nivel) },
  // Os modos ativos do Cortex (o que o state-persist guarda para voltar depois de reiniciar).
  'cortex:modos': { from: 'cortex', check: (p) => isObj(p) && finite(p.at) && PERMISSIONS.includes(p.permission) && typeof p.emUso === 'boolean' && typeof p.semInterrupcoes === 'boolean' && typeof p.chosen === 'boolean' },
  // O Cortex mudou de estado no ritmo (leve, profundo, testando).
  'cortex:ritmo': { from: 'cortex', check: (p) => isObj(p) && str(p.state, 30) },
  // Sincronização: começou, terminou ou falhou.
  'sync:estado': { from: 'sync', check: (p) => isObj(p) && ['ocioso', 'enviando', 'recebendo', 'erro'].includes(p.estado) },
  // A tela pediu para guardar o estado agora (antes de reiniciar o PC, por exemplo).
  'ui:checkpoint': { from: 'ui', check: (p) => isObj(p) && str(p.motivo, 60) }
});

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/**
 * createEventBus({ topics?, log? }) -> { publisher(layer), subscribe(layer, topic, fn), topics(), stats() }
 *  publisher(layer).publish(topic, payload) -> número de assinantes que receberam (0 se a carga foi recusada).
 *  subscribe(layer, topic, fn) -> função que cancela a assinatura.
 */
function createEventBus({ topics = TOPICS, log = () => {} } = {}) {
  const subs = new Map(); // tópico -> Set de { layer, fn }
  const counts = { publicados: 0, recusados: 0, errosAssinante: 0 };
  const known = (topic) => Object.hasOwn(topics, topic);

  function publisher(layer) {
    if (rank(layer) < 0) throw new Error(`Camada desconhecida: ${String(layer).slice(0, 40)}.`);
    return Object.freeze({
      publish(topic, payload) {
        if (!known(topic)) throw new Error(`Tópico desconhecido: ${String(topic).slice(0, 60)}.`);
        const def = topics[topic];
        if (def.from !== layer) throw new Error(`A camada ${layer} não publica em ${topic} (dono: ${def.from}).`);
        let ok = false;
        try { ok = def.check(payload) === true; } catch { ok = false; }
        if (!ok) { counts.recusados += 1; log({ level: 'aviso', source: 'barramento', message: `carga inválida em ${topic}` }); return 0; }
        counts.publicados += 1;
        const list = [...(subs.get(topic) || [])];
        if (!list.length) return 0;
        const frozen = deepFreeze(structuredClone(payload));
        for (const sub of list) {
          try { sub.fn(frozen, topic); } catch (e) {
            counts.errosAssinante += 1;
            log({ level: 'aviso', source: 'barramento', message: `assinante de ${topic} (${sub.layer}) falhou: ${String((e && e.message) || e).slice(0, 160)}` });
          }
        }
        return list.length;
      }
    });
  }

  function subscribe(layer, topic, fn) {
    if (rank(layer) < 0) throw new Error(`Camada desconhecida: ${String(layer).slice(0, 40)}.`);
    if (!known(topic)) throw new Error(`Tópico desconhecido: ${String(topic).slice(0, 60)}.`);
    if (typeof fn !== 'function') throw new Error('Assinante sem função.');
    if (rank(layer) <= rank(topics[topic].from)) throw new Error(`Mão única: ${layer} não escuta ${topic} (só as camadas depois de ${topics[topic].from}).`);
    const entry = { layer, fn };
    if (!subs.has(topic)) subs.set(topic, new Set());
    subs.get(topic).add(entry);
    return () => { subs.get(topic)?.delete(entry); };
  }

  return {
    publisher,
    subscribe,
    topics: () => Object.keys(topics),
    stats: () => ({ ...counts, assinantes: Object.fromEntries([...subs].map(([t, s]) => [t, s.size])) })
  };
}

module.exports = { createEventBus, LAYERS, TOPICS };
