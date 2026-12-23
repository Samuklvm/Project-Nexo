'use strict';
// Descobertas de várias fontes (0.11.19, item 44): quem é consultado em cada PC, como cada resposta é lida, o que sai do
// PC e quais links a tela abre. O Microsoft Learn é um servidor MCP de verdade (o do SDK) atrás de um fetch falso.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/cortex/fontes-descoberta.js');
const D = require('../src/cortex/descoberta.js');
const { MICROSOFT_MCP, fontesDo } = require('../electron/descoberta-fontes.cjs');
const { createDescoberta } = require('../electron/descoberta.cjs');
const { conferir, REGRAS } = require('../electron/external-whitelist.cjs');

const DAY = 86400000;
const json = (dados) => ({ ok: true, status: 200, json: async () => dados, text: async () => JSON.stringify(dados) });
const WIN = { os: 'Windows_NT 10.0.26100', cpu: 'AMD Ryzen 5 5600X 6-Core Processor', gpus: ['NVIDIA GeForce RTX 3060'] };
const RST = [
  '.. SPDX-License-Identifier: GPL-2.0', '', '==========', 'Um título', '==========', '', '.. contents::', '',
  'swappiness', '==========', '', 'This control defines the relative IO cost of swapping and filesystem paging, so a lower', 'value makes the kernel swap less and improves latency under memory pressure [1]_.', '', '  vm.swappiness = 10', '',
  '``compact_memory``', '==================', '', 'Available only when CONFIG_COMPACTION is set. When 1 is written to the file, all zones are', 'made contiguous where possible, which nobody measures here.', ''
].join('\n');
const NVIDIA = { Success: '1', IDS: [{ downloadInfo: { Version: '610.42', ReleaseDateTime: 'Tue Dec 15, 2026', Name: 'GeForce%20Game%20Ready%20Driver', DetailsURL: 'https://www.nvidia.com/en-us/drivers/details/123456/', DownloadURL: 'https://us.download.nvidia.com/x.exe', ReleaseNotes: encodeURIComponent('<b>Fixed</b> stutter in <i>Some Game</i> &amp; others') } }] };

/** O servidor da Microsoft, com o transporte HTTP do próprio SDK. */
function microsoftFalsa({ ferramenta = 'microsoft_docs_search', perguntas = [], responder = null } = {}) {
  const { McpServer, WebStandardStreamableHTTPServerTransport } = require('@modelcontextprotocol/server');
  const { z } = require('zod');
  return async (url, init) => {
    const servidor = new McpServer({ name: 'learn', version: '1' });
    servidor.registerTool(ferramenta, { description: 'busca', inputSchema: z.object({ query: z.string() }) }, async ({ query }) => {
      perguntas.push(query);
      return responder ? responder() : { content: [{ type: 'text', text: JSON.stringify({ results: [
        { title: 'Game Mode', content: 'Game Mode reduces background activity.', contentUrl: 'https://learn.microsoft.com/en-us/windows/uwp/gaming/game-mode' },
        { title: 'Fora da casa', content: 'x', contentUrl: 'https://exemplo.com/en-us/x' }
      ] }) }] };
    });
    const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await servidor.connect(transporte);
    return transporte.handleRequest(new Request(url, init));
  };
}
/** Um fetch que atende cada site pelo começo do endereço. */
function rede(rotas, pedidos = []) {
  return async (url, init) => {
    pedidos.push({ url: String(url), corpo: init?.body || '' });
    const rota = Object.keys(rotas).find((r) => String(url).startsWith(r));
    if (!rota) throw new Error(`sem rota para ${url}`);
    return typeof rotas[rota] === 'function' ? rotas[rota](url, init) : rotas[rota];
  };
}
const SO = { 'https://api.stackexchange.com/': json({ items: [{ question_id: 7, title: 'Stutter', excerpt: 'power plan' }] }) };

test('links: só https dos cinco sites, no caminho certo; o abridor confere de novo', () => {
  assert.equal(F.fonteDe('https://superuser.com/q/42').nome, 'Super User');
  assert.equal(F.fonteDe('https://docs.kernel.org/admin-guide/sysctl/vm.html#swappiness').id, 'kernel');
  assert.equal(F.fonteDe('https://wiki.archlinux.org/title/CPU_frequency_scaling').id, 'archwiki');
  for (const ruim of ['https://superuser.com/login', 'http://superuser.com/q/42', 'https://superuser.com.mal.example/q/42', 'https://a@superuser.com/q/42', 'https://learn.microsoft.com/', 'https://www.nvidia.com:444/en-us/x', 'javascript:alert(1)', '', null]) assert.equal(F.fonteDe(ruim), null, String(ruim));
  for (const f of F.FONTES) assert.ok(REGRAS.descobertas.hosts.includes(f.host));
  assert.equal(conferir('https://exemplo.com/q/42', REGRAS.descobertas), null);
});

test('kernel: vira uma seção por ajuste, com o link dela; sem código, sem título solto e só o que fala de desempenho', () => {
  const achados = F.lerKernel(RST, 'admin-guide/sysctl/vm');
  assert.deepEqual(achados.map((r) => [r.title, r.link]), [['swappiness', 'https://docs.kernel.org/admin-guide/sysctl/vm.html#swappiness']]);
  assert.match(achados[0].excerpt, /improves latency under memory pressure/);
  assert.ok(!/vm\.swappiness|\[1\]/.test(achados[0].excerpt));
  assert.deepEqual(F.lerKernel('', 'x'), []);
  assert.equal(F.paginaDoKernel('AMD Ryzen 5 5600X', 3), 'admin-guide/pm/amd-pstate');
  assert.equal(F.paginaDoKernel('Intel Core i7', 3), 'admin-guide/pm/intel_pstate');
});

test('ArchWiki: endereço montado pelo título, sem as páginas traduzidas nem o HTML do realce', () => {
  const r = F.lerArch({ query: { search: [{ title: 'Improving performance', snippet: 'raise the <span class="searchmatch">performance</span>' }, { title: 'Gaming (Español)', snippet: 'x' }, { title: 'Solid state drive/NVMe', snippet: 'y' }] } });
  assert.deepEqual(r.map((x) => x.link), ['https://wiki.archlinux.org/title/Improving_performance', 'https://wiki.archlinux.org/title/Solid_state_drive/NVMe']);
  assert.equal(r[0].excerpt, 'raise the performance');
  assert.deepEqual(F.lerArch(null), []);
});

test('cada PC consulta as fontes dele: Linux não chama a Microsoft, e a NVIDIA só entra com uma GeForce ainda atualizada', () => {
  const ids = (pc) => fontesDo(pc, { fetch: null, timeoutMs: 1000 }).map((f) => f.id);
  assert.deepEqual(ids(WIN), ['superuser', 'microsoft', 'nvidia']);
  assert.deepEqual(ids({ os: 'Windows 10', gpus: ['AMD Radeon RX 6600'] }), ['superuser', 'microsoft']);
  assert.deepEqual(ids({ os: 'Windows 10', gpus: ['NVIDIA GeForce GTX 660'] }), ['superuser', 'microsoft'], 'a NVIDIA não lança mais driver para ela');
  assert.deepEqual(ids({ os: 'Linux 6.8', gpus: ['NVIDIA GeForce RTX 3060'] }), ['superuser', 'kernel', 'archwiki']);
  assert.deepEqual(ids({}), ['superuser', 'microsoft']);
});

test('Windows: a Microsoft responde pelo protocolo MCP, a NVIDIA manda as notas, e só sistema e processador saem do PC', async () => {
  const pedidos = [];
  const perguntas = [];
  const vistos = [];
  const ia = { duasEtapas: async (m) => { vistos.push(m); return { text: JSON.stringify({ ideias: [
    { titulo: 'Modo de Jogo', porque: 'menos coisa em segundo plano', ajuste: null, como: 'ligar o Modo de Jogo', fonte: 'https://learn.microsoft.com/en-us/windows/uwp/gaming/game-mode' },
    { titulo: 'Inventada', porque: 'x', ajuste: null, como: 'y', fonte: 'https://learn.microsoft.com/en-us/windows/outra' }
  ] }), via: 'groq' }; } };
  const fetch = rede({ ...SO, 'https://learn.microsoft.com/': microsoftFalsa({ perguntas }), 'https://gfwsl.geforce.com/': json(NVIDIA) }, pedidos);
  const out = await createDescoberta({ fetch, ia, context: async () => ({ ...WIN, host: 'PC-DA-PESSOA' }), now: () => 0 }).run({});
  assert.deepEqual(out.results.map((r) => F.fonteDe(r.link).id), ['superuser', 'microsoft', 'nvidia']);
  assert.match(out.results[2].title, /Game Ready Driver 610\.42 \(2026-12-15\)/);
  assert.equal(out.results[2].excerpt, 'Fixed stutter in Some Game & others');
  assert.deepEqual(perguntas, ['Windows 11 game mode and background activity performance'], 'a build 26100 é o Windows 11');
  assert.deepEqual(out.ideas.map((i) => i.titulo), ['Modo de Jogo'], 'um link que não veio da busca não vira ideia');
  assert.match(vistos[0][1].content, /fonte \(Microsoft Learn\): https:\/\/learn\.microsoft\.com/);
  assert.ok(pedidos.some((p) => p.url === MICROSOFT_MCP));
  assert.ok(!/PC-DA-PESSOA|3060|RTX/i.test(JSON.stringify(pedidos)), 'nem o nome do PC nem o modelo da placa de vídeo saem');
});

test('a Microsoft trocou a ferramenta, respondeu erro ou caiu: as outras fontes seguem, e o motivo vai para o registro', async () => {
  const casos = [
    [microsoftFalsa({ ferramenta: 'outra_busca' }), /não oferece mais microsoft_docs_search/],
    [microsoftFalsa({ responder: () => ({ isError: true, content: [{ type: 'text', text: 'limite atingido' }] }) }), /limite atingido/],
    [async () => { throw new Error('sem internet'); }, /microsoft:/]
  ];
  for (const [microsoft, motivo] of casos) {
    const avisos = [];
    const fetch = rede({ ...SO, 'https://learn.microsoft.com/': microsoft });
    // eslint-disable-next-line no-await-in-loop -- um caso por vez
    const out = await createDescoberta({ fetch, ia: { duasEtapas: async () => ({ text: '{"ideias":[]}' }) }, context: async () => ({ os: 'Windows 11' }), log: (_e, m) => avisos.push(m) }).run({});
    assert.deepEqual([out.ok, out.results.length], [true, 1]);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], motivo);
  }
});

test('Linux: kernel e ArchWiki entram, intercalados, e amanhã o assunto é outro', async () => {
  const pedidos = [];
  const fetch = rede({ ...SO, 'https://www.kernel.org/': { ok: true, status: 200, text: async () => RST }, 'https://wiki.archlinux.org/': json({ query: { search: [{ title: 'Gaming', snippet: 'a' }, { title: 'Zram', snippet: 'b' }] } }) }, pedidos);
  const ia = { duasEtapas: async () => ({ text: '{"ideias":[]}' }) };
  const rodar = (dia) => createDescoberta({ fetch, ia, context: async () => ({ os: 'Linux 6.8.0', cpu: 'Intel(R) Core(TM) i7-12700K' }), now: () => dia * DAY }).run({});
  const out = await rodar(0);
  assert.deepEqual(out.results.map((r) => F.fonteDe(r.link).id), ['superuser', 'kernel', 'archwiki', 'archwiki']);
  const hoje = pedidos.splice(0).map((p) => p.url);
  await rodar(1);
  const amanha = pedidos.map((p) => p.url);
  for (const site of ['www.kernel.org', 'wiki.archlinux.org', 'api.stackexchange.com']) assert.notEqual(hoje.find((u) => u.includes(`${site}/`)) + hoje.length, amanha.findLast((u) => u.includes(`${site}/`)) + amanha.length, site);
});

test('sistema: o Windows que se apresenta como 10.0 é lido pela build', () => {
  assert.equal(D.osShort('Windows_NT 10.0.19045'), 'Windows 10');
  assert.equal(D.osShort('Windows_NT 10.0.22631'), 'Windows 11');
  assert.equal(D.osShort('Windows_NT 6.3.9600'), 'Windows');
});
