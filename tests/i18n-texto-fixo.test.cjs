/*
 * Item 41 (0.11.18): nenhum texto novo pode nascer fixo em português no código. O português mora só em locales/pt-BR e
 * chega à tela por t(), tr ou data-i18n. O que ainda está em português no código está contado em
 * tests/i18n-texto-fixo.json, arquivo por arquivo, com o motivo: instrução para a IA, registro de erros (o painel é em
 * português), nome próprio, script ou reserva de quando o idioma ainda não carregou.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { textosDoCodigo } = require('./textos-do-codigo.cjs');

const RAIZ = path.join(__dirname, '..');
const PERMITIDOS = require('./i18n-texto-fixo.json');
/** ia: instrução para o modelo; registro: vai só para o registro de erros; nome: nome próprio ou valor comparado; */
/** script: PowerShell ou shader; reserva: segundo argumento de t(); interno: só quem programa vê. */
const MOTIVOS = new Set(['ia', 'registro', 'nome', 'script', 'reserva', 'interno']);
const PORTUGUES = /[áéíóúãõçâêôàÁÉÍÓÚÃÕÇÂÊÔÀ]|(^|[^\p{L}])(não|você|para|com|dos|uma|pelo|pela|seu|sua|este|esta|da)(?=[^\p{L}]|$)/iu;

function arquivos(pasta) {
  return fs.readdirSync(path.join(RAIZ, pasta), { withFileTypes: true }).flatMap((e) => {
    const nome = `${pasta}/${e.name}`;
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'vendor' ? [] : arquivos(nome);
    return /\.c?js$/.test(e.name) ? [nome] : [];
  });
}

/** Textos com mais de uma palavra em português dentro do código (comentário não conta). */
function textosFixos(codigo) {
  return textosDoCodigo(codigo).filter(({ texto }) => /\s/.test(texto.trim()) && PORTUGUES.test(texto))
    .map(({ linha, texto }) => `linha ${linha}: ${texto.trim().replace(/\s+/g, ' ').slice(0, 100)}`);
}

/** Texto que é o rótulo de um elemento: >Texto< ou aria-label="Texto" dentro de um template. */
function rotulosFixos(codigo) {
  const achados = [];
  codigo.split('\n').forEach((linha, i) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(linha)) return;
    for (const m of linha.matchAll(/\b(?:aria-label|title|placeholder|alt)="(?=[^"$]*\p{L}{3})([^"$<]*[^\s"$<])/gu)) if (PORTUGUES.test(m[1])) achados.push(`linha ${i + 1}: ${m[1]}`);
  });
  return achados;
}

test('i18n: nenhum texto fixo novo em português no código', () => {
  const problemas = [];
  const lista = [...arquivos('src'), ...arquivos('electron'), 'app.js', 'main.cjs', 'preload.cjs'];
  for (const arquivo of lista) {
    const codigo = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
    const achados = textosFixos(codigo);
    const [permitido = 0] = PERMITIDOS[arquivo] || [];
    if (achados.length > permitido) problemas.push(`${arquivo}: ${achados.length} textos fixos, ${permitido} permitidos. Leve o texto novo para locales/pt-BR:\n    ${achados.join('\n    ')}`);
    if (achados.length < permitido) problemas.push(`${arquivo}: agora só tem ${achados.length}; baixe o número em tests/i18n-texto-fixo.json (está ${permitido}).`);
    for (const rotulo of rotulosFixos(codigo)) problemas.push(`${arquivo}: rótulo fixo na ${rotulo}`);
  }
  for (const arquivo of Object.keys(PERMITIDOS)) if (!lista.includes(arquivo)) problemas.push(`${arquivo} não existe mais; tire de tests/i18n-texto-fixo.json.`);
  assert.deepEqual(problemas, [], `\n${problemas.join('\n')}`);
});

test('i18n: cada exceção diz o motivo', () => {
  for (const [arquivo, [quantos, motivo]] of Object.entries(PERMITIDOS)) {
    assert.ok(Number.isInteger(quantos) && quantos > 0, arquivo);
    assert.ok(MOTIVOS.has(motivo), `${arquivo}: motivo "${motivo}" desconhecido`);
  }
});
test('i18n: o detector acha texto, rótulo e deixa passar chave e comentário', () => {
  assert.equal(textosFixos("const a = 'Não consegui abrir';").length, 1);
  assert.equal(textosFixos('const a = `Faltam ${n} para o fim`;').length, 1);
  assert.equal(textosFixos("const a = t('comum.naoConsegui'); // Não consegui abrir").length, 0);
  assert.equal(rotulosFixos('x = `<i aria-label="Uso de vídeo">`;').length, 1);
  assert.equal(rotulosFixos('x = `<i aria-label="${t(\'a.b\')}">`;').length, 0);
});

/** Toda chave escrita por inteiro num t()/tp()/tr() existe em pt-BR (uma chave errada mostraria "a.b.c" na tela). */
test('i18n: toda chave escrita no código existe em pt-BR', () => {
  const pt = Object.assign({}, ...['common', 'settings', 'cortex', 'lab', 'imunidade', 'system'].map((ns) => JSON.parse(fs.readFileSync(path.join(RAIZ, 'locales/pt-BR', `${ns}.json`), 'utf8'))));
  // Algumas partes põem o começo da chave sozinhas (t('btn.abrir') vira 'cortex.conversa.btn.abrir'): vale o final.
  const existe = (chave) => chave in pt || Object.keys(pt).some((k) => k.endsWith(`.${chave}`));
  const faltam = [];
  for (const arquivo of [...arquivos('src'), ...arquivos('electron'), 'app.js', 'main.cjs']) {
    const codigo = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
    for (const m of codigo.matchAll(/(?<![\w$])(t|tp|txt|txp|NexoI18n\.t|nx\.tr|tr)\('([a-z][\w-]*(?:\.[\w-]+)+)'/g)) {
      const plural = m[1] === 'tp' || m[1] === 'txp';
      if (!(plural ? existe(`${m[2]}_one`) && existe(`${m[2]}_other`) : existe(m[2]))) faltam.push(`${arquivo}: ${m[2]}`);
    }
  }
  assert.deepEqual([...new Set(faltam)], []);
});
