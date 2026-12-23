/*
 * O quadro ruim, o pulso do PC e a memória de vídeo do jogo (v0.11.20, fatia 20.1, itens 9, 16, 52 e 63). O pulso de
 * verdade, num Windows de verdade, é conferido em sensor-host/testes/pulso-real.cjs.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPulso100, decodificar, TAMANHO, VAGAS, PAROU_MS } = require('../electron/windows/pulso-100hz.cjs');
const { createEtwRam } = require('../electron/windows/etw-ram.cjs');
const { normalizeProbe } = require('../electron/probe.cjs');
const { conexao, doIncidente, doQuadro, medidorAlheio, soDoJogo } = require('../src/cortex/quadro.cjs');
const { criarCaixaPreta, vram } = require('../src/cortex/caixapreta.js');
const { sinais, TIPOS } = require('../src/cortex/marcas.cjs');
const { placaNaHora } = require('../src/cortex/rlm/forense.cjs');
const Fps = require('../src/fps.js');

const RAIZ = path.join(__dirname, '..');
const ler = (...partes) => fs.readFileSync(path.join(RAIZ, ...partes), 'utf8').replace(/\r\n/g, '\n');
const HORA = 1_800_000_000_000; // a hora comum quando o contador do processador marca 0

/** Um coletor de mentira que escreve batidas na memória, no formato de sensor-host/Pulso.cs. */
function bancada() {
  const b = { conta: 0, pedido: null, fechou: 0, soltou: 0, bloco: new ArrayBuffer(TAMANHO), aberto: null };
  const v = new DataView(b.bloco);
  v.setUint32(0, 0x3150584E, true); v.setUint32(4, 1, true); v.setUint32(12, VAGAS, true);
  let n = 0;
  b.bater = (atraso = 0.2) => {
    b.conta += 10 + atraso;
    v.setFloat64(64 + (n % VAGAS) * 16, b.conta, true);
    v.setFloat64(72 + (n % VAGAS) * 16, atraso, true);
    n += 1;
    v.setFloat64(16, n, true);
  };
  b.bate = (vezes) => { for (let i = 0; i < vezes; i += 1) b.bater(); };
  const eventos = { disponivel: () => true, abrir: (o) => { b.pedido = o; return { fechar: () => { b.fechou += 1; } }; } };
  const nativo = { abrir: (nome, tamanho) => { b.aberto = [nome, tamanho]; return {}; }, ler: () => b.bloco.slice(0), fechar: () => { b.soltou += 1; } };
  b.pulso = createPulso100({ eventos: () => eventos, carregar: () => nativo, relogio: () => b.conta, now: () => HORA + b.conta });
  b.ligar = () => { b.pulso.abrir(); b.pedido.aoLer({ k: 'pulso', nome: b.pedido.pulso, ok: true }); };
  return b;
}

test('o C# escreve o pulso no tamanho e nas posições que o app lê', () => {
  const cs = ler('sensor-host', 'Pulso.cs');
  assert.match(cs, new RegExp(`Vagas = ${VAGAS}, Size = 64 \\+ \\(Vagas \\* 16\\)`));
  assert.match(cs, /Magic = 0x3150584E, Format = 1/);
  assert.match(cs, /MemoryMappedFile\.CreateNew\(/, 'nunca abre a memória de outro programa');
  assert.equal(decodificar(new ArrayBuffer(TAMANHO)), null, 'sem a marca, não é o pulso');
  assert.equal(decodificar(new ArrayBuffer(320)), null);
  assert.equal(decodificar(null), null);
});

test('as batidas viram pausas do PC na hora comum, sem repetir e sem contar a suspensão', () => {
  const b = bancada();
  assert.deepEqual(b.pulso.colher(), [], 'desligado não lê nada');
  b.ligar();
  b.pulso.abrir();
  assert.match(b.pedido.pulso, /^Local\\NexoAnel-[0-9a-f-]{36}$/);
  assert.deepEqual(b.aberto, [b.pedido.pulso, TAMANHO]);
  b.bate(50);
  b.bater(80);
  const fim = HORA + b.conta;
  b.bate(20);
  b.bater(20000); // o PC dormiu
  b.bate(3);
  const [pausa, ...resto] = b.pulso.colher();
  assert.deepEqual(resto, []);
  assert.equal(pausa.valor, 80);
  assert.ok(Math.abs(pausa.at - fim) < 0.01 && Math.abs(pausa.at - pausa.de - 80) < 0.01);
  assert.deepEqual(b.pulso.colher(), [], 'cada batida conta uma vez');
  assert.equal(b.pulso.perto(fim - 100, fim).piorMs, 80);
  b.bate(200);
  b.pulso.colher();
  const agora = HORA + b.conta;
  const bom = b.pulso.perto(agora - 1000, agora);
  assert.ok(bom.cobre > 0.9 && bom.piorMs < 1, JSON.stringify(bom));
  assert.equal(b.pulso.perto(agora + 5000, agora + 6000).batidas, 0);
  assert.ok(b.pulso.buffer instanceof SharedArrayBuffer);
  b.pulso.fechar();
  b.pulso.fechar();
  assert.deepEqual([b.fechou, b.soltou, b.pulso.ligado()], [1, 1, false]);
});

test('mais batidas do que cabem: fica com as últimas; coletor que cai ou peça que não abre não derrubam nada', () => {
  const b = bancada();
  b.ligar();
  b.bate(VAGAS * 3);
  b.pulso.colher();
  const agora = HORA + b.conta;
  assert.ok(b.pulso.perto(agora - 60000, agora).batidas <= VAGAS);
  b.pedido.aoSair('saiu');
  assert.deepEqual([b.pulso.ligado(), b.pulso.colher()], [false, []]);
  const sem = createPulso100({ eventos: () => ({ disponivel: () => true, abrir: () => assert.fail('não era para abrir') }), carregar: () => { throw new Error('não abre'); } });
  sem.abrir();
  assert.equal(sem.ligado(), false);
  createPulso100({ eventos: () => null }).abrir();
});

test('o vigia liga o pulso com o jogo, guarda as pausas e desliga o pulso se o coletor pesar', async () => {
  const feito = [];
  let pausas = [{ de: 1, at: 61, valor: 60 }];
  const pulso = { abrir: () => feito.push('abrir'), fechar: () => feito.push('fechar'), colher: () => { const p = pausas; pausas = []; return p; } };
  const marcas = [];
  const vigia = createEtwRam({ pedir: async () => ({}), pulso, marcas: { comecar() {}, marcar: (m) => marcas.push(m) }, setTimer: () => ({}), clearTimer() {} });
  vigia.gasto(9);
  vigia.entrar(5);
  await vigia.colher();
  assert.deepEqual(marcas, [{ tipo: 'pc-parou', de: 1, at: 61, valor: 60 }]);
  for (const cpu of [0.6, 0.9, 0.2, 0.6, 0.6, undefined, 0.6, 0.6]) vigia.gasto(cpu);
  assert.deepEqual(feito, ['abrir'], 'uma leitura alta sozinha não é peso');
  vigia.gasto(0.7);
  vigia.gasto(0.7);
  assert.deepEqual(feito, ['abrir', 'fechar']);
  vigia.sair();
});

test('PresentMon: a hora em que o pior quadro acabou e quem o segurou', () => {
  for (const nome of ['CPUStartQPCTimeInMs', 'CPUStartQPCTime']) {
    const parser = Fps.createFrameParser();
    parser.push(`Application,ProcessID,${nome},MsBetweenPresents,MsCPUBusy,MsGPUBusy`);
    const rolling = Fps.createRolling(1000);
    for (const linha of ['j.exe,1,5000,10,3,9', 'j.exe,1,5010,120,8,110', 'j.exe,1,5130,10,3,9']) rolling.push(parser.push(linha));
    assert.deepEqual([rolling.pior().fim, rolling.pior().gpuBusy, rolling.snapshot().worstMs], [5130, 110, 120]);
  }
  const antigo = Fps.createFrameParser();
  antigo.push('Application,ProcessID,MsBetweenPresents');
  assert.ok(Number.isNaN(antigo.push('j.exe,1,10').fim));
  assert.equal(Fps.createRolling().pior(), null);
});

const travada = (extra = {}) => ({ at: HORA + 900, motivo: 'travadinha', quadroEm: HORA + 500, quadroMs: 200, ...extra });
const calmo = { perto: () => ({ batidas: 48, piorMs: 0.4, cobre: 1 }) };

test('quem segurou o quadro: placa, jogo, ou só o jogo parou', () => {
  assert.deepEqual([doQuadro(travada({ quadro: { cpu: 20, gpu: 190 } })).tipo, doQuadro(travada({ quadro: { cpu: 180, gpu: 20 } })).tipo], ['quadro-gpu', 'quadro-jogo']);
  for (const inc of [null, travada(), travada({ quadro: { cpu: Number.NaN, gpu: 90 } }), { quadro: { gpu: 5 } }]) assert.equal(doQuadro(inc), null);
  assert.equal(soDoJogo(travada(), calmo).tipo, 'so-do-jogo');
  assert.equal(soDoJogo(travada({ quadroEm: undefined }), calmo), null, 'sem a hora exata, não afirma');
  assert.equal(soDoJogo(travada(), { perto: () => ({ cobre: 1, piorMs: 40 }) }), null);
  assert.equal(soDoJogo(travada(), { perto: () => ({ cobre: 0.2, piorMs: 0 }) }), null, 'faltam batidas');
  assert.equal(soDoJogo(travada(), null), null);
});

test('outro medidor pesando e conexão da placa abaixo do que ela aguenta', () => {
  const amostra = { cpu: [{ pid: 7, name: 'PresentMon', cpu: 9 }, { pid: 8, name: 'PresentMon_x64', cpu: 4 }, { pid: 9, name: 'jogo', cpu: 50 }] };
  assert.deepEqual([medidorAlheio(amostra, 7).valor, medidorAlheio(amostra, 7).quem], [4, 'PresentMon_x64']);
  assert.equal(medidorAlheio({ cpu: [{ pid: 7, name: 'PresentMon', cpu: 9 }] }, 7), null, 'o nosso não conta');
  assert.equal(medidorAlheio({ cpu: [{ pid: 8, name: 'PresentMon', cpu: 0.8 }] }), null);
  assert.equal(medidorAlheio(null), null);
  assert.deepEqual([conexao({ usagePercent: 97, pcieGen: 1, pcieGenMax: 4 }).valor, conexao({ usagePercent: 97, pcieGen: 1, pcieGenMax: 4 }).quem], [1, '4']);
  for (const p of [null, { usagePercent: 5, pcieGen: 1, pcieGenMax: 4 }, { usagePercent: 97, pcieGen: 4, pcieGenMax: 4 }, { usagePercent: 97, pcieGen: null, pcieGenMax: 4 }]) assert.equal(conexao(p), null);
});

test('no incidente: "só do jogo" some se outra marca explica, e tudo tem texto', () => {
  const inc = travada({ quadro: { cpu: 20, gpu: 190 } });
  assert.deepEqual(doIncidente(inc, { pulso: calmo }).map((m) => m.tipo), ['quadro-gpu', 'so-do-jogo']);
  assert.deepEqual(doIncidente(inc, { pulso: calmo, perto: [{ tipo: 'irq', comum: false }] }).map((m) => m.tipo), ['quadro-gpu']);
  assert.equal(doIncidente(inc, { pulso: calmo, perto: [{ tipo: 'irq', comum: true }] }).length, 2, 'o que é comum neste PC não explica');
  assert.deepEqual(doIncidente({ at: 1, motivo: 'manual' }), []);
  const novos = ['conexao-lenta', 'pc-parou', 'medidor-alheio', 'quadro-gpu', 'quadro-jogo', 'so-do-jogo'];
  const ditos = sinais(novos.map((tipo) => ({ tipo, valor: 42, quem: '4', comum: false })));
  assert.deepEqual(ditos.map((s) => s.id), novos);
  for (const s of ditos) assert.doesNotMatch(s.texto, /\{|cortex\.|undefined|null/, s.texto);
  const ordem = Object.keys(TIPOS);
  assert.ok(ordem.indexOf('pc-parou') > ordem.indexOf('irq'), 'o driver culpado vem antes da pausa que ele causou');
});

test('a memória de vídeo do próprio jogo vale mais que a soma do PC', () => {
  const am = (f) => Array.from({ length: 10 }, (_, i) => ({ jogo: true, ...f(i) }));
  const cheia = (i) => ({ vramDed: 7900, vramShr: 300 + i * 200 });
  assert.match(vram(am((i) => ({ ...cheia(i), vramFora: 50 + i * 150 }))).texto, /1,4 GB dele/);
  assert.equal(vram(am((i) => ({ ...cheia(i), vramFora: 60 }))), null, 'quem encheu a RAM foi outro programa');
  assert.equal(vram(am(cheia)).id, 'vram', 'sem o número do jogo, segue a conta de antes');
  const sys = normalizeProbe({ t: 1, fg: null, cpu: [], gpu: [], sys: { dpc: 1, vramJogoMB: 6100, vramForaMB: 700 } }).sys;
  assert.deepEqual([sys.vramJogoMB, sys.vramForaMB], [6100, 700]);
  const caixa = criarCaixaPreta({ now: () => HORA });
  caixa.sonda({ t: 1, fg: { name: 'jogo', isGame: true }, cpu: [], gpu: [], sys });
  const inc = caixa.fps({ fps: 60, worstMs: 300, worstEm: HORA - 40, quadro: { cpu: 10, gpu: 280 } });
  assert.deepEqual([inc.quadroEm, inc.quadro, inc.amostras.at(-1).vramFora], [HORA - 40, { cpu: 10, gpu: 280 }, 700]);
  assert.deepEqual(placaNaHora({ at: 1, pcieGen: 1, pcieGenMax: 4 }).pcie, 1);
});

test('santuário: na sessão de jogo o coletor não abre processo nem se prende a outro programa', () => {
  // HoraDeReiniciar.cs abre programas para avisá-los de um reinício, só com o clique da pessoa. NucleosDoPc.cs (o jogo) e
  // FundoLeve.cs (os de fundo) ajustam com o menor acesso que o Windows aceita, sem ler nem escrever na memória de ninguém.
  // AbasParadas.cs só pergunta como foi aberto um navegador da lista, com acesso de consulta: nunca o jogo.
  // MemoriaDoPc.cs só conta objetos de desenho, fora de jogo e com acesso de consulta; a sessão usa apenas o resumo do PC.
  const pasta = path.join(RAIZ, 'sensor-host');
  const daSessao = fs.readdirSync(pasta).filter((f) => f.endsWith('.cs') && f !== 'HoraDeReiniciar.cs');
  assert.ok(daSessao.includes('SessaoAoVivo.cs') && daSessao.includes('Pulso.cs'));
  for (const nome of daSessao) {
    if (!['NucleosDoPc.cs', 'FundoLeve.cs', 'AbasParadas.cs', 'MemoriaDoPc.cs'].includes(nome)) assert.doesNotMatch(ler('sensor-host', nome), /extern \w+ OpenProcess\(/, nome);
    assert.doesNotMatch(ler('sensor-host', nome), /extern \w+ (?:OpenThread|ReadProcessMemory|WriteProcessMemory|SetWindowsHookEx\w*)\(/, nome);
  }
  assert.match(ler('sensor-host', 'MemoriaDoPc.cs'), /PodePerguntarPouco = 0x1000;/);
  assert.doesNotMatch(ler('sensor-host', 'SessaoAoVivo.cs') + ler('sensor-host', 'JogoAberto.cs'), /MemoriaDoPc\.Ler/);
  assert.match(ler('sensor-host', 'NucleosDoPc.cs'), /OpenProcess\(PodeAjustarPouco, /);
  assert.match(ler('sensor-host', 'FundoLeve.cs'), /PodeAjustar = 0x0200, PodeConsultar = 0x1000;/);
  const abas = ler('sensor-host', 'AbasParadas.cs');
  assert.match(abas, /PodeConsultar = 0x1000;/);
  assert.match(abas, /_nomes\.Contains\(p\.Name\) && !protegidos\.Contains\(p\.Name\) && Pagina\(p\)/, 'o nome vem antes de abrir');
  assert.match(ler('electron', 'fps-runner.cjs'), /'--qpc_time_ms'/);
  assert.ok(PAROU_MS >= 25);
});
