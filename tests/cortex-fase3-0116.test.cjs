/*
 * 0.11.16, fase 3 do Cortex (itens 13 a 20): memória v2 com busca (FTS5), memória ponderada, reflexões, pensamento em
 * repouso, voz com estado (PAD), replay do próprio erro, retificação e efeitos colaterais. E o convite pela Conversa
 * (ideia 7, item 29), que usa as mesmas peças.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemory } = require('../src/cortex/memory.cjs');
const { createRhythm } = require('../src/cortex/rhythm.js');
const Cortex = require('../src/cortex/cortex.cjs');
const Lembrancas = require('../src/cortex/lembrancas.js');
const Voz = require('../src/cortex/voz.js');
const Replay = require('../src/cortex/replay.js');
const Conversa = require('../src/ia/conversa.js');

const MIN = 60000;
const HORA = 60 * MIN;
const T0 = new Date(2026, 11, 9, 15, 0, 0).getTime();
const read = (f) => require('./helpers/fontes.cjs').joined(f); // as partes juntas, quando o arquivo foi dividido
// Cada memória aberta e cada pasta temporária são fechadas e apagadas no after() (SQLite aberto segura o arquivo no
// Windows e deixava lixo na pasta temporária a cada rodada).
const opened = [];
const dirs = [];
const tmp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-fase3-')); dirs.push(dir); return dir; };
test.after(() => {
  for (const o of opened.splice(0)) { try { o.memory?.close?.(); } catch { /* já fechada */ } }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup({ pensar = null } = {}) {
  const clock = { t: T0 };
  const memo = createMemory({ dir: tmp(), now: () => clock.t });
  opened.push(memo);
  const env = { idle: 0, game: false, battery: false, ia: true, pensou: [], emits: [], logs: [] };
  const cortex = Cortex.createCortex({
    memory: memo, platform: 'win32',
    sample: async () => ({ tempC: 50, onBattery: false, cpuLoad: 5 }),
    rhythm: createRhythm(), now: () => clock.t, idleSec: () => env.idle,
    gameInForeground: async () => env.game, onBattery: () => env.battery, busy: () => false,
    bench: async () => 100, quiet: async () => ({ ok: true }), labRun: async () => ({ status: 'completed', arms: [] }), labCancel: () => {},
    iaConnected: () => env.ia,
    rotulo: (k) => ({ temp: 'Processador quente' }[k] || k),
    pacote: async () => 'PC: teste.',
    ...(pensar ? { pensar: async (messages) => { env.pensou.push(messages); return pensar(messages); } } : {}),
    emit: (channel, payload) => env.emits.push({ channel, payload }),
    log: (entry) => env.logs.push(entry)
  });
  return { cortex, memory: memo.memory, clock, env };
}

/* ---------- memória v2 (item 13) ---------- */

test('memória v2: a busca de texto completo acha sem acento e pelo começo da palavra', () => {
  const t = setup();
  const a = t.memory.record('reflexao', { data: { texto: 'A temperatura do processador sobe quando o Chrome abre vídeos.' } });
  t.memory.record('reflexao', { data: { texto: 'O disco ficou estável a semana toda.' } });
  t.memory.record('pensamento', { data: { text: 'Comecei a investigar a lentidão.' } });
  assert.equal(t.memory.temBusca(), true);
  const r = t.memory.buscar('temperatura processador');
  assert.equal(r[0].id, a);
  assert.ok(r[0].rank > 0);
  assert.equal(t.memory.buscar('lentidao', { kinds: ['pensamento'] }).length, 1, 'sem acento acha "lentidão"');
  assert.equal(t.memory.buscar('lentid', { kinds: ['reflexao'] }).length, 0, 'filtro de tipo vale');
  assert.equal(t.memory.buscar('   ').length, 0);
});

/* ---------- memória ponderada e reflexões (itens 14 e 15) ---------- */

test('memória ponderada: recência, importância e relevância pesam juntas; texto repetido não entra duas vezes', () => {
  const agora = T0;
  const cands = [
    { id: 1, at: agora - 200 * HORA, kind: 'conclusao', data: { texto: 'Provado: o plano de energia derruba o clock.', verdict: { status: 'apoiada' } }, rank: 0 },
    { id: 2, at: agora - HORA, kind: 'pensamento', data: { text: 'Pausa: PC em uso.', step: { type: 'pausa' } }, rank: 0 },
    { id: 3, at: agora - 2 * HORA, kind: 'reflexao', data: { texto: 'O Chrome aparece em quase toda lentidão.' }, rank: 5 },
    { id: 4, at: agora - 3 * HORA, kind: 'reflexao', data: { texto: 'O Chrome aparece em quase toda lentidão.' }, rank: 4 }
  ];
  const out = Lembrancas.escolher(cands, { agora, k: 3 });
  assert.equal(out[0].id, 3, 'relevante, recente e importante vence');
  assert.equal(out.filter((x) => x.texto.startsWith('O Chrome')).length, 1);
  assert.ok(out.some((x) => x.id === 1), 'a causa provada continua mesmo antiga');
  assert.equal(Lembrancas.importancia('conclusao', { verdict: { status: 'apoiada' } }), 9);
  assert.equal(Lembrancas.importancia('conclusao', { verdict: { status: 'nao-resolvido', refuted: ['a'] } }), 7);
  assert.equal(Lembrancas.importancia('pensamento', { step: { type: 'pausa' } }), 1);
});

test('reflexão: devida só quando a importância somada passa de 150; a local junta o que se repete', () => {
  const rows = Array.from({ length: 17 }, (_, i) => ({ id: i + 1, at: T0 + i, kind: 'conclusao', data: { symptomLabel: 'Processador quente', verdict: { status: 'apoiada' } } }));
  assert.equal(Lembrancas.reflexaoDevida(rows, 0).devida, true); // 17 × 9 = 153
  assert.equal(Lembrancas.reflexaoDevida(rows.slice(0, 16), 0).devida, false); // 144
  const local = Lembrancas.refletirLocal(rows);
  assert.ok(local[0].texto.includes('Processador quente') && local[0].texto.includes('17 vezes'));
  assert.ok(local.some((r) => r.texto.includes('confirmaram 17 causas')));
  const lidas = Lembrancas.lerReflexao('Aqui vai:\n- O processador esquenta sempre à tarde, quando o sol bate. (1, 3)\n- curto\n* O Chrome pesa nas lentidões de memória (2)', rows);
  assert.equal(lidas.length, 2);
  assert.deepEqual(lidas[0].refs, [1, 3]);
  assert.ok(!lidas[0].texto.includes('('));
});

test('repouso: só com o PC parado, sem jogo, na tomada, sem teste, com a IA e dentro da cota', () => {
  const base = { iaConectada: true, idleSec: 900, jogo: false, bateria: false, testando: false, feitosHoje: 0, ultimoEm: 0, agora: T0 };
  assert.equal(Lembrancas.repousoPode(base).pode, true);
  assert.equal(Lembrancas.repousoPode({ ...base, idleSec: 30 }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, jogo: true }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, bateria: true }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, testando: true }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, iaConectada: false }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, feitosHoje: Lembrancas.MAX_POR_DIA }).pode, false);
  assert.equal(Lembrancas.repousoPode({ ...base, ultimoEm: T0 - 10 * MIN }).pode, false);
});

/* ---------- voz PAD (item 17) ---------- */

test('voz: o acontecimento empurra o humor e ele volta ao temperamento com meia-vida de 6 h', () => {
  let e = Voz.criar(null, T0);
  assert.equal(Voz.tom(e, T0).humor, 'tranquilo', 'temperamento: calmo e seguro');
  e = Voz.evento(e, 'travou', T0);
  e = Voz.evento(e, 'errou', T0);
  assert.equal(Voz.tom(e, T0).humor, 'preocupado');
  const meio = Voz.agora(e, T0 + 6 * HORA);
  assert.ok(Math.abs(meio.p - (Voz.TEMPERAMENTO.p + (e.p - Voz.TEMPERAMENTO.p) / 2)) < 1e-9);
  assert.equal(Voz.tom(e, T0 + 72 * HORA).humor, 'tranquilo', 'volta sozinho');
  assert.equal(Voz.evento(e, 'nada', T0).p, Voz.agora(e, T0).p, 'evento desconhecido não mexe');
});

/* ---------- ideias 2, 4 e 6 (itens 18 a 20) ---------- */

test('replay: a época não vê o desfecho; previsão que sustentou a conclusão pede para medir de novo', () => {
  const regs = [
    { id: 1, inv: 9, kind: 'hipotese', data: { key: 'a', tests: [] } },
    { id: 2, inv: 9, kind: 'hipotese', data: { key: 'b', tests: [{ type: 'bench', target: 'bench:frames' }] } },
    { id: 3, inv: 9, kind: 'crenca', data: { beliefs: { a: 0.7, b: 0.3 } } },
    { id: 4, inv: 9, kind: 'experimento', data: { action: { type: 'intervir', target: 'ajuste:x' }, status: 'feito' } },
    { id: 6, inv: 9, kind: 'crenca', data: { beliefs: { a: 0.95, b: 0.05 } } },
    { id: 7, inv: 9, kind: 'conclusao', data: { verdict: { status: 'apoiada', winner: 'a' } } }
  ];
  const prev = { id: 5, inv: 9, ref: 4, data: { p: 0.8, y: 0, expect: 'sobe', lider: 'a', action: 'intervir', target: 'ajuste:x' } };
  assert.deepEqual(Replay.errosParaReplay([prev, { ...prev, id: 8, data: { ...prev.data, p: 0.5 } }]).map((r) => r.id), [5]);
  assert.deepEqual(Replay.errosParaReplay([prev], new Set([5])), []);
  const caso = Replay.montarCaso(prev, regs);
  assert.deepEqual(caso.epoca.crencas, { a: 0.7, b: 0.3 }, 'a crença de depois do teste não entra na época');
  const r = Replay.reavaliar(caso);
  assert.equal(r.conclusao, 'conclusao-em-duvida');
  assert.equal(r.remedir, true);
  assert.equal(r.proxima.target, 'bench:frames');
  const empate = Replay.reavaliar({ ...caso, epoca: { ...caso.epoca, crencas: { a: 0.52, b: 0.48 } } });
  assert.equal(empate.conclusao, 'inconclusiva');
  assert.equal(empate.remedir, false);
});

test('retificar: confirma = nada; muda = retificação com o que dependia dela', () => {
  const orig = { id: 7, inv: 9, verdict: { status: 'apoiada', winner: 'ajuste:x' } };
  assert.equal(Replay.retificar(orig, { id: 20, inv: 12, verdict: { status: 'apoiada', winner: 'ajuste:x' } }, []), null);
  const ret = Replay.retificar(orig, { id: 20, inv: 12, verdict: { status: 'apoiada', winner: 'rotina' } }, [
    { id: 30, kind: 'proposta', knob: 'x' }, { id: 31, kind: 'proposta', knob: 'outro' }
  ]);
  assert.equal(ret.de, 7);
  assert.deepEqual(ret.acoes.map((a) => [a.id, a.acao]), [[30, 'retestar']]);
  assert.ok(ret.texto.includes('continua guardada'));
});

test('colateral: só informa o que a pessoa não usa, reaproveita a resposta e pergunta uma vez o resto', () => {
  const contextos = Replay.contextosDaPessoa({ programas: ['chrome.exe', 'obs64.exe'], jogos: 0 });
  const benches = { burst: { verdict: 'piorou', deltaPct: -3 }, multi: { verdict: 'piorou', deltaPct: -4 }, frames: { verdict: 'piorou', deltaPct: -2 }, single: { verdict: 'melhorou', deltaPct: 6 } };
  const c = Replay.colateral({ knob: 'k', label: 'Ajuste K', benches, contextos, respostas: [{ knob: 'k', contexto: 'navegador e programas do dia a dia', resposta: 'tudo-bem', perdaPct: 2 }] });
  assert.equal(c.informar.length, 1, 'jogos: a pessoa não joga aqui');
  assert.equal(c.usar.length, 1, 'navegador: já respondeu (3% ≤ 2 × 2%)');
  assert.deepEqual(c.pergunta.contextos.map((x) => x.contexto), ['edição de vídeo e compilação']);
  const dobrou = Replay.colateral({ knob: 'k', benches: { burst: { verdict: 'piorou', deltaPct: -9 } }, contextos, respostas: [{ knob: 'k', contexto: 'navegador e programas do dia a dia', resposta: 'tudo-bem', perdaPct: 2 }] });
  assert.ok(dobrou.pergunta, 'perda passou do dobro: pergunta de novo');
  const importa = Replay.colateral({ knob: 'k', benches: { burst: { verdict: 'piorou', deltaPct: -1 } }, contextos, respostas: [{ knob: 'k', contexto: 'navegador e programas do dia a dia', resposta: 'importa', perdaPct: 1 }] });
  assert.equal(importa.evitar, true);
});

/* ---------- ligado no Cortex ---------- */

test('Cortex: lembrar põe no pacote o que pesa; a voz persiste no meta', () => {
  const t = setup();
  const inv = t.memory.record('investigacao', { data: { symptom: 'temp', anomaly: { kind: 'lentidao', symptom: 'temp', at: T0 } } });
  t.memory.record('pensamento', { inv, data: { text: 'O processador esquenta quando o plano de energia é o de alto desempenho.' } });
  t.memory.record('conclusao', { inv, data: { verdict: { status: 'apoiada', winner: 'a', refuted: [] } } });
  t.memory.record('reflexao', { data: { texto: 'O disco não tem nada a ver com as travadas.' } });
  const l = t.cortex.lembrar('por que o processador esquenta?');
  assert.ok(l.length >= 2);
  assert.ok(l.some((x) => x.texto.includes('alto desempenho')), 'a conclusão (ou o pensamento dela) entra');
  assert.equal(l.filter((x) => x.texto.includes('alto desempenho')).length, 1, 'sem repetir o mesmo texto');
  const tom = t.cortex.sentir('critica');
  assert.ok(tom && typeof tom.instrucao === 'string');
  assert.ok(JSON.parse(t.memory.getMeta('cortex.pad')).p < Voz.TEMPERAMENTO.p);
  assert.equal(t.cortex.sentir('inventado'), null);
  const pack = Conversa.packText({ voz: t.cortex.tom(), lembrancas: l });
  assert.match(pack, /^Humor do Cortex agora: /);
  assert.match(pack, /Lembranças do Cortex que mais pesam/);
});

test('Cortex: com o PC parado ele pensa sozinho (reflexão + resposta preparada) e a Conversa vê', async () => {
  const t = setup({ pensar: (m) => (/conclusões de alto nível/.test(m[1].content) ? '- O processador quente se repete toda tarde: é padrão. (1, 2)' : 'Seu PC está bem hoje; a temperatura ficou no patamar de sempre.') });
  for (let i = 0; i < 17; i += 1) t.memory.record('conclusao', { inv: 100 + i, data: { verdict: { status: 'apoiada', winner: 'a' }, reason: `Causa provada ${i}` } });
  t.env.idle = 30;
  await t.cortex.tick();
  await new Promise((r) => { setImmediate(r); });
  assert.equal(t.env.pensou.length, 0, 'com a pessoa usando o PC, não pensa');
  assert.equal(t.memory.list('reflexao', { limit: 5 }).length, 0, 'com a IA, a reflexão espera o repouso (até um dia)');
  t.env.idle = 1200;
  await t.cortex.tick();
  for (let i = 0; i < 20 && t.env.pensou.length < 2; i += 1) await new Promise((r) => { setImmediate(r); });
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(t.env.pensou.length, 2);
  const v = t.cortex.repouso();
  assert.equal(v.hoje, 1);
  assert.deepEqual(v.itens.map((x) => x.tipo).sort(), ['preparada', 'reflexao']);
  assert.ok(v.itens.find((x) => x.tipo === 'reflexao').texto.includes('toda tarde'));
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.repouso));
  // Logo depois: espera o intervalo (45 min).
  await t.cortex.tick();
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(t.env.pensou.length, 2);
});

test('Cortex: sem a IA, a reflexão local ainda acontece quando passa do limiar', async () => {
  const t = setup();
  t.env.ia = false;
  for (let i = 0; i < 17; i += 1) t.memory.record('conclusao', { inv: 100 + i, data: { verdict: { status: 'apoiada', winner: 'a' }, symptomLabel: 'Processador quente' } });
  await t.cortex.tick();
  const r = t.memory.list('reflexao', { limit: 10 });
  assert.ok(r.length >= 1);
  assert.equal(r[0].data.via, 'local');
  assert.ok(Number(t.memory.getMeta('cortex.reflexao.em')) > 0);
});

test('Cortex: previsão confiante errada vira replay e reabre a investigação', async () => {
  const t = setup();
  const inv = t.memory.record('investigacao', { data: { symptom: 'temp', anomaly: { kind: 'lentidao', symptom: 'temp', at: T0, window: { from: T0 - 10 * MIN, to: T0 } } } });
  t.memory.record('hipotese', { inv, data: { key: 'a', cause: 'ajuste:x', tests: [] } });
  t.memory.record('hipotese', { inv, data: { key: 'b', cause: 'rotina', tests: [] } });
  t.memory.record('crenca', { inv, data: { beliefs: { a: 0.8, b: 0.2 } } });
  const exp = t.memory.record('experimento', { inv, data: { action: { type: 'intervir', target: 'ajuste:x' }, status: 'feito' } });
  t.memory.record('previsao', { inv, ref: exp, data: { p: 0.85, y: 0, expect: 'sobe', lider: 'a', action: 'intervir', target: 'ajuste:x' } });
  t.memory.record('conclusao', { inv, data: { verdict: { status: 'apoiada', winner: 'a', refuted: [] } } });
  await t.cortex.tick();
  await t.cortex.tick(); // o replay enfileira; o tique seguinte abre a investigação de novo
  const rp = t.memory.list('replay', { limit: 5 });
  assert.equal(rp.length, 1);
  assert.equal(rp[0].data.remedir, true);
  assert.equal(rp[0].ref, t.memory.list('previsao', { limit: 1 })[0].id);
  const reaberta = t.memory.list('investigacao', { limit: 10 }).find((r) => r.id !== inv);
  assert.ok(reaberta && reaberta.data.anomaly.data.replay && reaberta.data.anomaly.data.replay.de === inv, 'abriu de novo com a marca do replay');
  assert.ok(JSON.parse(t.memory.getMeta('cortex.pad')).d < Voz.TEMPERAMENTO.d, 'errar deixa o Cortex mais humilde');
});

test('Cortex: convite pela Conversa com objetivo, alvo, duração, mudança e volta; "Depois" esconde', async () => {
  const t = setup();
  const inv = t.memory.record('investigacao', { data: { symptom: 'temp', anomaly: { kind: 'lentidao', symptom: 'temp', at: T0 } } });
  const pred = (expect) => [{ action: 'intervir', target: 'ajuste:boostmode', expect }];
  t.memory.record('hipotese', { inv, data: { key: 'a', cause: 'ajuste:boostmode', prior: 0.5, predictions: pred('sobe') } });
  t.memory.record('hipotese', { inv, data: { key: 'b', cause: 'rotina', prior: 0.5, predictions: pred('igual') } });
  t.memory.record('crenca', { inv, data: { beliefs: { a: 0.5, b: 0.5 } } });
  t.memory.record('pedido', { inv, data: { action: { type: 'intervir', target: 'ajuste:boostmode' }, status: 'pendente' } });
  const c = t.cortex.convites();
  assert.equal(c.itens.length, 1);
  const x = c.itens[0];
  assert.equal(x.inv, inv);
  for (const k of ['objetivo', 'alvo', 'duracao', 'alteracoes', 'volta']) assert.ok(typeof x[k] === 'string' && x[k].length > 3, k);
  assert.match(x.objetivo, /Processador quente/);
  assert.deepEqual(await t.cortex.responderConvite(inv, 'depois'), { ok: true });
  assert.equal(t.cortex.convites().itens.length, 0);
  t.clock.t += 5 * HORA;
  assert.equal(t.cortex.convites().itens.length, 1, 'volta depois de 4 h');
  assert.equal((await t.cortex.responderConvite(inv, 'talvez')).ok, false);
  assert.equal((await t.cortex.responderConvite(inv, 'nao')).ok, true);
  assert.equal(t.cortex.convites().itens.length, 0);
});

test('Cortex desligado responde às peças novas sem fazer nada', async () => {
  const off = Cortex.createCortex({ memory: { ok: false, error: 'teste' } });
  assert.deepEqual(off.lembrar('x'), []);
  assert.equal(off.sentir('elogio'), null);
  assert.deepEqual(off.convites(), { itens: [], testando: null });
  assert.equal((await off.responderConvite(1, 'agora')).ok, false);
  assert.equal(off.repouso().ativo, false);
});

test('fiação: IA grátis no repouso, a pergunta vai para a memória ponderada, 👍/👎 mexem na voz, convites na Conversa', () => {
  const ia = read('electron/ia.cjs');
  assert.match(ia, /freeOnly = false/);
  assert.match(ia, /if \(!freeOnly && (?:ctx\.)?secret && await paidAllowed\(\)/);
  assert.match(ia, /for \(const p of freeOnly \? \[\] : PAID\)/);
  const main = require('./helpers/fontes.cjs').joined('main.cjs');
  assert.match(main, /const pensar = \(extra\) => async \(messages, [^)]*\) => \(await nx\.menteViva\.raciocinar\(trace, \(vivo\) => nx\.ia\.ask\(comIdioma\(messages\), \{ freeOnly: true, \.\.\.extra, \.\.\.vivo \}\)\)\)\.text/);
  assert.match(main, /pensar: pensar\(\{ maxTokens: 500, origem: 'cortex' \}\)/);
  assert.match(main, /nx\.cortex\.lembrar\(extra && typeof extra\.pergunta === 'string'/);
  assert.match(main, /(?:nx\.)?cortex\.sentir\(voto === 'bom' \? 'elogio' : 'critica'\)/);
  assert.match(main, /registerIpcHandler\('cortex:convite'/);
  assert.match(read('electron/conversa.cjs'), /pack\(\{ \.\.\.\(extra \|\| \{\}\), pergunta: question \}\)/);
  const view = require('./helpers/fontes.cjs').comTextos('src/view-conversa.js');
  assert.match(view, /Enquanto o PC estava parado, pensei…/);
  assert.match(view, /data-esc="\$\{esc\}">\$\{t\(`cortex\.conversa\.inv\.\$\{esc\}`\)\}/);
  assert.equal(require('./helpers/fontes.cjs').texto('cortex.conversa.inv.agora'), 'Testar agora');
  assert.match(view, /data-cv="parar-teste"/);
  assert.match(read('index.html'), /id="cv-invite"/);
});
