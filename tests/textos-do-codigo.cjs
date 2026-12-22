/*
 * Os textos entre aspas de um arquivo JavaScript, com a linha de cada um: { linha, texto }. Pula comentário e expressão
 * regular; um template vira os pedaços entre as lacunas (e o que há dentro das lacunas também é lido). Serve só aos
 * testes que procuram texto fixo no código; não é um interpretador completo.
 */
'use strict';

const ANTES_DE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield))\s*$/;
const ESCAPES = { n: '\n', r: '\r', t: '\t' };

function textosDoCodigo(codigo) {
  const achados = [];
  let i = 0;
  let linha = 1;
  let antes = ''; // o último trecho de código, para saber se uma barra abre expressão regular
  const anda = (n = 1) => { for (let k = 0; k < n; k += 1) { if (codigo[i] === '\n') linha += 1; i += 1; } };
  const guarda = (texto, onde) => { if (texto.trim()) achados.push({ linha: onde, texto }); antes = 'x'; };

  function aspas(fim) {
    const onde = linha;
    let texto = '';
    anda();
    while (i < codigo.length && codigo[i] !== fim) { if (codigo[i] === '\\') { texto += ESCAPES[codigo[i + 1]] ?? codigo[i + 1]; anda(2); } else { texto += codigo[i]; anda(); } }
    anda();
    guarda(texto, onde);
  }
  function regex() {
    let classe = false;
    anda();
    while (i < codigo.length && (classe || codigo[i] !== '/')) {
      if (codigo[i] === '\\') anda();
      else if (codigo[i] === '[') classe = true;
      else if (codigo[i] === ']') classe = false;
      anda();
    }
    anda();
    antes = 'x';
  }
  function template() {
    let onde = linha;
    let texto = '';
    anda();
    while (i < codigo.length && codigo[i] !== '`') {
      if (codigo[i] === '\\') { texto += ESCAPES[codigo[i + 1]] ?? codigo[i + 1]; anda(2); } else if (codigo.startsWith('${', i)) {
        guarda(texto, onde);
        texto = '';
        anda(2);
        antes = '(';
        trecho(true);
        onde = linha;
      } else { texto += codigo[i]; anda(); }
    }
    anda();
    guarda(texto, onde);
  }
  /** Lê código até o fim do arquivo ou, dentro de uma lacuna de template, até a chave que a fecha. */
  function trecho(lacuna) {
    let abertas = 0;
    while (i < codigo.length) {
      const c = codigo[i];
      if (codigo.startsWith('//', i)) while (i < codigo.length && codigo[i] !== '\n') anda();
      else if (codigo.startsWith('/*', i)) { while (i < codigo.length && !codigo.startsWith('*/', i)) anda(); anda(2); } else if (c === "'" || c === '"') aspas(c);
      else if (c === '`') template();
      else if (c === '/' && ANTES_DE_REGEX.test(antes)) regex();
      else {
        if (c === '{') abertas += 1;
        if (c === '}') { if (lacuna && abertas === 0) { anda(); return; } abertas -= 1; }
        antes = `${antes}${c}`.slice(-12);
        anda();
      }
    }
  }
  if (codigo.startsWith('#!')) while (i < codigo.length && codigo[i] !== '\n') anda();
  trecho(false);
  return achados;
}

module.exports = { textosDoCodigo };
