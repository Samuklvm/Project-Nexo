'use strict';
/*
 * Dialetos de pedido de ferramenta (0.11.18): os formatos que os modelos grátis usam de verdade. Os textos dos testes
 * são os que apareceram crus no chat do Samuel na 0.11.17 (Nemotron 3 Nano e 3.5 Super).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../electron/ia-tools/dialetos.cjs');
const Schema = require('../electron/ia-tools/schema.cjs');
const { askWithTools } = require('../electron/ia-tools/loop.cjs');

const names = new Set(['pc_abrir_app', 'cortex_modos', 'lab_medir']);

const NEMOTRON_SUPER = `Vou abrir o Epic Games Launcher para você. Depois é só entrar na conta e lançar o Fortnite.

<function_calls>
<invoke name="pc_abrir_app">
<parameter name="app">Epic Games Launcher</parameter>
</invoke>
</function_calls>`;

const NEMOTRON_NANO = `Vou ativar o modo de teste enquanto você joga e iniciar a medição da latência da memória.
{
"command": "cortex_modos",
"arguments": {
"testarComUso": true,
"semInterrupcoes": false
}
}`;

test('dialetos: <function_calls><invoke> vira pedido e some do texto', () => {
  assert.deepEqual(D.parseCalls(NEMOTRON_SUPER, { names }), [{ name: 'pc_abrir_app', args: { app: 'Epic Games Launcher' } }]);
  assert.equal(D.stripCalls(NEMOTRON_SUPER, { names }), 'Vou abrir o Epic Games Launcher para você. Depois é só entrar na conta e lançar o Fortnite.');
  assert.deepEqual(D.parseCalls('<function_calls><invoke name="pc_abrir_app"><parameter name="app">Spotify</parameter></invoke></function_calls>'), [{ name: 'pc_abrir_app', args: { app: 'Spotify' } }]);
});

test('dialetos: JSON solto {"command","arguments"} de uma ferramenta que existe vira pedido', () => {
  assert.deepEqual(D.parseCalls(NEMOTRON_NANO, { names }), [{ name: 'cortex_modos', args: { testarComUso: true, semInterrupcoes: false } }]);
  assert.equal(D.stripCalls(NEMOTRON_NANO, { names }), 'Vou ativar o modo de teste enquanto você joga e iniciar a medição da latência da memória.');
  const cercado = 'Certo.\n```json\n{"name": "lab_medir", "parameters": {"alvo": "disco"}}\n```\nJá volto.';
  assert.deepEqual(D.parseCalls(cercado, { names }), [{ name: 'lab_medir', args: { alvo: 'disco' } }]);
  assert.equal(D.stripCalls(cercado, { names }), 'Certo.\n\nJá volto.');
  const openai = '{"type": "function", "function": {"name": "pc_abrir_app", "arguments": "{\\"app\\": \\"Steam\\"}"}}';
  assert.deepEqual(D.parseCalls(openai, { names }), [{ name: 'pc_abrir_app', args: { app: 'Steam' } }]);
});

test('dialetos: JSON que não nomeia uma ferramenta é só texto (exemplo, dado), e fica', () => {
  const exemplo = 'Um exemplo de configuração:\n{"name": "meu_perfil", "arguments": {"x": 1}}\ne pronto.';
  assert.deepEqual(D.parseCalls(exemplo, { names }), []);
  assert.equal(D.stripCalls(exemplo, { names }), exemplo);
  assert.deepEqual(D.parseCalls('{"temperatura": 61}', { names }), []);
});

test('dialetos: <tool_call> (Qwen/Hermes) e <nexo-tool> misturados saem na ordem', () => {
  const texto = 'a\n<tool_call>{"name": "lab_medir", "arguments": {"alvo": "cpu"}}</tool_call>\nb\n<nexo-tool name="cortex_modos">{"testarComUso": false}</nexo-tool>';
  assert.deepEqual(D.parseCalls(texto, { names }).map((c) => c.name), ['lab_medir', 'cortex_modos']);
  assert.equal(D.stripCalls(texto, { names }), 'a\n\nb');
  assert.equal(D.parseCalls('<tool_call>{quebrado</tool_call>')[0].error, 'JSON inválido');
  assert.equal(D.parseCalls('<nexo-tool name="lab_medir">{x}</nexo-tool>')[0].error, 'JSON inválido');
});

test('dialetos: valor de <parameter> em texto vira o tipo do schema', () => {
  const schema = { properties: { testarComUso: { type: 'boolean' }, segundos: { type: 'integer', minimum: 1, maximum: 60 }, app: { type: 'string' } } };
  const [call] = D.parseCalls('<invoke name="cortex_modos"><parameter name="testarComUso">true</parameter><parameter name="segundos">12</parameter><parameter name="app">7zip</parameter></invoke>');
  assert.deepEqual(Schema.validate(schema, call.args), { ok: true, value: { testarComUso: true, segundos: 12, app: '7zip' } });
  assert.equal(Schema.validate(schema, { testarComUso: 'talvez' }).ok, false);
  assert.equal(Schema.validate(schema, { segundos: '12abc' }).ok, false);
});

/** Passa o texto pelo filtro ao vivo em pedaços de tamanho n. */
function aoVivo(texto, n) {
  const f = D.createToolFilter({ names });
  let visto = '';
  for (let i = 0; i < texto.length; i += n) visto += f.feed(texto.slice(i, i + n));
  return visto + f.flush();
}

test('dialetos: ao vivo, a pessoa nunca vê o pedido cru, em qualquer tamanho de pedaço', () => {
  for (const n of [1, 3, 7, 50, 5000]) {
    const a = aoVivo(NEMOTRON_SUPER, n);
    assert.doesNotMatch(a, /function_calls|invoke|parameter/, `pedaço ${n}`);
    assert.match(a, /lançar o Fortnite\./);
    const b = aoVivo(NEMOTRON_NANO, n);
    assert.doesNotMatch(b, /command|arguments|\{/, `pedaço ${n}`);
    assert.match(b, /latência da memória\./);
    // JSON comum (não é pedido) sai inteiro, e o texto normal não some.
    const comum = 'Resultado:\n{"cpu": 34, "gpu": 9}\nTudo certo.';
    assert.equal(aoVivo(comum, n), comum, `pedaço ${n}`);
    assert.equal(aoVivo('Olá! Tudo bem? `código` e <b>negrito</b>.', n), 'Olá! Tudo bem? `código` e <b>negrito</b>.');
  }
});

test('dialetos: a Conversa roda o pedido do Nemotron e mostra só a frase', async () => {
  const rodou = [];
  const executor = {
    list: () => [{ name: 'pc_abrir_app', classe: 'reversivel', description: 'Abre um programa instalado.', params: { properties: { app: { type: 'string' } } } }],
    handle: async (calls) => calls.map((c) => { rodou.push(c); return { tool: c.name, estado: 'pendente' }; }),
    resultsText: () => ''
  };
  let ao = '';
  const ask = async (_m, { onDelta }) => { for (const ch of NEMOTRON_SUPER) onDelta?.(ch); return { text: NEMOTRON_SUPER }; };
  const { out, acoes } = await askWithTools({ ask, messages: [{ role: 'user', content: 'abre a epic' }], executor, onDelta: (p) => { ao += p; } });
  assert.deepEqual(rodou, [{ name: 'pc_abrir_app', args: { app: 'Epic Games Launcher' } }]);
  assert.equal(acoes.length, 1);
  assert.doesNotMatch(out.text + ao, /function_calls|invoke/);
});

test('Jarvis no Windows: o PowerShell recebe o nome do app de verdade (o $args não fica vazio)', async () => {
  const { createPcTools, psCommand } = require('../electron/ia-tools/pc-actions.cjs');
  assert.equal(psCommand('Write-Output $args[0]', ["O'Neil ’x"]), "& { Write-Output $args[0] } 'O''Neil ’’x'");
  const runs = [];
  const tools = Object.fromEntries(createPcTools({ platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, run: async (f, a) => { runs.push(a); return { code: 0, stdout: 'Spotify\r\n' }; } }).map((t) => [t.name, t]));
  const r = await tools.pc_abrir_app.run({ app: 'spotify' });
  assert.deepEqual(r, { ok: true, resumo: 'Abri Spotify.' });
  const args = runs.at(-1);
  assert.equal(args.at(-2), '-Command', 'o comando é o último argumento: nada depois dele');
  assert.match(args.at(-1), /^& \{ [\s\S]*Get-StartApps[\s\S]*shell:AppsFolder[\s\S]* \} 'spotify'$/);
  await tools.pc_volume.run({ acao: 'subir', passos: 3 });
  assert.match(runs.at(-1).at(-1), / \} '175' '3'$/);
  const falhou = Object.fromEntries(createPcTools({ platform: 'win32', env: {}, run: async () => ({ code: 2, stdout: '' }) }).map((t) => [t.name, t]));
  assert.equal((await falhou.pc_abrir_app.run({ app: 'Epic Games Launcher' })).ok, false);
});
