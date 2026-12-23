'use strict';
// Raio-X do Leque de IAs (item 42, fatia 17.5): a tela mostra modelos medidos, fortes/fracos, TTFT, cota e o motivo da
// última escolha; tudo escapado e com texto do i18n.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { render } = require('../src/views/ia/raio-x.js');

const pt = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'pt-BR', 'settings.json'), 'utf8'));
const t = (key, vars = {}) => {
  assert.ok(key in pt, `chave sem tradução: ${key}`);
  return pt[key].replace(/\{(\w+)\}/g, (_m, k) => String(vars[k]));
};
const tp = (key, count, vars) => t(`${key}_${count === 0 ? 'zero' : count === 1 ? 'one' : 'other'}`, { count, ...vars });

test('Raio-X: tabela com fortes/fracos, TTFT em ms, acertos, cota e motivo da escolha', () => {
  const html = render({
    modelos: [
      { provedor: 'groq', provedorNome: 'Groq', modelo: 'llama-3.1-8b-instant', nome: 'Llama <8B>', anel: 'zero-treino', fortes: ['velocidade', 'ferramentas'], fracos: ['raciocinio'], ttftMs: 132, sucesso: 0.92, n: 5, cota: 0.4, quarentena: false },
      { provedor: 'gemini', provedorNome: 'Google AI Studio', modelo: 'gemini-x', nome: 'Gemini X', anel: 'com-treino', fortes: [], fracos: [], ttftMs: null, sucesso: null, n: 1, cota: null, quarentena: true },
      { provedor: 'nvidia', provedorNome: 'NVIDIA', modelo: 'nunca-usado', nome: 'Nunca usado', anel: 'zero-treino', fortes: [], fracos: [], ttftMs: null, sucesso: null, n: 0, cota: null }
    ],
    ultima: { modelo: 'llama-3.1-8b-instant', intencao: 'jarvis', especialidade: 0.9, velocidade: 0.94, sucesso: 0.8 },
    plataformas: [{ id: 'openrouter', nome: 'OpenRouter', estado: 'ok', modelos: ['a', 'b'] }, { id: 'cerebras', nome: 'Cerebras', estado: 'precisa-chave', modelos: [], rebaixado: 'teste de 30 dias' }]
  }, t, tp);
  assert.match(html, /132 ms/);
  assert.match(html, /92%/);
  assert.match(html, /40%/);
  assert.match(html, /velocidade, ferramentas/);
  assert.match(html, /em pausa/);
  assert.match(html, /pode treinar com o que você envia/);
  assert.match(html, /Última escolha: llama-3\.1-8b-instant para comando/);
  assert.match(html, /2 modelos/);
  assert.match(html, /no fim da fila \(teste de 30 dias\)/);
  assert.ok(!html.includes('<8B>'), 'nome do modelo escapado');
  assert.ok(!html.includes('Nunca usado'), 'modelo sem medida fica fora da tabela');
});

test('Raio-X: sem medidas, explica o que fazer', () => {
  const html = render({ modelos: [], ultima: null }, t, tp);
  assert.match(html, /Ainda não há medidas/);
  assert.match(html, /data-raiox="probe"/);
});

test('Raio-X: a IA deste PC aparece com o programa, quantos modelos e o que já está na memória', () => {
  const linha = (local) => render({ modelos: [], ultima: null, local }, t, tp);
  assert.match(linha({ nome: 'Ollama <x>', modelos: 3, carregados: ['qwen3:4b'] }), /Ollama &lt;x&gt;.*3 modelos.*qwen3:4b/);
  assert.match(linha({ nome: 'Jan', modelos: 1, carregados: [] }), /Jan.*1 modelo\b/);
  assert.doesNotMatch(linha({ nome: 'Jan', modelos: 0, carregados: [] }), /undefined|\{/);
  assert.doesNotMatch(linha(null), /Ollama|Jan/);
});
