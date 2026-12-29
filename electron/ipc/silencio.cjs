/*
 * Processo principal · as horas de silêncio (0.11.21, item 7; regras em electron/perf/silencio.cjs). No Windows, o modo de
 * energia do controle das Configurações, pelo coletor; no Linux, o perfil "power-saver" do power-profiles-daemon. Nenhum
 * dos dois pede administrador.
 */
const { app, powerMonitor } = require('electron');
const { execFileSync } = require('node:child_process');
const { MELHOR_EFICIENCIA, porqueNao } = require('../perf/power-overlay.cjs');
const { createSilencio } = require('../perf/silencio.cjs');
const { linuxTool } = require('../system-path.cjs');

const CHAVE = 'silencio';
const LINUX = process.platform === 'linux';
const PRAZO_MS = 8000;
const SAIDA = { windowsHide: true, timeout: 3000, stdio: 'ignore' };

module.exports = function instalar(nx) {
  const { abrirEstado, crumb, linux, registerIpcHandler, runCode, sendToWindow, watcher } = nx;

  const doLinux = {
    LEVE: 'power-saver',
    async ler() {
      const perfis = await linux.powerProfiles();
      const modo = perfis.find((p) => p.active)?.guid ?? null;
      const tem = perfis.some((p) => p.guid === 'power-saver');
      return { modo, porque: modo === 'power-saver' ? 'ja' : tem ? null : 'plano' };
    },
    por: (modo) => linux.setPowerProfile(modo).then(() => true, () => false),
    porJa: (modo) => execFileSync(linuxTool('powerprofilesctl'), ['set', modo], SAIDA)
  };
  const pedir = async (args) => { try { return JSON.parse((await runCode(nx.coletor, ['--power-mode', ...args], PRAZO_MS)).stdout); } catch { return null; } };
  const doWindows = {
    LEVE: MELHOR_EFICIENCIA,
    async ler() {
      const energia = await pedir([]);
      return { modo: energia?.modo ?? null, porque: porqueNao(energia, MELHOR_EFICIENCIA) };
    },
    por: async (modo) => (await pedir([modo]))?.modo === modo,
    porJa: (modo) => execFileSync(nx.coletor, ['--power-mode', modo], SAIDA)
  };
  const modo = LINUX ? doLinux : doWindows;
  const porJa = (qual) => { try { modo.porJa(qual); return true; } catch { return false; } }; // sem resposta, a próxima abertura devolve

  let dito = '';
  let eraHora = false;
  const silencio = createSilencio({
    modo: { ...modo, porJa },
    ler: () => abrirEstado().load(CHAVE)?.value, gravar: (estado) => abrirEstado().save(CHAVE, estado),
    ocupado: () => Boolean(nx.medindo() || nx.activeBench || nx.deepAnalysis.isRunning()),
    jogando: () => Boolean(watcher.current()),
    aoMudar(visto) {
      const agora = `${visto.quieto} ${visto.porque}`;
      if (agora !== dito) { dito = agora; crumb('silencio', visto.quieto ? 'quieto' : 'normal', visto.porque || ''); }
      sendToWindow('silencio:mudou', visto);
      // A hora virou no meio de um jogo: as ventoinhas e o modo de energia dele acompanham.
      const jogo = visto.agora !== eraHora && watcher.current();
      eraHora = visto.agora;
      if (jogo) { void nx.ventoinhas.conferir(jogo); void nx.jogoAberto.conferir(jogo); }
    }
  });
  const tentar = (promessa) => promessa.catch((erro) => { crumb('silencio', 'falhou', String(erro?.message || erro).slice(0, 120)); return null; });
  const conferir = () => tentar(silencio.conferir());

  registerIpcHandler('silencio:ver', async () => silencio.ver());
  registerIpcHandler('silencio:guardar', async (_evento, pedido) => {
    const visto = await silencio.guardar(pedido || {});
    await nx.vigiarJogos(); // com o silêncio ligado, é preciso ver quando um jogo abre
    return visto;
  });

  for (const evento of ['resume', 'on-ac', 'on-battery']) powerMonitor.on(evento, () => { void conferir(); });
  // Ao abrir: devolve também o que uma queda do Nexo deixou para trás. Antes, a resposta do teste com reinício.
  async function aoAbrir() {
    await app.whenReady();
    await nx.rebootTest.active().catch(() => false);
    await conferir();
  }
  void aoAbrir();
  app.on('will-quit', () => silencio.aoSair());

  nx.silencio = { conferir, agora: silencio.agora, ligado: () => silencio.ver().ligado, folga: () => tentar(silencio.folga()) };
};
