/*
 * Os caches que os programas de edição deixam para trás (v0.11.21, itens 4 e 8): conta quanto ocupam e, depois de a pessoa ver a
 * lista e confirmar, apaga só o que ninguém usa há 90 dias (o mesmo prazo que a Adobe sugere).
 *
 * Um arquivo só sai se tudo valer: está numa pasta de cache conhecida, tem a terminação que só o cache usa, não foi usado no prazo,
 * não é atalho para outro lugar, nunca-apagar.cjs não o protege e o programa está fechado. O programa refaz o que precisar.
 *
 * createCachesDeEdicao({ fs, path, platform, env, home, discos, abertos, agora })
 *   discos()  → [{ raiz, livre, uso }] (uso de 0 a 1);  abertos() → nomes dos programas abertos, em minúsculas, ou null se não deu para saber
 *   → { ver(), lugares(), limpar(id) }
 */
'use strict';
const { protegido } = require('./nunca-apagar.cjs');

const DIA_MS = 86400000;
const PARADO_DIAS = 90;
const MAX_ARQUIVOS = 60000;
const FUNDO = 8;
const EXEMPLOS = 5;

const PROGRAMAS = [
  { id: 'adobe', nome: 'Adobe (Premiere, After Effects, Media Encoder)', so: 'win32', terminacao: /\.(pek|cfa|ims|mpgindex|mcdb)$/i, aberto: /^(adobe premiere pro|afterfx|adobe media encoder|adobe audition)/,
    pastas: ({ juntar, roaming }) => ['Media Cache Files', 'Media Cache', 'Peak Files'].map((p) => juntar(roaming, 'Adobe', 'Common', p)) },
  { id: 'after-effects', nome: 'After Effects', so: 'win32', terminacao: /\.aecache$/i, aberto: /^afterfx/,
    pastas: ({ juntar, roaming, local }) => [juntar(roaming, 'Adobe', 'After Effects'), juntar(local, 'Adobe', 'After Effects'), juntar(local, 'Temp', 'Adobe', 'After Effects')] },
  // O Resolve guarda no primeiro disco da lista dele, numa pasta com este nome.
  { id: 'resolve', nome: 'DaVinci Resolve', terminacao: /\.dvcc$/i, aberto: /^resolve$/,
    pastas: ({ juntar, home, discos }) => [juntar(home, 'Videos'), juntar(home, 'Movies'), home, ...discos.map((d) => d.raiz)].map((p) => juntar(p, 'CacheClip')) }
];

/** O disco onde uma pasta mora: a raiz mais comprida que combina com ela. */
function discoDe(path, pasta, discos) {
  const dentro = (raiz) => { const resto = path.relative(raiz, pasta); return resto === '' || (!resto.startsWith('..') && !path.isAbsolute(resto)); };
  return discos.filter((d) => dentro(d.raiz)).sort((a, b) => b.raiz.length - a.raiz.length)[0] || null;
}

function createCachesDeEdicao({ fs, path, platform = process.platform, env = process.env, home, discos, abertos, agora = Date.now }) {
  const programas = PROGRAMAS.filter((p) => !p.so || p.so === platform);
  let limpando = false;

  /** Só as pastas que existem, sem repetir (duas podem levar ao mesmo lugar). */
  async function pastasDe(programa, lista) {
    const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const candidatas = programa.pastas({ juntar: path.join, home, roaming, local, discos: lista });
    const reais = await Promise.all(candidatas.map((pasta) => fs.realpath(pasta).catch(() => null)));
    return [...new Set(reais.filter(Boolean))];
  }

  async function arquivos(raiz, programa, achados = [], fundo = 0) {
    const entradas = await fs.readdir(raiz, { withFileTypes: true }).catch(() => []);
    for (const entrada of entradas) {
      if (achados.length >= MAX_ARQUIVOS) break;
      const caminho = path.join(raiz, entrada.name);
      if (entrada.isSymbolicLink() || protegido(caminho)) continue;
      if (entrada.isDirectory()) { if (fundo < FUNDO) await arquivos(caminho, programa, achados, fundo + 1); continue; }
      if (!entrada.isFile() || !programa.terminacao.test(entrada.name)) continue;
      const lido = await ficha(caminho);
      if (lido) achados.push({ caminho, ...lido });
    }
    return achados;
  }
  /** null quando sumiu ou virou atalho. O último uso é a data mais nova que o disco guarda. */
  async function ficha(caminho) {
    const s = await fs.lstat(caminho).catch(() => null);
    if (!s?.isFile()) return null;
    return { bytes: s.size, dias: Math.floor((agora() - Math.max(s.mtimeMs, s.atimeMs, s.birthtimeMs || 0)) / DIA_MS) };
  }

  const somar = (lista) => ({ arquivos: lista.length, bytes: lista.reduce((total, a) => total + a.bytes, 0) });
  const estaAberto = (programa, nomes) => (nomes ? nomes.some((nome) => programa.aberto.test(nome)) : null);

  async function lugares() {
    const lista = await discos();
    const deCada = await Promise.all(programas.map(async (programa) => (await pastasDe(programa, lista)).map((pasta) => ({ id: programa.id, nome: programa.nome, pasta, disco: discoDe(path, pasta, lista) }))));
    return deCada.flat();
  }

  async function ver() {
    const [lista, nomes] = await Promise.all([discos(), abertos()]);
    const vistos = await Promise.all(programas.map(async (programa) => {
      const pastas = await pastasDe(programa, lista);
      const todos = (await Promise.all(pastas.map((pasta) => arquivos(pasta, programa)))).flat();
      if (!todos.length) return null;
      const parados = todos.filter((a) => a.dias >= PARADO_DIAS).sort((a, b) => b.bytes - a.bytes);
      return {
        id: programa.id, nome: programa.nome, aberto: estaAberto(programa, nomes), ...somar(todos), parados: somar(parados),
        exemplos: parados.slice(0, EXEMPLOS).map((a) => ({ nome: path.basename(a.caminho), bytes: a.bytes, dias: a.dias })),
        lugares: pastas.map((pasta) => { const d = discoDe(path, pasta, lista); return { pasta, disco: d?.raiz ?? null, uso: d?.uso ?? null }; })
      };
    }));
    return vistos.filter(Boolean);
  }

  /** → { ok, arquivos, bytes } ou { ok: false, motivo: 'aberto' | 'nao-sei' | 'ocupado' | 'desconhecido' } */
  async function limpar(id) {
    const programa = programas.find((p) => p.id === id);
    if (!programa) return { ok: false, motivo: 'desconhecido' };
    if (limpando) return { ok: false, motivo: 'ocupado' };
    limpando = true;
    try {
      const aberto = estaAberto(programa, await abertos());
      if (aberto !== false) return { ok: false, motivo: aberto ? 'aberto' : 'nao-sei' };
      const saiu = [];
      for (const pasta of await pastasDe(programa, await discos())) {
        for (const { caminho } of (await arquivos(pasta, programa)).filter((a) => a.dias >= PARADO_DIAS)) {
          const agoraMesmo = await ficha(caminho); // pode ter sido usado enquanto a lista era feita
          if (!agoraMesmo || agoraMesmo.dias < PARADO_DIAS) continue;
          if (await fs.unlink(caminho).then(() => true, () => false)) saiu.push(agoraMesmo);
        }
      }
      return { ok: true, ...somar(saiu) };
    } finally { limpando = false; }
  }

  return { ver, lugares, limpar };
}

module.exports = { createCachesDeEdicao, discoDe, PARADO_DIAS, PROGRAMAS };
