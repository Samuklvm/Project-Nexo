/*
 * Anel de sensores (0.11.18, item 53): o formato dos 320 bytes nos dois lados, o liga e desliga e a volta quando algo
 * falha. No Windows de verdade, dentro do Electron, quem testa é sensor-host/testes/anel-real.cjs (sensor-host.yml).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createShmReader, decodificar, CAMPOS, TAMANHO } = require('../electron/shm-reader.cjs');

const RAIZ = path.join(__dirname, '..');
const PECA = path.join(RAIZ, 'native', 'shm', 'dist', 'nexo_shm.node');

function quadro(t, valores, sequencia = 2) {
  const buffer = new ArrayBuffer(TAMANHO);
  const v = new DataView(buffer);
  v.setUint32(0, 0x3152584E, true); v.setUint32(4, 1, true); v.setUint32(8, sequencia, true); v.setUint32(12, 32, true);
  v.setFloat64(16, t, true);
  for (let i = 0; i < 32; i += 1) v.setFloat64(64 + i * 8, valores[i] ?? Number.NaN, true);
  return buffer;
}

test('os 320 bytes viram o resumo, e NaN vira "não sei"', () => {
  const lido = decodificar(quadro(1000, [12.5, 0.1, 0.2, 3000, Number.NaN, Number.NaN, 0, 0, 42, 1, 2, 38.1, 41]));
  assert.equal(lido.t, 1000);
  assert.equal(lido.cpu, 12.5);
  assert.equal(lido.gpu, null);
  assert.equal(lido.fgPid, 42);
  assert.deepEqual(lido.zonas, [38.1, 41]);
  assert.equal(decodificar(quadro(1, [])).zonas, null, 'sem contador de temperatura');
  assert.equal(decodificar(new ArrayBuffer(10)), null);
  assert.equal(decodificar(new ArrayBuffer(TAMANHO)), null, 'sem a marca, não é o anel');
});

test('o C# escreve na mesma ordem e nas mesmas posições que o app lê', () => {
  const cs = fs.readFileSync(path.join(RAIZ, 'sensor-host', 'ShmRing.cs'), 'utf8');
  const nomes = /enum Slot \{ ([^}]+) \}/.exec(cs)[1].split(', ').map((n) => n.trim().toLowerCase());
  assert.deepEqual(nomes, [...CAMPOS.map((c) => c.toLowerCase()), 'zonas', 'zona0']);
  assert.match(cs, /Size = 320, Slots = 32, Zones = 8/);
  assert.match(cs, /SequenceAt = 8, TimeAt = 16, ValuesAt = 64/);
  assert.match(cs, /MemoryMappedFile\.CreateNew\(/, 'nunca abre a memória de outro programa');
  const c = fs.readFileSync(path.join(RAIZ, 'native', 'shm', 'nexo_shm.c'), 'utf8');
  assert.match(c, /#define TAMANHO 320/);
  assert.match(c, /#define POS_SEQUENCIA 8/);
  assert.match(c, /napi_create_arraybuffer\(/);
  assert.doesNotMatch(c.replace(/\/\*[\s\S]*?\*\//g, ''), /external_arraybuffer|external_buffer/, 'memória de fora derruba o Electron');
});

/** Coletor e peça nativa de mentira: respondem na hora, com o relógio na mão do teste. */
function bancada({ ok = true, abre = true } = {}) {
  const m = { agora: 1000, abertos: [], fechados: 0, soltos: 0, timers: new Map(), id: 0, valor: () => quadro(m.agora, [7]) };
  const eventos = {
    disponivel: () => true,
    abrir(pedido) {
      m.abertos.push(pedido);
      queueMicrotask(() => { pedido.aoLer({ k: 'anel', nome: 'de-antes', ok: true }); pedido.aoLer({ k: 'anel', nome: pedido.anel, ok }); });
      return { fechar: () => { m.fechados += 1; } };
    }
  };
  const nativo = { abrir: (nome) => (abre ? { nome } : null), ler: () => m.valor(), fechar: () => { m.soltos += 1; } };
  m.leitor = createShmReader({
    eventos, carregar: () => nativo, now: () => m.agora, esperar: async (ms) => { m.agora += ms; },
    setTimer: (fn, ms) => { m.id += 1; m.timers.set(m.id, { fn, ms }); return m.id; }, clearTimer: (id) => m.timers.delete(id)
  });
  return m;
}

test('a primeira leitura liga o coletor, as outras só copiam, e parado ele desliga', async () => {
  const m = bancada();
  const [a, b] = await Promise.all([m.leitor.ler(), m.leitor.ler()]);
  assert.equal(a.cpu, 7);
  assert.equal(b.cpu, 7);
  assert.equal((await m.leitor.ler()).cpu, 7);
  assert.equal(m.abertos.length, 1);
  assert.match(m.abertos[0].anel, /^Local\\NexoAnel-[0-9a-f-]{36}$/);
  assert.equal(m.timers.size, 1);
  const [{ fn, ms }] = m.timers.values();
  assert.equal(ms, 60000);
  fn();
  assert.equal(m.fechados, 1);
  assert.equal(m.soltos, 1);
  await m.leitor.ler();
  assert.equal(m.abertos.length, 2, 'volta a ligar');
  assert.notEqual(m.abertos[0].anel, m.abertos[1].anel);
});

test('leitura velha, coletor que cai e peça que não abre: null, sem travar', async () => {
  const m = bancada();
  await m.leitor.ler();
  m.abertos[0].aoSair('saiu');
  assert.equal(m.soltos, 1);
  assert.equal((await m.leitor.ler()).cpu, 7, 'abre de novo');
  m.valor = () => quadro(0, [7]);
  m.agora = 60000;
  assert.equal(await m.leitor.ler(), null, 'o coletor parou de escrever');
  assert.equal(await bancada({ ok: false }).leitor.ler(), null);
  assert.equal(await bancada({ abre: false }).leitor.ler(), null);
  assert.equal(await createShmReader({ eventos: null, carregar: () => ({}) }).ler(), null, 'fora do Windows');
  let vezes = 0;
  const semPeca = createShmReader({ eventos: { disponivel: () => true }, carregar: () => { vezes += 1; throw new Error('bloqueada'); } });
  assert.equal(await semPeca.ler(), null);
  assert.equal(await semPeca.ler(), null);
  assert.equal(vezes, 1);
});

test('a peça nativa copia só o que está inteiro (Linux, depois de npm run build:shm)', { skip: process.platform !== 'linux' || !fs.existsSync(PECA) }, () => {
  const nativo = require(PECA);
  const nome = `nexo-teste-${process.pid}`;
  const arquivo = `/dev/shm/${nome}`;
  const gravar = (dados) => { const fd = fs.openSync(arquivo, 'r+'); fs.writeSync(fd, Buffer.from(dados), 0, dados.byteLength, 0); fs.closeSync(fd); };
  try {
    fs.writeFileSync(arquivo, Buffer.alloc(100));
    assert.equal(nativo.abrir(`/${nome}`), null, 'menor que o anel');
    fs.writeFileSync(arquivo, Buffer.alloc(TAMANHO));
    const alca = nativo.abrir(`/${nome}`);
    assert.equal(nativo.ler(alca), null, 'nunca escrito');
    gravar(quadro(5, [1, 2], 3));
    assert.equal(nativo.ler(alca), null, 'escrita no meio');
    gravar(quadro(5, [1, 2], 4));
    const copia = nativo.ler(alca);
    gravar(quadro(6, [9, 9], 6));
    assert.equal(decodificar(copia).cpu, 1, 'é cópia, não janela para a memória');
    assert.equal(decodificar(nativo.ler(alca)).cpu, 9);
    nativo.fechar(alca); nativo.fechar(alca);
    assert.equal(nativo.ler(alca), null);
    assert.throws(() => nativo.ler({}), TypeError);
    assert.throws(() => nativo.ler(), TypeError);
    assert.throws(() => nativo.abrir('x'.repeat(200)), TypeError);
    assert.equal(nativo.abrir('/nexo-nao-existe'), null);
  } finally { fs.rmSync(arquivo, { force: true }); }
});
