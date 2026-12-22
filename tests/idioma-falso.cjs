// Um idioma de mentira para os testes: cada texto vira "‹chave›", para ver de onde a frase saiu sem depender da tradução.
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../src/i18n.js');

const pasta = path.join(__dirname, '..', 'locales', 'pt-BR');
const CHAVES = I18n.NAMESPACES.flatMap((ns) => Object.keys(JSON.parse(fs.readFileSync(path.join(pasta, `${ns}.json`), 'utf8'))));

function comIdiomaFalso(fn) {
  const tabela = I18n.MESSAGES.en;
  const antes = { ...tabela };
  const voltar = () => {
    I18n.setLanguage('pt-BR');
    for (const chave of CHAVES) { if (chave in antes) tabela[chave] = antes[chave]; else delete tabela[chave]; }
  };
  for (const chave of CHAVES) tabela[chave] = `‹${chave}›`;
  I18n.setLanguage('en');
  let saida;
  try { saida = fn(); } catch (erro) { voltar(); throw erro; }
  if (saida && typeof saida.then === 'function') return saida.finally(voltar);
  voltar();
  return saida;
}

module.exports = { comIdiomaFalso, CHAVES };
