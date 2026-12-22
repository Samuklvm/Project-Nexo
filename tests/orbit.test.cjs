/*
 * Mapa do sistema (src/orbit.js). Erro real do painel (0.11.3, assinatura 45af60c6610a455b): "The major-axis radius
 * provided (-10.05) is negative" — o canvas ainda sem tamanho (tela escondida ou recém-trocada) dava raio negativo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

/** Carrega src/orbit.js num "navegador" mínimo, com o canvas do tamanho pedido. */
function loadOrbit({ width, height, lite = true }) {
  const listeners = {};
  const calls = [];
  const arcs = [];
  const texts = [];
  const clicked = [];
  const onCanvas = {};
  const strict = (name) => (...args) => {
    calls.push(name);
    if (name === 'fillText') texts.push({ text: args[0], x: args[1], y: args[2] });
    if (name === 'arc') arcs.push(args);
    if (name === 'ellipse' && (args[2] < 0 || args[3] < 0)) throw new Error(`IndexSizeError: The major-axis radius provided (${args[2]}) is negative.`);
    if (name === 'arc' && args[2] < 0) throw new Error(`IndexSizeError: The radius provided (${args[2]}) is negative.`);
    if (name === 'createRadialGradient' && (args[2] < 0 || args[5] < 0)) throw new Error('IndexSizeError: negative radius');
    if (name === 'createRadialGradient') return { addColorStop() {} };
    return undefined;
  };
  const context2d = new Proxy({}, { get: (target, key) => (key in target ? target[key] : strict(String(key))), set: (target, key, value) => { target[key] = value; return true; } });
  const canvas = { width: 0, height: 0, style: {}, getContext: () => context2d, getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }), addEventListener: (name, fn) => { onCanvas[name] = fn; } };
  const context = {
    console, Math, Number, String, Object, Array, Set, Map, Promise, Error,
    devicePixelRatio: 1,
    performance: { now: () => 1000 },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ getPropertyValue: () => '#5ad7ff' }),
    MutationObserver: class { observe() {} },
    addEventListener: () => {},
    document: {
      hidden: false, body: {},
      getElementById: (id) => (id === 'orbit-canvas' ? canvas : null),
      querySelector: (selector) => (selector.startsWith('.metric') ? { click: () => clicked.push(selector) } : null),
      addEventListener: () => {}
    },
    Nexo: {
      state: { view: 'home', snapshot: { cpuUsage: 30, memoryPercent: 50, primaryDrive: { usedPercent: 40 } } },
      effectsLite: lite,
      charts: { palette: () => ({}), hex: (color) => color },
      clock: { add: () => {} },
      store: { live: () => [{ gpu: 20 }], hottest: () => 55 },
      isIdle: () => false,
      on: (name, fn) => { (listeners[name] ||= []).push(fn); }
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'src', 'orbit.js'), 'utf8'), context);
  const emit = (name, value) => (listeners[name] || []).forEach((fn) => fn(value));
  return { emit, calls, texts, arcs, clicked, onCanvas };
}

test('mapa do sistema: canvas ainda sem tamanho não desenha raio negativo', () => {
  const { emit, calls } = loadOrbit({ width: 0, height: 0 });
  assert.doesNotThrow(() => emit('view', 'home'));
  assert.doesNotThrow(() => emit('snapshot'));
  assert.ok(!calls.includes('ellipse'), 'sem tamanho, não desenha as órbitas');
});

test('mapa do sistema: canvas estreito (menor que a margem) também não quebra', () => {
  const { emit } = loadOrbit({ width: 50, height: 30 });
  assert.doesNotThrow(() => emit('view', 'home'));
});

test('mapa do sistema: com tamanho de verdade, desenha as cinco órbitas', () => {
  const { emit, calls } = loadOrbit({ width: 480, height: 300 });
  emit('view', 'home');
  assert.equal(calls.filter((name) => name === 'ellipse').length, 5);
});

test('mapa do sistema: mostra só os nomes (o número fica na lista) e tocar num planeta abre o histórico dele', () => {
  const { emit, texts, arcs, clicked, onCanvas } = loadOrbit({ width: 640, height: 400 });
  emit('view', 'home');
  assert.deepEqual(texts.map((item) => item.text).sort((a, b) => a.localeCompare(b)), ['home.cpu', 'home.memory', 'home.storage', 'home.temperature', 'home.video']);
  assert.ok(texts.every((item) => !/\d/.test(item.text)), 'nenhuma leitura repetida no mapa');
  onCanvas.click({ clientX: 320, clientY: 200 });
  assert.equal(clicked.length, 0, 'a estrela do meio não é um planeta');
  for (const [x, y] of arcs) onCanvas.click({ clientX: x, clientY: y });
  assert.equal(new Set(clicked).size, 5);
});

test('Início: cada componente tem uma leitura só na tela', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const home = html.slice(html.indexOf('data-view-panel="home"'), html.indexOf('data-view-panel="cortex"'));
  const metrics = [...home.matchAll(/data-metric="(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(metrics, ['cpu', 'memory', 'disk', 'gpu', 'temperature']);
  for (const metric of metrics) assert.ok(home.includes(`id="trend-${metric}"`), `falta o histórico de ${metric}`);
  assert.doesNotMatch(home, /orbit-legend|id="chart-\w+-value"/, 'número repetido no Início');
});
