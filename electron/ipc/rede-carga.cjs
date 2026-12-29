/*
 * Processo principal · o teste da internet cheia (0.11.20, item 66; a medida está em electron/net/). Só roda quando a pessoa
 * pede, num processo de trabalho. A última medida fica guardada: o diagnóstico de rede a mostra por uma semana, e o teste
 * seguinte se compara com ela (é assim que se vê se o ajuste no roteador adiantou).
 */
const path = require('path');
const { Worker } = require('worker_threads');
const { TETO } = require('../net/carga.cjs');
const { limite, nivel, subida, textos } = require('../net/rpm.cjs');
const { fmtNumber, t } = require('../../src/i18n.js');

const CHAVE = 'rede.carga';
const PRAZO_MS = 60000; // a medida inteira leva uns 25 s
const SEM_CAMINHO = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|sem-resposta|sem-dados|sem-http2|fechou)$/;

module.exports = function instalar(nx) {
  const { abrirEstado, labState, registerIpcHandler, sendToWindow } = nx;
  let atual = null;
  const ultima = () => abrirEstado().load(CHAVE)?.value || null;

  function rodar() {
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, '..', 'workers', 'rede-carga.cjs'));
      const prazo = setTimeout(() => fechar(() => reject(new Error('sem-resposta'))), PRAZO_MS);
      const fechar = (fim) => { clearTimeout(prazo); worker.removeAllListeners(); worker.on('error', () => {}); void worker.terminate(); fim(); };
      atual = { parar: () => worker.postMessage('parar') };
      worker.on('message', (m) => {
        if (m.passo) sendToWindow('net:carga-passo', m.passo);
        else fechar(() => (m.medida ? resolve(m.medida) : reject(new Error(m.erro))));
      });
      worker.once('error', (erro) => fechar(() => reject(erro)));
      worker.once('exit', () => fechar(() => reject(new Error('fechou'))));
    });
  }

  function frase(codigo) {
    if (codigo === 'resposta-429') return t('system.rede.cargaOcupado');
    return t(SEM_CAMINHO.test(codigo) ? 'system.rede.cargaSemCaminho' : 'system.rede.cargaFalhou');
  }

  const ocupado = (chave) => Object.assign(new Error(t(chave)), { daPessoa: true }); // já vem pronto para a pessoa ler
  /** Uma medida por vez, com o PC livre. Quem usa o resultado decide se ele vira "a última". */
  async function medir() {
    if (atual) throw ocupado('system.rede.diagnosticoRedeJaEstaRodando');
    if (labState.running) throw ocupado('system.rede.laboratorioEstaMedindoAgoraEspere');
    if (nx.emJogo?.() === true) throw ocupado('system.rede.cargaComJogo');
    atual = { parar: () => {} };
    try {
      await nx.yieldCortex?.();
      return await rodar();
    } finally { atual = null; }
  }

  registerIpcHandler('net:carga', async () => {
    try {
      const anterior = ultima();
      const medida = await medir();
      nx.redeCarga.guardar(medida);
      return { medida, ...textos(medida, { t, fmtNumber }), sobe: subida(medida), limites: nivel(medida) === 'ok' ? null : { download: limite(medida.download?.mbps ?? 0), envio: limite(medida.envio?.mbps ?? 0) }, anterior: anterior ? { at: anterior.at, sobe: subida(anterior) } : null };
    } catch (erro) {
      if (erro.message === 'parado') return { parado: true };
      nx.crumb('rede-carga', 'falhou', String(erro.message).slice(0, 80));
      throw erro.daPessoa ? erro : new Error(frase(erro.message));
    }
  });
  registerIpcHandler('net:carga-parar', async () => { atual?.parar(); return { ok: true }; });

  nx.redeCarga = { teto: TETO, ultima, medir, frase, guardar: (medida) => abrirEstado().save(CHAVE, medida) };
};
