/* Os consertos com um clique (0.11.21, A8 e item 48): electron/heal/, a regra do próximo passo e o cartão da sala Saúde. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const I18n = require('../src/i18n.js');
const W = require('../src/cortex/imunidade-windows.js');
const { createElevator } = require('../electron/elevate.cjs');
const { createIntegridade, integridadeBody, ler } = require('../electron/heal/os-integrity.cjs');

const DIA = 86400000;
const resposta = (r) => ({ declined: false, code: 0, result: { ok: true, antes: 'Healthy', depois: 'Healthy', erro: '', sfc: 0, conferiu: true, reparados: 0, sobraram: 0, reiniciar: false, limpou: false, pendente: false, ...r } });

test('arquivos do Windows: o texto com permissão é fixo, na ordem certa e nunca prende as atualizações', () => {
  const texto = integridadeBody({ modo: 'reparar' });
  const ordem = ['-CheckHealth', '-ScanHealth', '-RestoreHealth', "'/scannow'", '/StartComponentCleanup'].map((parte) => texto.indexOf(parte));
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b));
  assert.ok(ordem[0] > 0);
  assert.doesNotMatch(texto, /ResetBase|Restart-Computer|shutdown/i);
  assert.match(texto, /TotalSize -lt 0\.15/);
  assert.throws(() => integridadeBody({ modo: "x'; calc #" }), /modo-desconhecido/);
  assert.throws(() => integridadeBody(), /modo-desconhecido/);
});

test('arquivos do Windows: o resultado sai do que o Windows devolveu, e sem certeza não vira sucesso', () => {
  const de = (r, modo = 'reparar') => ler(modo, resposta(r)).resultado;
  assert.equal(de({}), 'sadio');
  assert.equal(de({ antes: 'Repairable' }), 'reparou');
  assert.equal(de({ reparados: 2 }), 'reparou');
  assert.equal(de({ reparados: 2, sobraram: 1 }), 'sobrou');
  assert.equal(de({ conferiu: false }), 'sem-certeza');
  assert.equal(de({ antes: 'Repairable', depois: 'NonRepairable' }), 'falhou');
  assert.deepEqual(ler('reparar', resposta({ antes: 'Repairable', erro: '0x800f081f' })), { resultado: 'falhou', reiniciar: false, sobraram: 0, reparados: 0, limpou: false, codigo: '0x800f081f' });
  assert.equal(de({ pendente: true }), 'reiniciar-antes');
  assert.equal(de({ limpou: true }, 'espaco'), 'limpou');
  assert.equal(de({ limpou: false, erro: '0x800f0806' }, 'espaco'), 'falhou');
  assert.equal(ler('reparar', { declined: true, code: 1223, result: null }).resultado, 'recusou');
  assert.equal(ler('reparar', { declined: false, code: 1, result: null }).resultado, 'falhou');
});

test('arquivos do Windows: um conserto por vez, com o passo à vista, e recusar não fica guardado', async () => {
  let guardado = null; let soltar; let passo;
  const conserto = createIntegridade({
    now: () => 1000, guardado: () => guardado, guardar: (feito) => { guardado = feito; },
    elevate: (task, args, { aoPasso }) => { assert.deepEqual([task, args], ['os-integrity', { modo: 'reparar' }]); passo = aoPasso; return new Promise((resolve) => { soltar = resolve; }); }
  });
  const primeiro = conserto.consertar('reparar');
  passo('verificando'); passo('<b>');
  assert.deepEqual(conserto.estado().rodando, { modo: 'reparar', desde: 1000, passo: 'verificando' });
  assert.deepEqual(await conserto.consertar('reparar'), { resultado: 'ja-esta' });
  soltar({ declined: true });
  assert.equal((await primeiro).resultado, 'recusou');
  assert.deepEqual(conserto.estado(), { rodando: null, ultimo: null });
  const segundo = conserto.consertar('reparar');
  soltar(resposta({ reparados: 1 }));
  await segundo;
  assert.equal(conserto.estado().ultimo.resultado, 'reparou');
  await assert.rejects(conserto.consertar('tudo'), /modo-desconhecido/);
});

test('permissão: a tarefa longa conta o passo pelo arquivo ao lado, que some no fim', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setInterval'] });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexo-passo-'));
  const passos = [];
  const visto = Promise.withResolvers();
  const elevate = createElevator({
    fs, path, dir, now: () => 7,
    runPowerShell: async (launcher, prazo) => {
      assert.equal(prazo, 3 * 3600000);
      await fs.writeFile(path.join(dir, 'os-integrity-7.json.passo'), 'baixando');
      ctx.mock.timers.tick(2000);
      await visto.promise;
      await fs.writeFile(path.join(dir, 'os-integrity-7.json'), JSON.stringify(resposta({}).result));
      return { code: 0 };
    }
  });
  const answer = await elevate('os-integrity', { modo: 'reparar' }, { aoPasso: (passo) => { passos.push(passo); visto.resolve(); } });
  assert.equal(answer.result.conferiu, true);
  assert.deepEqual(passos, ['baixando']);
  assert.deepEqual(await fs.readdir(dir), []);
  await fs.rm(dir, { recursive: true, force: true });
});

test('Windows Update em círculo: um passo de cada vez até sair', () => {
  const caso = { tipo: 'arquivos', desde: 10 * DIA, ultima: 20 * DIA };
  const feito = (at, resultado = 'reparou', modo = 'reparar') => ({ modo, resultado, at });
  assert.equal(W.saida([], null), null);
  assert.equal(W.saida([{ ...caso, tipo: 'rede' }], null), null);
  assert.equal(W.saida([caso], null), 'reparar');
  assert.equal(W.saida([{ ...caso, tipo: 'espaco' }], null), 'espaco');
  assert.equal(W.saida([{ ...caso, tipo: 'espaco' }], feito(21 * DIA)), 'espaco', 'o conserto de outro tipo não conta');
  assert.equal(W.saida([caso], feito(5 * DIA)), 'reparar', 'conserto de antes deste círculo');
  assert.equal(W.saida([caso], feito(21 * DIA)), 'tentar');
  assert.equal(W.saida([caso], feito(21 * DIA, 'falhou')), 'recuperar');
  assert.equal(W.saida([caso], feito(15 * DIA)), 'recuperar', 'falhou de novo depois do conserto');
});

test('cartão: o botão conserta, mostra o passo, conta o fim e abre a tela certa', async () => {
  const toasts = []; const diario = []; const paginas = []; let ultimo = null; let rodando = null;
  const casos = [{ tipo: 'arquivos', desde: 1, ultima: 2 }];
  Object.assign(globalThis, { window: { NexoImunidadeWindows: W, NexoI18n: I18n }, showToast: (m) => toasts.push(m), recordActivity: (...a) => diario.push(a) });
  globalThis.window.nexoDesktop = {
    consertosVer: async () => ({ windows: { rodando, ultimo } }), openWindowsSettings: async (p) => { paginas.push(p); },
    consertarWindows: async (modo) => { ultimo = { modo, resultado: 'sobrou', sobraram: 2, at: 3 }; return ultimo; }
  };
  require('../src/imunidade-consertos.js');
  const C = globalThis.window.NexoConsertos;
  await C.ler();
  assert.match(C.botoes(casos), /data-conserto="reparar">Consertar arquivos do Windows</);
  const telas = [];
  await C.clicou('reparar', () => telas.push([C.botoes(casos), C.linhas(casos)[0].texto]));
  assert.deepEqual(telas[0], ['', 'Consertando: esperando a sua permissão na janela do Windows.']);
  assert.deepEqual(toasts, ['2 arquivos do Windows não tiveram conserto.']);
  assert.deepEqual(diario, [['conserto-do-windows', toasts[0]]]);
  assert.match(C.botoes(casos), /data-conserto="recuperar"/);
  await C.clicou('recuperar', () => {});
  assert.deepEqual(paginas, ['recovery']);
  rodando = { modo: 'reparar', passo: 'arquivos' };
  await C.ler();
  assert.match(C.linhas(casos)[0].texto, /conferindo e trocando/);
  for (const nome of ['window', 'showToast', 'recordActivity']) delete globalThis[nome];
});
