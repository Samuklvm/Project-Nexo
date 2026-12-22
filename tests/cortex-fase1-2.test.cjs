// Parte 2 de 2 de cortex-fase1.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Salas, MIN, DAY, T0, read, setup, goDeep, H, healthEnv, deepTicks, until, dailyDone } = require('./cortex-fase1.comum.cjs');

test('cadência da saúde: otimizar unidade no máximo 1x por semana e só se o Windows não fez; SFC 1x por mês ou com sinal', () => {
  const due = (opts) => Salas.healthDue({ now: T0, history: [], windowsLast: {}, deep: null, ...opts });
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C' }).due, true, 'nunca feito');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', windowsLast: { C: T0 - 2 * DAY } }).due, false, 'o Windows fez há 2 dias');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 3 * DAY)] }).due, false);
  assert.equal(due({ skill: 'otimizar-unidade', target: 'D', history: [H('otimizar-unidade', 'C', T0 - 3 * DAY)] }).due, true, 'por unidade');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 8 * DAY)], windowsLast: { C: T0 - 9 * DAY } }).due, true);
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 2 * DAY, { ok: false, declined: true })] }).due, false, 'recusou: espera uma semana');
  assert.equal(due({ skill: 'otimizar-unidade', target: 'C', history: [H('otimizar-unidade', 'C', T0 - 4 * DAY, { ok: false, cortada: true })] }).due, true, 'cortada não conta como feita (depois da espera de 3 dias)');
  assert.equal(due({ skill: 'sfc' }).due, true);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)] }).due, false);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 31 * DAY)] }).due, true);
  const crash = { at: T0 - 2 * DAY, data: { findings: [{ id: 'crashes', severity: 'alta' }] } };
  const withSignal = due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)], deep: crash });
  assert.equal(withSignal.due, true, 'sinal: a verificação completa viu travamentos depois do último SFC');
  assert.match(withSignal.why, /programas que fecharam sozinhos|erros/);
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 3 * DAY)], deep: crash }).due, false, 'com sinal, ainda no máximo 1x por semana');
  assert.equal(due({ skill: 'sfc', history: [H('sfc', null, T0 - 10 * DAY)], deep: { at: T0 - 20 * DAY, data: { findings: [{ id: 'crashes', severity: 'alta' }] } } }).due, false, 'sinal de antes do último SFC não vale');
  assert.deepEqual(Salas.defragLast([{ t: T0 - DAY, m: 'O otimizador de armazenamento concluiu o recorte em Windows (C:)' }, { t: T0 - 3 * DAY, m: 'The storage optimizer successfully completed retrim on Jogos (D:)' }, { t: T0 - 5 * DAY, m: 'x (C:)' }, { t: 'x', m: '(E:)' }]), { C: T0 - DAY, D: T0 - 3 * DAY });
  const utf16 = Buffer.from('Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.\r\n', 'utf16le');
  assert.match(Salas.toolText(utf16), /não encontrou nenhuma violação/);
  assert.ok(Salas.toolText(Buffer.from('x\n'.repeat(500) + 'fim')).length <= 400);
});

test('Saúde sozinha: no profundo, com tudo livre, otimiza a unidade e faz o SFC (um por tique), grava na memória sem contar como teste', async () => {
  const t = setup({ extra: (env) => healthEnv(env) });
  await t.cortex.tick();
  assert.equal(t.env.health.runs.length, 0, 'no ritmo leve, nada');
  await goDeep(t);
  await deepTicks(t, 4);
  assert.deepEqual(t.env.health.runs, [['otimizar-unidade', 'C'], ['sfc', null]]);
  const evs = t.memory.events({ kind: 'manutencao' });
  assert.equal(evs.length, 2);
  assert.equal(evs[0].data.origem, 'cortex');
  assert.equal(evs[0].data.ok, true);
  assert.equal(evs[0].data.resumo, 'concluído');
  assert.equal(t.cortex.stats().testesHoje, 0, 'manutenção não conta como teste');
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.saude && e.payload.saude.skill === 'sfc'), 'avisa a tela (Diário e Atividade)');
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 2, 'cadência: não repete');
  const view = await t.cortex.healthView();
  assert.equal(view.items.length, 2);
  assert.ok(view.next.some((n) => n.skill === 'sfc' && n.at > T0 + 20 * DAY), 'o próximo SFC só daqui a um mês');
});

test('Saúde: respeita jogo, bateria, calor, ocupação e "só observar", sem teto diário de testes', async () => {
  const cases = [
    ['jogo', async (t) => { t.env.game = true; t.clock.t += 31000; await t.cortex.checkRhythm(); assert.equal(t.cortex.rhythm().state, 'leve'); }],
    ['bateria', async (t) => { t.env.battery = true; }],
    ['quente', async (t) => { t.env.tempC = 85; }],
    ['ocupado', async (t) => { t.env.busy = true; }]
  ];
  for (const [name, block] of cases) {
    const t = setup({ extra: (env) => healthEnv(env) });
    await goDeep(t);
    await block(t);
    await deepTicks(t, 3);
    assert.equal(t.env.health.runs.length, 0, name);
  }
  const obs = setup({ permission: 'observar', extra: (env) => healthEnv(env) });
  await goDeep(obs);
  await deepTicks(obs, 3);
  assert.equal(obs.env.health.runs.length, 0, 'só observar não roda');
  assert.equal(obs.cortex.toolAsk(), null, 'nem pede');
  const unlimited = setup({ extra: (env) => healthEnv(env) });
  unlimited.memory.setMeta('cortex.testes', JSON.stringify({ dia: `${new Date(T0).getFullYear()}-${String(new Date(T0).getMonth() + 1).padStart(2, '0')}-${String(new Date(T0).getDate()).padStart(2, '0')}`, n: 3 }));
  await goDeep(unlimited);
  await deepTicks(unlimited, 3);
  assert.equal(unlimited.env.health.runs.length, 2, 'a contagem diária não bloqueia os testes');
});

test('Saúde com administrador: sem elevar em silêncio, nem o "sozinho" dispara o UAC; vira um cartão e a pessoa faz na hora', async () => {
  const t = setup({ extra: (env) => healthEnv(env, { silent: false }) });
  await goDeep(t);
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 0, 'nunca roda sozinho com UAC');
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.type, 'manutencao');
  assert.equal(ask.action.needsAdmin, true);
  assert.match(ask.text, /permissão de administrador/);
  const answer = t.cortex.answerTool(ask.id, true);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.runNow, { skill: 'otimizar-unidade', target: 'C' }, 'a tela roda agora, com a pessoa na frente');
  t.cortex.observeHealth({ skill: 'otimizar-unidade', target: 'C', ok: true, code: 0 }, 'pessoa');
  await deepTicks(t, 3);
  assert.equal(t.env.health.runs.length, 0);
  const evs = t.memory.events({ kind: 'manutencao' });
  assert.equal(evs.length, 1);
  assert.equal(evs[0].data.origem, 'pessoa');
  assert.equal(t.cortex.stats().ativosHoje, 0, 'o que a pessoa faz não gasta o orçamento do Cortex');
  assert.equal((await t.cortex.healthView()).items[0].skill, 'otimizar-unidade');
});

test('Saúde com "pedir": pede num cartão; depois do sim (e com elevação silenciosa), roda no próximo profundo e gasta a autorização', async () => {
  const t = setup({ permission: 'pedir', extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(t);
  await deepTicks(t, 2);
  assert.equal(t.env.health.runs.length, 0);
  const ask = t.cortex.toolAsk();
  assert.equal(ask.action.target, 'sfc:');
  const answer = t.cortex.answerTool(ask.id, true);
  assert.equal(answer.runNow, undefined, 'sem UAC: o Cortex faz quando o PC estiver parado');
  await deepTicks(t, 2);
  assert.deepEqual(t.env.health.runs, [['sfc', null]]);
});

test('Saúde: a pessoa voltando (ou a bateria) corta na hora; o corte não gasta o orçamento e fica narrado', async () => {
  const t = setup({ extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(t);
  let release;
  t.env.health.hold = new Promise((resolve) => { release = resolve; });
  t.env.health.release = () => { t.env.health.result = { ok: false, code: null, cortada: true }; release(); };
  dailyDone(t);
  const ticking = t.cortex.tick();
  assert.ok(await until(() => t.env.health.runs.length > 0), 'a manutenção começou');
  assert.equal(t.cortex.rhythm().testando, 'saude');
  t.env.idle = 0;
  await t.cortex.checkRhythm();
  await ticking;
  assert.equal(t.env.health.cancels, 1);
  assert.equal(t.memory.events({ kind: 'manutencao' }).length, 0, 'a conferência espera o PC parado de novo');
  t.clock.t += 11 * MIN;
  await goDeep(t);
  await t.cortex.tick();
  assert.ok(await until(() => t.memory.events({ kind: 'manutencao' }).length > 0), 'a conferência (no ritmo profundo) gravou');
  const ev = t.memory.events({ kind: 'manutencao' })[0];
  assert.equal(ev.data.cortada, true);
  assert.equal(t.cortex.stats().ativosHoje, 0);
  assert.ok(t.memory.list('pensamento', { limit: 10 }).some((r) => r.data.step && r.data.step.type === 'pausa' && r.data.step.instrumento === 'saude'));
  // Na bateria no meio: a vigia corta.
  const b = setup({ extra: (env) => healthEnv(env, { drives: [] }) });
  await goDeep(b);
  let rel;
  b.env.health.hold = new Promise((resolve) => { rel = resolve; });
  b.env.health.release = () => { b.env.health.result = { ok: false, cortada: true }; rel(); };
  dailyDone(b);
  const tk = b.cortex.tick();
  assert.ok(await until(() => b.env.health.runs.length > 0));
  b.env.battery = true;
  await tk;
  assert.equal(b.env.health.cancels, 1, 'a vigia viu a bateria');
});

test('a sala Saúde e o processo principal: a pessoa corta o Cortex, o resultado entra na memória, e a sala mostra o que o Cortex cuidou', () => {
  const main = read('main.cjs');
  assert.match(main, /registerIpcHandler\('drives:optimize', async \(_event, driveLetter\) => \{\s*await (?:nx\.)?yieldCortex\(\);/);
  assert.match(main, /registerIpcHandler\('system:repair', async \(\) => \{\s*await (?:nx\.)?yieldCortex\(\);/);
  assert.equal((main.match(/cortex\.observeHealth\(/g) || []).length >= 2, true);
  assert.match(main, /health: cortexHealth,/);
  assert.match(main, /registerIpcHandler\('cortex:health', async \(\) => (?:nx\.)?cortex\.healthView\(\)\)/);
  assert.match(read('electron/cortex-host.cjs'), /healthRunning = \(\) => false/);
  assert.match(read('preload.cjs'), /cortexHealth: \(\) => call\('cortex:health'\)/);
  const maint = read('src/view-maintenance.js');
  assert.match(maint, /Nexo\.health = \{ runSfc: \(opts\) => runRepair\(opts\), optimizeDrive: \(letter, opts\) => optimizeDrive\(letter, opts\) \}/);
  const page = read('src/view-cortex.js');
  assert.match(page, /result\?\.runNow/);
  assert.match(page, /Nexo\.health\?\.runSfc/);
  assert.match(page, /payload\?\.saude/);
  assert.match(read('index.html'), /id="cx-health"/);
  assert.match(read('src/cortex/cortex.cjs'), /kind: 'manutencao'/);
});

test('privacidade (PT e EN): o que a memória passa a guardar das sessões, do laboratório e da saúde, e o que o Cortex roda sozinho em cada modo', () => {
  const pt = read('PRIVACIDADE.md');
  const en = read('PRIVACY.md');
  for (const re of [/\*\*Sessões:\*\* o resumo de cada sessão gravada/, /câmera/, /\*\*Laboratório:\*\* a evidência de cada ajuste/, /Recomeçar do zero/, /\*\*Saúde:\*\* cada otimização de unidade e cada verificação dos arquivos do sistema/,
    /Não roda nem pede manutenção/, /cada manutenção \(otimizar unidade, SFC\) esperam o seu OK/, /nunca abre a janela de permissão do Windows \(UAC\) com você longe/, /cópias locais das sessões/]) assert.match(pt, re);
  for (const re of [/\*\*Sessions:\*\* the summary of each recorded session/, /camera/, /\*\*Lab:\*\* the evidence of each tested setting/, /Start over/, /\*\*Health:\*\* each drive optimization and each system file check/,
    /neither runs nor asks for maintenance/, /each maintenance task \(drive optimization, SFC\) wait for your OK/, /never opens the Windows permission prompt \(UAC\) while you are away/, /local copies of the sessions/]) assert.match(en, re);
  assert.match(require('./helpers/fontes.cjs').comTextos('src/view-settings.js'), /cópias locais das sessões de observação e do laboratório/);
});
