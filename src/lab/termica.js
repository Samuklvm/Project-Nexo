/*
 * A temperatura durante a sessão do laboratório: parte de src/lab.js.
 * Instalada por ele; os nomes das outras partes chegam por ctx.
 *
 *   criarTermica({ system, now, limits, result, conferir }) → { ultima, anotar, base, estavel, esfriar, assentar }
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['lab/termica'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { GuardError, finite, round1 } = ctx;

  function criarTermica({ system, now, limits, result, conferir }) {
    let ultima = null; // a última temperatura lida
    /* Base térmica da sessão (Algoritmo 2): a temperatura estável depois do aquecimento. Antes de cada lado do A/B/B/A
       o lab espera voltar a ela, para o calor do lado anterior não pesar no seguinte. */
    let alvo = null;
    const anotar = (tempC) => { if (finite(tempC)) ultima = tempC; };

    /** Perto do limite absoluto, espera esfriar (até ~20 s) antes de medir, em vez de abortar por calor acumulado. */
    async function esfriar() {
      if (!finite(ultima) || ultima < limits.maxTempC - 8) return;
      result.thermal.cooldowns += 1;
      for (let i = 0; i < 10; i += 1) {
        conferir();
        await system.sleep(2000);
        anotar((await system.sample())?.tempC);
        if (!finite(ultima) || ultima < limits.maxTempC - 10) return;
      }
    }

    /** Espera a temperatura parar de mudar (inclinação <= 0,08 °C/s, até 2 min) e devolve a leitura estável. */
    async function estavel() {
      const deadline = now() + limits.thermalWaitMs;
      let prev = await system.sample();
      if (!finite(prev?.tempC)) return null;
      for (;;) {
        conferir();
        await system.sleep(2000);
        const curr = await system.sample();
        if (!finite(curr?.tempC)) return prev.tempC;
        if (Math.abs(curr.tempC - prev.tempC) / 2 <= limits.thermalSlopeCps || now() >= deadline) return curr.tempC;
        prev = curr;
      }
    }

    function base(tempC) {
      alvo = tempC;
      result.thermal.target = finite(tempC) ? round1(tempC) : null;
    }

    /**
     * Normalização térmica (Blueprints, Algoritmo 2, waitForThermalBaseline): espera a temperatura voltar à base
     * (±1,5 °C) e parar de mudar (<= 0,08 °C/s), por até 2 min. Adaptado (decisão de 08/12/2026): se não assentar, esse
     * lado conta como ruidoso em vez de parar a sessão (thermalAbort: true volta ao Blueprint puro). Mais frio que a
     * base e estável: a base do PC desceu (a sala esfriou) e passa a ser a nova base.
     */
    async function assentar() {
      if (!finite(alvo)) return true;
      const deadline = now() + limits.thermalWaitMs;
      let prev = await system.sample();
      if (!finite(prev?.tempC)) return true; // sem leitura, a guarda de temperatura já para o teste na medição
      for (;;) {
        conferir();
        await system.sleep(2000);
        const curr = await system.sample();
        if (!finite(curr?.tempC)) return true;
        anotar(curr.tempC);
        if (Math.abs(curr.tempC - prev.tempC) / 2 <= limits.thermalSlopeCps) {
          if (Math.abs(curr.tempC - alvo) <= limits.thermalTolC) return true;
          if (curr.tempC < alvo - limits.thermalTolC) { base(curr.tempC); result.thermal.rebased += 1; return true; }
        }
        prev = curr;
        if (now() >= deadline) break;
      }
      result.thermal.unsettled += 1;
      if (limits.thermalAbort) throw new GuardError('termica-instavel', t('lab.sessao.temperaturaNaoVoltouBaseC', { thermalTarget: Math.round(alvo), thermalWaitMs: Math.round(limits.thermalWaitMs / 1000) }));
      return false;
    }
    return { anotar, assentar, base, esfriar, estavel };
  }
  Object.assign(ctx, { criarTermica });
});
