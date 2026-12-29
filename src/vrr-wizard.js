/*
 * O guia da tela de taxa variável (v0.11.21, item 20): a partir da tela, da placa e do jogo, os passos para o jogo ficar
 * liso sem atraso a mais. Só orienta: quem muda o driver e o jogo é a pessoa. Também roda nos testes.
 *
 *   teto(hz) → o FPS em que a taxa variável trabalha com folga: hz − hz² / 3600, para baixo. É a conta que o Reflex da NVIDIA
 *              segue: 116 a 120 Hz, 138 a 144, 157 a 165, 224 a 240, 324 a 360 (medições do Blur Busters)
 *   montar({ hz, vrr, placa, atraso, jogo, oled, linux }) → { teto, passos: [id] }
 *     placa   'nvidia' | 'amd' | 'intel'     atraso  'reflex' | 'antilag2' | 'nenhum' (o que o jogo oferece)
 *     jogo    'esports' | 'outro'            cada id tem o texto em atlas.vrr.passo.<id>
 *
 * Exceções: em jogo competitivo com FPS bem acima da taxa da tela, taxa variável e V-Sync só atrasam. O Anti-Lag 2 da AMD não
 * segura o FPS sozinho, então o limite é no jogo. Em OLED, a taxa que varia muito faz a tela piscar em cenas escuras.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoVrr = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const [MENOR, MAIOR] = [48, 1000]; // telas que existem; fora disso é erro de digitação
  const PLACAS = ['nvidia', 'amd', 'intel'];

  const valido = (hz) => Number.isFinite(hz) && hz >= MENOR && hz <= MAIOR;
  const teto = (hz) => (valido(hz) ? Math.floor(hz - (hz * hz) / 3600) : null);

  const REDUZIR = { reflex: 'reflex', antilag2: 'antilag2' };
  function montar({ hz, vrr = true, placa = 'nvidia', atraso = 'nenhum', jogo = 'outro', oled = false, linux = false }) {
    const limite = teto(hz);
    if (limite === null) return { teto: null, passos: [] };
    const reduzir = REDUZIR[atraso] ? [REDUZIR[atraso]] : [];
    if (jogo === 'esports') return { teto: null, passos: ['taxa', 'esportsSemSincronia', ...reduzir, 'esportsLimite'] };
    if (!vrr) return { teto: null, passos: ['taxa', 'semVrr', ...reduzir, 'semVrrLimite'] };
    const ligar = PLACAS.includes(placa) ? placa : 'intel';
    const sincronia = linux ? ['ligarLinux', 'vsyncLinux'] : [`ligar-${ligar}`, `vsync-${ligar}`, 'vsyncJogo'];
    const segura = atraso === 'reflex' ? ['reflexSegura'] : [...reduzir, 'limite'];
    return { teto: limite, passos: ['taxa', ...sincronia, ...segura, ...(oled ? ['oled'] : [])] };
  }

  return { teto, montar, valido, MENOR, MAIOR };
});
