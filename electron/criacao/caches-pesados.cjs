/*
 * Os caches de quem programa que mais crescem e que podem morar em outro disco (v0.11.21, item 30). Só leitura: mede cada um e diz
 * qual variável muda a pasta. Quem roda o comando é a pessoa, porque um instalador ou um terminal aberto pode estar usando a pasta.
 *
 * createCachesPesados({ fs, path, platform, env, home, discos }) → { ver() }
 *   ver() → [{ id, nome, pasta, bytes, parcial, variavel, mudada, disco, comando, inteira }], do maior para o menor
 */
'use strict';
const { discoDe } = require('./caches-de-edicao.cjs');

const MIN_BYTES = 512 * 1048576;
const MEDIR_MS = 12000;
const LIVRE_MIN = 50e9;
const DE_UMA_VEZ = 64;

/* [id, nome, variável, pasta no Windows, pasta no Linux]. Fonte das do Windows: learn.microsoft.com/windows/dev-drive ("Package cache locations"). */
const CACHES = [
  ['npm', 'npm', 'npm_config_cache', ['LOCALAPPDATA', 'npm-cache'], ['HOME', '.npm']],
  ['pip', 'pip', 'PIP_CACHE_DIR', ['LOCALAPPDATA', 'pip', 'Cache'], ['CACHE', 'pip']],
  ['uv', 'uv', 'UV_CACHE_DIR', ['LOCALAPPDATA', 'uv', 'cache'], ['CACHE', 'uv']],
  ['nuget', 'NuGet', 'NUGET_PACKAGES', ['HOME', '.nuget', 'packages'], ['HOME', '.nuget', 'packages']],
  ['cargo', 'Cargo', 'CARGO_HOME', ['HOME', '.cargo'], ['HOME', '.cargo']],
  ['gradle', 'Gradle', 'GRADLE_USER_HOME', ['HOME', '.gradle'], ['HOME', '.gradle']],
  ['maven', 'Maven', 'MAVEN_OPTS', ['HOME', '.m2', 'repository'], ['HOME', '.m2', 'repository']],
  ['vcpkg', 'vcpkg', 'VCPKG_DEFAULT_BINARY_CACHE', ['LOCALAPPDATA', 'vcpkg', 'archives'], ['CACHE', 'vcpkg', 'archives']],
  ['go', 'Go', 'GOMODCACHE', ['HOME', 'go', 'pkg', 'mod'], ['HOME', 'go', 'pkg', 'mod']],
  ['ccache', 'ccache', 'CCACHE_DIR', ['LOCALAPPDATA', 'ccache'], ['CACHE', 'ccache']],
  ['sccache', 'sccache', 'SCCACHE_DIR', ['LOCALAPPDATA', 'Mozilla', 'sccache', 'cache'], ['CACHE', 'sccache']],
  ['huggingface', 'Hugging Face', 'HF_HOME', ['HOME', '.cache', 'huggingface'], ['CACHE', 'huggingface']]
];
// Têm mais que cache (programas instalados, ajustes, o acesso à conta, bibliotecas feitas aqui): a pasta muda inteira, não se apaga.
const INTEIRA = new Set(['cargo', 'gradle', 'maven', 'huggingface']);
const DO_MAVEN = '-Dmaven.repo.local=';

/** Tamanho de uma pasta. `parcial` quando o tempo acabou antes: a conta vale como "pelo menos isso". */
async function medir(fs, path, raiz, ateQuando) {
  const fila = [raiz];
  let bytes = 0;
  while (fila.length) {
    if (Date.now() > ateQuando) return { bytes, parcial: true };
    const pasta = fila.pop();
    const entradas = await fs.readdir(pasta, { withFileTypes: true }).catch(() => []);
    fila.push(...entradas.filter((e) => e.isDirectory()).map((e) => path.join(pasta, e.name)));
    const arquivos = entradas.filter((e) => e.isFile());
    for (let i = 0; i < arquivos.length; i += DE_UMA_VEZ) {
      const fichas = await Promise.all(arquivos.slice(i, i + DE_UMA_VEZ).map((e) => fs.lstat(path.join(pasta, e.name)).catch(() => null)));
      bytes = fichas.reduce((total, s) => total + (s?.size || 0), bytes);
    }
  }
  return { bytes, parcial: false };
}

/** O comando que leva o cache para outro disco: vale para os programas abertos depois dele. */
function comandoPara({ id, variavel }, destino, windows) {
  const valor = id === 'maven' ? `${DO_MAVEN}${destino}` : destino;
  return windows ? `setx ${variavel} "${valor}"` : `echo 'export ${variavel}="${valor}"' >> ~/.profile`;
}

function createCachesPesados({ fs, path, platform = process.platform, env = process.env, home, discos }) {
  const windows = platform === 'win32';
  const BASES = { HOME: home, LOCALAPPDATA: env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), CACHE: env.XDG_CACHE_HOME || path.join(home, '.cache') };
  function escolhida(id, variavel) {
    const valor = env[variavel];
    if (!valor) return null;
    if (id !== 'maven') return valor;
    return valor.split(/\s+/).find((parte) => parte.startsWith(DO_MAVEN))?.slice(DO_MAVEN.length) || null;
  }

  async function ver() {
    const ateQuando = Date.now() + MEDIR_MS;
    const lista = await discos();
    const vistos = await Promise.all(CACHES.map(async ([id, nome, variavel, noWindows, noLinux]) => {
      const mudada = escolhida(id, variavel);
      const [base, ...resto] = windows ? noWindows : noLinux;
      const pasta = await fs.realpath(mudada || path.join(BASES[base], ...resto)).catch(() => null);
      if (!pasta) return null;
      const tamanho = await medir(fs, path, pasta, ateQuando);
      if (tamanho.bytes < MIN_BYTES) return null;
      const disco = discoDe(path, pasta, lista);
      const outro = lista.filter((d) => d.raiz !== disco?.raiz && d.livre >= Math.max(LIVRE_MIN, tamanho.bytes * 2)).sort((a, b) => Number(Boolean(b.dev)) - Number(Boolean(a.dev)) || b.livre - a.livre)[0];
      // Quem já usa MAVEN_OPTS para outra coisa perderia o que está lá.
      const da = outro && !mudada && !(id === 'maven' && env.MAVEN_OPTS);
      return {
        id, nome, pasta, ...tamanho, variavel, mudada: Boolean(mudada), disco: disco?.raiz ?? null, inteira: INTEIRA.has(id),
        comando: da ? comandoPara({ id, variavel }, path.join(outro.raiz, 'caches', id), windows) : null
      };
    }));
    return vistos.filter(Boolean).sort((a, b) => b.bytes - a.bytes);
  }
  return { ver };
}

module.exports = { createCachesPesados };
