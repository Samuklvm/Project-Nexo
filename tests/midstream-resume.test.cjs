'use strict';
// Retomada no meio da resposta 2.0 (0.11.19, item 24): os prazos do vigia, o portão que segura pedido pela metade, a
// emenda por linha dentro de código e a emenda por letra (acento, espaço que não quebra e emoji).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../electron/ia/midstream-resume.cjs');
const S = require('../src/ia/stream.js');

test('prazos: 12 s e 8 s só na conversa com IA grátis; quem é lento de costume ou pensa ganha mais; o fundo espera', () => {
  assert.deepEqual(M.limites({ curto: true }), { primeiro: 12000, entre: 8000, pensando: 30000, curto: true });
  assert.equal(M.limites({ curto: true, ttft: 9000 }).primeiro, 27000);
  assert.equal(M.limites({ curto: true, ttft: 50000 }).primeiro, 60000, 'nunca passa do prazo de sempre');
  assert.equal(M.limites({ curto: true, pensa: true }).primeiro, 30000);
  assert.deepEqual(M.limites({}), { primeiro: 60000, entre: 30000, pensando: 30000, curto: false });
});

test('vigia: comentário para manter a conexão não conta como resposta na conversa; texto e raciocínio contam', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const novo = (curto) => { const v = { paradas: 0 }; v.vigia = M.criarVigia({ limite: M.limites({ curto }), totalMs: 120000, parar: () => { v.paradas += 1; } }); return v; };
  const a = novo(true);
  t.mock.timers.tick(11000); a.vigia.sinal('rede'); t.mock.timers.tick(1000);
  assert.deepEqual([a.paradas, a.vigia.motivo], [1, 'sem-resposta']);
  const b = novo(true);
  b.vigia.sinal('pensando'); t.mock.timers.tick(29000); assert.equal(b.paradas, 0);
  b.vigia.sinal('texto'); t.mock.timers.tick(7900); assert.equal(b.paradas, 0);
  t.mock.timers.tick(100); assert.deepEqual([b.paradas, b.vigia.motivo], [1, 'parado']);
  const c = novo(false);
  for (let i = 0; i < 4; i += 1) { c.vigia.sinal('rede'); t.mock.timers.tick(29000); }
  assert.equal(c.paradas, 0, 'sem pressa, a rede viva basta');
  c.vigia.sinal('rede'); t.mock.timers.tick(5000); assert.deepEqual([c.paradas, c.vigia.motivo], [1, 'demorou']);
  const d = novo(true); d.vigia.fim(); t.mock.timers.tick(200000); assert.equal(d.paradas, 0);
});

/** Passa o texto letra por letra: { ate: o que já saiu se o modelo cair agora, tudo: o que sai se ele terminar }. */
function passar(texto, opts) {
  const p = M.criarPortao(opts);
  let ate = '';
  for (const letra of texto) ate += p.feed(letra);
  return { ate, tudo: ate + p.flush() };
}

test('portão: nada se perde quando a resposta termina, em qualquer corte de pedaços', () => {
  const textos = [
    'Vou abrir.\n<nexo-tool name="pc_abrir_app">{"app":"Spotify"}</nexo-tool>\nPronto.',
    'Veja:\n```powershell\nGet-Process |\n  Sort CPU\n```\nAcabou `x` aqui.', '```json\n{"a": 1}\n```\nok', '{"a": {"b": "}"}} e mais',
    'um < dois\n   {"command": "x"}\n\nfim', '<function_calls><invoke name="a"></invoke></function_calls>', '```\nsem fim', '', '\n\n', 'a\n``` js\nx\n```'
  ];
  for (const t of textos) {
    assert.equal(passar(t).tudo, t);
    for (const n of [2, 3, 7, 1000]) {
      const p = M.criarPortao();
      let out = '';
      for (let i = 0; i < t.length; i += n) out += p.feed(t.slice(i, i + n));
      assert.equal(out + p.flush(), t, `${n}: ${t}`);
    }
  }
});

test('portão: o pedido e o JSON pela metade ficam de fora; o código sai por linha inteira', () => {
  assert.equal(passar('Vou abrir agora\n<nexo-tool name="pc_abrir_app">{"app":"Spo').ate, 'Vou abrir agora');
  assert.equal(passar('Vou <tool_ca').ate, 'Vou');
  assert.equal(passar('{"a": {"b": 1}').ate, '');
  assert.equal(passar('Veja:\n```json\n{"a": 1}\n').ate, 'Veja:');
  assert.equal(passar('Veja:\n```powershell\nGet-Process |\n  Sort CPU\nWhe').ate, 'Veja:\n```powershell\nGet-Process |\n  Sort CPU');
  assert.equal(passar('\n  Sort CPU\n  Sel', { codigo: true }).ate, '\n  Sort CPU');
});

test('portão: um JSON grande demais para ser pedido segue ao vivo', () => {
  const grande = `{"lista": [${'"um item qualquer", '.repeat(400)}"fim"]}`;
  const r = passar(grande);
  assert.ok(r.ate.length > 4000);
  assert.equal(r.tudo, grande);
});

test('ponto de retomada e emenda de código', () => {
  assert.equal(M.pontoDeRetomada('texto\n```js\nx\n```\nfim'), null);
  assert.deepEqual(M.pontoDeRetomada('texto\n```bash\nls'), { lingua: 'bash' });
  const antes = '```bash\nls\n  cd x';
  assert.equal(M.emendar(antes, '  pwd\n```'), '\n  pwd\n```');
  assert.equal(M.emendar(antes, '```bash\nls\n  cd x\n  pwd'), '\n  pwd');
  assert.equal(M.emendar(antes, '\n```\nPronto'), '\n```\nPronto', 'só fechar o bloco também vale');
  assert.equal(M.emendar(antes, '  cd x'), '');
  assert.equal(M.avisoDeCodigo(null), '');
});

test('emenda por letra: acento de um ou dois códigos, espaço que não quebra, emoji composto e letra que muda de tamanho', () => {
  const nfd = 'memória cheia'.normalize('NFD');
  assert.equal(S.joinResume('O PC está com a memória cheia', `${nfd} e lento.`), ' e lento.');
  assert.equal(S.joinResume('O disco está em 95\u00a0% de uso', 'em 95 % de uso agora.'), ' agora.');
  const familia = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
  assert.equal(S.joinResume(`Pronto ${familia}`, `Pronto ${familia} tudo certo`), ' tudo certo');
  assert.equal(S.joinResume(`Oi ${familia}`, '\u{1F468} sozinho'), ' \u{1F468} sozinho', 'partiu o emoji ao meio');
  assert.equal(S.joinResume('Abra o İstanbul agora', 'İstanbul agora mesmo.'), ' mesmo.', 'a minúscula de İ tem dois códigos');
});
