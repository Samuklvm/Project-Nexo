/*
 * Processo principal · o espaço de quem cria e de quem programa (0.11.21, itens 4, 5, 6, 8, 29 e 30; regras em electron/criacao/):
 * quanto os caches ocupam, a limpeza dos de edição com a lista antes, e o aviso quando um editor abre com o disco dele cheio.
 */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { createCachesDeEdicao } = require('../criacao/caches-de-edicao.cjs');
const { createCachesPesados } = require('../criacao/caches-pesados.cjs');
const { createCompilacaoLinux } = require('../criacao/compilacao-linux.cjs');
const { createDevDrive } = require('../criacao/dev-drive.cjs');
const { createSentinela } = require('../criacao/sentinela.cjs');
const { createOnceADay } = require('../once-a-day.cjs');
const { systemTool } = require('../system-path.cjs');
const { fmtBytes, fmtPercent, t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const { crumb, getCachedDrives, IS_LINUX, linux, notifyOnce, registerIpcHandler, runCode, runPowerShellCode } = nx;
  const home = os.homedir();
  let letrasDev = [];

  async function discos() {
    return (await getCachedDrives()).filter((d) => d.sizeBytes > 0).map((d) => ({ raiz: IS_LINUX ? d.driveLetter : `${d.driveLetter}:\\`, livre: d.freeBytes, uso: 1 - d.freeBytes / d.sizeBytes, dev: letrasDev.includes(d.driveLetter) }));
  }
  /** Nomes em minúsculas, sem ".exe"; null quando o sistema não respondeu (aí nada é apagado). */
  async function abertos() {
    if (IS_LINUX) { const nomes = [...(await linux.processSample()).values()].map((p) => String(p.name).toLowerCase()); return nomes.length ? nomes : null; }
    const { code, stdout } = await runCode(systemTool('tasklist'), ['/fo', 'csv', '/nh'], 15000);
    const nomes = [...String(stdout).matchAll(/^"([^"]+)"/gm)].map(([, nome]) => nome.toLowerCase().replace(/\.exe$/, ''));
    return code === 0 && nomes.length ? nomes : null;
  }
  const edicao = createCachesDeEdicao({ fs, path, home, discos, abertos });
  const pesados = createCachesPesados({ fs, path, home, discos });
  const compilacao = IS_LINUX ? createCompilacaoLinux({ fs, tem: linux.which }) : null;
  const devDrive = process.platform === 'win32' ? createDevDrive({
    coletor: async () => (await runCode(nx.coletor, ['--dev-drives'], 15000)).stdout, powershell: async (script) => (await runPowerShellCode(script, 20000)).stdout,
    ram: os.totalmem(), build: Number(os.release().split('.')[2])
  }) : null;
  const umaVezPorDia = createOnceADay({ file: path.join(app.getPath('userData'), 'disco-de-edicao.json') });
  const sentinela = createSentinela({
    lugares: edicao.lugares, primeiraVezHoje: umaVezPorDia.take,
    avisar(aviso) {
      crumb('criadores', 'disco cheio', `${Math.round(aviso.uso * 100)}%`);
      notifyOnce(`disco-de-edicao-${aviso.disco}-${new Date().toDateString()}`, t('system.criadores.cheioTitulo', { disco: aviso.disco, uso: fmtPercent(aviso.uso) }), t('system.criadores.cheioTexto', { programa: aviso.programa, livre: fmtBytes(aviso.livre) }));
    }
  });

  registerIpcHandler('criadores:ver', async () => {
    const dev = await devDrive?.ver() ?? null;
    letrasDev = (dev?.drives || []).filter((d) => d.confiavel).map((d) => d.letra); // o comando de mudar de disco prefere um deles
    const [caches, grandes, compilar] = await Promise.all([edicao.ver(), pesados.ver(), compilacao?.ver() ?? null]);
    return { edicao: caches, pesados: grandes, compilacao: compilar, devDrive: dev };
  });
  registerIpcHandler('criadores:limpar', async (_event, id) => {
    const feito = await edicao.limpar(String(id));
    crumb('criadores', feito.ok ? 'limpou' : 'nao limpou', feito.ok ? `${feito.arquivos}` : feito.motivo);
    return feito;
  });

  /** Um programa de criação ficou na frente. Um problema aqui não pode atrapalhar quem está editando. */
  nx.criadorAbriu = (programa) => sentinela.abriu(programa).catch((error) => { crumb('criadores', 'falhou', String(error?.message || error).slice(0, 120)); return null; });
};
