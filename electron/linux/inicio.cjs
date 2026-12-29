/*
 * Início do PC no Linux (v0.11.21, item 14): quanto o último início levou, por etapa, e quem segurou de verdade. A lista
 * do `systemd-analyze blame` engana, porque os serviços abrem ao mesmo tempo; o Nexo usa a corrente (`critical-chain`),
 * que só tem quem fez os outros esperarem. É só leitura: serviço do sistema não é programa parado, e quem decide desligar
 * é a pessoa.
 *
 *   createInicioLinux({ run, achar }).ver() → { totalMs, partes: [{ id, ms }], seguraram: [{ nome, ms }] } ou null
 */
'use strict';
const { linuxTool } = require('../system-path.cjs');

const PRAZO_MS = 10000;
const SEGUROU_MS = 500;
const MAX = 4;
const PARTES = ['firmware', 'loader', 'kernel', 'initrd', 'userspace'];
const EM_MS = { min: 60000, s: 1000, ms: 1 };

/** "1min 2.345s", "523ms" → ms; o que não é tempo, 0. */
const duracao = (texto) => Math.round([...String(texto).matchAll(/(?<![\d.])([\d.]{1,12})(min|ms|s)\b/g)].reduce((soma, [, n, unidade]) => soma + Number(n) * EM_MS[unidade], 0));

/** "Startup finished in 5.2s (firmware) + ... = 18.9s" */
function interpretarTempo(texto) {
  const linha = /^Startup finished in (.+)$/m.exec(String(texto))?.[1];
  if (!linha) return null;
  const [etapas, total] = linha.split('=');
  const partes = etapas.split('+').flatMap((pedaco) => {
    const id = PARTES.find((parte) => pedaco.includes(`(${parte})`));
    return id ? [{ id, ms: duracao(pedaco) }] : [];
  });
  return partes.length ? { totalMs: duracao(total) || partes.reduce((soma, p) => soma + p.ms, 0), partes } : null;
}
/** "  └─docker.service @4.1s +2.5s" → quem levou tempo, do maior para o menor. */
const interpretarCorrente = (texto) => String(texto).split('\n').flatMap((linha) => {
  const [comeco, quando = ''] = linha.split(' @');
  const unidade = comeco.replace(/^[^\w.\\-]+/, ''); // sem o desenho da árvore
  const ms = duracao(quando.split(' +')[1] || '');
  return unidade && ms >= SEGUROU_MS ? [{ unidade, ms }] : [];
}).sort((a, b) => b.ms - a.ms).slice(0, MAX);
/** `systemctl show -p Id -p Description` → Map(unidade → descrição). */
const interpretarNomes = (texto) => new Map(String(texto).split(/\n\s*\n/).map((bloco) => [/^Id=(.+)$/m.exec(bloco)?.[1], /^Description=(.+)$/m.exec(bloco)?.[1]]));

function createInicioLinux({ run, achar = linuxTool }) {
  const saida = async (nome, args) => {
    const programa = achar(nome);
    const r = programa ? await run(programa, args, PRAZO_MS) : { code: -1 };
    return r.code === 0 ? r.stdout : '';
  };
  let lido = null; // o início não muda enquanto o PC está ligado
  async function ver() {
    if (lido) return lido;
    const tempo = interpretarTempo(await saida('systemd-analyze', ['time']));
    if (!tempo) return null; // sem systemd, ou o início ainda não acabou
    const corrente = interpretarCorrente(await saida('systemd-analyze', ['critical-chain', '--no-pager']));
    const nomes = corrente.length ? interpretarNomes(await saida('systemctl', ['show', '-p', 'Id', '-p', 'Description', '--', ...corrente.map((c) => c.unidade)])) : new Map();
    lido = { ...tempo, seguraram: corrente.map(({ unidade, ms }) => ({ nome: (nomes.get(unidade) || unidade).slice(0, 80), ms })) };
    return lido;
  }
  return { ver };
}

module.exports = { createInicioLinux, duracao, interpretarCorrente, interpretarNomes, interpretarTempo };
