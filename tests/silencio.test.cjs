/* As horas de silêncio (v0.11.21, item 7): a conta da semana, quando o modo de energia troca e volta, e o que ganha do silêncio. */
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/silencio.js');
const { createSilencio } = require('../electron/perf/silencio.cjs');
const { MELHOR_DESEMPENHO, MELHOR_EFICIENCIA, porqueNao } = require('../electron/perf/power-overlay.cjs');

const HORA = 3600000;
const SEGUNDA_21H = new Date(2026, 11, 28, 21, 30).getTime();
const SEMPRE = '1'.repeat(168);

test('a grade: noite, próxima troca, e a sugestão pula as horas de jogo', () => {
  const noite = S.noite();
  assert.equal(S.horas(noite), 63);
  assert.equal(S.ativo(noite, SEGUNDA_21H), false);
  assert.equal(S.proximaTroca(noite, SEGUNDA_21H), new Date(2026, 11, 28, 22).getTime());
  assert.equal(S.proximaTroca(noite, SEGUNDA_21H + HORA), new Date(2026, 11, 29, 7).getTime());
  assert.deepEqual([S.proximaTroca(SEMPRE, SEGUNDA_21H), S.proximaTroca(S.VAZIA, SEGUNDA_21H)], [null, null]);
  const habito = Array.from({ length: 168 }, () => null);
  habito[6 * 24 + 23] = 80; // sábado às 23h, jogando
  habito[0] = 5;
  const sugerida = S.sugerir(habito);
  assert.deepEqual([S.horas(sugerida), sugerida[6 * 24 + 23], sugerida[0]], [62, '0', '1']);
  assert.equal(S.sugerir(undefined), noite, 'sem hábito aprendido, a noite toda');
  for (const torta of [null, '1', '2'.repeat(168), `${SEMPRE}1`, 7]) assert.equal(S.limpar(torta), S.VAZIA);
});

test('o silêncio só entra na tomada, sem economia de energia e no plano Equilibrado', () => {
  const pc = { tomada: true, economia: false, equilibrado: true, modo: 'x' };
  assert.equal(porqueNao(pc, MELHOR_EFICIENCIA), null);
  assert.equal(porqueNao({ ...pc, modo: MELHOR_EFICIENCIA }, MELHOR_EFICIENCIA), 'ja');
  assert.equal(porqueNao({ ...pc, modo: MELHOR_DESEMPENHO }), 'ja');
  assert.ok(porqueNao({ ...pc, tomada: false }, MELHOR_EFICIENCIA));
});

/** Um PC de mentira: o relógio, o modo de energia e o que foi gravado. */
function pc({ guardado = null, porque = null, recusa = false } = {}) {
  const p = { hora: SEGUNDA_21H, modo: 'normal', gravado: guardado, porque, recusa, ocupado: false, jogando: false, trocas: [], despertar: null, visto: null };
  const por = async (novo) => { if (p.recusa) return false; p.modo = novo; p.trocas.push(novo); return true; };
  p.novo = () => createSilencio({
    modo: { LEVE: 'leve', ler: async () => ({ modo: p.modo, porque: p.porque }), por, porJa: (novo) => { p.modo = novo; return true; } },
    ler: () => p.gravado, gravar: (v) => { p.gravado = structuredClone(v); }, ocupado: () => p.ocupado, jogando: () => p.jogando,
    agora: () => p.hora, setTimer: (fn, ms) => { p.despertar = { fn, ms }; return {}; }, clearTimer: () => { p.despertar = null; }, aoMudar: (v) => { p.visto = v; }
  });
  return p;
}
const ligar = (s, grade = S.noite()) => s.guardar({ ligado: true, grade });

test('entra na hora marcada, volta no fim, e o relógio acorda na hora certa', async () => {
  const p = pc();
  const s = p.novo();
  await ligar(s);
  assert.deepEqual([p.modo, p.despertar.ms], ['normal', 30 * 60000 + 500]);
  p.hora += HORA;
  await s.conferir();
  assert.deepEqual([p.modo, p.gravado.antes, p.visto.quieto, s.agora()], ['leve', 'normal', true, true]);
  p.hora += 10 * HORA;
  await s.conferir();
  assert.deepEqual([p.modo, p.gravado.antes, p.visto.quieto], ['normal', null, false]);
});

test('um jogo, um teste ou o fechamento do Nexo devolvem o modo de antes', async () => {
  const p = pc();
  const s = p.novo();
  await ligar(s, SEMPRE);
  assert.equal(p.modo, 'leve');
  p.jogando = true;
  await s.conferir();
  assert.deepEqual([p.modo, p.visto.porque], ['normal', 'jogo']);
  p.jogando = false;
  await s.conferir();
  await s.folga();
  p.ocupado = true;
  await s.conferir();
  assert.equal(p.modo, 'normal', 'com o teste rodando, o silêncio não volta');
  assert.ok(p.despertar.ms <= 5 * 60000, 'mas confere de novo logo');
  p.ocupado = false;
  await s.conferir();
  assert.equal(p.modo, 'leve');
  s.aoSair();
  assert.deepEqual([p.modo, p.gravado.antes], ['normal', null]);
});

test('quem trocou o modo no meio manda, até o próximo horário', async () => {
  const p = pc();
  const s = p.novo();
  p.hora += HORA;
  await ligar(s);
  p.modo = 'maximo';
  p.jogando = true;
  await s.conferir();
  p.jogando = false;
  await s.conferir();
  assert.deepEqual([p.modo, p.visto.porque], ['maximo', 'pessoa']);
  p.hora += 24 * HORA;
  await s.conferir();
  assert.equal(p.modo, 'leve');
});

test('o Nexo caiu no meio: a próxima abertura devolve, mesmo com o silêncio desligado', async () => {
  const p = pc({ guardado: { ligado: false, grade: S.VAZIA, antes: 'normal', desistiu: null } });
  p.modo = 'leve';
  await p.novo().conferir();
  assert.deepEqual([p.modo, p.gravado.antes], ['normal', null]);
});

test('na bateria, com recusa ou sem leitura, nada muda e o motivo aparece', async () => {
  for (const [opcoes, porque] of [[{ porque: 'bateria' }, 'bateria'], [{ recusa: true }, 'recusado']]) {
    const p = pc(opcoes);
    const visto = await ligar(p.novo(), SEMPRE);
    assert.deepEqual([p.modo, visto.quieto, visto.porque, p.gravado.antes], ['normal', false, porque, null]);
  }
  const p = pc();
  p.modo = null;
  assert.equal((await ligar(p.novo(), SEMPRE)).porque, 'sem-leitura');
});

test('uma grade vazia ou torta não liga', async () => {
  for (const grade of [S.VAZIA, 'abc', undefined]) assert.equal((await pc().novo().guardar({ ligado: true, grade })).ligado, false);
});
