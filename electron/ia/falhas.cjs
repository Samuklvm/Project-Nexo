/*
 * As frases de erro da IA, no idioma da tela (0.11.18, item 41). O texto mora só em locales/pt-BR/system.json
 * ("system.ia.falha.*"); sem tradutor (testes), sai em português.
 *
 * criarFalhas(tr) -> { frase(id, vars), falha(id, vars, kind) } — falha devolve um Error com .kind, que é o que o
 * resto do Nexo usa para decidir; a frase é só para a pessoa ler.
 */
const PT = require('../../locales/pt-BR/system.json');

const preencher = (texto, vars) => String(texto).replace(/\{(\w+)\}/g, (inteiro, nome) => (vars && nome in vars ? String(vars[nome]) : inteiro));

function criarFalhas(tr) {
  const frase = (id, vars = null) => {
    const chave = `system.ia.falha.${id}`;
    return tr(chave, vars, preencher(PT[chave] ?? id, vars));
  };
  const falha = (id, vars = null, kind = 'erro') => Object.assign(new Error(frase(id, vars)), { kind });
  return { frase, falha };
}

module.exports = { criarFalhas };
