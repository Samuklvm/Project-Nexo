/*
 * Cortex — motor de investigação. Junta as peças: forjador (hipóteses) → planejador (próximo passo) → ação (quem chama
 * executa: memória, espera, lab) → crença → narrador → registros na memória eterna.
 *
 * Sem estado próprio que importe: tudo o que o motor sabe de uma investigação é relido dos registros a cada passo, então
 * um motor novo com a mesma loja continua exatamente de onde o anterior parou (app fechado no meio, Review Focus 2).
 * A loja só acrescenta (record/latest/list de memory.cjs); mudança de estado é sempre um registro novo.
 *
 * Registros de uma investigação (todos com inv = id do registro 'investigacao'):
 *   investigacao  { anomaly, symptom }                       (inv = null: o próprio id é a investigação)
 *   hipotese      Hypothesis do forjador
 *   crenca        { beliefs }                               prev = crença anterior, ref = experimento que a mudou
 *   experimento   { action, status, outcome?, detail? }     status: feito | interrompido | esperando | invalido | falhou
 *                                                           (o resultado de uma espera aponta para ela em prev;
 *                                                           invalido com detail 'sem-referencia' não conta como feito;
 *                                                           interrompido com detail = motivo de um bloqueio passageiro:
 *                                                           quente, ocupado, bateria ou ponto)
 *   prova         { outcome, anomaly? } (ref = experimento) ou { kind: 'repeticao', anomaly } (a lentidão repetiu)
 *   pedido        { action, status: 'pendente' }; a resposta é outro pedido { action, status: aprovado|negado }, ref = pedido
 *   pensamento    { step, text, pause? }                    frase do narrador (passos no formato do narrate.js; pausa do
 *                                                           planejador (ritmo, bateria, espera) = passo 'pausa')
 *   necessidade   { goal, between, reason, missing, outside } goal 'separar' (nada separa as explicações) ou
 *                                                           'apoiada' (há vencedora correlacionada, falta a prova);
 *                                                           missing = causas ou testes ainda não olhados; outside = o
 *                                                           que falta está fora do que o Nexo mede
 *   conclusao     { verdict: { status, winner, refuted }, missing, leading, events }  (events = os EdgeEvent abaixo)
 *   relacao       EdgeEvent { edgeId, kind, at, inv }       o motor só grava; quem chama aplica no mapa (map.apply)
 *
 * Esperar a lentidão repetir não prende a investigação: enquanto espera, cada passo ainda procura um teste ativo útil
 * (medir/intervir com ganho >= MIN_GAIN, dentro do ritmo e da permissão) e o faz sem cancelar a espera.
 * No profundo o tempo do PC parado é o recurso escasso; no leve o teste fica bloqueado e a investigação só espera.
 *
 * act devolve { observed: 'interrompido' } quando a pessoa voltou, e { observed: 'interrompido', motivo, reason } num
 * bloqueio passageiro (processador quente, outro programa, bateria, guarda do lab antes de medir, ponto de restauração
 * vencido): não é evidência, não conta como feito e a ação volta depois. Motivo 'ponto' num intervir pede a autorização
 * de novo (o "Pode testar" cria um ponto novo). Quem chama segura os testes por um tempo com ctx.hold (pausa 'espera').
 *
 * step(inv) → 'continua' | 'aguardando' (pedido de autorização) | 'esperando-repetir' (esperar sem resultado ainda) |
 *             'pausada' (o planejador mandou esperar: ritmo leve, bateria, segurança) | 'concluida' |
 *             'falha-gravacao' (a loja não gravou: o passo para ali, sem gravar mais nada; tenta de novo depois).
 *
 * Gravação que falha ou app que fecha no meio de um passo: cada gravação é conferida (id > 0) e o passo para na
 * primeira que falhar. A leitura conserta o que ficou pela metade, sempre acrescentando: resultado sem prova ganha a
 * prova; resultado sem crença ganha a crença (a atualização bayesiana comuta, então reaplicar sobre a última crença dá
 * o mesmo); conclusão sem os eventos do mapa ganha os que faltam. Investigação sem a crença inicial (a abertura não
 * terminou) é ignorada.
 *
 * Puro em relação ao mundo: disco é a loja, relógio é `now`, ações são `act`.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./forge.js'), require('./planner.js'), require('./beliefs.js'), require('./narrate.js'), require('./raciocinio.js'));
  } else root.NexoEngine = factory(root.NexoForge, root.NexoPlanner, root.NexoBeliefs, root.NexoNarrate, root.NexoRaciocinio);
})(typeof self !== 'undefined' ? self : this, function (Forge, Planner, Beliefs, Narrate, Raciocinio) {
  const VOCAB = ['sobe', 'desce', 'igual', 'presente', 'ausente', 'antes', 'depois'];
  const SCAN = 1000; // investigações e conclusões recentes olhadas para achar as abertas
  const ALL = 100000; // teto de registros de um tipo lidos de uma investigação
  const SUSPECTS = 3; // suspeitas narradas ao abrir (além da "fora do que eu meço")
  const COUNTED = new Set(['feito', 'invalido', 'falhou']); // a ação conta como feita (interrompido não conta)
  // Exceção: medir sem a referência do teste ainda (o Cortex acabou de guardá-la) não conta: o teste pode ser refeito.
  const NO_REFERENCE = 'sem-referencia';
  const counted = (d) => COUNTED.has(d.status) && !(d.status === 'invalido' && d.detail === NO_REFERENCE);
  const PAUSE = {
    ritmo: 'o próximo passo é um teste pesado, e esse eu só faço com o computador parado',
    bateria: 'o computador está na bateria, então o ajuste fica para depois',
    espera: 'o computador ainda não está pronto para um teste pesado (quente, ocupado ou na bateria); tento de novo daqui a pouco',
  };

  const idOf = (type, target) => `${type}:${target}`;
  const isTest = (type) => type === 'medir' || type === 'intervir';
  const causeOf = (key) => String(key).split('>')[0];
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const slimAction = (a) => ({ type: a.type, target: a.target });
  const slimHyp = (h) => ({ key: h.key, cause: h.cause, symptom: h.symptom, source: h.source });
  const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

  const relation = Beliefs.relation;
  const OUTSIDE = 'a causa está fora do que eu consigo medir hoje';

  /** A loja não gravou (devolveu -1 ou lançou): o passo para aqui. */
  class WriteFailed extends Error {}

  // As partes de createEngine (src/cortex/engine/), instaladas na ordem do código original.
  const PARTES = [require('./engine/leitura.cjs'), require('./engine/passos.cjs')];

  function createEngine({ store, map, act, ctx, now = Date.now, onThought, correlations } = {}) {
    const parte = {
      ALL, Beliefs, Forge, Narrate, OUTSIDE, PAUSE, Planner, Raciocinio, SCAN, SUSPECTS, VOCAB, WriteFailed, act,
      correlations, counted, ctx, finite, idOf, isTest, lower, map, now, onThought, relation, slimAction, slimHyp,
      store
    };
    PARTES.forEach((instalar) => instalar(parte)); // leitura, passos
    const { answer, attach, open, resume, step } = parte;

    return {
      open,
      step,
      resume,
      attach,
      approve: (inv) => answer(inv, 'aprovado'),
      deny: (inv) => answer(inv, 'negado'),
      mapEvents: (inv) => store.list('relacao', { inv, limit: ALL }).map((r) => r.data)
    };
  }

  return { createEngine };
});
