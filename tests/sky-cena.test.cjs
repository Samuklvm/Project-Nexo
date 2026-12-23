// Fundo padrão (Biome Flowers): as camadas embutidas, a ordem de carga e quando a cena pode andar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ler = (arquivo) => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8').replace(/\r\n/g, '\n');

/** Um app de mentira, só com o que src/sky-cena.js usa. */
function montar({ leve = false, reduzir = false, papel = '', placa = true, foco = true, sala = '' } = {}) {
  const quadros = [];
  const estado = { foco, papel, leve, sala, pensando: false, criadas: 0, soltas: 0, job: null };
  const ouvintes = {};
  const daPagina = {};
  const relogios = [];
  const canvas = () => ({ width: 0, height: 0, setAttribute() {}, addEventListener() {}, remove() { estado.naTela = false; } });
  const Nexo = {
    get effectsLite() { return estado.leve; },
    on: (nome, fn) => { (ouvintes[nome] ||= []).push(fn); },
    inSala: (id) => estado.sala === id,
    clock: { add: (job) => { estado.job = job; } },
    sky: { prefs: () => ({ twinkle: false, fireflies: true, cursor: true }) }
  };
  const window = { NexoFloresCamadas: { ceu: 'data:,' }, NexoConversaView: { status: () => ({ busy: estado.pensando }) } };
  const body = { dataset: {} };
  const contexto = {
    window, Nexo, console: { warn() {} }, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
    Image: class { decode() { return Promise.resolve(); } },
    matchMedia: () => ({ matches: reduzir }),
    addEventListener() {},
    setTimeout: (fn, ms) => relogios.push({ fn, ms }), clearTimeout: (id) => { if (id) relogios[id - 1].fn = () => {}; },
    NexoFloresDesenho: { PLANOS: ['ceu'], criar: () => { if (!placa) return null; estado.criadas += 1; return { quadro: (q) => quadros.push({ ...q }), solta: () => { estado.soltas += 1; } }; } },
    document: {
      body, hidden: false, hasFocus: () => estado.foco, addEventListener: (nome, fn) => { daPagina[nome] = fn; }, getElementById: () => null,
      createElement: canvas,
      documentElement: { addEventListener() {}, style: { getPropertyValue: () => estado.papel } },
      querySelector: () => ({ appendChild: () => { estado.naTela = true; } })
    }
  };
  vm.runInNewContext(ler('src/sky-cena.js'), contexto);
  const assenta = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  const esconder = (sim) => { contexto.document.hidden = sim; return daPagina.visibilitychange(); };
  return { estado, quadros, body, Nexo, assenta, relogios, esconder, avisa: (nome) => ouvintes[nome].forEach((fn) => fn()) };
}

test('fundo padrão: as cinco camadas vêm embutidas, em webp, e o vídeo antigo saiu', () => {
  const contexto = { window: {} };
  vm.runInNewContext(ler('assets/scene/flores-camadas.js'), contexto);
  const camadas = contexto.window.NexoFloresCamadas;
  const estrelas = camadas.estrelas;
  assert.ok(camadas.folhas.length >= 7000 && camadas.folhas.length % 7 === 0 && camadas.folhas.every(Number.isFinite), 'x, y, altura, sorte e cor de cada folha');
  delete camadas.estrelas;
  delete camadas.folhas;
  assert.ok(estrelas.length >= 160 && estrelas.length % 4 === 0 && estrelas.every((n) => n >= 0 && n <= 1), 'x, y, força e fase de cada estrela');
  assert.deepEqual(Object.keys(camadas), ['ceu', 'terra', 'juncos', 'luzes', 'mapa']);
  for (const [nome, dado] of Object.entries(camadas)) {
    assert.ok(dado.startsWith('data:image/webp;base64,'), `${nome} precisa ser data: (o WebGL recusa imagem de file://)`);
    assert.equal(Buffer.from(dado.split(',')[1], 'base64').subarray(8, 12).toString(), 'WEBP', nome);
  }
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'assets/scene/flores.mp4')), false);
  const html = ler('index.html');
  assert.ok(html.indexOf('src/sky-cena/desenho.js') > 0 && html.indexOf('src/sky-cena/desenho.js') < html.indexOf('src/sky-cena.js'));
});

test('fundo padrão: começa igual à imagem parada e o movimento cresce aos poucos', async () => {
  const app = montar();
  await app.assenta();
  assert.equal(app.estado.naTela, true);
  assert.equal(app.quadros[0].forca, 0);
  for (let i = 0; i < 40; i += 1) assert.equal(app.estado.job(0, 33), true);
  const meio = app.quadros.at(-1).forca;
  assert.ok(meio > 0.3 && meio < 0.8, `força no meio: ${meio}`);
  for (let i = 0; i < 60; i += 1) app.estado.job(0, 33);
  assert.equal(app.quadros.at(-1).forca, 1);
  assert.equal(app.quadros.at(-1).estrelas, 0, 'estrelas piscando desligadas em Ajustes');
});

test('fundo padrão: fica a imagem parada no modo Leve, com menos movimento, com outro papel de parede e sem placa', async () => {
  for (const caso of [{ leve: true }, { reduzir: true }, { papel: 'url("x")' }, { placa: false }]) {
    const app = montar(caso);
    await app.assenta();
    assert.ok(!app.estado.naTela && !app.estado.job, JSON.stringify(caso));
  }
});

test('fundo padrão: para fora de foco e sai da placa quando a pessoa escolhe outro papel de parede', async () => {
  const app = montar();
  await app.assenta();
  app.estado.foco = false;
  assert.equal(app.estado.job(0, 33), false);
  app.estado.papel = 'url("x")';
  app.avisa('wallpaper');
  await app.assenta();
  assert.equal(app.estado.soltas, 1);
  assert.equal(app.estado.naTela, false);
  app.estado.papel = '';
  app.avisa('wallpaper');
  await app.assenta();
  assert.equal(app.estado.criadas, 2, 'voltar ao padrão monta a cena de novo');
});

test('fundo padrão: placa lenta desce a resolução e, se nem assim, fica a imagem parada', async () => {
  const app = montar();
  await app.assenta();
  const larguras = new Set();
  for (let i = 0; i < 200 && app.estado.naTela; i += 1) { larguras.add(app.Nexo.skyCena.stats().largura); app.estado.job(0, 120); }
  assert.ok(larguras.size >= 3, `resoluções: ${[...larguras]}`);
  assert.equal(app.Nexo.skyCena.stats().desistiu, true);
  assert.equal(app.estado.soltas, 1);
});

test('atrás da Conversa o fundo é sempre o padrão, mesmo com outro papel de parede no resto do app', async () => {
  const app = montar({ papel: 'url("x")', sala: 'conversa' });
  await app.assenta();
  assert.equal(app.estado.naTela, true);
  assert.equal(app.body.dataset.fundo, 'flores');
  app.estado.sala = 'saude';
  app.avisa('cortex-part');
  await app.assenta();
  assert.equal(app.estado.naTela, false, 'fora da Conversa volta a imagem da pessoa');
  assert.equal(app.body.dataset.fundo, undefined);
});

test('o campo venta mais enquanto a IA pensa, e só na Conversa', async () => {
  const anda = async (sala, pensando) => {
    const app = montar({ sala });
    await app.assenta();
    app.estado.pensando = pensando;
    for (let i = 0; i < 90; i += 1) app.estado.job(0, 33);
    return app.quadros.at(-1).t;
  };
  const calmo = await anda('conversa', false);
  assert.ok(await anda('conversa', true) > calmo * 1.15);
  assert.equal(await anda('', true), calmo);
});

test('fundo padrão: escondida, a cena sai da memória depois de 10 s e volta com a janela', async () => {
  const app = montar();
  await app.assenta();
  assert.equal(app.estado.criadas, 1);
  await app.esconder(true);
  assert.equal(app.estado.soltas, 0, 'uma escondida rápida não desmonta nada');
  assert.equal(app.relogios.at(-1).ms, 10000);
  await app.esconder(false);
  app.relogios.at(-1).fn();
  assert.equal(app.estado.soltas, 0, 'voltou antes do prazo');
  await app.esconder(true);
  app.relogios.at(-1).fn();
  assert.equal(app.estado.soltas, 1);
  await app.esconder(false);
  assert.equal(app.estado.criadas, 2);
  assert.equal(app.quadros.at(-1).forca, 0, 'recomeça igual à imagem parada');
});
