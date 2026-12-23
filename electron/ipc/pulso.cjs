/*
 * Processo principal · o pulso do PC (v0.11.19, fatia 19.1): liga electron/runtime/pulso.cjs ao app. O que foge do
 * costume vira um evento 'surpresa' na memória do Cortex, e ele pensa nisso quando puder.
 */
const { app, powerMonitor } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarPulso } = require('../runtime/pulso.cjs');

const ABRIR_MS = 60000; // a abertura do app (e do PC) não é o costume de ninguém
const LIGADO_VALE_MS = 15000;
const GPU_VALE_MS = 15000;

module.exports = function instalar(nx) {
  const { IS_LINUX, appMetrics, caixaPreta, cortexGameInForeground, errorLog, linux, temperatureCache } = nx;

  /** Medidas que o app já fez há pouco: nada aqui dispara uma leitura nova. */
  function medidas() {
    const { value, expiresAt } = temperatureCache;
    const gpu = value && Date.now() - expiresAt < GPU_VALE_MS ? value.gpuSensors?.[0] : null;
    const sonda = caixaPreta.estado();
    const vale = Date.now() - sonda.t < GPU_VALE_MS;
    return { tempGpu: gpu?.temperatureCelsius, clockGpu: gpu?.clockMhz, wattsGpu: gpu?.powerW, ...(vale ? { fps: sonda.fps, worstMs: sonda.worstMs, dwmCpu: sonda.dwmCpu, dwmGpu: sonda.dwmGpu } : {}) };
  }
  let ligado = { em: 0, sim: false };
  function cortexLigado() {
    if (Date.now() - ligado.em > LIGADO_VALE_MS) {
      let sim = false;
      try { sim = Boolean(nx.cortexMemory) && !nx.cortex.settings()?.pausa?.on; } catch { /* o Cortex ainda está abrindo */ }
      ligado = { em: Date.now(), sim };
    }
    return ligado.sim;
  }
  // Perguntar qual programa está na frente abre o coletor: só quando a janela da frente mudou. Sem ele, custaria um
  // PowerShell: aí só vale a sonda de sessão.
  let visto = { janela: null, jogo: null };
  async function jogo(janela) {
    if (!IS_LINUX && !nx.probe.isRunning()) {
      if (!nx.winEvents?.disponivel()) return null;
      if (janela !== null && janela === visto.janela && visto.jogo !== null) return visto.jogo;
    }
    visto = { janela, jogo: await cortexGameInForeground() };
    return visto.jogo;
  }
  let avisou = false;
  const pulso = criarPulso({
    fs, os, arquivo: path.join(app.getPath('userData'), 'cortex', 'pulso.json'),
    ligado: cortexLigado,
    naBateria: () => Boolean(powerMonitor?.isOnBatteryPower?.()),
    ocioso: () => powerMonitor?.getSystemIdleTime?.(),
    jogo: async (janela) => { const sim = await jogo(janela); nx.focoDeJogo?.(sim); return sim; },
    anel: async () => nx.anel.ler(),
    lerTemp: IS_LINUX ? async () => Math.max(...(await linux.temperatures()).map((z) => z.celsius)) : null,
    lerApp: (o) => (o === 'nexo' ? appMetrics.amostra() : medidas()),
    aoLer: (linha, onde, seguida) => nx.pulsoNaCaixa(linha, onde, seguida),
    aoSurpreender: ({ at, ...data }) => nx.cortex.observeEvent({ kind: 'surpresa', at, data }),
    // Uma falha que se repete a cada segundo entra uma vez só no registro.
    registrar: (error) => { if (!avisou) { avisou = true; errorLog.record({ source: 'cortex', level: 'aviso', message: `O pulso falhou: ${String(error?.message || error).slice(0, 200)}`, context: { etapa: 'pulso' } }); } }
  });
  app.whenReady().then(() => { setTimeout(pulso.comecar, ABRIR_MS).unref?.(); }).catch(() => {});
  app.on('will-quit', pulso.parar);
  nx.pulso = pulso;
};
