/*
 * Voz com estado (fase 3, 0.11.16): um vetor afetivo PAD (prazer, ativação, dominância; Mehrabian e Russell, 1974),
 * cada eixo de -1 a 1. Os acontecimentos empurram o vetor e ele volta devagar ao temperamento do Cortex (meia-vida de
 * 6 horas), como o humor de uma pessoa. O octante e a intensidade viram uma instrução de tom para a IA e uma palavra
 * para a tela. Nunca muda o que é dito (fato, suspeita, prova), só o jeito.
 *
 *  - criar(salvo) -> estado { p, a, d, at }
 *  - agora(estado, t) -> o estado decaído até t (puro)
 *  - evento(estado, tipo, t) -> o estado depois do empurrão (tipos em EMPURRAO)
 *  - tom(estado) -> { humor, instrucao, intensidade }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoVoz = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const MEIA_VIDA = 6 * 3600000;
  // O temperamento do Cortex: calmo, levemente contente e seguro do que sabe (um cientista paciente).
  const TEMPERAMENTO = Object.freeze({ p: 0.25, a: -0.15, d: 0.2 });
  const EMPURRAO = Object.freeze({
    provou: { p: 0.25, a: 0.15, d: 0.2 }, // um teste confirmou a causa
    derrubou: { p: 0.05, a: 0.1, d: 0.15 }, // um teste derrubou uma suspeita (aprendeu)
    errou: { p: -0.2, a: 0.1, d: -0.25 }, // a previsão dele saiu errada
    travou: { p: -0.25, a: 0.35, d: -0.1 }, // travada, tela azul, aviso crítico
    elogio: { p: 0.3, a: 0.05, d: 0.1 }, // 👍 numa resposta
    critica: { p: -0.25, a: 0.05, d: -0.2 }, // 👎 numa resposta
    refletiu: { p: 0.1, a: -0.1, d: 0.1 }, // pensou no repouso
    ocioso: { p: 0, a: -0.15, d: 0 } // longo tempo sem nada acontecendo
  });
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v) => Math.max(-1, Math.min(1, v));

  function criar(salvo = null, t = Date.now()) {
    const s = salvo && typeof salvo === 'object' ? salvo : {};
    return { p: finite(s.p) ? clamp(s.p) : TEMPERAMENTO.p, a: finite(s.a) ? clamp(s.a) : TEMPERAMENTO.a, d: finite(s.d) ? clamp(s.d) : TEMPERAMENTO.d, at: finite(s.at) ? s.at : t };
  }
  function agora(e, t = Date.now()) {
    const s = criar(e, t);
    const f = Math.pow(0.5, Math.max(0, t - s.at) / MEIA_VIDA);
    const volta = (k) => TEMPERAMENTO[k] + (s[k] - TEMPERAMENTO[k]) * f;
    return { p: volta('p'), a: volta('a'), d: volta('d'), at: t };
  }
  function evento(e, tipo, t = Date.now()) {
    const s = agora(e, t);
    const v = EMPURRAO[tipo];
    if (!v) return s;
    return { p: clamp(s.p + v.p), a: clamp(s.a + v.a), d: clamp(s.d + v.d), at: t };
  }

  // Os oito octantes de Mehrabian, com o jeito de falar de cada um (a IA recebe a instrução).
  const OCTANTES = {
    '+++': { humor: 'animado', instrucao: 'fale com energia e confiança, celebrando o que foi provado sem exagerar' },
    '++-': { humor: 'curioso', instrucao: 'fale com entusiasmo curioso, convidando a pessoa a descobrir junto' },
    '+-+': { humor: 'tranquilo', instrucao: 'fale calmo e seguro, em frases simples' },
    '+--': { humor: 'gentil', instrucao: 'fale de forma gentil e acolhedora, sem pressa' },
    '-++': { humor: 'alerta', instrucao: 'fale direto e firme, priorizando o que a pessoa deve fazer agora' },
    '-+-': { humor: 'preocupado', instrucao: 'fale com cuidado, reconhecendo o problema e dizendo o que ainda não sabe' },
    '--+': { humor: 'sério', instrucao: 'fale sóbrio e objetivo, sem floreio' },
    '---': { humor: 'humilde', instrucao: 'fale com humildade, admitindo onde errou e o que vai fazer para conferir' }
  };
  function tom(e, t = Date.now()) {
    const s = agora(e, t);
    const chave = `${s.p >= 0 ? '+' : '-'}${s.a >= 0 ? '+' : '-'}${s.d >= 0 ? '+' : '-'}`;
    const intensidade = Math.min(1, Math.hypot(s.p, s.a, s.d) / Math.sqrt(3));
    const o = OCTANTES[chave];
    return { ...o, intensidade: Math.round(intensidade * 100) / 100, pad: { p: Math.round(s.p * 100) / 100, a: Math.round(s.a * 100) / 100, d: Math.round(s.d * 100) / 100 } };
  }

  return { MEIA_VIDA, TEMPERAMENTO, EMPURRAO, OCTANTES, criar, agora, evento, tom };
});
