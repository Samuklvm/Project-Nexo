/*
 * Cortex, Conversa e Imunidade em qualquer idioma (item 41, parte 5): a frase muda com o idioma da tela; o que a IA
 * roda, desfaz e guarda, e o que a Imunidade conclui, é o mesmo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../src/i18n.js');
const { createMainI18n } = require('../electron/i18n-main.cjs');
const Imunidade = require('../src/cortex/imunidade.js');
const Conversa = require('../src/ia/conversa.js');
const { AREAS, createAppTools } = require('../electron/ia-tools/app-control.cjs');
const { PLANS, createPcTools } = require('../electron/ia-tools/pc-actions.cjs');
const { createDeteccaoTools } = require('../electron/ia-tools/deteccao.cjs');
const { createExecutor } = require('../electron/ia-tools/executor.cjs');
const { createLeituras } = require('../electron/mcp/leituras.cjs');
const { anotar } = require('../electron/mcp/acoes.cjs');
const { comIdiomaFalso, CHAVES } = require('./idioma-falso.cjs');

const DIA = 86400000;
const PASTAS = { downloads: '/d', documentos: '/o', 'area-de-trabalho': '/a', imagens: '/i', musicas: '/m', videos: '/v' };
const existe = new Set(CHAVES);
/** Toda chave que apareceu numa frase existe mesmo em locales/pt-BR. */
const conferir = (frase) => {
  assert.match(frase, /^‹[^‹›]+›$/, `sobrou texto fora de locales: ${frase}`);
  assert.ok(existe.has(frase.slice(1, -1)), frase);
};

function ferramentas() {
  let config = { permission: 'pedir', emUso: false, semInterrupcoes: { on: false } };
  const app = createAppTools({
    cortex: {
      settings: async () => config, setSettings: async (patch) => { config = { ...config, permission: patch.permission || config.permission }; return { ok: true }; },
      stats: async () => ({ provadas: 1 }), list: async () => [{ inv: 4, status: 'aguardando', symptom: 'stutter' }], testNow: async () => ({ ok: true }),
      cancelActive: async () => true, proposals: async () => ({ items: [{ title: 'x', status: 'proposta' }] })
    },
    bench: { cpu: async () => ({ mopsPerSec: 12.5, threads: 8 }), local: async (mode) => ({ detail: mode === 'disk' ? { p50: 80, samples: 9 } : { readsPerUs: 14.2 } }), busy: () => false },
    imunidade: { scan: async () => ({ avisos: ['a', 'b'] }) }, rede: { diagnose: async () => ({}) }, biblioteca: { list: async () => [{ store: 'steam' }] },
    sync: { status: async () => ({ vault: 'aberto', unlocked: true }) }, conexoes: { state: async () => ({ providers: [], connected: false }) }
  });
  const pc = createPcTools({
    platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, folders: PASTAS, openPath: async () => '', openExternal: async () => {},
    topProcesses: async () => [{ name: 'chrome', cpu: 9, memMb: 800 }], run: async (_file, args) => ({ code: 0, stdout: args[0] === '/getactivescheme' ? PLANS.economia : '60' })
  });
  const leituras = createLeituras({ canal: async () => ({ items: [], groups: [] }) }).filter((x) => x.name !== 'drivers_verificar');
  const visao = createDeteccaoTools({ detector: { contexto: async () => ({ jogos: [], antiCheats: [] }) } });
  return [...app, ...pc, ...leituras, ...visao];
}
const EXEMPLOS = {
  app_abrir: Object.keys(AREAS).map((area) => ({ area })), cortex_permissao: [{ permissao: 'pedir' }, { permissao: 'sozinho' }], cortex_modos: [{ testarComUso: true, semInterrupcoes: false }, {}],
  lab_medir: ['cpu-multi', 'memoria', 'disco'].map((teste) => ({ teste })), pc_volume: ['subir', 'descer', 'mudo'].map((acao) => ({ acao })), pc_abrir_site: [{ url: 'https://exemplo.test/' }],
  pc_abrir_pasta: Object.keys(PASTAS).map((pasta) => ({ pasta })), pc_abrir_app: [{ app: 'Spotify' }], pc_focar_app: [{ app: 'Spotify' }],
  pc_fechar_app: [{ processo: 'Spotify' }, { processo: 'explorer' }], pc_energia: [{ plano: 'economia' }, { plano: 'desempenho' }], pc_brilho: [{ nivel: 40 }]
};
async function rodarTudo() {
  const out = [];
  for (const tool of ferramentas()) {
    for (const args of EXEMPLOS[tool.name] || [{}]) out.push({ nome: tool.name, ...(await tool.run(args)) });
  }
  return out;
}

test('cada ferramenta da IA responde no idioma da tela, com o mesmo resultado e a mesma volta', async () => {
  const pt = await rodarTudo();
  const outro = await comIdiomaFalso(rodarTudo);
  const decide = (lista) => lista.map((r) => [r.nome, r.ok, r.undo, r.navegar, r.medido?.valor]);
  assert.deepEqual(decide(outro), decide(pt));
  for (const r of outro) { conferir(r.resumo); if (r.medido && r.medido.unidade !== '%' && r.medido.unidade !== 'MB') conferir(r.medido.unidade); }
  for (const r of pt) assert.doesNotMatch(r.resumo, /[{}‹›]|system\.ia\.|undefined/, r.nome);
  const de = (nome) => pt.filter((r) => r.nome === nome).map((r) => r.resumo);
  assert.equal(de('app_abrir')[Object.keys(AREAS).indexOf('biblioteca')], 'Abri: Jogos.');
  assert.deepEqual(de('cortex_modos'), ['Pronto: testar com você no PC ligado e sem interrupções desligado.', 'Nenhum modo pedido. Nada mudou.']);
  assert.equal(de('imunidade_verificar')[0], '2 avisos da Imunidade.');
  assert.equal(de('biblioteca_resumo')[0], '1 jogo na Biblioteca.');
});

test('sem a peça, toda ferramenta do app diz isso no idioma da tela', () => comIdiomaFalso(async () => {
  for (const tool of createAppTools({}).filter((x) => x.name !== 'app_abrir')) {
    const r = await tool.run(EXEMPLOS[tool.name]?.[0] || {});
    assert.equal(r.ok, false);
    conferir(r.resumo);
  }
}));

test('o cartão: espera, recusa, erro e volta saem no idioma da tela; a correção para a IA vai separada', () => comIdiomaFalso(async () => {
  const tool = (name, classe, run) => anotar({ name, classe, description: 'ferramenta de teste', params: { properties: { n: { type: 'integer' } } }, run, undo: async () => ({ ok: true, resumo: 'x' }) });
  const ex = createExecutor({
    permission: () => 'pedir',
    tools: [tool('ler_algo', 'leitura', async () => ({ ok: true })), tool('mudar_algo', 'reversivel', async () => ({ ok: true, undo: { n: 1 } })), tool('apagar_algo', 'destrutiva', async () => ({ ok: false }))]
      .map((x) => ({ ...x, anotacoes: { readOnlyHint: x.classe === 'leitura', destructiveHint: x.classe === 'destrutiva', openWorldHint: false } }))
  });
  const acoes = await ex.handle([{ name: 'ler_algo', args: {} }, { name: 'mudar_algo', args: {} }, { name: 'apagar_algo', args: {} }, { name: 'ler_algo', args: { outro: 1 } }]);
  acoes.forEach((a) => conferir(a.resumo));
  assert.deepEqual(acoes.map((a) => a.estado), ['feito', 'pendente', 'pendente', 'falhou']);
  assert.match(acoes[3].dica, /argumento desconhecido: outro/);
  const feito = await ex.answer(acoes[1], 'confirmar');
  assert.deepEqual([feito.estado, (await ex.answer(feito, 'desfazer')).estado], ['feito', 'desfeito']);
  await assert.rejects(ex.answer(feito, 'recusar'), /^Error: ‹system\.ia\.acao\.resolvida›$/);
}));

test('Imunidade: as mesmas conclusões em qualquer idioma, e nenhuma frase fora de locales', () => {
  const t0 = Date.UTC(2026, 11, 9, 12);
  const ler = () => ({
    ssd: Imunidade.nvme({ fonte: 'wmi', used: 60, critical: 0x0c, media: 3 }, [{ at: t0 - 60 * DIA, used: 40 }, { at: t0 - 30 * DIA, used: 50 }], t0),
    autopsia: Imunidade.autopsia([{ at: t0, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 3 }] }, { at: t0 - DIA, bugcheck: 0xd1, modulos: [] }], { whea: [{ at: t0 - DIA, id: 19 }], tdr: [] }),
    drivers: Imunidade.drivers({ platform: 'win32', drivers: [{ nome: 'WinRing0x64.sys', status: 'Valid' }, { nome: 'foo.sys', status: 'NotSigned' }], hvci: { configured: true, running: false }, blocklist: false }),
    shader: Imunidade.shader([{ id: 'nv-dx', nome: 'NVIDIA DXCache', bytes: 2e9, arquivos: 10 }], { discoLivreGB: 4, driverMudouEm: t0, aberturasDesde: 2 }),
    freio: Imunidade.freio(Array.from({ length: 5 }, () => ({ cpu: 90, cpuClockRatio: 0.7, cpuTemp: 95 })))
  });
  const pt = ler();
  const outro = comIdiomaFalso(ler);
  for (const orgao of Object.keys(pt)) {
    assert.equal(outro[orgao].estado, pt[orgao].estado, orgao);
    assert.deepEqual(outro[orgao].itens.map((i) => i.nivel), pt[orgao].itens.map((i) => i.nivel), orgao);
    assert.ok(outro[orgao].itens.length > 0, orgao);
    for (const i of outro[orgao].itens) assert.match(i.texto, /^‹[^›]+›$/, orgao);
  }
});

test('Conversa: ideias, atalhos das salas e o arquivo exportado acompanham o idioma', () => {
  const guardadas = ['cortex.room.saude.name', 'nav.settings', 'system.ia.conversa.voce'].map((k) => [k, I18n.MESSAGES.en[k]]);
  try {
    Object.assign(I18n.MESSAGES.en, { 'cortex.room.saude.name': 'Health', 'nav.settings': '設定', 'system.ia.conversa.voce': 'You' });
    I18n.setLanguage('en');
    assert.deepEqual(Conversa.placesIn('Open Health, not Healthy, then 設定を開く').map((p) => [p.id, p.label]), [['saude', 'Health'], ['settings', '設定']]);
    assert.deepEqual(Conversa.placesIn('Healthy PC'), [], 'pedaço de palavra não é a sala');
    assert.deepEqual(Conversa.placesIn('Abra a Saúde').map((p) => p.label), ['Health'], 'o nome em português também vale');
    assert.match(Conversa.toMarkdown({ titulo: 'T', msgs: [{ role: 'user', text: 'Oi', at: 1 }] }, 1), /\*\*You\*\*/);
  } finally {
    I18n.setLanguage('pt-BR');
    for (const [k, v] of guardadas) { if (v === undefined) delete I18n.MESSAGES.en[k]; else I18n.MESSAGES.en[k] = v; }
  }
  comIdiomaFalso(() => { assert.equal(Conversa.sugestoes().length, 4); Conversa.sugestoes().forEach(conferir); });
});

test('processo principal: toda chave escrita no código existe em locales/pt-BR, e nx.tr acha em qualquer arquivo', () => {
  const raiz = path.join(__dirname, '..');
  const arquivos = [];
  const andar = (dir) => { for (const e of fs.readdirSync(path.join(raiz, dir), { withFileTypes: true })) { if (e.isDirectory()) andar(`${dir}/${e.name}`); else if (/\.c?js$/.test(e.name)) arquivos.push(`${dir}/${e.name}`); } };
  andar('electron');
  andar('src');
  const faltam = [];
  for (const arquivo of arquivos) {
    const fonte = fs.readFileSync(path.join(raiz, arquivo), 'utf8');
    for (const [, chave] of fonte.matchAll(/\b(?:t|tr|tp|txt|txp|plural)\('((?:common|settings|cortex|lab|imunidade|system)\.[\w.-]+[\w])'/g)) {
      if (!existe.has(chave) && !existe.has(`${chave}_other`)) faltam.push(`${arquivo}: ${chave}`);
    }
  }
  assert.deepEqual(faltam, []);
  const { t } = createMainI18n({ dir: path.join(raiz, 'locales') });
  assert.deepEqual([t('imunidade.update.soWindows'), t('cortex.ocupado.teste'), t('nao.existe', null, 'reserva')], ['Só no Windows.', 'Um teste de desempenho está rodando.', 'reserva']);
});
