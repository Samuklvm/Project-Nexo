/*
 * Processo principal · perfis por jogo (0.11.19, item 66; regras em electron/perf/game-profiles.cjs): o plano de energia
 * de cada jogo, ligado quando o observador vê o jogo abrir e devolvido quando ele fecha. Não pede administrador.
 */
const { app } = require('electron');
const { execFileSync } = require('child_process');
const { createPerfis } = require('../perf/game-profiles.cjs');
const { defaultAlive } = require('../watcher.cjs');
const { linuxTool, systemTool } = require('../system-path.cjs');
const { t } = require('../../src/i18n.js');

const CHAVE = 'jogos.perfis';
const CONFERIR_MS = 20000;
/** Só para arrumar o PC (ligado de fábrica), o observador espera a abertura do Nexo passar: ele lê a biblioteca inteira. */
const CALMA_MS = 30000;
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** O clone que o Laboratório usa durante um teste é apagado no fim dele: não serve de perfil. */
const TEMPORARIO = /^Nexo Lab\b/;
const OPCOES = { windowsHide: true, timeout: 10000 };

module.exports = function instalar(nx) {
  const { IS_LINUX, abrirEstado, crumb, execFileAsync, labState, library, linux, listPowerPlans, optState, registerIpcHandler, sendToWindow, watcher } = nx;
  let relogio = null;

  const listar = async () => (IS_LINUX ? linux.powerProfiles() : listPowerPlans()).then((planos) => planos.filter((p) => !TEMPORARIO.test(p.name)));
  const ativo = async () => {
    if (IS_LINUX) return (await linux.powerProfiles()).find((p) => p.active)?.guid || null;
    if (process.platform !== 'win32') return null;
    const { stdout } = await execFileAsync(systemTool('powercfg'), ['/getactivescheme'], OPCOES);
    return GUID.exec(String(stdout))?.[0].toLowerCase() || null;
  };
  const trocar = async (guid) => {
    if (IS_LINUX) await linux.setPowerProfile(guid);
    else await execFileAsync(systemTool('powercfg'), ['/setactive', guid], OPCOES);
  };
  const ocupado = () => Boolean(labState.running || optState.running || nx.rebootTest?.active());
  const perfis = createPerfis({
    ler: () => abrirEstado().load(CHAVE)?.value, gravar: (estado) => abrirEstado().save(CHAVE, estado),
    listar, ativo, trocar, ocupado, vivo: defaultAlive,
    aoMudar: (mudanca) => { crumb('perfil-do-jogo', mudanca.tipo); sendToWindow('perfil-jogo:mudou', mudanca); }
  });
  /** Uma troca que falha nunca atrapalha o jogo nem a gravação: fica registrada, e a conferência tenta de novo. */
  const tentar = (promessa) => promessa.catch((error) => { crumb('perfil-do-jogo', 'falhou', String(error?.message || error).slice(0, 120)); return 'falhou'; });

  function vigiarAberto() {
    if (relogio || !perfis.aberto()) return;
    relogio = setInterval(() => { void tentar(perfis.conferir()).then(() => { if (!perfis.aberto()) { clearInterval(relogio); relogio = null; } }); }, CONFERIR_MS);
    relogio.unref?.();
  }
  const comecou = async (jogo) => { const r = await tentar(perfis.comecou(jogo)); vigiarAberto(); return r; };

  /** O observador de jogos fica ligado para gravar sessões sozinho, cuidar dos perfis ou arrumar o PC e a placa para o jogo; sem nada disso, desliga. */
  async function vigiarJogos({ recomecar = false } = {}) {
    if (!nx.settings.autoSession && !perfis.temPerfil() && !nx.jogoAberto?.quer() && !nx.modoDeJogo?.quer() && !nx.ventoinhas?.quer()) { watcher.stop(); return; }
    if (recomecar && watcher.isRunning()) watcher.stop(); // para a gravação automática ver um jogo que já estava aberto
    if (!library.list().length) await library.scan().catch(() => []);
    watcher.start();
  }

  registerIpcHandler('perfil-jogo:ver', async (_event, id) => {
    const { perfil, valendo } = perfis.ver(String(id));
    const planos = await listar();
    return { planos: planos.map(({ guid, name, active }) => ({ guid, name, active: Boolean(active) })), perfil, valendo, sumiu: Boolean(perfil && planos.length && !planos.some((p) => p.guid === perfil.plano)) };
  });
  registerIpcHandler('perfil-jogo:guardar', async (_event, { id, plano } = {}) => {
    const jogo = library.get(String(id));
    if (!jogo) throw new Error(t('biblioteca.main.jogoNaoEncontrado'));
    const alvo = plano ? (await listar()).find((p) => p.guid === String(plano)) : null;
    if (plano && !alvo) throw new Error(t('system.manutencao.planoEnergiaNaoReconhecido'));
    await perfis.guardar(jogo, alvo);
    await vigiarJogos();
    const agora = watcher.current();
    if (alvo && agora?.gameId === jogo.id) await comecou(agora);
    return { ok: true };
  });
  /** O plano em uso agora, para a sessão gravada saber com qual ela rodou. */
  registerIpcHandler('perfil-jogo:plano', async () => {
    const guid = await ativo().catch(() => null);
    const aberto = perfis.aberto();
    if (!guid) return null;
    return { guid, name: aberto?.depois === guid && aberto.depoisNome ? aberto.depoisNome : (await listar()).find((p) => p.guid === guid)?.name || '' };
  });

  const jaSaida = (args) => execFileSync(IS_LINUX ? linuxTool('powerprofilesctl') : systemTool('powercfg'), args, { ...OPCOES, timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  app.on('before-quit', () => {
    clearInterval(relogio); relogio = null;
    perfis.aoSair({
      ativo: () => (IS_LINUX ? jaSaida(['get']).trim() : GUID.exec(jaSaida(['/getactivescheme']))?.[0].toLowerCase()),
      trocar: (guid) => jaSaida(IS_LINUX ? ['set', guid] : ['/setactive', guid])
    });
  });

  Object.assign(nx, {
    vigiarJogos,
    perfisJogo: {
      comecou, valendo: () => Boolean(perfis.aberto()), terminou: () => tentar(perfis.terminou()),
      /** Ao abrir: devolve o plano que uma queda deixou para trás e só depois começa a observar. */
      abrir: async () => { await tentar(perfis.terminou()); vigiarAberto(); if (nx.settings.autoSession || perfis.temPerfil()) await vigiarJogos(); else setTimeout(() => { void tentar(vigiarJogos()); }, CALMA_MS).unref?.(); }
    }
  });
};
