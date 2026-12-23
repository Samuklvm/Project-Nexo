'use strict';
// Descobertas na internet (rodada 0.11.14, "versão segura"): as regras puras (src/cortex/descoberta.js) e a parte com
// rede (electron/descoberta.cjs) com busca e IA falsas. O que o Cortex faz com as ideias está em cortex-skills.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../src/cortex/descoberta.js');
const { createDescoberta } = require('../electron/descoberta.cjs');
const { joined } = require('./helpers/fontes.cjs');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const KNOBS = [{ id: 'perfcheck', label: 'Intervalo de checagem de desempenho', risk: 'baixo' }, { id: 'boostmode', label: 'Modo de aceleração (boost)', risk: 'moderado' }];
const RESULTS = [{ id: 111, title: 'a', excerpt: 'b', link: 'https://superuser.com/q/111' }, { id: 222, title: 'c', excerpt: 'd', link: 'https://superuser.com/q/222' }];

test('buscas: só o nome do sistema e do processador (sem nome do PC, usuário ou caminho)', () => {
  assert.equal(D.osShort('Windows_NT 10.0.26100 Windows 11 Pro'), 'Windows 11');
  assert.equal(D.osShort('Linux 6.8 Ubuntu'), 'Linux');
  assert.equal(D.cpuShort('AMD Ryzen 5 5600X 6-Core Processor'), 'Ryzen 5 5600X');
  assert.equal(D.cpuShort('12th Gen Intel(R) Core(TM) i7-12700K'), 'Core i7-12700K');
  const q = D.queries({ os: 'Windows 11 Pro', cpu: 'AMD Ryzen 5 5600X 6-Core Processor', host: 'PC-DO-SAMUEL', user: 'samuel' });
  assert.ok(q.length <= 3);
  assert.match(q[0], /^Ryzen 5 5600X Windows 11 performance$/);
  assert.ok(!q.join(' ').match(/SAMUEL|samuel|C:\\/), 'nada pessoal sai do PC');
  assert.equal(D.queries({}).length, 2, 'sem processador conhecido, só as buscas gerais');
});

test('resultados da API: um por pergunta, texto limpo (sem HTML) e o link montado pelo número', () => {
  const r = D.parseResults({ items: [
    { question_id: 5, title: 'Why &quot;stutter&quot;?', excerpt: '<span class="highlight">game</span> lag' },
    { question_id: 5, title: 'repetida' }, { question_id: 'x' }, { question_id: -1 }
  ] });
  assert.deepEqual(r, [{ id: 5, title: 'Why "stutter"?', excerpt: 'game lag', link: 'https://superuser.com/q/5' }]);
  assert.deepEqual(D.parseResults(null), []);
});

test('ideias da IA: fonte tem de estar nos resultados, ajuste só do catálogo deste sistema e comando é descartado', () => {
  const text = `Aqui vai: \`\`\`json
  {"ideias":[
    {"titulo":"Checar o desempenho mais vezes","porque":"sobe mais rápido","ajuste":"perfcheck","como":"x","fonte":"https://superuser.com/q/111"},
    {"titulo":"Inventada","porque":"y","ajuste":null,"como":"z","fonte":"https://exemplo.com/fake"},
    {"titulo":"Ajuste que não existe","porque":"y","ajuste":"nao-existe","como":"aumentar o cache de shaders do driver","fonte":"https://superuser.com/q/222"},
    {"titulo":"Registro","porque":"y","ajuste":null,"como":"reg add HKLM\\\\SYSTEM\\\\x /v y","fonte":"https://superuser.com/q/222"},
    {"titulo":"PowerShell","porque":"y","ajuste":null,"como":"Set-ItemProperty -Path x","fonte":"https://superuser.com/q/222"},
    {"titulo":"Checar o desempenho mais vezes","ajuste":"perfcheck","fonte":"https://superuser.com/q/111"}
  ]}
  \`\`\``;
  const ideas = D.parseIdeas(text, { results: RESULTS, knobs: KNOBS, now: 1000 });
  assert.deepEqual(ideas.map((i) => [i.key, i.ajuste]), [['ajuste:perfcheck', 'perfcheck'], ['ideia:ajuste que não existe', null]]);
  assert.equal(ideas[0].como, '', 'ajuste do catálogo: o "como" da IA não é guardado (o Laboratório sabe como)');
  assert.match(ideas[1].como, /cache de shaders/);
  assert.equal(ideas[0].at, 1000);
  assert.deepEqual(D.parseIdeas('sem json nenhum', { results: RESULTS, knobs: KNOBS }), []);
  assert.deepEqual(D.parseIdeas('{"ideias": 3}', { results: RESULTS, knobs: KNOBS }), []);
});

test('juntar: uma por chave (a guardada fica), as mais novas primeiro e no máximo 60', () => {
  const old = [{ key: 'ajuste:a', titulo: 'velha', at: 1 }];
  const merged = D.merge(old, [{ key: 'ajuste:a', titulo: 'nova', at: 5 }, { key: 'ideia:b', titulo: 'b', at: 3 }]);
  assert.deepEqual(merged.map((i) => [i.key, i.titulo]), [['ideia:b', 'b'], ['ajuste:a', 'velha']]);
  const many = Array.from({ length: 80 }, (_, n) => ({ key: `ideia:${n}`, titulo: String(n), at: n }));
  assert.equal(D.merge([], many).length, D.MAX_IDEAS);
});

test('a parte com rede: busca no Super User, a IA lê e só sai ideia conferida; sem resultado ou sem IA, falha calma', async () => {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => ({ items: [{ question_id: 111, title: 'Power plan', excerpt: 'latency' }] }) };
  };
  const asks = [];
  const ia = { duasEtapas: async (messages) => { asks.push(messages); return { text: '{"ideias":[{"titulo":"Checar mais vezes","porque":"p","ajuste":"perfcheck","fonte":"https://superuser.com/q/111"}]}', model: 'm', via: 'groq' }; } };
  const run = createDescoberta({ fetch, ia, context: async () => ({ os: 'Windows 11 Pro', cpu: 'AMD Ryzen 5 5600X 6-Core Processor' }) });
  const out = await run.run({ knobs: KNOBS });
  assert.equal(out.ok, true);
  assert.deepEqual(out.ideas.map((i) => i.key), ['ajuste:perfcheck']);
  assert.equal(out.via, 'groq');
  assert.equal(urls.filter((u) => u.startsWith('https://api.stackexchange.com/2.3/search/excerpts?') && u.includes('site=superuser')).length, 3);
  assert.equal(out.results.length, 1, 'a mesma pergunta em duas buscas conta uma vez');
  assert.match(asks[0][1].content, /perfcheck: Intervalo de checagem/);

  const empty = await createDescoberta({ fetch: async () => ({ ok: false, status: 503 }), ia, log: () => {} }).run({ knobs: KNOBS });
  assert.deepEqual([empty.ok, empty.reason], [false, 'a busca não trouxe nada agora']);
  const noIa = await createDescoberta({ fetch, ia: { duasEtapas: async () => { throw new Error('desconectado'); } } }).run({ knobs: KNOBS });
  assert.deepEqual([noIa.ok, noIa.reason], [false, 'desconectado']);
});

test('ligação: o processo principal passa a busca ao Cortex, abre só a fonte da lista fechada e a página mostra as descobertas', () => {
  const main = joined('main.cjs');
  assert.match(main, /discover: \(options\) => cortexDescoberta\(\)\.run\(options\)/);
  assert.match(main, /registerIpcHandler\('cortex:discoveries', async \(\) => (?:nx\.)?cortex\.discoveries\(\)\)/);
  assert.ok(main.includes("if (!Fontes.fonteDe(link)) throw new Error(nx.tr('imunidade.memoria.link'));"), 'só um site da lista fechada');
  const preload = read('preload.cjs');
  assert.match(preload, /cortexDiscoveries: \(\) => call\('cortex:discoveries'\)/);
  assert.match(preload, /cortexOpenFonte: \(link\) => call\('cortex:open-fonte', link\)/);
  assert.match(read('index.html'), /id="cx-discoveries"/);
  const view = joined('src/view-cortex.js');
  assert.match(view, /function renderDiscoveries\(\)/);
  assert.match(view, /payload\?\.descobertas/);
  assert.ok(!/innerHTML = [^;]*\$\{i\.titulo\}/.test(view), 'o texto da IA passa pelo escapeHtml');
});
