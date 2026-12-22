/*
 * Raio-X em qualquer idioma (item 41, parte 2): o catálogo não guarda frase, os textos nascem de locales na hora da
 * leitura e acompanham a troca de idioma, sem mudar chave de registro, valor nem a opção reconhecida.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../src/i18n.js');
const Scan = require('../electron/system-scan.cjs');
const DeepLab = require('../electron/deep-lab.cjs');
const Reinicio = require('../src/cortex/reinicio.cjs');
const PT = require('../locales/pt-BR/system.json');
const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/** Um idioma de mentira: cada texto vira "‹chave›", para ver de onde cada frase saiu sem depender da tradução. */
function comIdiomaFalso(fn) {
  const tabela = I18n.MESSAGES.en;
  const antes = { ...tabela };
  for (const chave of Object.keys(PT)) tabela[chave] = `‹${chave}›`;
  I18n.setLanguage('en');
  try { return fn(); } finally {
    I18n.setLanguage('pt-BR');
    for (const chave of Object.keys(PT)) { if (chave in antes) tabela[chave] = antes[chave]; else delete tabela[chave]; }
  }
}

test('todo ajuste, opção e recusa tem texto em locales/pt-BR, e nenhuma chave do Raio-X sobra', () => {
  const usadas = new Set();
  const usar = (chave) => { assert.ok(PT[chave], chave); usadas.add(chave); };
  for (const tweak of Scan.TWEAKS) {
    usar(`system.scan.item.${tweak.id}.nome`);
    usar(`system.scan.item.${tweak.id}.explica`);
    for (const option of tweak.options) {
      if (option.k) usar(`system.scan.op.${option.k}`);
      else assert.match(option.label, /^[\d.,]+ ?(ms|s|%|min|KB|MB|GB|h)?$/, `${tweak.id}: só número pode ficar no catálogo`);
    }
  }
  for (const item of Scan.REFUSED) { usar(`system.scan.recusado.${item.id}.nome`); usar(`system.scan.recusado.${item.id}.motivo`); }
  const sobram = Object.keys(PT).filter((chave) => /^system\.scan\.(item|op|recusado)\./.test(chave) && !usadas.has(chave));
  assert.deepEqual(sobram, []);
});

test('a leitura, o laboratório profundo e o teste com reinício acompanham a troca de idioma', () => {
  const lido = { 'gamedvr#0': 1, 'gamedvr#1': 1, 'svc-spooler#0': 2, 'svc-fax#0': null, __vbs: 1 };
  const pt = Scan.interpret(lido);
  const outro = comIdiomaFalso(() => {
    const knob = DeepLab.deepKnobs().find((k) => k.tweak === 'gamedvr');
    return { scan: Scan.interpret(lido), nome: knob.label, opcao: knob.names[0], grupo: Reinicio.GROUPS.rede.label };
  });
  const achar = (scan, id) => scan.items.find((item) => item.id === id);
  assert.equal(achar(outro.scan, 'gamedvr').label, '‹system.scan.item.gamedvr.nome›');
  assert.equal(achar(outro.scan, 'gamedvr').current, '‹system.scan.op.ligada›');
  assert.equal(achar(outro.scan, 'svc-fax').current, '‹system.scan.atual.naoExiste›');
  assert.equal(outro.scan.refused[0].reason, '‹system.scan.recusado.antivirus.motivo›');
  assert.deepEqual([outro.nome, outro.opcao, outro.grupo], ['‹system.scan.item.gamedvr.nome›', '‹system.scan.op.desligada›', '‹system.reinicio.rede›']);
  // O que decide não muda com o idioma: valores, opção reconhecida, estado da virtualização.
  const decide = (scan) => scan.items.map((item) => [item.id, item.values, item.atual, item.currentKind, item.available]);
  assert.deepEqual(decide(outro.scan), decide(pt));
  assert.equal(outro.scan.vbs, 'parada');
  assert.equal(achar(pt, 'gamedvr').current, 'Ligada');
});

test('os dez idiomas entram na memória só quando alguém pede, e o principal troca o motor junto com a tela', () => {
  delete require.cache[require.resolve('../src/i18n.js')];
  const novo = require('../src/i18n.js');
  assert.equal(typeof Object.getOwnPropertyDescriptor(novo.MESSAGES, 'pt-BR'), 'object');
  assert.match(ler('src/i18n.js'), /get\(\) \{\s*const table = readFromDisk\(code\);/);
  assert.equal((ler('electron/ipc/idioma.cjs').match(/Textos\.setLanguage\(/g) || []).length, 2, 'na abertura e na troca');
  assert.match(ler('src/view-scan.js'), /addEventListener\('nexo:locale-changed', \(\) => \{ if \(state\.scan\) \{ traduzir\(state\.scan\); render\(\); \} \}\)/);
});
