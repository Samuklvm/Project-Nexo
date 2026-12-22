// Recursos das telas, Atlas e atividades: o texto nasce no idioma da pessoa e nada depende de frase em português.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const I18n = require('../src/i18n.js');
const Atlas = require('../src/atlas.js');
const { montar, VIEWS, ATIVIDADES } = require('./recursos-contexto.cjs');
const { comIdiomaFalso } = require('./idioma-falso.cjs');

const settle = () => new Promise((resolve) => { setImmediate(resolve); });
function load(platform, opcoes) {
  const { context, scripts } = montar(platform, opcoes);
  vm.createContext(context);
  for (const { codigo, filename } of scripts) vm.runInContext(codigo, context, { filename });
  return context;
}
// Texto que sobra depois de tirar as chaves ‹…›: nomes, números e unidades podem; palavra com acento ou frase em português, não.
const sobra = (texto) => String(texto ?? '').replace(/‹[^›]*›/g, '');
const PORTUGUES = /[ãõçáéíóúâêô]|\b(de|da|do|para|com|sem|uma?|os|as|nos?|nas?|este|esta|seu|sua|mais|dias?|horas?|agora|ligad[oa]|desligad[oa])\b/i;
// O que o PC de mentira traz pronto (nomes de peças, discos, planos e diário gravados antes).
const DO_PC = new Set(['D: Jogos', 'Equilibrado', 'Alto desempenho', 'Desligar gravação', 'Plano de energia', 'EPP 20 deixou o núcleo 4% mais rápido', 'GPU no limite', 'Da conta', 'pessoa@exemplo.com']);

for (const platform of ['win32', 'linux']) {
  test(`recursos (${platform}): com outro idioma, nenhum cartão mostra texto fixo em português`, () => comIdiomaFalso(async () => {
    const ctx = load(platform, { full: true });
    const achados = [];
    const confere = (onde, texto) => { const resto = sobra(texto); if (PORTUGUES.test(resto) && ![...DO_PC].some((nome) => resto.includes(nome))) achados.push(`${onde}: ${texto}`); };
    for (let volta = 0; volta < 2; volta += 1) {
      const c = ctx.NexoFeatures.makeContext();
      for (const view of VIEWS) for (const def of ctx.NexoFeatures.forView(view)) {
        for (const fonte of def.needs || []) c.src(fonte);
        const out = def.compute(c);
        if (volta === 0) continue;
        const onde = `${view}/${def.id}`;
        confere(onde, def.title); confere(onde, def.empty);
        if (out) for (const texto of [out.value, out.unit, out.detail, ...(out.list || []).flat()]) confere(onde, texto);
        const rotulo = def.action?.label;
        confere(onde, typeof rotulo === 'function' ? rotulo(c, out) : rotulo);
      }
      await settle();
    }
    assert.deepEqual([...new Set(achados)], []);
  }));
}

test('recursos: trocar o idioma com o app aberto refaz a lista, com os mesmos cartões', () => {
  const ctx = load('win32');
  const antes = ctx.NexoFeatures.forView('home').map((d) => [d.id, d.title]);
  comIdiomaFalso(() => {
    const depois = ctx.NexoFeatures.forView('home');
    assert.deepEqual(depois.map((d) => d.id), antes.map(([id]) => id));
    for (const d of depois) assert.match(d.title, /^‹/, d.id);
  });
  assert.deepEqual(ctx.NexoFeatures.forView('home').map((d) => [d.id, d.title]), antes);
});

test('Atlas: títulos, áreas e achados vêm do idioma, e "turbo", "latência" e "energia" são assuntos, não palavras do texto', () => {
  const porTema = (tema) => Atlas.ITEMS.filter((i) => i.temas?.includes(tema)).map((i) => i.id);
  const antes = ['turbo', 'latencia', 'energia'].map(porTema);
  for (const lista of antes) assert.ok(lista.length > 0);
  comIdiomaFalso(() => {
    for (const item of Atlas.ITEMS) for (const campo of ['titulo', 'resumo', 'porque']) assert.equal(item[campo], `‹atlas.item.${item.id}.${campo}›`);
    for (const tabela of [Atlas.STATUS, Atlas.FAME, Atlas.AREA, Atlas.TEMA]) for (const nome of Object.values(tabela)) assert.match(nome, /^‹atlas\./);
    assert.deepEqual(['turbo', 'latencia', 'energia'].map(porTema), antes);
    // O cartão "Tudo sobre turbo" abre a busca com o nome do assunto: a busca tem de achar os mesmos itens.
    for (const tema of ['turbo', 'latencia', 'energia']) {
      const achou = Atlas.ITEMS.filter((i) => Atlas.busca(i).includes(Atlas.TEMA[tema].toLocaleLowerCase())).map((i) => i.id);
      assert.deepEqual(achou, porTema(tema));
    }
    const lidos = [
      Atlas.evaluateFacts({ platform: 'win32', hags: 2, gameMode: 0, historical: 1, vbs: 2, hvci: true, memory: [{ capacity: 8e9, speed: 3600, configured: 2133 }], displays: [{ name: 'X', current: 60, max: 144 }] }),
      Atlas.evaluateFacts({ platform: 'linux', ppd: true, powerProfile: 'balanced', mangohud: false, gamemode: true, governor: 'powersave', session: 'wayland' })
    ];
    for (const fatos of lidos) for (const [id, achado] of Object.entries(fatos)) assert.match(achado.text, /^‹atlas\.leitura\./, id);
  });
});

test('atividades: guardam o tipo; as antigas, só com título em português, continuam reconhecidas em qualquer idioma', () => {
  const guardadas = [{ title: 'Limpeza segura', detail: '1 GB', timestamp: 2 }, { tipo: 'raio-x-do-pc', title: 'PC X-ray', timestamp: 1 }, { title: 'Título que não existe mais', timestamp: 0 }];
  const ctx = { window: { NexoI18n: I18n }, Nexo: { keys: { activity: 'a' } }, readJSON: () => guardadas };
  vm.runInNewContext(ATIVIDADES, ctx);
  const ler = () => JSON.parse(JSON.stringify(ctx.Nexo.atividades().map((a) => [a.tipo, a.title])));
  assert.deepEqual(ler(), [['limpeza-segura', 'Limpeza segura'], ['raio-x-do-pc', 'Raio-X do PC'], ['titulo-que-nao-existe-mais', 'Título que não existe mais']]);
  comIdiomaFalso(() => assert.deepEqual(ler().map(([, titulo]) => titulo), ['‹common.atividade.tipo.limpeza-segura›', '‹common.atividade.tipo.raio-x-do-pc›', 'Título que não existe mais']));
});
