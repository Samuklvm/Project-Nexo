'use strict';
/*
 * Fusão da Análise e otimização no Cortex: uma página só. A antiga página some da barra, todo go('analysis') (e
 * data-goto, atalhos de recursos, telemetria, tema da barra) cai no Cortex já na parte de análise, e nenhum id usado
 * por view-analysis, view-deep, view-optimizer ou pelos recursos se perde (cada um existe uma vez só).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { joined } = require('./helpers/fontes.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

/** Roda o ui-kit.js com um DOM mínimo e devolve o Nexo (para chamar o Nexo.go de verdade). */
function loadUiKit() {
  const emitted = [];
  const parts = [];
  const stage = { scrolled: [], scrollTo(opts) { this.scrolled.push(opts); } };
  const body = { dataset: {}, classList: { toggle() {} } };
  const listeners = () => ({ addEventListener() {} });
  const context = {
    Nexo: { state: { view: 'home' }, emit: (name, value) => emitted.push([name, value]), showCortexPart: (part, opts) => parts.push([part, opts]) },
    $$: () => [], $: (sel) => (sel === '#stage' ? stage : null), setText() {},
    document: { body, getElementById: () => null, addEventListener() {}, activeElement: null },
    desktopBridge: null, localStorage: { getItem: () => null, setItem() {} }, escapeHtml: (s) => String(s), window: {}
  };
  context.window.NexoRailTheme = require('../src/rail-theme.js');
  Object.assign(context, listeners());
  vm.createContext(context);
  vm.runInContext(read('src/ui-kit.js'), context, { filename: 'src/ui-kit.js' });
  return { Nexo: context.Nexo, emitted, parts, body, stage };
}

test('Nexo.go: "analysis" abre o Cortex já na parte de análise; "cortex" não troca a parte; tela desconhecida vai ao Início', () => {
  const { Nexo, emitted, parts, body } = loadUiKit();
  Nexo.go('analysis');
  assert.equal(Nexo.state.view, 'cortex');
  assert.equal(body.dataset.view, 'cortex');
  assert.equal(body.dataset.railTheme, 'cortex', 'a barra no tom do Cortex');
  assert.deepEqual(parts.at(-1)[0], 'analise');
  assert.equal(parts.at(-1)[1].scroll, true, 'rola até a parte de análise');
  assert.deepEqual(emitted.at(-1), ['view', 'cortex']);
  const before = parts.length;
  Nexo.go('cortex');
  assert.equal(parts.length, before, 'pela barra, fica a parte que estava aberta');
  Nexo.go('optimize');
  assert.equal(Nexo.state.view, 'cortex', 'a antiga tela Otimizar mora na sala Saúde do Cortex (fase 1)');
  assert.equal(parts.at(-1)[0], 'saude');
  Nexo.go('constructor');
  assert.equal(Nexo.state.view, 'home', 'só chaves próprias');
});

test('página única: a Análise sai da barra e vira a aba "Análise e otimização" do Cortex', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /data-view="analysis"/, 'sem item na barra');
  assert.doesNotMatch(html, /data-view-panel="analysis"/, 'sem página própria');
  assert.doesNotMatch(read('src/ui-kit.js').match(/const TITLES = \{[^}]+\}/)[0], /analysis/);
  const cortex = html.slice(html.indexOf('data-view-panel="cortex"'), html.indexOf('<!-- JOGOS -->'));
  assert.match(cortex, /role="tablist"[^>]*aria-label="Salas do Cortex"|aria-label="Salas do Cortex"[^>]*role="tablist"/);
  assert.match(cortex, /role="tab"[^>]*data-cx-part="investigacoes"[^>]*aria-controls="cx-investigacoes"/);
  assert.match(cortex, /role="tab"[^>]*data-cx-part="analise"[^>]*aria-controls="cx-analise"/);
  const ana = cortex.slice(cortex.indexOf('id="cx-analise"'), cortex.indexOf('id="cx-sessoes"'));
  for (const id of ['run-quick', 'run-diagnosis', 'opt-afterboot', 'deep-panel', 'deep-opt', 'learn-strip', 'insight-list', 'episode-list', 'ledger-list', 'habit-grid', 'process-insights-list', 'refresh-processes']) {
    assert.match(ana, new RegExp(`id="${id}"`), `${id} mora na parte de análise`);
  }
  // Fase 1.5: sem grade de cartões na sala; as leituras vão para a vigília e as ações viram habilidades da câmara.
  assert.doesNotMatch(ana, /data-feats-host=/, 'a sala não tem mais grade de recursos');
  // Texto curto no topo: vigia, investiga, analisa e otimiza.
  const top = cortex.slice(0, cortex.indexOf('cx-stats'));
  assert.match(top, /class="cx-skills"/);
  assert.match(top, /[Vv]igia[^<]*investiga[^<]*analisa[^<]*otimiza/);
  // O botão "Ver análise completa" do Início continua funcionando pelo alias.
  assert.match(html, /data-goto="analysis"/);
});

test('nenhum handler perdido: cada id que view-analysis, view-deep, view-optimizer e os recursos usam existe uma vez só', () => {
  const html = read('index.html');
  const files = ['src/view-analysis.js', 'src/view-deep.js', 'src/view-optimizer.js', 'src/feats-1.js', 'src/feats-4.js', 'src/view-cortex.js'];
  const code = files.map(joined).join('\n');
  const ids = new Set([...code.matchAll(/getElementById\('([a-z0-9-]+)'\)|clickId\('([a-z0-9-]+)'|\$id\('([a-z0-9-]+)'\)/g)].map((m) => m[1] || m[2] || m[3]));
  assert.ok(ids.size > 40, `ids: ${ids.size}`);
  for (const id of ids) {
    const inHtml = html.split(`id="${id}"`).length - 1;
    const inTemplates = code.split(`id="${id}"`).length - 1;
    assert.ok(inHtml <= 1, `${id} aparece ${inHtml} vezes no index.html`);
    assert.ok(inHtml === 1 || inTemplates >= 1, `${id} não existe nem no index.html nem num modelo de HTML`);
  }
});

test('a página do Cortex não trata os botões das salas como dela (data-risk do plano não muda a permissão)', () => {
  const src = joined('src/view-cortex.js');
  // Fase 1: todas as salas (análise, sessões, laboratório, saúde) têm a classe cx-sala e os próprios botões.
  assert.match(src, /target\.closest\('\.cx-sala, #cx-parts'\)\) return;/);
  assert.match(src, /event\.target\.closest\?\.\('\.cx-sala'\)\) return;/);
  assert.match(read('index.html'), /class="cx-part cx-sala cx-analise" id="cx-analise"/);
  assert.match(src, /Nexo\.showCortexPart = showPart/);
});

test('telemetria, tema da barra e recursos aceitam o alias', () => {
  const Rail = require('../src/rail-theme.js');
  assert.equal(Rail.themeFor('cortex'), 'cortex');
  assert.equal(Object.hasOwn(Rail.BY_VIEW, 'analysis'), false, 'não é mais página: o go resolve antes');
  assert.match(read('src/telemetry.js'), /'analysis'/, 'dias antigos com "analysis" continuam válidos');
  const features = read('src/features.js');
  assert.match(features, /const HOSTED = \{ analise: 'analysis'/);
  assert.match(features, /function forSala\(sala\)/);
  for (const file of ['src/feats-1.js', 'src/feats-4.js']) assert.match(read(file), /'analysis'/, `${file}: os atalhos antigos seguem pelo alias`);
});

test('espaço profundo animado da verificação completa não liga dentro do Cortex (o cenário da biblioteca é o fundo)', () => {
  const src = read('src/view-deep.js');
  assert.match(src, /const inCortex = Boolean\(panel\.closest\('\[data-view-panel="cortex"\]'\)\)/);
  assert.match(src, /const spaceOn = which !== 'intro' && !inCortex;/);
  assert.match(src, /const on = !inCortex &&/);
});

test('processo principal: a análise profunda é instrumento do Cortex e a da pessoa entra na memória dele', () => {
  const main = joined('main.cjs');
  assert.match(main, /deepRun: async \(\) => \{ const result = await deepAnalysis\.run\(\{ origem: 'cortex' \}\);/);
  assert.match(main, /deepReady: \(\) => Boolean\((?:nx\.)?mainWindow && !(?:nx\.)?mainWindow\.isDestroyed\(\)\)/);
  assert.match(main, /deepCancel: \(\) => deepAnalysis\.cancel\(\)/);
  assert.match(main, /(?:nx\.)?cortex\.observeDeep\(result, 'pessoa'\)/);
  assert.match(main, /registerIpcHandler\('cortex:tool-answer'/);
  const preload = read('preload.cjs');
  assert.match(preload, /cortexToolAsk: \(\) => call\('cortex:tool-ask'\)/);
  assert.match(preload, /cortexToolAnswer: \(id, yes\) => call\('cortex:tool-answer', \{ id, yes \}\)/);
});

test('parte de análise: os painéis vêm da memória do Cortex (com o cérebro antigo de reserva) e a análise rápida vai para ela', () => {
  const src = read('src/view-analysis.js');
  assert.match(src, /bridge\.cortexViews\(\)/);
  assert.match(src, /bridge\.cortexQuick\(/);
  for (const fn of ['renderLearning', 'renderEpisodes', 'renderLedger', 'renderHabit', 'renderInsights']) assert.match(src, new RegExp(`function ${fn}\\(\\)[\\s\\S]*?memory`), `${fn} usa a memória`);
  assert.doesNotMatch(src, /innerHTML = [^;]*\$\{(?!escapeHtml|Math|Number|e\.minutes|p\.processId|DAY_SHORT|String|rgb|alpha|hour|Nexo\.constellation|ledger|episodes|rows|average|isNow|peak|culprit|e\.events|Math\.max)[a-z]+\.(name|culprit|title)\}/i, 'nome vindo da memória sempre escapado');
  const main = joined('main.cjs');
  assert.match(main, /registerIpcHandler\('cortex:quick', async \(_event, data\) => (?:nx\.)?cortex\.observeQuick\(data, await getSystemSnapshot\(\)\.catch\(\(\) => null\)\)\)/);
  assert.match(main, /registerIpcHandler\('cortex:views', async \(\) => (?:nx\.)?cortex\.views\(\)\)/);
});

test('propostas: o plano e o que a pessoa aplicou (e o depois do reinício) chegam ao Cortex; a página escapa tudo e só abre o plano', () => {
  const main = joined('main.cjs');
  assert.match(main, /(?:nx\.)?cortex\.observePlan\(plan\)/);
  assert.equal((main.match(/cortex\.observeOptimization\(\{ \.\.\.publicRun\(result\), id \}\)/g) || []).length, 2, 'opt:run e opt:fix');
  assert.match(main, /(?:nx\.)?cortex\.observeOptimization\(result, 'reinicio'\)/);
  assert.match(main, /registerIpcHandler\('cortex:proposals', async \(\) => (?:nx\.)?cortex\.proposals\(\)\)/);
  assert.match(read('preload.cjs'), /cortexProposals: \(\) => call\('cortex:proposals'\)/);
  const page = joined('src/view-cortex.js');
  const block = page.slice(page.indexOf('function renderProposals'), page.indexOf("$id('cx-proposals')?.addEventListener"));
  for (const field of ['p.title', 'p.id', 'e)']) assert.ok(block.includes(`escapeHtml(${field}`), `${field} escapado`);
  assert.match(page, /Nexo\.openOptimizer\(\{ focus: button\.dataset\.propOpen \}\)/, 'o botão só abre o plano: aplicar é da pessoa');
  assert.match(read('src/view-optimizer.js'), /async function open\(options = \{\}\)/);
});

/* ---------- rodada de correção (revisão da fusão) ---------- */

test('m-1: o pedido de instrumento fica fora das abas (visível em Investigações e em Análise)', () => {
  const html = read('index.html');
  const at = html.indexOf('id="cx-tool-ask"');
  assert.ok(at > html.indexOf('id="cx-parts"'), 'depois das abas');
  assert.ok(at < html.indexOf('id="cx-investigacoes"'), 'antes das duas partes');
  assert.equal(html.split('id="cx-tool-ask"').length, 2);
});

test('m-6: sem CSS morto da antiga página da Análise', () => {
  assert.doesNotMatch(read('style.css'), /body\[data-view="analysis"\]/);
});

test('m-7: os recursos da Análise só redesenham com a aba de análise aberta (e redesenham ao trocar de aba)', () => {
  const src = read('src/features.js');
  // Fase 1: o mapa sala → recursos; fora das salas que hospedam recursos, nada redesenha.
  assert.match(src, /if \(view !== 'cortex'\) return view;\s*const sala = Nexo\.cortexPart \? Nexo\.cortexPart\(\) : 'analise';\s*return Object\.hasOwn\(HOSTED, sala\) \? HOSTED\[sala\] : null;/);
  assert.match(src, /Nexo\.on\('cortex-part'/);
});

test('m-8: vindo de um "Analisar", rola até as abas de novo depois que o topo do Cortex enche', () => {
  const src = joined('src/view-cortex.js');
  // Fase 1 (m-1 da revisão): rola até a seção pedida pelo atalho, ou até as abas sem ela.
  assert.match(src, /if \(scroll\) \{ scrollTarget = anchor \|\| null; scrollToTarget\(\); cx\.scrollAfterRender = true; \}/);
  assert.match(src, /renderAll\(\);\s*if \(cx\.scrollAfterRender\) \{ cx\.scrollAfterRender = false; requestAnimationFrame\(scrollToTarget\); \}/);
});

test('I-3/m-2: o cartão da proposta avisa a volta que falhou, diz o resultado misto e quais ajustes ganharam (tudo escapado)', () => {
  const src = joined('src/view-cortex.js');
  assert.match(src, /'volta-falhou': 'A volta falhou'/);
  assert.match(src, /Não recomendo aplicar agora: um ajuste testado não voltou ao original/);
  assert.match(src, /misto: 'Resultado misto'/);
  assert.match(src, /escapeHtml\(`Recomendo aplicar: \$\{quoted\(proved\)\}/);
  assert.match(src, /payload\?\.pausa\?\.instrumento === 'analise'/, 'a pausa da verificação vai para a Atividade');
});

test('R-1/R-2: o teste de carga da análise leva o dono "deep" e a vigia lê o calor pelos sensores', () => {
  const main = joined('main.cjs');
  assert.match(main, /async function runCpuBench\(mode, ms, owner = null\)/);
  assert.match(main, /const state = \{ workers: \[\], cancelled: false, owner \};/);
  assert.match(main, /bench: \(mode, ms\) => runCpuBench\(mode, ms, 'deep'\),/);
  assert.match(main, /benchOwner: \(\) => (?:nx\.)?activeBench\?\.owner \|\| null/);
  assert.match(main, /deepHeat: async \(\) => \(\{ \.\.\.require\('(?:\.\/|\.\.\/\.\.\/)src\/cortex\/skills\.cjs'\)\.heatOf\(await getHardwareSensors\(\)\), cpuModel: os\.cpus\(\)\[0\]\?\.model \|\| null, baseMHz: os\.cpus\(\)\[0\]\?\.speed \|\| null \}\)/);
});
