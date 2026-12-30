/*
 * Flags do app no próprio PC (v0.11.18, item 28): kill switches booleanos. O padrão de cada chave muda, nesta ordem, pelas
 * regras do painel (remotas, flags-remotas.cjs), por `flags.json`, por "flags" no `nexo-settings.json` e por `--nexo-flag=chave` / `--nexo-flag=chave=0` na linha de comando
 * (a linha de comando vence sempre).
 *
 * O que a pessoa escolheu neste PC vence sempre o que vem de fora: remotas() só mexe nas chaves que ela não definiu, e
 * uma regra que some do painel devolve a chave ao padrão. Chave desconhecida é ignorada; valor que não é booleano também. Quem usa a flag lê valor() na hora, então
 * mudar uma chave com o app aberto (aplicar, remotas) vale na mesma hora.
 *
 *   createFlagsLocais({ arquivo, ajustes, argv, padroes, lerArquivo, aoMudar })
 *     → { valor(chave), todas(), aplicar(obj), remotas(obj) }
 */
'use strict';

const fs = require('node:fs');

const PADROES = Object.freeze({
  // Motor RAGE (18.1c): tarefas pesadas num utilityProcess, com canal direto para a tela. O Cortex e a
  // memória dele (memoria.db) também vão para lá. Desligada até ser conferida num Windows de verdade; ligue com
  // --nexo-flag=app.utilityWorker para testar.
  'app.utilityWorker': false,
  // O Cortex mudar coisas no PC pela conversa (abrir programa, plano de energia, volume…). Ler continua valendo.
  'ia.ferramentas': true,
  // Sync 2.0 sozinho: a nuvem a cada 5 min e a rede local a cada 2 min. O botão "Sincronizar agora" continua valendo.
  'sync.automatico': true,
  'sync.lan': true,
  // As marcas da Caixa-Preta (0.11.20): o que o sistema fez no instante da travada. Desligada, volta ao coletor leve.
  'telemetry.etwStutterRing': true,
  // O coletor de sensores mandar só os números depois da primeira leitura (0.11.20). Desligada, volta ao JSON inteiro.
  'telemetry.canalBinario': true,
  // A lista compartilhada de drivers (0.11.21): receber os avisos e, com a telemetria ligada, mandar como cada um se saiu.
  'drivers.malha': true
});

function booleano(texto) {
  if (texto === undefined || texto === '' || texto === '1' || texto === 'true' || texto === 'on') return true;
  if (texto === '0' || texto === 'false' || texto === 'off') return false;
  return null;
}

/** Só as chaves conhecidas e booleanas de um objeto (o que pode ir para o nexo-settings.json). */
function limpar(obj, padroes = PADROES) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  return Object.fromEntries(Object.entries(obj).filter(([chave, v]) => Object.hasOwn(padroes, chave) && typeof v === 'boolean'));
}

function createFlagsLocais({ arquivo = null, ajustes = null, argv = [], padroes = PADROES, lerArquivo = (f) => fs.readFileSync(f, 'utf8'), aoMudar = () => {} } = {}) {
  const valores = { ...padroes };
  const fixas = new Set(); // vieram da linha de comando: nada muda até o app fechar
  const pessoais = new Set(); // a pessoa definiu neste PC: as regras de fora não mexem
  const conhecida = (chave) => Object.hasOwn(padroes, chave);

  function mudar(novos) {
    const mudou = [];
    for (const [chave, v] of Object.entries(novos)) {
      if (fixas.has(chave) || valores[chave] === v) continue;
      valores[chave] = v;
      mudou.push(chave);
    }
    if (mudou.length) aoMudar(mudou);
  }
  function aplicar(obj) {
    const novos = limpar(obj, padroes);
    for (const chave of Object.keys(novos)) pessoais.add(chave);
    mudar(novos);
  }
  /** As regras do painel já decididas para este PC. */
  function remotas(obj) {
    const novos = { ...padroes, ...limpar(obj, padroes) };
    for (const chave of pessoais) delete novos[chave];
    mudar(novos);
  }
  function ler(origem, pegar) {
    const caminho = typeof origem === 'function' ? origem() : origem;
    if (!caminho) return;
    try {
      const lidos = limpar(pegar(JSON.parse(lerArquivo(caminho))), padroes);
      for (const chave of Object.keys(lidos)) pessoais.add(chave);
      Object.assign(valores, lidos);
    } catch { /* sem arquivo = padrões */ }
  }
  ler(arquivo, (obj) => obj);
  ler(ajustes, (obj) => obj?.flags);

  for (const arg of argv) {
    if (typeof arg !== 'string' || !arg.startsWith('--nexo-flag=')) continue;
    const resto = arg.slice('--nexo-flag='.length);
    const igual = resto.indexOf('=');
    const chave = igual < 0 ? resto : resto.slice(0, igual);
    const v = booleano(igual < 0 ? undefined : resto.slice(igual + 1));
    if (conhecida(chave) && v !== null) { valores[chave] = v; fixas.add(chave); }
  }

  return { valor: (chave) => valores[chave] === true, todas: () => ({ ...valores }), aplicar, remotas };
}

module.exports = { PADROES, createFlagsLocais, limpar };
