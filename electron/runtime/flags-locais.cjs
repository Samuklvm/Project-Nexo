/*
 * Flags do app no próprio PC (v0.11.18): o padrão de cada chave, mudado por `flags.json` na pasta de dados do Nexo ou
 * por `--nexo-flag=chave` / `--nexo-flag=chave=0` na linha de comando (a linha de comando vence o arquivo).
 *
 * É a mesma forma das flags remotas do servidor (/v1/flags, 0.11.17): quando o app passar a buscá-las, elas entram
 * por aplicar() por cima do arquivo. Chave desconhecida é ignorada; valor que não é booleano também.
 *
 *   createFlagsLocais({ arquivo, argv, padroes, lerArquivo }) → { valor(chave), todas(), aplicar(obj) }
 */
'use strict';

const fs = require('node:fs');

const PADROES = Object.freeze({
  // Motor RAGE (18.1c): tarefas pesadas num utilityProcess, com canal direto para a tela. Desligada até a 18.2
  // mover o SQLite para lá; ligue com --nexo-flag=app.utilityWorker para testar.
  'app.utilityWorker': false
});

function booleano(texto) {
  if (texto === undefined || texto === '' || texto === '1' || texto === 'true' || texto === 'on') return true;
  if (texto === '0' || texto === 'false' || texto === 'off') return false;
  return null;
}

function createFlagsLocais({ arquivo = null, argv = [], padroes = PADROES, lerArquivo = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  const valores = { ...padroes };
  const conhecida = (chave) => Object.hasOwn(padroes, chave);

  function aplicar(obj) {
    if (!obj || typeof obj !== 'object') return;
    for (const [chave, v] of Object.entries(obj)) if (conhecida(chave) && typeof v === 'boolean') valores[chave] = v;
  }

  const caminho = typeof arquivo === 'function' ? arquivo() : arquivo;
  if (caminho) { try { aplicar(JSON.parse(lerArquivo(caminho))); } catch { /* sem arquivo = padrões */ } }

  for (const arg of argv) {
    if (typeof arg !== 'string' || !arg.startsWith('--nexo-flag=')) continue;
    const resto = arg.slice('--nexo-flag='.length);
    const igual = resto.indexOf('=');
    const chave = igual < 0 ? resto : resto.slice(0, igual);
    const v = booleano(igual < 0 ? undefined : resto.slice(igual + 1));
    if (conhecida(chave) && v !== null) valores[chave] = v;
  }

  return { valor: (chave) => valores[chave] === true, todas: () => ({ ...valores }), aplicar };
}

module.exports = { PADROES, createFlagsLocais };
