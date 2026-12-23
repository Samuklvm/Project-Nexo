// Parte 3 de 3 de cortex-skills.test.cjs (dividido pela guarda de tamanho).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Skills, MIN, DAY, T0, goDeep, labWin, heatRun, heat, IDEAS, discoverySetup } = require('./cortex-skills.comum.cjs');

test('m-11: o plano guardado para sempre não leva o nome do jogo, do executável nem da placa de rede', () => {
  const ev = Skills.planEvent({ game: { name: 'Aurora Drift', exeName: 'AuroraDrift.exe' }, steps: [
    { id: 'jogo-prioridade', category: 'jogo', method: 'aplicar', title: 'Aurora Drift: prioridade alta no processador', why: 'O AuroraDrift.exe passa a abrir com prioridade alta.' },
    { id: 'jogo-qos', category: 'rede', method: 'aplicar', title: 'Aurora Drift: pacotes do jogo com prioridade', why: 'Marca o tráfego do AuroraDrift.exe como tempo real.' },
    { id: 'rede-1234-eee', category: 'rede', method: 'aplicar', title: 'Wi-Fi: Economia de energia', why: 'Cochilos sobem o ping. Placa: Intel(R) Wi-Fi 6 AX201 160MHz.' }
  ] });
  const text = JSON.stringify(ev);
  for (const name of ['Aurora', 'AuroraDrift', 'Intel(R)', 'AX201']) assert.ok(!text.includes(name), name);
  assert.equal(ev.steps[0].title, 'O seu jogo: prioridade alta no processador');
  assert.equal(ev.steps[0].why, 'O executável do jogo passa a abrir com prioridade alta.');
  assert.equal(ev.steps[1].why, 'Marca o tráfego do executável do jogo como tempo real.');
  assert.equal(ev.steps[2].why, 'Cochilos sobem o ping.');
});

test('m-11 (ressalva): o nome do jogo só sai como palavra inteira; nome curto ou comum só sai do começo do título', () => {
  const plan = (game, steps) => Skills.planEvent({ game, steps: steps.map((x, i) => ({ id: `p${i}`, method: 'aplicar', ...x })) });
  const doom = plan({ name: 'Doom', exeName: 'DOOMx64.exe' }, [{ title: 'Doom: prioridade alta', why: 'O DOOMx64.exe abre antes. Doomsday continua; Doom fica na frente.' }]);
  assert.equal(doom.steps[0].title, 'O seu jogo: prioridade alta');
  assert.equal(doom.steps[0].why, 'O executável do jogo abre antes. Doomsday continua; o seu jogo fica na frente.', 'Doomsday não é o jogo');
  const rede = plan({ name: 'Rede', exeName: 'rede.exe' }, [{ title: 'Rede: pacotes do jogo com prioridade', why: 'Rede cabeada ou Wi-Fi: o executável rede.exe ganha prioridade.' }]);
  assert.equal(rede.steps[0].title, 'O seu jogo: pacotes do jogo com prioridade');
  assert.equal(rede.steps[0].why, 'Rede cabeada ou Wi-Fi: o executável executável do jogo ganha prioridade.', 'nome comum fica no meio do texto; o .exe sai');
  const ego = plan({ name: 'Ego', exeName: null }, [{ title: 'Ego: prioridade', why: 'Desligar o Egoísmo do sistema.' }]);
  assert.equal(ego.steps[0].title, 'O seu jogo: prioridade');
  assert.equal(ego.steps[0].why, 'Desligar o Egoísmo do sistema.', 'nome curto: nada no meio do texto');
});

/* ---------- rodada 3, menores ---------- */

test('r3-1: Ryzen 7000/9000 de notebook (H, HS, HX, U) ficam com 100 °C; os de desktop com 95 °C', () => {
  for (const name of ['AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 'AMD Ryzen 9 7945HX with Radeon Graphics', 'AMD Ryzen 9 9955HX3D', 'AMD Ryzen 5 7640U', 'AMD Ryzen 7 7735H']) assert.equal(Skills.cpuTjMax(name), null, name);
  for (const name of ['AMD Ryzen 9 7950X 16-Core Processor', 'AMD Ryzen 7 7800X3D 8-Core Processor', 'AMD Ryzen 5 7600 6-Core Processor', 'AMD Ryzen 7 9700X 8-Core Processor']) assert.equal(Skills.cpuTjMax(name), 95, name);
  const cut = (model, cpu) => Skills.heatCut({ cpu, cpuModel: model });
  assert.equal(cut('AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 98), null, 'notebook a 98 °C: abaixo de 100');
  assert.equal(cut('AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 101).kind, 'cpu');
  assert.equal(cut('AMD Ryzen 9 7950X 16-Core Processor', 96).kind, 'cpu');
});

test('r3-2: leitura que falhou não zera os 15 s de calor (só uma leitura válida abaixo do limite zera)', { timeout: 20000 }, async () => {
  // quente, sem leitura, quente, sem leitura, quente: 20 s de calor com falhas no meio → corta.
  const gaps = await heatRun((n) => (n % 2 ? null : heat({ gpu: 99 })()));
  assert.equal(gaps.cut, true);
  // quente, leitura válida fria, quente...: o frio zera, nunca chega a 15 s seguidos.
  const cool = await heatRun((n) => heat({ gpu: n % 2 ? 70 : 99 })());
  assert.equal(cool.cut, false);
});

test('descobertas: com a IA e o PC parado, a busca roda no máximo 1 vez por dia e guarda as ideias (sem IA, nunca)', async () => {
  const t = discoverySetup();
  await t.cortex.tick();
  assert.equal(t.calls.length, 0, 'no leve, não busca');
  await goDeep(t);
  await t.cortex.tick();
  await new Promise((r) => setImmediate(r));
  assert.equal(t.calls.length, 1);
  assert.ok(t.calls[0].knobs.some((k) => k.id === 'perfcheck' && k.risk === 'baixo'), 'a IA recebe o catálogo deste sistema');
  const d = t.cortex.discoveries();
  assert.equal(d.ativo, true);
  assert.deepEqual(d.items.map((i) => i.key).sort(), ['ajuste:boostmode', 'ajuste:perfcheck', 'ideia:cache de shaders']);
  assert.equal(d.items.find((i) => i.key === 'ideia:cache de shaders').status, 'ideia', 'o que o lab não sabe testar fica para a Forja');
  assert.ok(t.env.emits.some((e) => e.payload && e.payload.descobertas));
  assert.equal(t.memory.list('descoberta', { limit: 5 }).length, 1);
  await t.cortex.tick(); await new Promise((r) => setImmediate(r));
  assert.equal(t.calls.length, 1, 'uma vez por dia');
  t.clock.t += DAY + MIN;
  await goDeep(t);
  // Num tique com teste no lab a busca espera (nada de rede no meio da medição): vem num tique sem teste.
  for (let i = 0; i < 6 && t.calls.length < 2; i++) { await t.cortex.tick(); await new Promise((r) => setImmediate(r)); }
  assert.equal(t.calls.length, 2, 'no dia seguinte, de novo');

  const off = discoverySetup({ ia: false });
  await goDeep(off); await off.cortex.tick(); await off.cortex.tick(); await new Promise((r) => setImmediate(r));
  assert.equal(off.calls.length, 0);
  assert.equal(off.cortex.discoveries().ativo, false);
});

test('descobertas: o ajuste achado entra no lab (só ele, volta ao original); o arriscado só com um sinal deste PC e o ponto de restauração criado com a pessoa', async () => {
  const t = discoverySetup();
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  assert.equal(t.cortex.settings().maxRisk, 'alto', 'com a IA o modo extremo já vem ligado');
  t.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(t);
  await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => [o.onlyKnobs.join(), o.allowRisk, o.requireRestorePoint]), [['perfcheck', 'baixo', false]]);
  assert.equal(t.cortex.discoveries().items.find((i) => i.key === 'ajuste:perfcheck').status, 'testado');
  const rec = t.memory.list('proposta', { limit: 5 })[0];
  assert.deepEqual([rec.data.origem, rec.data.fonte, rec.data.stepId], ['descoberta', 'https://superuser.com/q/111', 'descoberta:ajuste:perfcheck']);
  await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'boostmode é moderado: sem ponto de restauração, não testa');
  assert.equal(t.cortex.discoveries().items.find((i) => i.key === 'ajuste:boostmode').status, 'so-internet');
  // A pessoa ligou o modo extremo na tela: o ponto é criado com ela ali e vale por 24 h.
  assert.equal((await t.cortex.armExtremo()).ok, true);
  t.clock.t += MIN;
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'só a internet falou dele: nem com o ponto de restauração (0.11.20)');
  // Uma investigação deste PC apontou o mesmo ajuste: agora são duas fontes, e uma é medida aqui.
  t.memory.record('conclusao', { inv: 1, data: { verdict: { status: 'apoiada', winner: 'ajuste:boostmode', refuted: [] } } });
  await t.cortex.tick();
  assert.deepEqual(t.env.lab.map((o) => o.onlyKnobs[0]), ['perfcheck', 'boostmode']);
  const risky = t.env.lab[1];
  assert.deepEqual([risky.allowRisk, risky.requireRestorePoint, Boolean(risky.restorePoint)], ['alto', true, true]);
});

test('modo extremo "sozinho": rodada de vários ajustes com combinações; a combinação confirmada fica e vai para o Diário', async () => {
  const PLAN_X = { steps: [{ id: 'energia-x', category: 'energia', kind: 'lab', method: 'medir', risk: 'alto', title: 'Lab', why: 'x', knobs: ['perfepp', 'minstate', 'boostmode', 'idledisable', 'mincores'] }] };
  const adopted = (opts) => ({ ...labWin(opts), autonomy: opts.autonomy, combination: { knobs: ['perfepp=2', 'boostmode=2'], verdict: 'melhorou', compositeDelta: 5.5, replicates: 5 },
    adopted: opts.autonomy === 'autonomo' ? { name: 'Nexo — Ajustado', guid: 'g-1', before: { guid: 'g-0', name: 'Equilibrado' } } : null });
  const t = discoverySetup({ labReturn: adopted });
  assert.equal(t.cortex.setSettings({ permission: 'sozinho' }).ok, true);
  t.cortex.observePlan(PLAN_X);
  assert.equal((await t.cortex.armExtremo()).ok, true);
  t.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(t); await t.cortex.tick();
  assert.equal(t.env.lab.length, 1, 'uma rodada só');
  const r = t.env.lab[0];
  assert.deepEqual(r.onlyKnobs, ['perfepp', 'minstate', 'boostmode', 'idledisable', 'mincores', 'perfcheck'], 'o plano inteiro (até o alto) e depois a descoberta');
  assert.deepEqual([r.maxArms, r.combos, r.autonomy, r.allowRisk, r.requireRestorePoint], [6, 3, 'autonomo', 'alto', true]);
  const kept = t.env.emits.find((e) => e.payload && e.payload.lab && e.payload.lab.adotado);
  assert.deepEqual(kept.payload.lab.adotado, { name: 'Nexo — Ajustado', guid: 'g-1', before: { guid: 'g-0', name: 'Equilibrado' }, registry: [] });
  assert.equal(kept.payload.lab.compositeDelta, 5.5);
  assert.equal(t.memory.list('proposta', { limit: 20 }).length, 6, 'cada ajuste da rodada fica registrado (não repete por 30 dias)');
  assert.ok(t.memory.list('proposta', { limit: 20 }).every((p) => p.data.extremo === true));

  // "Só quando eu apertar": nada de rodada, nada mantido, e o arriscado espera o botão.
  const btn = discoverySetup({ labReturn: adopted });
  assert.equal(btn.cortex.setSettings({ permission: 'sozinho', extremo: { on: true, modo: 'botao' } }).ok, true);
  btn.cortex.observePlan(PLAN_X);
  assert.equal((await btn.cortex.armExtremo()).ok, true);
  await goDeep(btn); await btn.cortex.tick();
  assert.deepEqual(btn.env.lab.map((o) => [o.onlyKnobs.join(), o.autonomy, o.allowRisk]), [['perfepp', 'assistido', 'baixo']]);
  assert.ok(!btn.env.emits.some((e) => e.payload && e.payload.lab && e.payload.lab.adotado));
});

test('descobertas com "pedir": o pedido conta que a dica veio da internet; "observar" mostra e não testa', async () => {
  const ask = discoverySetup();
  assert.equal(ask.cortex.setSettings({ permission: 'pedir' }).ok, true);
  ask.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(ask); await ask.cortex.tick();
  assert.equal(ask.env.lab.length, 0);
  assert.match(ask.cortex.toolAsk().text, /Achei na internet uma dica para este PC \(“Checar o desempenho mais vezes”\)/);

  const obs = discoverySetup();
  assert.equal(obs.cortex.setSettings({ permission: 'observar' }).ok, true);
  obs.memory.setMeta('cortex.descobertas', JSON.stringify({ at: T0, tried: T0, ideas: IDEAS(T0) }));
  await goDeep(obs); await obs.cortex.tick(); await obs.cortex.tick();
  assert.equal(obs.env.lab.length, 0);
  assert.equal(obs.cortex.discoveries().items.find((i) => i.key === 'ajuste:perfcheck').status, 'observando');
});
