/*
 * O cache de shader no Linux (v0.11.20, itens 37 e 38), só leitura e sem abrir programa:
 *
 *  - jogos cujo cache da Steam para placa NVIDIA passou de 4 GiB: o índice dele guarda posições em 32 bits, a Steam passa a
 *    ler o pedaço errado e registra "Mismatching key!" (ValveSoftware/steam-for-linux#13622);
 *  - o cache do próprio driver NVIDIA, que se limpa sozinho ao chegar no limite (1 GB de fábrica);
 *  - a versão do driver de vídeo e a do Proton de cada jogo: quando uma delas muda, os shaders são refeitos.
 *
 * createCacheLinux({ readDir, readFile, stat, env, home, now, jogos, raizSteam })
 *   jogos: () => [{ appid, nome, steamapps }]; raizSteam: () => a pasta da Steam, ou null.
 */
'use strict';
const path = require('path').posix;

const MB = 1048576;
const JUNTO = 'steamapp_merged_shader_cache.bin';
const LIMITE_NVIDIA = 1024 * MB;
const REGISTRO_MAX = 16 * MB;
const RECENTE_MS = 7 * 86400000;

function createCacheLinux({ readDir, readFile, stat, env = {}, home, now = Date.now, jogos = () => [], raizSteam = () => null }) {
  const listar = async (pasta) => (await readDir(pasta).catch(() => [])).map(String);
  const texto = async (arquivo) => String(await readFile(arquivo, 'utf8').catch(() => '')).trim();
  const tamanho = async (arquivo) => { const s = await stat(arquivo).catch(() => null); return s ? s.size : 0; };

  /** O maior arquivo juntado do jogo (cada placa e driver têm a sua pasta: GLCache/<placa>/<driver>/). */
  async function juntoDe({ appid, nome, steamapps }) {
    const base = path.join(steamapps, 'shadercache', String(appid), 'nvidiav1', 'GLCache');
    let bytes = 0;
    for (const placa of await listar(base)) for (const versao of await listar(path.join(base, placa))) bytes = Math.max(bytes, await tamanho(path.join(base, placa, versao, JUNTO)));
    return { appid, nome, bytes };
  }

  /** Quantas vezes, na última semana, a Steam achou um shader que não era o pedido. */
  async function trocas() {
    const raiz = raizSteam();
    if (!raiz) return 0;
    const arquivo = path.join(raiz, 'logs', 'shader_log.txt');
    const s = await stat(arquivo).catch(() => null);
    if (!s || s.size > REGISTRO_MAX || now() - s.mtimeMs > RECENTE_MS) return 0;
    return (await texto(arquivo)).split('\n').filter((linha) => {
      if (!linha.includes('Mismatching key!')) return false;
      const [, dia, hora] = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\]/.exec(linha) ?? [];
      return !dia || now() - Date.parse(`${dia}T${hora}`) <= RECENTE_MS;
    }).length;
  }

  async function nvidia(bytes) {
    if (!Number.isFinite(bytes)) return null;
    const pedido = Number(env.__GL_SHADER_DISK_CACHE_SIZE);
    return { bytes, limite: pedido > 0 ? pedido : LIMITE_NVIDIA, semLimpeza: env.__GL_SHADER_DISK_CACHE_SKIP_CLEANUP === '1' };
  }

  return {
    /** bytesNvidia: o tamanho já medido de ~/.cache/nvidia/GLCache (null = não existe). */
    async problemas(bytesNvidia) {
      const juntos = (await Promise.all(jogos().map(juntoDe))).filter((j) => j.bytes > 0).toSorted((a, b) => b.bytes - a.bytes);
      return { juntos: juntos.slice(0, 20), trocas: await trocas(), nvidia: await nvidia(bytesNvidia) };
    },
    /** A versão do driver de vídeo, ou null. No Mesa, qualquer atualização do pacote também refaz os shaders. */
    async driver() {
      const daNvidia = /\b(\d{3}\.\d{2,3}(?:\.\d{2})?)\b/.exec(await texto('/proc/driver/nvidia/version'))?.[1];
      if (daNvidia) return `nvidia ${daNvidia}`;
      for (const pasta of ['/usr/lib/x86_64-linux-gnu', '/usr/lib64', '/usr/lib']) {
        const mesa = (await listar(pasta)).map((nome) => /^libgallium-(\d[\w.~+-]*)\.so$/.exec(nome)?.[1]).find(Boolean);
        if (mesa) return `mesa ${mesa}`;
      }
      return null;
    },
    /** appid → a versão do Proton que montou a pasta do jogo (jogo nativo não tem). */
    async protons() {
      const lidos = await Promise.all(jogos().map(async ({ appid, steamapps }) => [appid, (await texto(path.join(steamapps, 'compatdata', String(appid), 'version'))).slice(0, 60)]));
      return Object.fromEntries(lidos.filter(([, versao]) => versao));
    },
    pastaDriver: () => path.join(home, '.cache', 'nvidia', 'GLCache')
  };
}

module.exports = { createCacheLinux };
