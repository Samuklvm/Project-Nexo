'use strict';
/*
 * Fase 1 do cérebro: Sessões, Extremo (laboratório) e Manutenção viram salas do Cortex. As três páginas saem da barra,
 * todo caminho antigo (go, data-goto, atalhos dos recursos, Atlas, busca, Início, telemetria, tema da barra, novidades)
 * cai no Cortex já na sala certa, e nenhum id usado pelos módulos que mudaram de lugar se perde ou se repete.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { joined, comTextos } = require('./helpers/fontes.cjs');

const root = path.join(__dirname, '..');
const read = (file) => require('./helpers/fontes.cjs').joined(file); // antigos monólitos: as partes juntas
const SALAS = ['conversa', 'investigacoes', 'analise', 'sessoes', 'laboratorio', 'saude']; // 0.11.17 (item 20): a Conversa é a principal

/** Roda o ui-kit.js com um DOM mínimo e devolve o Nexo (para chamar o Nexo.go de verdade). */
function loadUiKit() {
  const emitted = [];
  const parts = [];
  const stage = { scrollTo() {} };
  const body = { dataset: {}, classList: { toggle() {} } };
  const context = {
    Nexo: { state: { view: 'home' }, emit: (name, value) => emitted.push([name, value]), showCortexPart: (part, opts) => parts.push([part, opts]) },
    $$: () => [], $: (sel) => (sel === '#stage' ? stage : null), setText() {},
    document: { body, getElementById: () => null, addEventListener() {}, activeElement: null },
    desktopBridge: null, localStorage: { getItem: () => null, setItem() {} }, escapeHtml: (s) => String(s), window: {}
  };
  context.window.NexoRailTheme = require('../src/rail-theme.js');
  vm.createContext(context);
  vm.runInContext(read('src/ui-kit.js'), context, { filename: 'src/ui-kit.js' });
  return { Nexo: context.Nexo, emitted, parts, body };
}
const titles = () => [...read('src/ui-kit.js').match(/const TITLES = \{([^}]+)\}/)[1].matchAll(/(\w+):\s*'/g)].map((m) => m[1]);
const aliases = () => {
  const { Nexo } = loadUiKit();
  return Nexo;
};

test('Nexo.go: as páginas antigas abrem o Cortex na sala certa (e rolam até as abas)', () => {
  const { Nexo, parts, body, emitted } = loadUiKit();
  for (const [view, part] of [['sessions', 'sessoes'], ['lab', 'laboratorio'], ['maintenance', 'saude'], ['optimize', 'saude'], ['analysis', 'analise']]) {
    Nexo.go(view);
    assert.equal(Nexo.state.view, 'cortex', view);
    assert.equal(body.dataset.view, 'cortex', view);
    assert.deepEqual(parts.at(-1)[0], part, view);
    assert.equal(parts.at(-1)[1].scroll, true, `${view}: rola até a sala`);
    assert.deepEqual(emitted.at(-1), ['view', 'cortex']);
  }
  const before = parts.length;
  Nexo.go('cortex');
  assert.equal(parts.length, before, 'pela barra, fica a sala que estava aberta');
  Nexo.go('constructor');
  assert.equal(Nexo.state.view, 'home');
});

test('barra e páginas: Sessões, Extremo e Manutenção saem da barra e não são mais páginas', () => {
  const html = read('index.html');
  for (const view of ['sessions', 'lab', 'maintenance']) {
    assert.doesNotMatch(html, new RegExp(`data-view="${view}"`), `${view}: sem item na barra`);
    assert.doesNotMatch(html, new RegExp(`data-view-panel="${view}"`), `${view}: sem página própria`);
    assert.ok(!titles().includes(view), `${view} fora do TITLES`);
  }
  assert.deepEqual(titles(), ['home', 'cortex', 'library', 'drivers', 'atlas', 'hardware', 'activity', 'settings']);
  assert.doesNotMatch(html, /data-view-panel="updates"/, 'Atualizações é uma aba dos Ajustes');
});

test('salas do Cortex: seis abas com roving tabindex e aria, cada uma com o seu painel', () => {
  const html = read('index.html');
  const cortex = html.slice(html.indexOf('data-view-panel="cortex"'), html.indexOf('<!-- JOGOS -->'));
  const nav = cortex.slice(cortex.indexOf('id="cx-parts"'), cortex.indexOf('</nav>', cortex.indexOf('id="cx-parts"')));
  assert.match(nav, /role="tablist"/);
  const tabs = [...nav.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(tabs.map((t) => t.match(/data-cx-part="([a-z]+)"/)[1]), SALAS, 'ordem: Conversa · Investigações · Análise e otimização · Sessões · Laboratório · Saúde');
  tabs.forEach((tab, i) => {
    const part = SALAS[i];
    assert.match(tab, new RegExp(`id="cx-part-${part}"`));
    assert.match(tab, new RegExp(`aria-controls="cx-${part}"`));
    assert.match(tab, new RegExp(`aria-selected="${i === 0}"`));
    if (i > 0) assert.match(tab, /tabindex="-1"/, `${part}: fora da ordem do Tab até ser escolhida`);
    assert.match(cortex, new RegExp(`id="cx-${part}" role="tabpanel" aria-labelledby="cx-part-${part}"`), `${part}: painel`);
  });
  // O Laboratório leva a marca de risco; sem abas vazias de fases futuras (a Conversa entrou de verdade na fatia 2 da IA).
  assert.match(nav, /data-cx-part="laboratorio"[^>]*class="[^"]*cx-risco|class="[^"]*cx-risco[^"]*"[^>]*data-cx-part="laboratorio"/);
  assert.doesNotMatch(nav, /oficina|forja|data-cx-part="memoria"/i);
  // A página não usa nomes do jogo do cenário.
  assert.doesNotMatch(cortex, /Silksong|Hollow|Hallownest|Pharloom/i);
});

/** Os ids que cada módulo que mudou de lugar procura, e a sala onde precisam estar. */
const MOVED = {
  sessoes: ['src/view-sessions.js'],
  laboratorio: ['src/view-lab.js', 'src/view-lab-linux.js', 'src/view-scan.js', 'src/view-reboot.js'],
  saude: ['src/view-maintenance.js', 'src/view-optimize.js', 'src/view-inicio.js', 'src/view-net.js', 'src/view-net-carga.js', 'src/view-rede-linux.js', 'src/view-criadores.js']
};
const idsIn = (code) => new Set([...code.matchAll(/getElementById\('([a-z0-9-]+)'\)|clickId\('([a-z0-9-]+)'|\$id\('([a-z0-9-]+)'\)|setText\('([a-z0-9-]+)'|scrollTo\('[a-z]+', '([a-z0-9-]+)'\)/g)].map((m) => m.slice(1).find(Boolean)));

test('nenhum id perdido nem duplicado: cada id dos módulos que mudaram de lugar existe uma vez, dentro da sala certa', () => {
  const html = read('index.html');
  const all = ['src/view-analysis.js', 'src/view-deep.js', 'src/view-optimizer.js', 'src/view-cortex.js', 'src/feats-1.js', 'src/feats-2.js', 'src/feats-3.js', 'src/feats-4.js', ...Object.values(MOVED).flat()];
  const code = all.map(joined).join('\n');
  const ids = idsIn(code);
  assert.ok(ids.size > 120, `ids: ${ids.size}`);
  for (const id of ids) {
    const inHtml = html.split(`id="${id}"`).length - 1;
    const inTemplates = code.split(`id="${id}"`).length - 1 + (code.includes(`.id = '${id}'`) ? 1 : 0);
    assert.ok(inHtml <= 1, `${id} aparece ${inHtml} vezes no index.html`);
    assert.ok(inHtml === 1 || inTemplates >= 1, `${id} não existe nem no index.html nem num modelo de HTML`);
  }
  // Cada id fixo do módulo fica dentro da sala dele (o banner de risco do topo é a exceção: fica na barra de título).
  const room = (part) => {
    const start = html.indexOf(`id="cx-${part}" role="tabpanel"`);
    const next = html.indexOf('role="tabpanel"', start + 30);
    const end = next > 0 ? next : html.indexOf('class="cx-foot"', start);
    return html.slice(start, end);
  };
  for (const [part, files] of Object.entries(MOVED)) {
    const box = room(part);
    assert.ok(box.length > 500, `${part}: sala vazia`);
    for (const id of idsIn(files.map(read).join('\n'))) {
      if (id === 'risk-banner' || !html.includes(`id="${id}"`)) continue;
      assert.match(box, new RegExp(`id="${id}"`), `${id} deveria estar na sala ${part}`);
    }
  }
});

test('caminhos antigos: todo go(), data-goto, goto do Atlas e da análise profunda e atalho de recurso cai numa página ou numa sala', () => {
  const Nexo = aliases();
  const known = new Set(titles());
  const valid = (view) => known.has(view) || (() => { const before = Nexo.state.view; Nexo.go(view); const ok = Nexo.state.view !== 'home' || view === 'home'; Nexo.state.view = before; return ok; })();
  const files = ['src', 'src/views/cortex'].flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`)).concat(['app.js', 'index.html']);
  const found = new Set();
  for (const file of files) {
    const text = read(file);
    for (const m of text.matchAll(/Nexo\.go\('([a-z]+)'\)|\bgo\('([a-z]+)'\)|data-goto="([a-z]+)"|data-deep-goto="([a-z]+)"|goto: '([a-z]+)'|scrollTo\('([a-z]+)'|clickId\('[a-z0-9-]+', '([a-z]+)'\)|\['([a-z]+)', '[^']+'\]/g)) {
      const view = m.slice(1).find(Boolean);
      if (['jogos', 'geral', 'pesado', 'resposta', 'todos', 'leitura', 'ferramenta', 'acao', 'fixados', 'preflight', 'ponto', 'preparar', 'aquecer', 'testar', 'combinar', 'confirmar', 'restaurar'].includes(view)) continue; // listas que não são páginas
      if (/^\['/.test(m[0]) && !/pages = /.test(text.slice(Math.max(0, m.index - 400), m.index))) continue;
      found.add(view);
      assert.ok(valid(view), `${file}: "${view}" não abre nenhuma página nem sala`);
    }
  }
  for (const view of ['sessions', 'lab', 'maintenance', 'optimize', 'analysis']) assert.ok(found.has(view), `atalho antigo "${view}" conferido`);
});

test('tema da página: as salas do Cortex usam tinta e ouro, e a Conversa fica na noite do papel de parede', () => {
  const Rail = require('../src/rail-theme.js');
  assert.equal(Rail.themeFor('cortex', undefined), 'padrao');
  assert.equal(Rail.themeFor('cortex', 'conversa'), 'cortex');
  for (const sala of ['investigacoes', 'analise', 'sessoes', 'saude']) assert.equal(Rail.themeFor('cortex', sala), 'cortex');
  assert.equal(Rail.themeFor('cortex', 'laboratorio'), 'risco');
  assert.equal(Rail.themeFor('home', 'laboratorio'), 'padrao', 'a sala só vale dentro do Cortex');
  const src = joined('src/view-cortex.js');
  assert.match(src, /document\.body\.dataset\.railTheme = window\.NexoRailTheme\.themeFor\('cortex', cx\.part\)/);
});

test('telemetria e busca: os nomes antigos seguem válidos; a busca acha o Cortex e as salas', () => {
  const tel = read('src/telemetry.js');
  for (const view of ['sessions', 'lab', 'maintenance', 'analysis']) assert.match(tel, new RegExp(`'${view}'`), `${view}: dias antigos seguem válidos`);
  const app = comTextos('app.js');
  assert.match(app, /\['cortex', PAGE\('page\.cortex'\)\]/);
  assert.match(app, /\['sessions', \(\) => 'Sessões \(Cortex\)'\]/);
  assert.match(app, /\['lab', \(\) => 'Laboratório \(otimização extrema, beta\)'\]/);
  assert.match(app, /\['maintenance', \(\) => 'Saúde e manutenção \(Cortex\)'\]/);
});

test('recursos: as salas não têm grade; a vigília lê as leituras e a câmara oferece as ações como habilidades', () => {
  const features = read('src/features.js');
  assert.match(features, /const HOSTED = \{ analise: 'analysis', sessoes: 'sessions', laboratorio: 'lab', saude: 'maintenance' \}/);
  assert.match(features, /function forSala\(sala\)/);
  assert.match(features, /async function runSkill\(sala, id\)/);
  const html = read('index.html');
  assert.doesNotMatch(html, /data-feats-host=/);
  assert.match(html, /id="cx-vigilia"/);
  assert.match(html, /id="cx-camara-head"/);
  const view = joined('src/view-cortex.js');
  assert.match(view, /NexoFeatures\?\.forSala/);
  assert.match(view, /NexoFeatures\?\.runSkill/);
});

test('módulos das salas acordam com a sala (evento "sala"), não com a página antiga', () => {
  assert.match(read('src/view-sessions.js'), /Nexo\.on\('sala', \(part\) => \{ if \(part === 'sessoes'\)/);
  assert.match(read('src/view-lab.js'), /Nexo\.on\('sala', \(part\) => \{ if \(part === 'laboratorio'\)/);
  assert.match(read('src/view-optimize.js'), /Nexo\.on\('sala', \(part\) => \{ if \(part === 'saude'\)/);
  assert.match(read('src/view-maintenance.js'), /Nexo\.inSala\?\.\('saude'\)/);
  assert.match(read('src/fx.js'), /Nexo\.inSala\?\.\('laboratorio'\)/);
  const cortex = joined('src/view-cortex.js');
  assert.match(cortex, /Nexo\.inSala = \(id\) => Nexo\.state\.view === 'cortex' && cx\.part === id/);
  assert.match(cortex, /queueMicrotask/, 'a sala é anunciada uma vez por troca (go + aba no mesmo instante)');
  for (const file of ['src/view-sessions.js', 'src/view-lab.js', 'src/view-optimize.js', 'src/view-maintenance.js', 'src/fx.js']) {
    assert.doesNotMatch(read(file), /view === '(sessions|lab|maintenance)'|state\.view [!=]== '(sessions|lab|maintenance)'/, `${file}: ainda espera a página antiga`);
  }
});
