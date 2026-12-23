/* v0.11.19, item 66: o plano de energia de cada jogo vale só enquanto ele está aberto, e o de antes sempre volta. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { MAX_TENTATIVAS, createPerfis, sanear } = require('../electron/perf/game-profiles.cjs');
const Perfil = require('../src/views/library/perfil.js');

const JOGO = { id: 'steam-1', name: 'Aurora' };
const ABERTO = { gameId: 'steam-1', name: 'Aurora', pid: 4242 };
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';
const C = 'cccccccc-0000-0000-0000-000000000003';

/** Um PC de mentira: `pc.ativo` é o plano em uso e `pc.disco` o que sobreviveria a uma queda. */
function montar(extra = {}) {
  const pc = { ativo: A, planos: [{ guid: A, name: 'Equilibrado' }, { guid: B, name: 'Alto' }, { guid: C, name: 'Economia' }], disco: null, ocupado: false, vivo: true, trocas: [], avisos: [], ...extra };
  const abrir = () => createPerfis({
    ler: () => (pc.disco ? JSON.parse(pc.disco) : null), gravar: (e) => { pc.disco = JSON.stringify(e); },
    listar: async () => pc.planos, ativo: async () => pc.ativo,
    trocar: async (guid) => { pc.trocas.push([guid, JSON.parse(pc.disco).aberto?.antes || null]); if (pc.recusa) throw new Error('recusou'); pc.ativo = guid; },
    ocupado: () => pc.ocupado, vivo: () => pc.vivo, aoMudar: (m) => pc.avisos.push(m.tipo), agora: () => 1000
  });
  return { pc, abrir };
}
async function comPerfil(extra) {
  const { pc, abrir } = montar(extra);
  const perfis = abrir();
  await perfis.guardar(JOGO, { guid: B, name: 'Alto' });
  return { pc, abrir, perfis };
}

test('liga o plano do jogo, com o de antes já no disco, e devolve quando ele fecha', async () => {
  const { pc, perfis } = await comPerfil();
  assert.equal(await perfis.comecou(ABERTO), 'entrou');
  assert.equal(pc.ativo, B);
  assert.deepEqual(pc.trocas, [[B, A]], 'o plano de antes foi para o disco antes da troca');
  assert.equal(perfis.ver('steam-1').valendo, true);
  assert.equal(await perfis.terminou(), 'voltou');
  assert.equal(pc.ativo, A);
  assert.equal(perfis.aberto(), null);
  assert.deepEqual(pc.avisos, ['entrou', 'voltou']);
});

test('sem perfil, ou já no plano certo, não mexe em nada', async () => {
  const { pc, perfis } = await comPerfil();
  assert.equal(await perfis.comecou({ gameId: 'steam-2', name: 'Outro', pid: 1 }), 'sem-perfil');
  assert.equal(await perfis.comecou({ gameId: null, name: 'Solto', pid: 1 }), 'sem-perfil');
  assert.equal(await perfis.comecou({ gameId: 'constructor', name: 'x', pid: 1 }), 'sem-perfil');
  pc.ativo = B;
  assert.equal(await perfis.comecou(ABERTO), 'ja');
  assert.equal(await perfis.terminou(), 'nada');
  assert.deepEqual(pc.trocas, []);
});

test('quem troca de plano no meio do jogo manda', async () => {
  const { pc, perfis } = await comPerfil();
  await perfis.comecou(ABERTO);
  pc.ativo = C;
  assert.equal(await perfis.terminou(), 'da-pessoa');
  assert.equal(pc.ativo, C);
});

test('depois de uma queda, a próxima abertura devolve o plano', async () => {
  const { pc, abrir, perfis } = await comPerfil();
  await perfis.comecou(ABERTO);
  const depois = abrir();
  assert.equal(await depois.terminou(), 'voltou');
  assert.equal(pc.ativo, A);
});

test('o jogo que fecha enquanto o plano ainda está sendo trocado não deixa o plano para trás', async () => {
  const { pc, perfis } = await comPerfil();
  const r = await Promise.all([perfis.comecou(ABERTO), perfis.terminou()]);
  assert.deepEqual(r, ['entrou', 'voltou']);
  assert.equal(pc.ativo, A);
});

test('com um teste do Nexo usando o plano, espera; a conferência devolve depois', async () => {
  const { pc, perfis } = await comPerfil();
  await perfis.comecou(ABERTO);
  pc.ocupado = true;
  assert.equal(await perfis.terminou(), 'ocupado');
  assert.equal(pc.ativo, B);
  assert.equal(await perfis.conferir(), 'nada', 'o jogo ainda está vivo');
  pc.vivo = false;
  assert.equal(await perfis.conferir(), 'ocupado');
  pc.ocupado = false;
  assert.equal(await perfis.conferir(), 'voltou');
  pc.ocupado = true;
  assert.equal(await perfis.comecou(ABERTO), 'ocupado', 'nem começa durante um teste');
});

test('recusado na ida, nada fica valendo; na volta, tenta de novo e depois avisa', async () => {
  const { pc, perfis } = await comPerfil({ recusa: true });
  await assert.rejects(perfis.comecou(ABERTO), /recusou/);
  assert.equal(perfis.aberto(), null);
  pc.recusa = false;
  await perfis.comecou(ABERTO);
  pc.recusa = true;
  for (let i = 1; i < MAX_TENTATIVAS; i += 1) await assert.rejects(perfis.terminou(), /recusou/);
  assert.equal(await perfis.terminou(), 'nao-voltou');
  assert.equal(pc.avisos.at(-1), 'nao-voltou');
});

test('plano que não existe mais, ou leitura que falhou, não troca nada', async () => {
  const { pc, perfis } = await comPerfil();
  pc.planos = pc.planos.filter((p) => p.guid !== B);
  assert.equal(await perfis.comecou(ABERTO), 'sumiu');
  pc.planos.push({ guid: B, name: 'Alto' });
  pc.ativo = null;
  assert.equal(await perfis.comecou(ABERTO), 'nao-lido');
  assert.deepEqual(pc.trocas, []);
});

test('tirar ou mudar o perfil com o jogo aberto devolve o plano de antes primeiro', async () => {
  const { pc, perfis } = await comPerfil();
  await perfis.comecou(ABERTO);
  await perfis.guardar(JOGO, { guid: C, name: 'Economia' });
  assert.equal(pc.ativo, A);
  await perfis.comecou(ABERTO);
  assert.equal(pc.ativo, C);
  await perfis.guardar(JOGO, null);
  assert.equal(pc.ativo, A);
  assert.equal(perfis.temPerfil(), false);
});

test('ao sair do Nexo com o jogo aberto, devolve na hora; se falhar, fica anotado', async () => {
  const { pc, perfis } = await comPerfil();
  assert.equal(perfis.aoSair({ ativo: () => pc.ativo, trocar: () => assert.fail('não havia jogo aberto') }), false);
  await perfis.comecou(ABERTO);
  assert.equal(perfis.aoSair({ ativo: () => { throw new Error('demorou'); }, trocar: () => {} }), false);
  assert.ok(perfis.aberto());
  assert.equal(perfis.aoSair({ ativo: () => pc.ativo, trocar: (g) => { pc.ativo = g; } }), true);
  assert.equal(pc.ativo, A);
  assert.equal(JSON.parse(pc.disco).aberto, null);
});

test('o que vem estragado do disco não vira perfil', () => {
  assert.deepEqual(sanear(null), { jogos: {}, aberto: null });
  assert.deepEqual(sanear({ jogos: { x: { plano: 3 }, y: null, z: { plano: B } }, aberto: { id: 'z', depois: B } }), { jogos: { z: { nome: '', plano: B, planoNome: '' } }, aberto: null });
});

/** A parte do processo principal com um Electron de mentira. */
function instalarPartes({ autoSession = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-perfis-'));
  const saidas = [];
  const portas = {};
  const original = Module._load;
  Module._load = function carregar(nome, ...resto) {
    if (nome === 'electron') return { app: { on: (evento, f) => saidas.push([evento, f]), getPath: () => dir } };
    return original.call(this, nome, ...resto);
  };
  const guardado = new Map();
  const obs = { ligado: false, jogo: null, partidas: 0 };
  let perfilLinux = 'balanced';
  const nx = {
    IS_LINUX: true, settings: { autoSession }, crumb() {}, labState: { running: false }, optState: { running: false }, rebootTest: { active: () => false }, sendToWindow() {},
    execFileAsync: () => assert.fail('no Linux não há powercfg'),
    linux: { powerProfiles: async () => ['balanced', 'performance'].map((guid) => ({ guid, name: guid, active: guid === perfilLinux })), setPowerProfile: async (guid) => { perfilLinux = guid; } },
    library: { list: () => [JOGO], scan: async () => [], get: (id) => (id === JOGO.id ? JOGO : null) },
    abrirEstado: () => ({ load: (k) => (guardado.has(k) ? { value: guardado.get(k) } : null), save: (k, v) => guardado.set(k, structuredClone(v)) }),
    registerIpcHandler: (canal, f) => { portas[canal] = f; },
    watcher: { start() { obs.ligado = true; obs.partidas += 1; }, stop() { obs.ligado = false; }, isRunning: () => obs.ligado, current: () => obs.jogo }
  };
  try {
    delete require.cache[require.resolve('../electron/ipc/perfis-jogo.cjs')];
    require('../electron/ipc/perfis-jogo.cjs')(nx);
  } finally { Module._load = original; }
  return { nx, obs, portas, plano: () => perfilLinux, fim: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

test('o observador de jogos só fica ligado com a gravação automática ou com algum perfil', async () => {
  const p = instalarPartes();
  await p.nx.perfisJogo.abrir();
  assert.equal(p.obs.ligado, false);
  await p.portas['perfil-jogo:guardar'](null, { id: JOGO.id, plano: 'performance' });
  assert.equal(p.obs.ligado, true);
  await p.nx.perfisJogo.comecou(ABERTO);
  assert.equal(p.plano(), 'performance');
  assert.deepEqual(await p.portas['perfil-jogo:plano'](), { guid: 'performance', name: 'performance' });
  await p.portas['perfil-jogo:guardar'](null, { id: JOGO.id, plano: null });
  assert.equal(p.plano(), 'balanced');
  assert.equal(p.obs.ligado, false);
  await assert.rejects(p.portas['perfil-jogo:guardar'](null, { id: JOGO.id, plano: 'inventado' }));
  await assert.rejects(p.portas['perfil-jogo:guardar'](null, { id: 'nenhum', plano: 'performance' }));
  p.fim();
});

test('escolher o plano com o jogo já aberto vale na hora; ligar a gravação faz o observador ver o jogo de novo', async () => {
  const p = instalarPartes();
  p.obs.jogo = ABERTO;
  await p.portas['perfil-jogo:guardar'](null, { id: JOGO.id, plano: 'performance' });
  assert.equal(p.plano(), 'performance');
  p.nx.settings.autoSession = true;
  const antes = p.obs.partidas;
  await p.nx.vigiarJogos({ recomecar: true });
  assert.equal(p.obs.partidas, antes + 1);
  await p.nx.perfisJogo.terminou();
  assert.equal(p.plano(), 'balanced');
  p.fim();
});

test('sem a gravação automática, um perfil não faz o Nexo gravar sessões', () => {
  const detect = fs.readFileSync(path.join(__dirname, '../electron/ipc/detect.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const inicio = detect.slice(detect.indexOf('onStart: (game)'), detect.indexOf('onEnd: (game)'));
  assert.ok(inicio.indexOf('perfisJogo.comecou') < inicio.indexOf('if (!nx.settings.autoSession) return;'));
  assert.ok(inicio.indexOf('if (!nx.settings.autoSession) return;') < inicio.indexOf("sendToWindow('watch:game'"));
});

const sessao = (guid, name, avgFps) => ({ plano: guid && { guid, name }, report: { fps: { avgFps } } });
const idioma = { t: (k, v) => `${k}${v?.plano ? `:${v.plano}` : ''}`, plural: (k, n, v) => `${k}:${n}:${v.fps}`, fmt: (n) => String(Math.round(n)) };

test('a comparação só aparece com duas sessões em cada um de dois planos', () => {
  assert.deepEqual(Perfil.porPlano([sessao(A, 'Eq', 80), sessao(A, 'Eq', 90), sessao(B, 'Alto', 100)]), []);
  assert.deepEqual(Perfil.porPlano([sessao(A, 'Eq', 80), sessao(A, 'Eq', 90), sessao(B, 'Alto', 100), sessao(B, 'Alto', 90), sessao(null, '', 500)]),
    [{ nome: 'Alto', fps: 95, n: 2 }, { nome: 'Eq', fps: 85, n: 2 }]);
});

test('a tela escapa os nomes, marca o plano escolhido e diz quando ele sumiu', () => {
  const planos = [{ guid: A, name: '<b>Eq</b>' }, { guid: B, name: 'Alto' }];
  const html = Perfil.render({ planos, perfil: { plano: B }, valendo: true, sumiu: false }, [], idioma);
  assert.ok(!html.includes('<b>Eq') && html.includes(`value="${B}" selected`) && html.includes('library.perfil.valendo'));
  assert.match(Perfil.render({ planos, perfil: { plano: C, planoNome: 'Velho' }, valendo: false, sumiu: true }, [], idioma), /library\.perfil\.sumiu:Velho/);
  assert.match(Perfil.render({ planos: planos.slice(0, 1), perfil: null, valendo: false, sumiu: false }, [], idioma), /library\.perfil\.soUm/);
  assert.match(Perfil.render({ planos: [], perfil: null, valendo: false, sumiu: false }, [], idioma), /library\.perfil\.semPlanos/);
});
