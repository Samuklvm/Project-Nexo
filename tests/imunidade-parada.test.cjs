/*
 * Fatia 21.2, parte 2 (0.11.21): a tela azul com os minutos de antes, o PawnIO trocado, o calor por época do ano, as
 * horas em que o Windows trabalha e a atualização que falha em círculo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../src/cortex/imunidade.js');
const { createCortex } = require('../src/cortex/index.cjs');
const { createMemory } = require('../src/cortex/memory.cjs');
const Manifesto = require('../src/cortex/rlm/manifesto.cjs');
const { createImunidade, parseKernelDump, WINDOWS_SCRIPT } = require('../electron/imunidade.cjs');
const { limparTelaAzul } = require('../electron/broker/leituras.cjs');
const Update = require('../electron/imunidade/windows-update.cjs');
const { despejoFalso } = require('./helpers/despejo-falso.cjs');

const MIN = 60000;
const HORA = 3600000;
const DIA = 86400000;
const PARADA = Date.UTC(2026, 11, 1, 20);

test('tela azul: a hora vem de dentro do despejo, não da data do arquivo', () => {
  const { buf } = despejoFalso();
  assert.equal(parseKernelDump(buf).quando, PARADA);
  buf.write('PAGEPAGE', 0xfa8, 'latin1');
  assert.equal(parseKernelDump(buf).quando, null, 'campo vazio não vira data');
  assert.equal(parseKernelDump(buf.subarray(0, 0x1000)).quando, null);
  assert.equal(I.horaDaParada({ at: PARADA + 5 * HORA, quando: PARADA }), PARADA);
  assert.equal(I.horaDaParada({ at: PARADA, quando: PARADA - 90 * DIA }), PARADA, 'relógio errado: vale a data do arquivo');
  assert.equal(I.horaDaParada({ at: PARADA, quando: PARADA + 3 * DIA }), PARADA);
  assert.equal(I.horaDaParada({ at: PARADA, quando: null }), PARADA);
  const limpo = limparTelaAzul({ arquivo: 'a.dmp', at: PARADA + HORA, quando: PARADA, bugcheck: 0x116 });
  assert.equal(limpo.quando, PARADA);
  assert.equal(limparTelaAzul({ arquivo: 'a.dmp', at: PARADA, bugcheck: 1 }).quando, null, 'serviço de uma versão anterior');
});

test('tela azul: o erro de hardware escrito só quando o PC voltou a ligar conta, o de antes não', () => {
  const d = [{ at: PARADA + 8 * HORA, quando: PARADA, bugcheck: 0xd1, modulos: [] }];
  const caso = (whea) => I.autopsia(d, { whea: [{ at: whea, id: 18 }] }).casos[0];
  assert.equal(caso(PARADA + 8 * HORA + 30000).whea, 1);
  assert.equal(caso(PARADA - 5 * MIN).whea, 1);
  assert.equal(caso(PARADA - 30 * MIN).whea, 0);
  assert.equal(caso(PARADA + 9 * HORA).whea, 0);
  assert.deepEqual([caso(PARADA).at, caso(PARADA).gravadoEm], [PARADA, PARADA + 8 * HORA]);
});

test('tela azul: os minutos de antes viram frases', () => {
  const com = (antes) => I.autopsia([{ at: PARADA, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 3 }], antes }]).casos[0];
  const quente = com({ cpuTemp: 97.4, temp: 97.4, mem: 98, travadas: 2, driver: 'nvlddmkm.sys' });
  assert.deepEqual(quente.antes, ['Nos 15 minutos antes, o processador chegou a 97 °C: calor pode ter derrubado o PC.', 'A memória estava 98% cheia pouco antes.',
    'A Caixa-Preta guardou 2 travadas nos 15 minutos antes.', 'Naquela hora, nvlddmkm.sys já segurava o processador: é o mesmo driver da pilha da parada.']);
  assert.equal(quente.mesmoDriver, true);
  assert.match(com({ cpuTemp: 60, temp: 93, mem: 40, travadas: 0, driver: null }).antes[0], /a peça mais quente do PC chegou a 93 °C/);
  assert.match(com({ cpuTemp: 60, temp: 70, mem: 40, travadas: 1, driver: 'ndis.sys' }).antes[1], /quem segurava o processador era ndis\.sys/);
  assert.deepEqual(com({ cpuTemp: 60, temp: 70, mem: 40, travadas: 0, driver: null }).antes, ['Temperatura e memória estavam normais nos 15 minutos antes.']);
  assert.deepEqual(com({ cpuTemp: null, temp: null, mem: 40, travadas: 0, driver: null }).antes, [], 'sem sensor, não diz que estava normal');
  assert.deepEqual(com(null).antes, []);
});

test('Cortex: o pior dos 15 minutos antes, e a mesma tela azul não entra duas vezes', (t) => {
  let agora = PARADA + DIA;
  const aberta = createMemory({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-parada-')), now: () => agora });
  t.after(() => aberta.memory.close());
  const { memory } = aberta;
  const cortex = createCortex({ memory: aberta, now: () => agora, platform: 'win32', idleSec: () => 0, log: () => {} });
  const minuto = (min, dados) => memory.addMinute({ t: PARADA - min * MIN, cpu: 20, mem: 50, disk: 1, gpu: 5, temp: 60, cpuTemp: 55, clock: null, clockRatio: null, culprit: null, ...dados });
  minuto(40, { cpuTemp: 99 });
  minuto(9, { cpuTemp: 91, temp: 91 });
  minuto(3, { mem: 71, cpuTemp: null });
  memory.addEvent({ kind: 'incidente', at: PARADA - 4 * MIN, data: { motivo: 'atalho', marcas: [{ tipo: 'irq', quem: 'nvlddmkm.sys', comum: false }] } });
  assert.deepEqual(cortex.antesDaParada([PARADA, PARADA - 10 * DIA, 'x']), [{ cpuTemp: 91, temp: 91, mem: 71, travadas: 1, driver: 'nvlddmkm.sys' }, null, null]);
  assert.deepEqual(cortex.antesDaParada(null), []);

  const total = () => memory.events({ kind: 'tela-azul', limit: 10 }).length;
  // Guardada pela 0.11.20, com a hora do arquivo.
  cortex.observeEvent({ kind: 'tela-azul', at: PARADA + 5 * HORA, data: { codigo: 0x116, sinais: [] } });
  assert.equal(total(), 1);
  cortex.observeEvent({ kind: 'tela-azul', at: PARADA, data: { gravadoEm: PARADA + 5 * HORA, codigo: 0x116, sinais: [] } });
  assert.equal(total(), 1, 'a hora mudou de lugar, a tela azul é a mesma');
  const nova = { kind: 'tela-azul', at: PARADA + 9 * HORA, data: { gravadoEm: PARADA + 10 * HORA, codigo: 0x116, sinais: [] } };
  cortex.observeEvent(nova); cortex.observeEvent(nova);
  assert.equal(total(), 2);
});

test('coleta: a parada chega com os minutos de antes, e o PawnIO trocado na mesma versão é avisado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-parada-'));
  const { buf } = despejoFalso();
  let pawnio = { n: 'PawnIO.sys', s: 'Valid', h: 'A'.repeat(64), v: '2.2.0' };
  const pedidas = [];
  const abrir = () => createImunidade({
    platform: 'win32', userData: dir, now: () => PARADA + DIA, env: { SystemRoot: 'C:\\Windows' },
    run: async (script) => (script === WINDOWS_SCRIPT ? { admin: true, drivers: [pawnio] } : { wu: [], manutencao: [] }),
    readDir: async (d) => { if (String(d).endsWith('Minidump')) return ['a.dmp']; throw new Error('x'); },
    stat: async () => ({ size: buf.length, mtimeMs: PARADA + 5 * HORA }), readFile: async () => buf,
    antesDaParada: async (horas) => { pedidas.push(horas); return [{ cpuTemp: 95 }]; }
  });
  const lida = await abrir().scan();
  assert.deepEqual(pedidas, [[PARADA]]);
  assert.deepEqual([lida.dumps[0].at, lida.dumps[0].quando, lida.dumps[0].antes], [PARADA + 5 * HORA, PARADA, { cpuTemp: 95 }]);
  assert.deepEqual(lida.drivers.pawnio, { presente: true, assinado: true, trocado: false });
  pawnio = { ...pawnio, h: 'B'.repeat(64) };
  const trocado = (await abrir().scan()).drivers;
  assert.equal(trocado.pawnio.trocado, true);
  assert.equal(I.drivers(trocado).estado, 'critico');
  assert.equal((await abrir().scan()).drivers.pawnio.trocado, true, 'o arquivo estranho não vira a nova referência');
  pawnio = { ...pawnio, v: '2.3.0' };
  assert.equal((await abrir().scan()).drivers.pawnio.trocado, false, 'versão nova é atualização');
});

const dias = (n, valor, fim = Date.UTC(2026, 11, 20)) => Array.from({ length: n }, (_, i) => ({ dia: new Date(fim - (n - 1 - i) * DIA).toISOString().slice(0, 10), ...valor(i) }));

test('calor: poeira faz a subida crescer; quarto quente, não', () => {
  const linhas = (base, k) => Array.from({ length: 40 }, (_, i) => ({ cpu: 40 + i, cpuTemp: base + (40 + i) * k }));
  const c = I.calorDia(linhas(50, 0.3));
  assert.deepEqual([c.cpu80, c.cpuSobe], [74, 15]);
  assert.equal(I.calorDia(linhas(60, 0.3)).cpuSobe, 15, 'quarto 10 °C mais quente, mesma subida');
  const quarto = I.deriva(dias(40, (i) => ({ cpu80: 70 + i * 0.2, cpuSobe: 28 })));
  assert.equal(quarto.estado, 'info');
  assert.match(quarto.itens[0].texto, /ambiente mais quente/);
  const poeira = I.deriva(dias(40, (i) => ({ cpu80: 70 + i * 0.2, cpuSobe: 28 + i * 0.12 })));
  assert.equal(poeira.estado, 'atencao');
  assert.equal(I.deriva(dias(40, (i) => ({ gpu80: 70 + i * 0.2 }))).estado, 'atencao', 'dias antigos, sem a subida: como antes');
});

test('calor: com um ano guardado, compara com a mesma época', () => {
  const ano = (valor) => dias(400, valor);
  const verao = I.deriva(ano((i) => ({ cpu80: 75 + 8 * Math.cos(((399 - i) / 365) * 2 * Math.PI) })));
  assert.ok(verao.cpu.total >= 4, 'o verão chegou e o PC esquentou');
  assert.equal(verao.estado, 'info', 'só a estação mudou');
  const sujo = I.deriva(ano((i) => ({ cpu80: 70 + (i > 370 ? 6 : 0) })));
  assert.match(sujo.itens[0].texto, /6,0 °C mais quente do que nesta mesma época do ano passado/);
  assert.equal(sujo.estado, 'atencao');
});

test('Windows Update: a leitura do registro e do CBS.log', async () => {
  const { eventos, acordam } = Update.interpretar({
    wu: [{ id: 20, t: PARADA, n: '2026-01 Atualização de Segurança (KB5034441)', g: '{a}', e: '0x80070643' }, { id: 19, t: PARADA, n: 'Security Intelligence Update KB2267602', g: 'b' },
      { id: 43, t: PARADA, n: '9NBLGGH4NNS1-Microsoft.DesktopAppInstaller' }, { id: 44, t: PARADA, n: 'Intel - Display - 32.0', g: '{c}' }, { id: 20, t: PARADA }],
    manutencao: [{ t: 1, n: '\\A' }, { t: 2, n: '\\A' }, { t: 3, n: '\\B' }]
  });
  assert.deepEqual(eventos, [{ at: PARADA, tipo: 'falhou', chave: 'KB5034441', nome: 'KB5034441', codigo: '0x80070643' }, { at: PARADA, tipo: 'baixou', chave: '{c}', nome: 'Intel - Display - 32.0' }]);
  assert.equal(acordam, 2);
  assert.deepEqual(Update.interpretar(null), { eventos: [], acordam: 0 });
  assert.deepEqual(['0x80070643', '2147944003', '-2147023293', '0', 'x', null].map(Update.codigoDe), ['0x80070643', '0x80070643', '0x80070643', null, null, null]);
  const linha = '2026-12-01 20:00:05, Error                 CBS    Failed to perform operation.  [HRESULT = 0x800F081F - CBS_E_SOURCE_MISSING]';
  assert.deepEqual(Update.linhaDoCbs(linha), { at: new Date(2026, 11, 1, 20, 0, 5).getTime(), codigo: '0x800f081f' });
  assert.equal(Update.linhaDoCbs(linha.replace('Error', 'Info ')), null);
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-cbs-')), 'CBS.log');
  fs.writeFileSync(arquivo, `${'x'.repeat(600 * 1024)}\r\n${linha}\r\n`);
  assert.equal((await Update.lerCbs(arquivo)).length, 1);
  assert.deepEqual(await Update.lerCbs(`${arquivo}.nada`), []);
  assert.doesNotMatch(Update.HISTORICO_SCRIPT, /Remove-|Set-|Stop-|Clear-/, 'só leitura');
});

test('Windows Update: três falhas sem nunca entrar é um círculo; o CBS.log diz o motivo de verdade', () => {
  const agora = PARADA;
  const falha = (d, extra = {}) => ({ at: agora - d * DIA, tipo: 'falhou', chave: 'KB1', nome: 'KB1', codigo: '0x80070643', ...extra });
  assert.equal(I.emCirculo([falha(1), falha(2)], [], agora).casos.length, 0);
  assert.equal(I.emCirculo([falha(1), falha(2), falha(40)], [], agora).casos.length, 0, 'falha de mais de 30 dias não conta');
  const r = I.emCirculo([falha(1), falha(5), falha(9)], [], agora);
  assert.equal(r.estado, 'atencao');
  assert.match(r.itens[0].texto, /^KB1 falhou 3 vezes em 30 dias e nunca entrou \(código 0x80070643\)\. O instalador/);
  const entrou = { at: agora - 3 * DIA, tipo: 'instalou', chave: 'KB1', nome: 'KB1' };
  assert.equal(I.emCirculo([falha(1), falha(5), falha(9), entrou], [], agora).casos.length, 0);
  const cbs = [{ at: agora - DIA - 5 * MIN, codigo: '0x800f081f' }, { at: agora - DIA - 2 * MIN, codigo: '0x800f0805' }];
  assert.deepEqual(I.emCirculo([falha(1), falha(5), falha(9)], cbs, agora).casos.map((c) => [c.codigo, c.tipo]), [['0x800f081f', 'arquivos']]);
  assert.match(I.emCirculo([1, 2, 3].map((d) => falha(d, { codigo: null })), [], agora).itens[0].texto, /código \?/);
  assert.equal(I.avisos({ circulo: r })[0].id, 'imunidade:windows-update');
  assert.deepEqual(I.emCirculo(undefined).casos, []);
});

test('emboscadas: a hora em que o Windows costuma trabalhar e que é de jogo', () => {
  const sexta = new Date(2026, 11, 4, 21, 15).getTime();
  const habito = Array(168).fill(5);
  habito[5 * 24 + 21] = 70;
  const trabalhos = [0, 1, 2].map((s) => ({ at: sexta - s * 7 * DIA }));
  assert.equal(I.horasDoWindows(trabalhos, null), null);
  assert.equal(I.horasDoWindows(trabalhos.slice(0, 1), habito), null, 'uma vez só não é costume');
  assert.equal(I.horasDoWindows(trabalhos.map((x) => ({ at: x.at + 5 * HORA })), habito), null, 'fora da hora de jogo');
  assert.deepEqual(I.horasDoWindows(trabalhos, habito), { faixa: 141, vezes: 3, dia: 5, hora: 21 });
  const r = I.emboscadas({ trabalhos, acordam: 2 }, habito, sexta + DIA);
  assert.deepEqual(r.itens.map((x) => x.texto), ['2 tarefas da manutenção automática pedem para acordar o PC na próxima rodada.',
    'Em 3 semanas diferentes, o Windows trabalhou em atualizações por volta de 21:00 (sexta-feira), um horário em que você costuma jogar. Marque esse horário como ativo no Windows Update.']);
});

test('o índice da memória leva os avisos da Imunidade para a IA', (t) => {
  const aberta = createMemory({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-parada-')), now: () => PARADA });
  t.after(() => aberta.memory.close());
  assert.match(Manifesto.montar({ memory: aberta.memory, agora: PARADA, imunidade: ['O SSD tem 3 meses de vida.'] }), /Avisos da Imunidade agora:\n- O SSD tem 3 meses de vida\./);
});

test('ninguém no Nexo desliga a proteção de calor do processador', () => {
  // PROCHOT mora no MSR 0x1FC (bit 0) e o alvo de temperatura no 0x1A2: nenhum código do app pode citar os dois.
  const raiz = path.join(__dirname, '..');
  const olhar = (dir) => fs.readdirSync(path.join(raiz, dir), { withFileTypes: true }).flatMap((e) => {
    if (['node_modules', 'bin', 'obj', 'publish'].includes(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? olhar(p) : /\.(c?js|cs)$/.test(e.name) ? [p] : [];
  });
  const arquivos = ['electron', 'src', 'sensor-host', 'privilege-host'].flatMap(olhar);
  assert.ok(arquivos.length > 400);
  for (const arquivo of arquivos) assert.doesNotMatch(fs.readFileSync(path.join(raiz, arquivo), 'utf8'), /0x1fc\b|0x1a2\b|(?:disable|desativar?|desligar?)[\w ]{0,12}prochot/i, arquivo);
});
