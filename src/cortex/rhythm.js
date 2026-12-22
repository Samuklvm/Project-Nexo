/*
 * Cortex — ritmo leve e profundo. Decide quando o Cortex pode pensar e testar a toda (PC parado, sem jogo em primeiro
 * plano: 'profundo') e quando fica no modo reduzido ('leve').
 *
 * Começa leve. Vai a profundo só depois de `confirmChecks` checagens seguidas com ociosidade >= `enterIdleSec` e jogo
 * confirmado como ausente (`gameInForeground === false`; `null` = não deu para saber, conta como jogo). Volta a leve na
 * primeira checagem com ociosidade < `exitIdleSec`, com jogo em primeiro plano ou sem saber se há jogo (`null`); esse retorno só vale no profundo (no
 * leve, ociosidade baixa apenas zera o contador). Ociosidade inválida (NaN, negativa, ausente, não numérica) conta como
 * pessoa presente: leve e contador zerado.
 *
 * Puro: sem timers e sem chamadas ao sistema. Quem chama lê a ociosidade e o jogo e entrega em cada `check`.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoRhythm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { t: txt } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  /** "parado há N min" (arredondando para baixo), com o que mais aquela leitura disse: '' | 'SemJogo' | 'Pouco'. */
  function parado(idleSec, mais = '') {
    const min = Math.floor(idleSec / 60);
    return min < 1 ? txt(`cortex.ritmo.paradoMenosDeUm${mais}`) : txt(`cortex.ritmo.parado${mais}`, { min });
  }

  function createRhythm({ enterIdleSec = 600, confirmChecks = 2, exitIdleSec = 5 } = {}) {
    let current = 'leve';
    let streak = 0; // checagens seguidas que já cumprem as condições de entrada

    function go(next, reason) {
      const changed = next !== current;
      current = next;
      return { state: current, changed, reason };
    }

    function check({ idleSec, gameInForeground } = {}) {
      const valid = typeof idleSec === 'number' && Number.isFinite(idleSec) && idleSec >= 0;
      if (!valid) {
        streak = 0;
        return go('leve', txt('cortex.ritmo.semLeituraOciosidadeTratandoComo'));
      }
      if (gameInForeground === true) {
        streak = 0;
        return go('leve', txt('cortex.ritmo.jogoPrimeiroPlano'));
      }
      if (gameInForeground !== false) {
        streak = 0;
        return go('leve', txt('cortex.ritmo.naoDeuVerTemJogo'));
      }
      if (current === 'profundo') {
        if (idleSec < exitIdleSec) {
          streak = 0;
          return go('leve', txt('cortex.ritmo.voceVoltou'));
        }
        return go('profundo', parado(idleSec, 'SemJogo'));
      }
      if (idleSec < enterIdleSec) {
        streak = 0;
        return go('leve', idleSec < exitIdleSec ? txt('cortex.ritmo.voceEstaUsandoPc') : parado(idleSec, 'Pouco'));
      }
      streak += 1;
      if (streak >= confirmChecks) return go('profundo', parado(idleSec, 'SemJogo'));
      return go('leve', parado(idleSec));
    }

    return { check, state: () => current };
  }

  return { createRhythm };
});
