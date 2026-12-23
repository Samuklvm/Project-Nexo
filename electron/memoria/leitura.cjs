/*
 * A memória do PC e os programas que mais têm (v0.11.20, item 65), no mesmo formato nos dois sistemas:
 *   { memoria: { total, livre, espera, modificada, prometida, limite }, programas: [{ pid, nome, inicio, itens, propria, desenho, janelas, maxItens }] }
 * Tudo em bytes; null = não deu para ler.
 *
 *   doColetor(stdout)        → a linha de "Nexo.SensorHost.exe --memory-map" (sensor-host/MemoriaDoPc.cs), conferida
 *   createLinux({ fs })()    → o mesmo por /proc, sem root: dos programas dos outros só a memória aparece
 */
'use strict';

const KB = 1024;
const MAX = 80;
const MUITA_MEMORIA = 200 * KB * KB;
const MUITOS_ITENS = 300;
const numero = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

function doColetor(stdout) {
  let lido;
  try { lido = JSON.parse(String(stdout)); } catch { return null; }
  if (!Array.isArray(lido?.programas)) return null;
  const memoria = Object.fromEntries(['total', 'livre', 'espera', 'modificada', 'prometida', 'limite'].map((campo) => [campo, numero(lido.memoria?.[campo])]));
  const programas = lido.programas.slice(0, MAX).filter((p) => Number.isInteger(p?.pid) && typeof p.nome === 'string').map((p) => ({
    pid: p.pid, nome: p.nome.replaceAll(/\p{Cc}+/gu, ' ').slice(0, 60), inicio: String(p.inicio), itens: numero(p.itens), propria: numero(p.propria), desenho: numero(p.desenho), janelas: numero(p.janelas), maxItens: null
  }));
  return { memoria, programas };
}

const campos = (texto) => Object.fromEntries([...String(texto).matchAll(/^(\w+):[ \t]+(\d+) kB$/gm)].map(([, nome, kb]) => [nome, Number(kb) * KB]));

function createLinux({ fs, raiz = '/proc' }) {
  const ler = (...partes) => fs.readFile([raiz, ...partes].join('/'), 'utf8').catch(() => '');
  async function programa(pid) {
    const [estado, stat] = await Promise.all([ler(pid, 'status'), ler(pid, 'stat')]);
    const m = campos(estado);
    if (m.RssAnon === undefined) return null; // do núcleo do sistema, ou já fechou
    const depois = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const itens = await fs.readdir(`${raiz}/${pid}/fd`).then((lista) => lista.length, () => null);
    const propria = m.RssAnon + (m.VmSwap || 0);
    if (propria < MUITA_MEMORIA && (itens ?? 0) < MUITOS_ITENS) return null;
    const teto = itens === null ? null : Number(/^Max open files\s{1,40}(\d+)/m.exec(await ler(pid, 'limits'))?.[1]) || null;
    return { pid: Number(pid), nome: /^Name:\t(\S.*)$/m.exec(estado)?.[1] || '', inicio: depois[19] || '0', itens, propria, desenho: null, janelas: null, maxItens: teto };
  }
  return async function linux() {
    const m = campos(await ler('meminfo'));
    const pids = (await fs.readdir(raiz).catch(() => [])).filter((nome) => /^\d+$/.test(nome));
    const programas = [];
    // De vinte em vinte: um PC com milhares de programas não pode esgotar os arquivos abertos do Nexo.
    for (let i = 0; i < pids.length; i += 20) programas.push(...(await Promise.all(pids.slice(i, i + 20).map(programa))).filter(Boolean)); // NOSONAR: em lotes, de propósito
    return {
      memoria: { total: numero(m.MemTotal), livre: numero(m.MemFree), espera: numero((m.Cached || 0) + (m.SReclaimable || 0)), modificada: numero(m.Dirty), prometida: numero(m.Committed_AS), limite: numero(m.CommitLimit) },
      programas: programas.sort((a, b) => b.propria - a.propria).slice(0, MAX)
    };
  };
}

module.exports = { createLinux, doColetor };
