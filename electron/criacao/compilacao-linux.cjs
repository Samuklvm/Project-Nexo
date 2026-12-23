/*
 * Compilar mais rápido no Linux (v0.11.21, item 6): guardar o que já foi compilado (ccache, sccache ou kache) e, quando o disco é
 * mesmo quem segura, compilar dentro da memória (tmpfs). Quem diz se o disco segura é o próprio Linux, em /proc/pressure/io, e a
 * pasta na memória só é sugerida com RAM sobrando: sem isso ela empurraria o PC para o swap. Só leitura.
 *
 *   ver() → { cache: 'ccache' | … | null, sugerir: 'ccache' | 'sccache' | null, disco: 'segura' | 'calmo' | null, espera, tmpfs: { pasta, livre } | null } ou null sem compilador
 */
'use strict';

const CACHES = ['ccache', 'sccache', 'kache'];
const COMPILADORES = ['cc', 'gcc', 'clang', 'cargo'];
const ESPERA_PCT = 10; // fração dos últimos 5 minutos com alguém parado esperando o disco
const RAM_MIN = 8 * 1073741824;
const FICA = 0.5; // da RAM livre, a parte que a pasta pode ocupar

const numero = (texto, padrao) => { const n = Number(padrao.exec(texto)?.[1]); return Number.isFinite(n) ? n : null; };

function createCompilacaoLinux({ fs, tem }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').catch(() => '');
  /** /tmp quando ele já mora na memória; senão /dev/shm, que sempre mora. */
  const pastaNaMemoria = (mounts) => ['/tmp', '/dev/shm'].find((pasta) => mounts.split('\n').some((linha) => { const [, onde, tipo] = linha.split(' '); return onde === pasta && tipo === 'tmpfs'; })) || null;

  async function ver() {
    const [instalados, caches] = await Promise.all([COMPILADORES, CACHES].map(async (nomes) => { const ha = await Promise.all(nomes.map((nome) => tem(nome))); return nomes.filter((_, i) => ha[i]); }));
    if (!instalados.length) return null;
    const [pressao, memoria, mounts] = await Promise.all(['/proc/pressure/io', '/proc/meminfo', '/proc/mounts'].map(ler));
    const espera = numero(pressao, /^some .*\bavg300=([\d.]+)/m);
    const livre = (numero(memoria, /^MemAvailable:\s+(\d+) kB/m) ?? 0) * 1024;
    const segura = espera !== null && espera >= ESPERA_PCT;
    const pasta = segura && livre >= RAM_MIN ? pastaNaMemoria(mounts) : null;
    const doRust = instalados.every((nome) => nome === 'cargo') ? 'sccache' : 'ccache';
    const comoEsta = segura ? 'segura' : 'calmo';
    return {
      cache: caches[0] || null, sugerir: caches.length ? null : doRust, disco: espera === null ? null : comoEsta, espera,
      tmpfs: pasta ? { pasta, livre: Math.floor(livre * FICA) } : null
    };
  }
  return { ver };
}

module.exports = { createCompilacaoLinux };
