/*
 * Recursos das telas: carrega src/features.js e os src/feats-*.js num contexto isolado (sem Electron nem DOM real)
 * e confere que cada tela tem pelo menos 30 recursos em cada sistema, que nada se repete e que TODO cálculo
 * roda sem erro com o PC vazio (primeira abertura) e com um PC cheio de dados.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const { montar, VIEWS } = require('./recursos-contexto.cjs');

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function load(platform, opcoes) {
  const { context, scripts } = montar(platform, opcoes);
  vm.createContext(context);
  for (const { codigo, filename } of scripts) vm.runInContext(codigo, context, { filename });
  return context;
}

for (const platform of ['win32', 'linux']) {
  test(`recursos (${platform}): pelo menos 30 por tela, sem repetir, com título, ícone e tipo válidos`, () => {
    const ctx = load(platform);
    const icons = new Set([...require('./helpers/fontes.cjs').joined('src/features.js').match(/const ICONS = \{([\s\S]*?)\n  \};/)[1].matchAll(/^\s+([a-z]+):/gm)].map((m) => m[1]));
    for (const view of VIEWS) {
      const list = ctx.NexoFeatures.forView(view);
      assert.ok(list.length >= 30, `${view}: só ${list.length} recursos no ${platform}`);
      assert.equal(new Set(list.map((d) => d.id)).size, list.length, `${view}: id repetido`);
      for (const def of list) {
        assert.ok(def.title.length >= 4 && def.title.length <= 60, `${view}/${def.id}: título`);
        assert.ok(['leitura', 'ferramenta', 'acao'].includes(def.kind), `${view}/${def.id}: tipo ${def.kind}`);
        assert.ok(icons.has(def.icon), `${view}/${def.id}: ícone ${def.icon} não existe`);
        if (def.kind !== 'leitura') assert.ok(def.action, `${view}/${def.id}: ferramenta/ação sem botão`);
        for (const need of def.needs || []) assert.ok(ctx.NexoFeatures.sources[need], `${view}/${def.id}: fonte ${need} não existe`);
      }
    }
  });

  for (const full of [false, true]) {
    test(`recursos (${platform}): todo cálculo roda sem erro com ${full ? 'um PC cheio de dados' : 'o PC vazio (primeira abertura)'}`, async () => {
      const ctx = load(platform, { full });
      ctx.NexoFeatures.makeContext().src; // garante a API
      // Primeira passada dispara as fontes; a segunda usa o que chegou.
      for (let round = 0; round < 2; round += 1) {
        const c = ctx.NexoFeatures.makeContext();
        for (const view of VIEWS) for (const def of ctx.NexoFeatures.forView(view)) {
          for (const need of def.needs || []) c.src(need);
          let out;
          assert.doesNotThrow(() => { out = def.compute(c); }, `${view}/${def.id} quebrou`);
          if (out) {
            assert.ok(out.value !== undefined, `${view}/${def.id}: resultado sem valor`);
            assert.ok(!/NaN|undefined|Infinity|\[object/.test(`${out.value} ${out.unit || ''} ${out.detail || ''}`), `${view}/${def.id}: texto estranho → ${out.value} ${out.unit || ''} · ${out.detail || ''}`);
            if (out.bar !== undefined) assert.ok(Number.isFinite(out.bar), `${view}/${def.id}: barra inválida`);
            for (const row of out.list || []) assert.ok(!/NaN|undefined/.test(row.join(' ')), `${view}/${def.id}: lista com ${row}`);
          }
          if (def.action && typeof def.action.label === 'function') assert.equal(typeof def.action.label(c, out), 'string');
          if (def.action?.when) assert.doesNotThrow(() => def.action.when(c, out), `${view}/${def.id}: condição do botão quebrou`);
        }
        await settle();
      }
      if (full) {
        const c = ctx.NexoFeatures.makeContext();
        const filled = VIEWS.flatMap((view) => ctx.NexoFeatures.forView(view).map((def) => def.compute(c))).filter((out) => out && out.value !== null && out.value !== undefined).length;
        const total = VIEWS.reduce((sum, view) => sum + ctx.NexoFeatures.forView(view).length, 0);
        assert.ok(filled / total > 0.9, `com dados, ${filled} de ${total} recursos mostraram algo`);
      }
    });
  }
}

test('novidades: a versão do package.json tem notas, com emojis, seções e itens', () => {
  const ctx = load('win32');
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const versions = ctx.NexoNovidades.versions;
  const entry = versions.find((v) => v.version === version);
  assert.ok(entry, `falta a entrada da ${version} em src/novidades.js`);
  assert.equal(versions[0].version, version, 'a versão mais nova vem primeiro');
  for (const v of versions) {
    assert.match(v.version, /^\d+\.\d+\.\d+$/);
    assert.match(v.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(v.title && v.emoji && v.sections.length, v.version);
    for (const s of v.sections) { assert.ok(['new', 'up', 'fix'].includes(s.tone), `${v.version}: tom ${s.tone}`); assert.ok(s.items.length > 0); for (const item of s.items) assert.ok(item.emoji && item.title && item.text, `${v.version}: item incompleto`); }
  }
  // As novidades são para quem usa: nada dos bastidores do criador (painel, testes, ferramentas de análise do código).
  const BACKSTAGE = /painel do criador|\bteste(s)? (novo|automático|automáticos)|\bCI\b|SonarCloud|SonarQube|CodeAnt|Devin|CodeQL|workflow|auditoria/i;
  for (const v of versions) {
    for (const text of [v.title, v.tagline, ...v.sections.flatMap((s) => s.items.flatMap((item) => [item.title, item.text]))]) assert.doesNotMatch(String(text || ''), BACKSTAGE, `${v.version}: "${text}" é coisa de bastidor`);
  }
});

test('instalador visual: mesma versão do app (o nome do arquivo e a tela do instalador usam essa versão)', () => {
  const app = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const launcher = JSON.parse(fs.readFileSync(path.join(root, 'installer-launcher', 'package.json'), 'utf8')).version;
  assert.equal(launcher, app, 'atualize installer-launcher/package.json junto com a versão do app');
});

test('sessões/fundo: o relatório guarda o programa de fundo como objeto (não lista) e o cartão mostra ele', () => {
  // Erro real do painel (assinatura 2cef73096c38be04): "((intermediate value) || []).map is not a function".
  const ctx = load('win32');
  const def = ctx.NexoFeatures.forView('sessions').find((item) => item.id === 'fundo');
  const sessions = [
    { report: { background: { cpu: { name: 'chrome', avg: 22, presence: 0.6 }, gpu: null } } },
    { report: { background: { cpu: { name: 'chrome', avg: 18, presence: 0.4 } } } },
    { report: { background: { cpu: [{ name: 'discord' }] } } },
    { report: { background: { cpu: null } } },
    { report: {} }
  ];
  const c = Object.create(ctx.NexoFeatures.makeContext(), { sessions: { value: sessions } });
  let out;
  assert.doesNotThrow(() => { out = def.compute(c); });
  assert.equal(out.value, 'chrome');
  assert.match(out.detail, /2 sessões/);
});
