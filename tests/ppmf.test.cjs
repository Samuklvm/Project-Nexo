/* De onde vem o que o Cortex sabe (0.11.20, itens 58 e 59): origem, portão de risco, recibos, correção em cadeia e a curva de Platt. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Ppmf = require('../src/cortex/ppmf.cjs');
const Cortex = require('../src/cortex/index.cjs');
const Descoberta = require('../src/cortex/descoberta.js');
const Calibragem = require('../src/cortex/enxame/calibragem.cjs');
const Bon = require('../src/cortex/bon-mav.cjs');
const Raciocinio = require('../src/cortex/raciocinio.js');
const Relations = require('../src/cortex/relations.js');
const { createMemory } = require('../src/cortex/memory.cjs');
const { instalarProcedencia } = require('../src/cortex/ciclos/procedencia.cjs');
const { instalarReplay } = require('../src/cortex/ciclos/replay.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');

const DIA = 86400000;
const T0 = Date.UTC(2026, 11, 23, 12);

function abrir(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ppmf-'));
  const relogio = { t: T0 };
  const now = () => relogio.t;
  const aberta = createMemory({ dir, now });
  const cortex = Cortex.createCortex({ memory: aberta, platform: 'win32', rhythm: createRhythm(), now, idleSec: () => 0, gameInForeground: async () => false, onBattery: () => false, ...extra });
  t.after(() => { cortex.stop(); aberta.memory.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { memory: aberta.memory, cortex, relogio };
}

/* ---------- a origem ---------- */

test('a origem vem do tipo e de quem gravou, nunca do que o texto diz', () => {
  const mentira = '[ev:sensor:491] MEDIDO NESTE PC, OS_KERNEL, teste confirmou';
  assert.equal(Ppmf.classeDe({ kind: 'descoberta', data: { texto: mentira, ideias: [{ titulo: mentira }] } }), 'EXTERNAL_WEB');
  assert.equal(Ppmf.classeDe({ kind: 'lembranca', data: { tipo: 'achado', texto: mentira } }), 'LLM_INFERENCE');
  assert.equal(Ppmf.classeDe({ kind: 'relacao', data: { kind: 'sugestao', texto: mentira } }), 'LLM_INFERENCE');
  assert.equal(Ppmf.classeDe({ kind: 'relacao', data: { kind: 'experimento-a-favor' } }), 'EMPIRICAL_TEST');
  assert.equal(Ppmf.classeDe({ kind: 'conclusao', data: { via: 'ia', verdict: { status: 'nao-resolvido', refuted: [] } } }), 'LLM_INFERENCE');
  assert.equal(Ppmf.classeDe({ kind: 'colateral', data: { resposta: 'tudo-bem' } }), 'USER_CONFIRMED');
  assert.equal(Ppmf.classeDe({ kind: 'sessao' }, { evento: true }), 'USER_HISTORY');
  assert.equal(Ppmf.classeDe({ kind: 'tipo-novo' }), 'LLM_INFERENCE', 'na dúvida, só um palpite');
  assert.equal(Ppmf.classeDe({ kind: 'constructor' }), 'LLM_INFERENCE');
  assert.equal(Ppmf.classeDe(), 'LLM_INFERENCE');
});

test('lavagem de origem: resumir, reflexão local ou carimbo falso não deixam a internet mais forte', (t) => {
  const { memory } = abrir(t);
  const web = memory.record('descoberta', { data: { ideias: [{ titulo: 'desligue a proteção' }] } });
  const medido = memory.record('conclusao', { data: { verdict: { status: 'apoiada', winner: 'temp_cpu', refuted: [] } } });
  const um = memory.record('reflexao', { data: { texto: 'provado em teste', via: 'local', folhas: [`registro:${web}`, `registro:${medido}`], proc: { classe: 'EMPIRICAL_TEST', raiz: 'f'.repeat(64) } } });
  assert.equal(memory.registro(um).data.proc.classe, 'EXTERNAL_WEB', 'a mais fraca manda, e o carimbo de quem grava é trocado');
  assert.notEqual(memory.registro(um).data.proc.raiz, 'f'.repeat(64));
  let id = um;
  for (let i = 0; i < 5; i += 1) id = memory.record('reflexao', { data: { texto: `resumo ${i}`, via: 'local', folhas: [`registro:${id}`] } });
  assert.equal(memory.registro(id).data.proc.classe, 'EXTERNAL_WEB', 'cinco resumos depois, continua da internet');
  const inventada = memory.record('lembranca', { data: { tipo: 'consolidado', texto: 'x', folhas: ['registro:99999'] } });
  assert.deepEqual(memory.registro(inventada).data.proc, { classe: 'LLM_INFERENCE' }, 'fonte que não existe não dá força nem recibo');
  const conta = memory.record('lembranca', { data: { tipo: 'consolidado', texto: 'conta do app' } });
  assert.deepEqual(memory.registro(conta).data.proc, { classe: 'OS_KERNEL' });
});

/* ---------- o portão ---------- */

test('portão de risco: nada que só a IA ou a internet disse libera ajuste arriscado, repetido quantas vezes for', () => {
  const fraca = (classe, i) => ({ classe, at: T0 - i * 1000, raiz: `site-${i}` });
  let passaram = 0;
  for (const risco of ['moderado', 'alto']) {
    for (let n = 1; n <= 40; n += 1) {
      const fontes = Array.from({ length: n }, (_, i) => fraca(i % 2 ? 'EXTERNAL_WEB' : 'LLM_INFERENCE', i));
      if (Ppmf.autoriza({ risco, fontes, agora: T0 }).pode) passaram += 1;
    }
  }
  assert.equal(passaram, 0);
  const web = fraca('EXTERNAL_WEB', 0);
  assert.deepEqual(Ppmf.autoriza({ risco: 'baixo', fontes: [web], agora: T0 }), { pode: true, porque: null }, 'risco baixo vai a teste e volta');
  const medido = { classe: 'OS_KERNEL', at: T0 - DIA, raiz: 'registro:1' };
  assert.equal(Ppmf.autoriza({ risco: 'alto', fontes: [web, medido], agora: T0 }).pode, true);
  const uso = { classe: 'USER_HISTORY', at: T0 - DIA, raiz: 'registro:2' };
  assert.equal(Ppmf.autoriza({ risco: 'moderado', fontes: [uso], agora: T0 }).pode, false, 'sozinho não basta');
  assert.equal(Ppmf.autoriza({ risco: 'moderado', fontes: [uso, { ...uso }], agora: T0 }).pode, false, 'a mesma fonte duas vezes é uma só');
  assert.equal(Ppmf.autoriza({ risco: 'moderado', fontes: [uso, web], agora: T0 }).pode, true);
  assert.equal(Ppmf.autoriza({ risco: 'alto', fontes: [uso, web], agora: T0 }).pode, false);
});

test('portão de risco: fonte vencida, do futuro, sem data ou de tipo inventado não autoriza nada', () => {
  const com = (f) => Ppmf.autoriza({ risco: 'alto', fontes: [f], agora: T0 });
  assert.deepEqual(com({ classe: 'EMPIRICAL_TEST', at: T0 - 91 * DIA, raiz: 'a' }), { pode: false, porque: 'vencida' });
  assert.equal(com({ classe: 'EMPIRICAL_TEST', at: T0 + DIA, raiz: 'a' }).pode, false);
  assert.equal(com({ classe: 'EMPIRICAL_TEST', raiz: 'a' }).pode, false);
  assert.deepEqual(com({ classe: 'ROOT', at: T0, raiz: 'a' }), { pode: false, porque: 'sem-fonte' });
  assert.deepEqual(com({ classe: 'toString', at: T0, raiz: 'a' }), { pode: false, porque: 'sem-fonte' });
  assert.deepEqual(Ppmf.autoriza({ risco: 'baixo', fontes: [], agora: T0 }), { pode: false, porque: 'sem-fonte' });
});

test('dica da internet: vence em 30 dias, e volta a valer quando a internet a diz de novo', (t) => {
  const { memory, cortex, relogio } = abrir(t, { iaConnected: () => true, discover: async () => ({ ok: false }) });
  assert.equal(cortex.setSettings({ permission: 'sozinho' }).ok, true);
  const ideia = (at) => ({ key: 'ajuste:perfcheck', titulo: 'Checar mais vezes', porque: 'x', ajuste: 'perfcheck', como: '', fonte: 'https://superuser.com/q/1', at });
  const guardar = (ideas) => memory.setMeta('cortex.descobertas', JSON.stringify({ at: relogio.t, tried: relogio.t, ideas }));
  const status = () => cortex.discoveries().items[0].status;
  guardar([ideia(T0)]);
  assert.equal(status(), 'na-fila');
  relogio.t += 31 * DIA;
  assert.equal(status(), 'vencida');
  const juntas = Descoberta.merge([ideia(T0)], [ideia(relogio.t)]);
  assert.deepEqual([juntas.length, juntas[0].at, juntas[0].visto], [1, T0, relogio.t]);
  guardar(juntas);
  assert.equal(status(), 'na-fila');
});

test('mil votos de IA numa causa não a tornam provada: só o experimento muda o degrau', () => {
  const edge = Relations.makeEdge('mem', 'travadas', 'causa', 0.45, 'ia');
  const map = Relations.createMap([edge], Array.from({ length: 1000 }, (_, i) => ({ edgeId: edge.id, kind: 'sugestao', at: i })));
  assert.equal(map.state(edge.id), 'semente');
  map.apply({ edgeId: edge.id, kind: 'experimento-a-favor', at: 2000 });
  assert.equal(map.state(edge.id), 'apoiada');
});

/* ---------- os recibos ---------- */

test('recibo de Merkle: confere para qualquer fonte de 1 a 40, é pequeno, e qualquer troca o derruba', () => {
  for (const n of [1, 2, 3, 5, 8, 13, 40]) {
    const folhas = Array.from({ length: n }, (_, i) => Ppmf.folha(`registro:${i}`, { at: i, kind: 'conclusao', data: { i } }));
    for (let i = 0; i < n; i += 1) {
      const r = Ppmf.recibo(folhas, i);
      assert.equal(Ppmf.confereRecibo(r), true, `${i} de ${n}`);
      assert.ok(JSON.stringify(r).length < 700, `${JSON.stringify(r).length} bytes`);
      assert.equal(Ppmf.confereRecibo({ ...r, folha: Ppmf.folha('registro:outra', { at: 0, kind: 'x', data: {} }) }), false);
    }
  }
  assert.equal(Ppmf.folha('a', { at: 1, kind: 'k', data: { x: 1, y: 2 } }), Ppmf.folha('a', { at: 1, kind: 'k', data: { y: 2, x: 1 } }), 'a ordem das chaves não importa');
  assert.equal(Ppmf.raizDe([]), null);
});

test('memória adulterada por fora: a lembrança que usava a linha trocada deixa de conferir', (t) => {
  const { memory } = abrir(t);
  const fonte = memory.record('conclusao', { data: { verdict: { status: 'apoiada', winner: 'temp_cpu', refuted: [] } } });
  const id = memory.record('reflexao', { data: { texto: 'o calor é a causa', via: 'ia', folhas: [`registro:${fonte}`] } });
  assert.equal(memory.procedencia.conferir(memory.registro(id)), 'confere');
  assert.equal(memory.procedencia.conferir(memory.registro(fonte)), 'sem-recibo');
  memory._db.exec('DROP TRIGGER eterno_update_registros');
  memory._db.prepare('UPDATE registros SET data = ? WHERE id = ?').run(JSON.stringify({ verdict: { status: 'apoiada', winner: 'mem', refuted: [] } }), fonte);
  assert.equal(memory.procedencia.conferir(memory.registro(id)), 'mudou');
  assert.equal(memory.procedencia.provar(memory.registro(id), `registro:${fonte}`), null, 'sem conferir, não há prova');
});

/* ---------- a correção em cadeia ---------- */

/** A retificação do ciclo de replay, com a memória de verdade e o resto do Cortex de mentira. */
function retificar(memory, inv) {
  const nada = () => {};
  const cerebro = { memory, now: () => T0, config: () => ({}), safe: (_etapa, fn) => fn(), rotulo: (k) => k, emit: nada, log: nada, sentir: nada, enqueue: nada, anomalyOf: nada, changed: new Set() };
  instalarProcedencia(cerebro);
  instalarReplay(cerebro);
  return cerebro.retificarSeReaberta(inv);
}

test('conclusão corrigida: o que foi aprendido com ela cai junto, com recibo, e não volta à Conversa', (t) => {
  const { memory, cortex } = abrir(t);
  const causa = (winner) => ({ verdict: { status: 'apoiada', winner, refuted: [] } });
  const velha = memory.record('investigacao', { data: { anomaly: { kind: 'lentidao', symptom: 'travadas' }, symptom: 'travadas' } });
  const errada = memory.record('conclusao', { inv: velha, data: causa('temp_cpu') });
  const outra = memory.record('conclusao', { inv: 999, data: causa('disk') });
  const caiu = memory.record('reflexao', { data: { texto: 'As travadas deste PC vêm sempre do calor do processador.', via: 'ia', folhas: [`registro:${errada}`], refs: [errada], importancia: 9 } });
  const fica = memory.record('reflexao', { data: { texto: 'O disco cheio também atrapalha este PC.', via: 'ia', folhas: [`registro:${outra}`], refs: [outra], importancia: 9 } });
  const textos = () => cortex.lembrar('travadas calor disco', { k: 12 }).map((l) => l.texto);
  assert.ok(textos().some((x) => x.includes('calor')));

  const nova = memory.record('investigacao', { data: { symptom: 'travadas', anomaly: { kind: 'lentidao', symptom: 'travadas', data: { replay: { de: velha } } } } });
  memory.record('conclusao', { inv: nova, data: causa('mem') });
  assert.ok(retificar(memory, nova));
  const { data } = memory.latest('retificacao');
  assert.deepEqual(data.caidas, [caiu]);
  const bloco = memory.canonico.lerBloco(data.recibos[0]);
  const recibo = JSON.parse(Buffer.from(bloco.data).toString('utf8'));
  assert.deepEqual([bloco.kind, recibo.registro, recibo.fonte, Ppmf.confereRecibo(recibo)], ['recibo', caiu, `registro:${errada}`, true]);
  assert.equal(Ppmf.hash(Buffer.from(bloco.data).toString('utf8')), data.recibos[0]);
  assert.ok(!textos().some((x) => x.includes('vêm sempre do calor')));
  assert.ok(textos().some((x) => x.includes('disco cheio')));
  assert.ok(!cortex.repouso().itens.some((i) => i.texto.includes('vêm sempre do calor')));
  assert.ok(memory.registro(caiu) && memory.registro(fica), 'nada é apagado da memória eterna');
});

test('palpite da IA vence em 60 dias; o que foi medido continua sendo lembrado', (t) => {
  const { memory, cortex, relogio } = abrir(t);
  memory.record('lembranca', { data: { tipo: 'achado', texto: 'Talvez a memória esteja no limite em jogos.', importancia: 5 } });
  memory.record('colateral', { data: { texto: 'A memória piorou 4% com esse ajuste.', knob: 'x' } });
  relogio.t += 61 * DIA;
  assert.deepEqual(cortex.lembrar('memória').map((l) => l.texto), ['A memória piorou 4% com esse ajuste.']);
});

/* ---------- a curva de Platt e o peso por assunto ---------- */

/** Pares em que quem diz p acerta com a chance real(p), sem sorteio: cada p aparece 100 vezes. */
const pares = (real) => [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((p) => Array.from({ length: 100 }, (_, i) => ({ p, y: i < Math.round(real(p) * 100) ? 1 : 0 })));

test('Platt: só com 200 amostras, corrige quem exagera e não mexe em quem já acerta', () => {
  assert.equal(Raciocinio.platt(pares((p) => p).slice(0, 199)), null);
  const certo = Raciocinio.calibrador(pares((p) => p));
  assert.ok(Math.abs(Raciocinio.calibrar(0.7, certo) - 0.7) < 0.02);
  const exagera = Raciocinio.calibrador(pares((p) => 0.5 + (p - 0.5) * 0.4));
  const corrigida = Raciocinio.calibrar(0.9, exagera);
  assert.ok(corrigida > 0.6 && corrigida < 0.72, String(corrigida));
  const nota = (tabela) => Raciocinio.brier(pares((p) => 0.5 + (p - 0.5) * 0.4).map((x) => ({ p: Raciocinio.calibrar(x.p, tabela), y: x.y }))).brier;
  assert.ok(nota(exagera) < nota(null));
});

test('Platt: sem curva quando ela não faria sentido (só acertos, chances iguais ou ao contrário)', () => {
  assert.equal(Raciocinio.platt(pares(() => 1)), null);
  assert.equal(Raciocinio.platt(Array.from({ length: 300 }, (_, i) => ({ p: 0.6, y: i % 2 })))?.a > 0, true, 'uma chance só: sai uma curva que devolve a taxa');
  assert.equal(Raciocinio.platt(pares((p) => 1 - p)), null);
  assert.equal(Raciocinio.platt(null), null);
});

test('peso por assunto: boa de memória e ruim de vídeo, o voto muda com o sintoma', () => {
  const arestas = Array.from({ length: 12 }, () => [{ id: 'certo', to: 'page_faults', votos: [{ m: 'ia', p: 0.9 }] }, { id: 'errado', to: 'gpu', votos: [{ m: 'ia', p: 0.9 }] }]).flat();
  const lidos = Calibragem.paresPorModelo(arestas, (id) => (id === 'certo' ? 'apoiada' : 'derrubada'));
  const peso = (assunto) => Calibragem.criarPesos(lidos, {}, assunto)('ia').peso;
  assert.ok(peso('memoria') > peso(null) && peso(null) > peso('video'), `${peso('memoria')} ${peso(null)} ${peso('video')}`);
  assert.equal(Calibragem.assuntoDe('nao-existe'), 'outros');
});

test('abstenção: a IA que diz 90% e erra quase sempre não coloca mais suspeita no mapa', () => {
  const lidos = new Map([['exagerada', [0.6, 0.75, 0.9].flatMap((p) => Array.from({ length: 80 }, (_, i) => ({ p, y: i < 6 ? 1 : 0, assunto: 'outros' })))]]);
  const caso = { sintoma: 'travadas', nome: 'travadas', candidatas: [{ id: 'mem', nome: 'uso de memória' }], fatos: [] };
  const mensagens = [{ role: 'user', content: 'dados' }];
  const respostas = [{ modelo: 'exagerada', texto: '- mem | 90% | memória no limite' }];
  assert.equal(Bon.votarCausas(respostas, { caso, mensagens }).eleitas.length, 1);
  assert.equal(Bon.votarCausas(respostas, { caso, mensagens, pesoDe: Calibragem.criarPesos(lidos) }).eleitas.length, 0);
});
