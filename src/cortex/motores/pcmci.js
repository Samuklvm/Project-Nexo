/*
 * Cortex · quem mexe em quem, e quanto tempo depois (v0.11.20, itens 21 a 23). PCMCI+ (Runge, 2020) em JS puro, com a
 * marca de causa escondida do LPCMCI.
 *
 * Duas medidas subirem juntas não diz nada: as duas podem estar seguindo uma terceira, ou cada uma só repete o que já
 * fazia um minuto antes. Aqui um par só fica ligado se continua ligado depois de descontar tudo o que os outros sinais
 * explicam:
 *
 *   1. PC1: para cada medida, quais medidas de antes ainda dizem algo dela depois de descontar as mais fortes;
 *   2. MCI: cada par é testado de novo descontando o passado dos DOIS lados; aqui entra também o mesmo minuto (atraso 0);
 *   3. FDR: são centenas de testes, então o corte sobe junto com o número deles (N² × atrasos + pares do mesmo minuto);
 *   4. a direção: com atraso, quem veio antes; no mesmo minuto, só quando os outros sinais a entregam.
 *
 * marca de cada ligação:
 *   '-->'  X mexe em Y direto (algo que só chega a Y passando por X confirma)
 *   'o->'  X vem antes de Y; pode ser X ou algo que ninguém mede mexendo nos dois
 *   '<->'  os dois mexem juntos por causa de algo que ninguém mede
 *   'o-o'  no mesmo minuto, sem como saber quem foi primeiro
 *
 * Mesmo '-->' é o que os minutos mostram, não prova: no mapa do Cortex entra como correlação, e só um experimento
 * promove. Limiares (só acima de 90% é que faz efeito) não aparecem numa conta linear: cmi-knn.js procura à parte.
 *
 * Puro: roda num worker (electron/runtime/utility-tarefas.cjs).
 */
'use strict';

const { fdr, parCorr, postosNormais } = require('./parcorr.js');
const { limiares } = require('./cmi-knn.js');

const COND_MAX = 8; // condições por teste na primeira fase
const JUNTOS_MAX = 3; // condições do mesmo minuto por teste
const T_LIMIAR = 2000;
const id = (v, lag) => `${v}@${lag}`;

/** Os subconjuntos de `lista` com k elementos. */
function* escolhas(lista, k, de = 0, atual = []) {
  if (atual.length === k) { yield atual; return; }
  for (let i = de; i <= lista.length - (k - atual.length); i += 1) yield* escolhas(lista, k, i + 1, [...atual, lista[i]]);
}

/**
 * pcmci({ nomes, series, usar, tauMax, alfaPc, alfa, minN, limiar }) → { n, testes, ligacoes: [{ de, para, lag, r, p, q, n, marca, limiar? }] }
 * series: uma por nome, na mesma grade de tempo, com NaN onde faltou. usar: 0 nos instantes que não contam (a máscara).
 */
function pcmci({ nomes, series, usar = null, tauMax = 5, alfaPc = 0.05, alfa = 0.01, minN = 500, limiar = false } = {}) {
  const N = nomes.length;
  const z = series.map(postosNormais);
  const inicio = 2 * tauMax;
  const variaveis = nomes.map((_, i) => i);
  const vazio = { n: 0, testes: 0, ligacoes: [] };
  if (N < 2 || !z[0] || z[0].length < minN) return vazio;

  /** X[t−lag] ainda diz algo de Y[t] descontando `cond` ([[variável, lag]])? */
  const memo = new Map();
  function testar(x, lag, y, cond) {
    const chaves = [...new Set(cond.filter(([v, l]) => !(v === x && l === lag) && !(v === y && l === 0)).map(([v, l]) => id(v, l)))].sort((a, b) => (a < b ? -1 : 1));
    const chave = `${id(x, lag)}|${y}|${chaves.join()}`;
    if (!memo.has(chave)) {
      const z0 = chaves.map((c) => { const [v, l] = c.split('@').map(Number); return { s: z[v], lag: l }; });
      memo.set(chave, parCorr([{ s: z[x], lag }, { s: z[y], lag: 0 }, ...z0], { inicio, usar, minN }));
    }
    return memo.get(chave);
  }

  // ---------- 1. PC1: os pais de antes de cada medida ----------
  const pais = variaveis.map((y) => {
    let vivos = variaveis.flatMap((x) => Array.from({ length: tauMax }, (_, k) => ({ x, lag: k + 1, forca: Infinity })));
    for (let p = 0; p <= COND_MAX && p < vivos.length; p += 1) {
      const ordem = vivos;
      vivos = ordem.filter((c) => {
        const cond = ordem.filter((o) => o !== c).slice(0, p);
        const { r, p: chance } = testar(c.x, c.lag, y, cond.map((o) => [o.x, o.lag]));
        c.forca = Math.min(c.forca, Math.abs(r));
        return chance <= alfaPc;
      }).sort((a, b) => b.forca - a.forca);
    }
    return vivos.map((c) => [c.x, c.lag]);
  });
  const atrasados = (v, desvio) => pais[v].map(([u, l]) => [u, l + desvio]).filter(([, l]) => l <= inicio);

  // ---------- 2. MCI: descontando o passado dos dois, e o mesmo minuto ----------
  const juntos = variaveis.map((y) => new Set(variaveis.filter((x) => x !== y)));
  const separou = new Map(); // par sem ligação → o que do mesmo minuto o separou
  const vivas = new Map();
  for (const y of variaveis) {
    for (const [x, lag] of pais[y]) vivas.set(`${id(x, lag)}>${y}`, { x, lag, y, r: 1, p: 0, n: 0 });
    for (const x of variaveis) if (x < y) vivas.set(`${id(x, 0)}>${y}`, { x, lag: 0, y, r: 1, p: 0, n: 0 });
  }
  const passado = (x, lag, y) => [...pais[y].filter(([u, l]) => !(u === x && l === lag)), ...atrasados(x, lag)];
  function conferir(l, k, vizinhos) {
    // No mesmo minuto o par não tem lado: as condições podem vir da vizinhança de qualquer um dos dois.
    const lados = l.lag === 0 ? [[l.x, l.y], [l.y, l.x]] : [[l.x, l.y]];
    for (const [x, y] of lados) {
      for (const S of escolhas(vizinhos[y].filter((v) => v !== x || l.lag > 0), k)) {
        const res = testar(x, l.lag, y, [...passado(x, l.lag, y), ...S.map((v) => [v, 0])]);
        if (Math.abs(res.r) < Math.abs(l.r)) l.r = res.r;
        l.n = res.n;
        l.p = Math.max(l.p, res.p);
        if (res.p > alfa) { separou.set(`${id(l.x, l.lag)}>${l.y}`, S); return false; }
      }
    }
    return true;
  }
  for (let k = 0; k <= JUNTOS_MAX; k += 1) {
    const vizinhos = juntos.map((s) => [...s]); // a mesma vizinhança para o nível todo: a ordem dos testes não muda o resultado
    for (const [chave, l] of [...vivas]) {
      if (conferir(l, k, vizinhos)) continue;
      vivas.delete(chave);
      if (l.lag === 0) { juntos[l.x].delete(l.y); juntos[l.y].delete(l.x); }
    }
  }

  // ---------- 3. FDR ----------
  const testes = N * N * tauMax + (N * (N - 1)) / 2;
  const lista = [...vivas.values()];
  const qs = fdr(lista.map((l) => l.p), testes);
  lista.forEach((l, i) => { l.q = qs[i]; });
  const fortes = lista.filter((l) => l.q <= alfa);
  const ligadas = new Set(fortes.map((l) => `${id(l.x, l.lag)}>${l.y}`));
  const ligado = (x, lag, y) => ligadas.has(`${id(x, lag)}>${y}`) || (lag === 0 && ligadas.has(`${id(y, 0)}>${x}`));

  // ---------- 4. a direção ----------
  const setas = orientar({ fortes, variaveis, ligado, separou });
  /**
   * Algo (w) mexe em X. Se w só chega a Y passando por X, X mexe mesmo em Y. Se w não diz nada de Y até sabermos X, a
   * seta também entra em X por outro lado: alguém que ninguém mede mexe nos dois.
   */
  function marcaDe(x, lag, y) {
    let escondida = false;
    for (const [w, l] of pais[x]) {
      const longe = lag + l;
      if (w === y || longe > inicio || ligado(w, longe, y)) continue;
      const cond = [...pais[y].filter(([u, a]) => u !== x && !(u === w && a === longe)), ...atrasados(w, longe)];
      const sem = testar(w, longe, y, cond);
      const com = testar(w, longe, y, [...cond, [x, lag]]);
      if (sem.p <= alfa && com.p > alfaPc) return '-->';
      if (sem.p > alfaPc && com.p <= alfa / 10) escondida = true;
    }
    return escondida ? '<->' : 'o->';
  }
  const ligacoes = fortes.filter((l) => l.x !== l.y).map((l) => {
    const base = { r: arredondar(l.r), p: l.p, q: l.q, n: l.n };
    if (l.lag > 0) return { de: nomes[l.x], para: nomes[l.y], lag: l.lag, ...base, marca: marcaDe(l.x, l.lag, l.y) };
    const frente = setas.has(`${l.x}>${l.y}`);
    const volta = setas.has(`${l.y}>${l.x}`);
    const [de, para] = volta && !frente ? [l.y, l.x] : [l.x, l.y];
    const seta = frente || volta ? 'o->' : 'o-o';
    return { de: nomes[de], para: nomes[para], lag: 0, ...base, marca: frente && volta ? '<->' : seta };
  });
  const n = Math.max(0, ...lista.map((l) => l.n));

  // ---------- 5. limiares ----------
  if (limiar && n > T_LIMIAR) {
    const jaTem = (x, y) => ligacoes.some((l) => l.de === nomes[x] && l.para === nomes[y]);
    for (const l of limiares({ z, usar, inicio, tauMax, pais, jaTem })) ligacoes.push({ de: nomes[l.x], para: nomes[l.y], lag: l.lag, r: arredondar(l.r), p: l.p, q: l.q, n: l.n, marca: 'o->', limiar: true });
  }
  return { n, testes, ligacoes: ligacoes.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)) };
}

const arredondar = (r) => Math.round(r * 1000) / 1000;

/** As setas do mesmo minuto: colisores primeiro, depois as regras de Meek que não criam colisor novo nem volta. */
function orientar({ fortes, variaveis, ligado, separou }) {
  const setas = new Set();
  const pares = fortes.filter((l) => l.lag === 0);
  const vizinhos = (v) => pares.filter((l) => l.x === v || l.y === v).map((l) => (l.x === v ? l.y : l.x));
  const chegam = (v) => [...fortes.filter((l) => l.lag > 0 && l.y === v && l.x !== v).map((l) => [l.x, l.lag]), ...vizinhos(v).map((u) => [u, 0])];
  const separador = (x, lag, y) => separou.get(`${id(x, lag)}>${y}`) || (lag === 0 && separou.get(`${id(y, 0)}>${x}`)) || [];
  // X → Z o-o Y, com X e Y sem ligação: se não foi preciso saber Z para separar os dois, Z é o ponto de chegada.
  for (const m of variaveis) {
    for (const y of vizinhos(m)) {
      for (const [x, lag] of chegam(m)) {
        if (x === y || ligado(x, lag, y) || separador(x, lag, y).includes(m)) continue;
        setas.add(`${y}>${m}`);
        if (lag === 0) setas.add(`${x}>${m}`);
      }
    }
  }
  const solta = (a, b) => !setas.has(`${a}>${b}`) && !setas.has(`${b}>${a}`);
  const so = (a, b) => setas.has(`${a}>${b}`) && !setas.has(`${b}>${a}`);
  for (let mudou = true; mudou;) {
    mudou = false;
    for (const { x, y } of pares) {
      for (const [m, v] of [[x, y], [y, x]]) {
        if (!solta(m, v)) continue;
        const r1 = chegam(m).some(([u, lag]) => u !== v && !ligado(u, lag, v) && (lag > 0 || so(u, m)));
        const r2 = vizinhos(m).some((u) => so(m, u) && so(u, v));
        if (r1 || r2) { setas.add(`${m}>${v}`); mudou = true; }
      }
    }
  }
  return setas;
}

/**
 * Minutos guardados → grade de um valor por minuto. Minuto sem leitura fica NaN (nada é repetido para tapar buraco).
 * colunas: [{ col, nome, inverter }]. fora: [[de, até]] que não contam. Coluna quase vazia, parada ou igual a outra sai.
 */
function grade(linhas, colunas, { passoMs = 60000, fora = [], minimo = 500 } = {}) {
  const boas = (Array.isArray(linhas) ? linhas : []).filter((l) => l && Number.isFinite(l.t));
  if (!boas.length) return { nomes: [], series: [], usar: null };
  let [de, ate] = [Infinity, -Infinity];
  for (const l of boas) { de = Math.min(de, l.t); ate = Math.max(ate, l.t); }
  const casa = (t) => Math.round((t - de) / passoMs);
  const T = casa(ate) + 1;
  if (T > 200000) return { nomes: [], series: [], usar: null }; // relógio torto
  const usar = new Uint8Array(T).fill(1);
  for (const [a, b] of fora) usar.fill(0, Math.max(0, casa(a)), Math.max(0, casa(b) + 1));
  const nomes = [];
  const series = [];
  for (const { col, nome, inverter } of colunas) {
    const s = new Float64Array(T).fill(Number.NaN);
    const vistos = new Set();
    let n = 0;
    for (const l of boas) {
      if (typeof l[col] !== 'number' || !Number.isFinite(l[col])) continue;
      s[casa(l.t)] = inverter ? 1 - l[col] : l[col];
      n += 1;
      if (vistos.size < 5) vistos.add(l[col]);
    }
    if (n < minimo || vistos.size < 5) continue;
    if (series.some((o) => iguais(o, s))) continue; // no Windows, a temperatura geral costuma ser a do processador
    nomes.push(nome);
    series.push(s);
  }
  return { nomes, series, usar };
}
function iguais(a, b) {
  let n = 0;
  let mesmos = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    n += 1;
    if (Math.abs(a[i] - b[i]) < 0.11) mesmos += 1;
  }
  return n > 0 && mesmos / n > 0.98;
}

module.exports = { T_LIMIAR, grade, pcmci };
