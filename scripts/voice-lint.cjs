/*
 * A lente de voz (0.11.19, item 41), no espírito do Vale: o app fala como o Cortex, não como propaganda nem como robô.
 * Lê os textos dos 10 idiomas e acusa duas coisas, pelas listas de scripts/voice-lint-regras.json:
 *  - cliche: frase feita de propaganda ("desbloqueie o potencial", "seamless", "最先端");
 *  - meta: o texto falando de si como IA ("como modelo de linguagem", "I hope this helps").
 * O pt-BR se corrige à mão; nos outros idiomas quem corrige é o robô: scripts/i18n-sync-core.cjs usa a mesma lista, recusa a
 * tradução que caiu nela e pede outra.
 *
 * node scripts/voice-lint.cjs -> sai com 1 se achou algo.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const REGRAS = require('./voice-lint-regras.json');

const montadas = Object.fromEntries(Object.entries(REGRAS).map(([lang, tipos]) => [
  lang, Object.entries(tipos).flatMap(([tipo, lista]) => lista.map((r) => ({ tipo, re: new RegExp(r, 'iu') })))
]));

/** Os trechos ruins de um texto: [{ tipo, trecho }]. */
function acusar(lang, texto) {
  return (montadas[lang] || []).map(({ tipo, re }) => ({ tipo, trecho: re.exec(String(texto))?.[0] })).filter((x) => x.trecho);
}

/** Todos os textos de locales/: [{ lang, arquivo, chave, tipo, trecho }]. */
function conferir(dir) {
  const achados = [];
  for (const lang of Object.keys(REGRAS)) {
    for (const arquivo of fs.readdirSync(path.join(dir, lang)).filter((f) => f.endsWith('.json')).sort((a, b) => a.localeCompare(b))) {
      const textos = JSON.parse(fs.readFileSync(path.join(dir, lang, arquivo), 'utf8'));
      for (const [chave, texto] of Object.entries(textos)) for (const x of acusar(lang, texto)) achados.push({ lang, arquivo, chave, ...x });
    }
  }
  return achados;
}

if (require.main === module) {
  const achados = conferir(path.join(__dirname, '..', 'locales'));
  for (const a of achados) console.log(`${a.lang}/${a.arquivo}  ${a.chave}  ${a.tipo}: "${a.trecho}"`);
  console.log(achados.length ? `${achados.length} trechos fora da voz do Cortex.` : `Voz limpa nos ${Object.keys(REGRAS).length} idiomas.`);
  process.exitCode = achados.length ? 1 : 0;
}

module.exports = { REGRAS, acusar, conferir };
