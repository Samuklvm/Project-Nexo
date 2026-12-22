#!/usr/bin/env node
/*
 * Guarda de tamanho (Fim dos Monólitos, v0.11.17 item 1). Roda antes da suíte no `npm test`.
 *
 *  - Recomendado: 150 a 350 linhas por arquivo, uma responsabilidade por arquivo.
 *  - Acima de 350: aviso (o arquivo está pedindo para ser dividido).
 *  - Acima de 450: falha, para qualquer arquivo novo.
 *  - Os arquivos que já passavam de 450 quando a guarda nasceu ficam em scripts/check-size-baseline.json com o tamanho
 *    daquele dia. Eles não podem crescer (falha se crescerem) e saem da lista quando forem divididos.
 *
 * Uso:
 *   node scripts/check-size.cjs            confere (sai com 1 se algo falhar)
 *   node scripts/check-size.cjs --update   regrava a lista com os tamanhos atuais (só diminui: nunca aceita crescer)
 *   node scripts/check-size.cjs --json     a mesma conferência, em JSON (para o CI e para os testes)
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'check-size-baseline.json');
const WARN = 350;
const MAX = 450;
const EXT = /\.(?:c|m)?js$/;
// Código de terceiros, gerado ou baixado: fora da conta.
const SKIP_DIRS = new Set(['node_modules', 'third-party', 'dist', 'out', 'publish', 'bin', 'obj', '.git', '.claude', 'coverage']);

/** Todos os arquivos de código do projeto (caminho com "/" a partir da raiz). */
function listCode(dir = ROOT, base = '') {
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...listCode(path.join(dir, entry.name), rel));
    } else if (EXT.test(entry.name)) out.push(rel);
  }
  return out.sort(byCodePoint);
}

/** Ordem estável por código de caractere, igual em qualquer máquina (sem depender do idioma do sistema). */
function byCodePoint(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Linhas de um texto, como o `wc -l` conta mais a última linha sem quebra (CRLF ou LF). */
function countLines(text) {
  if (!text) return 0;
  const breaks = (text.match(/\n/g) || []).length;
  return text.endsWith('\n') ? breaks : breaks + 1;
}

function readBaseline(file = BASELINE) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw.files === 'object' && raw.files ? raw.files : {};
  } catch { return {}; }
}

/**
 * A conferência. sizes: { arquivo: linhas }; baseline: { arquivo: linhas do dia em que entrou na lista }.
 * -> { errors: [{ file, lines, limit, reason }], warnings: [...], stale: [arquivos da lista que já podem sair] }
 */
function check(sizes, baseline) {
  const errors = [];
  const warnings = [];
  const stale = [];
  for (const [file, lines] of Object.entries(sizes)) {
    const legacy = Object.hasOwn(baseline, file) ? Number(baseline[file]) : null;
    if (legacy !== null) {
      if (lines > legacy) errors.push({ file, lines, limit: legacy, reason: 'cresceu' });
      else if (lines <= MAX) stale.push(file);
      else warnings.push({ file, lines, limit: legacy, reason: 'legado' });
    } else if (lines > MAX) errors.push({ file, lines, limit: MAX, reason: 'novo-acima-do-teto' });
    else if (lines > WARN) warnings.push({ file, lines, limit: WARN, reason: 'acima-do-recomendado' });
  }
  for (const file of Object.keys(baseline)) if (!Object.hasOwn(sizes, file)) stale.push(file);
  return { errors, warnings, stale: stale.toSorted(byCodePoint) };
}

function measure(files = listCode()) {
  return Object.fromEntries(files.map((file) => [file, countLines(fs.readFileSync(path.join(ROOT, file), 'utf8'))]));
}

/** Nova lista: só os que ainda passam de 450, nunca com um número maior que o de antes. */
function nextBaseline(sizes, baseline) {
  const files = {};
  for (const [file, lines] of Object.entries(sizes)) {
    if (lines <= MAX) continue;
    const legacy = Object.hasOwn(baseline, file) ? Number(baseline[file]) : null;
    files[file] = legacy === null ? lines : Math.min(lines, legacy);
  }
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

function main(argv = process.argv.slice(2)) {
  const sizes = measure();
  const baseline = readBaseline();
  if (argv.includes('--update')) {
    const files = nextBaseline(sizes, baseline);
    const note = 'Arquivos que já passavam de 450 linhas quando a guarda nasceu (v0.11.17). Não podem crescer; saem daqui quando forem divididos. Regere com: node scripts/check-size.cjs --update';
    fs.writeFileSync(BASELINE, `${JSON.stringify({ note, max: MAX, warn: WARN, files }, null, 2)}\n`);
    console.log(`check-size: lista regravada (${Object.keys(files).length} arquivos legados).`);
    return 0;
  }
  const result = check(sizes, baseline);
  if (argv.includes('--json')) { console.log(JSON.stringify(result)); return result.errors.length ? 1 : 0; }
  const over = result.warnings.filter((w) => w.reason === 'acima-do-recomendado');
  if (over.length) console.log(`check-size: ${over.length} arquivo(s) acima de ${WARN} linhas (recomendado: até ${WARN}):\n${over.map((w) => `  ${w.file}: ${w.lines}`).join('\n')}`);
  if (result.stale.length) console.log(`check-size: já podem sair da lista de legados (rode com --update):\n${result.stale.map((f) => `  ${f}`).join('\n')}`);
  if (result.errors.length) {
    console.error(`check-size: FALHOU\n${result.errors.map((e) => (e.reason === 'cresceu'
      ? `  ${e.file}: ${e.lines} linhas (era ${e.limit}). Arquivo legado não pode crescer: divida antes de acrescentar.`
      : `  ${e.file}: ${e.lines} linhas (teto ${MAX}). Divida em módulos por responsabilidade.`)).join('\n')}`);
    return 1;
  }
  console.log(`check-size: ok (${Object.keys(sizes).length} arquivos; teto ${MAX}, ${Object.keys(baseline).length} legados sem crescer).`);
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { check, countLines, listCode, measure, nextBaseline, readBaseline, WARN, MAX };
