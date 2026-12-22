/*
 * 0.11.18, item 45: ida e volta byte a byte de REG_DWORD, REG_QWORD, REG_BINARY e REG_SZ. O valor sai do Windows
 * ("reg query"), passa pelo Diário (JSON no disco) e pelo antes.reg, e tem de voltar com exatamente os mesmos bytes.
 * Os leitores daqui (`bytesDe`, `lerArquivoReg`) são independentes do código do app, para um erro não se esconder no outro.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Journal = require('../src/journal.js');
const Registro = require('../electron/snapshots/registro.cjs');

const DWORDS = [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 0x01020304];
const QWORDS = [0n, 1n, 2n ** 53n + 1n, 0x0102030405060708n, 2n ** 63n, 2n ** 64n - 1n];
const TODOS = Array.from({ length: 256 }, (_, b) => b);
const BINARIOS = [[], [0], [255, 0, 255], TODOS, [...TODOS].reverse()];
const TEXTOS = ['', ' ', '0', 'C:\\Jogos\\"meu jogo".exe', 'ação 日本語 😀', '%TEMP%\\x', 'a  b\tc', '\\\\servidor\\pasta\\'];

function inteiro(valor, tamanho) {
  const b = Buffer.alloc(tamanho);
  if (tamanho === 4) b.writeUInt32LE(valor); else b.writeBigUInt64LE(valor);
  return b;
}
/** Os casos: tipo, o que o "reg query" imprime e os bytes que o Registro guarda (texto: UTF-16 com o zero no fim). */
const CASOS = [
  ...DWORDS.map((v) => ({ tipo: 'REG_DWORD', impresso: `0x${v.toString(16)}`, bytes: inteiro(v, 4) })),
  ...QWORDS.map((v) => ({ tipo: 'REG_QWORD', impresso: `0x${v.toString(16)}`, bytes: inteiro(v, 8) })),
  ...BINARIOS.map((v) => ({ tipo: 'REG_BINARY', impresso: Buffer.from(v).toString('hex').toUpperCase(), bytes: Buffer.from(v) })),
  ...TEXTOS.flatMap((v) => ['REG_SZ', 'REG_EXPAND_SZ'].map((tipo) => ({ tipo, impresso: v, bytes: Buffer.from(`${v}\0`, 'utf16le') })))
];

/** O que o regedit gravaria ao abrir um .reg com uma chave: nome → { tipo, bytes }. */
function lerArquivoReg(texto) {
  const HEX = { hex: 'REG_BINARY', 'hex(2)': 'REG_EXPAND_SZ', 'hex(b)': 'REG_QWORD' };
  const out = new Map();
  for (const linha of texto.split('\r\n')) {
    const [, nome, dado] = /^"([^"]+)"=(.*)$/.exec(linha) || [];
    if (!nome) continue;
    if (dado.startsWith('"')) out.set(nome, { tipo: 'REG_SZ', bytes: Buffer.from(`${dado.slice(1, -1).replace(/\\(.)/g, '$1')}\0`, 'utf16le') });
    else if (dado.startsWith('dword:')) out.set(nome, { tipo: 'REG_DWORD', bytes: Buffer.from(dado.slice(6), 'hex').reverse() });
    else {
      const [prefixo, lista] = dado.split(':');
      out.set(nome, { tipo: HEX[prefixo], bytes: Buffer.from(lista.split(',').filter(Boolean).map((h) => Number.parseInt(h, 16))) });
    }
  }
  return out;
}

test('antes.reg: cada valor lido do Windows volta com o mesmo tipo e os mesmos bytes', () => {
  const saida = ['', 'HKEY_CURRENT_USER\\Software\\X', ...CASOS.map((c, i) => `    V${i}    ${c.tipo}    ${c.impresso}`), ''].join('\r\n');
  const lidos = CASOS.map((c, i) => ({ hive: 'HKCU', key: 'Software\\X', name: `V${i}`, ...Registro.lerReg(saida, `V${i}`) }));
  // A cópia passa pelo copia.json antes de alguém usar: nada pode depender de um tipo que o JSON não guarda.
  const volta = lerArquivoReg(Registro.texto(JSON.parse(JSON.stringify(lidos))));
  CASOS.forEach((c, i) => {
    const r = volta.get(`V${i}`);
    assert.equal(r?.tipo, c.tipo, `${c.tipo} ${c.impresso}`);
    assert.deepEqual([...r.bytes], [...c.bytes], `${c.tipo} ${c.impresso}`);
  });
});

test('Diário: os bytes crus de cada tipo voltam iguais depois de gravados e reabertos', () => {
  let disco = '[]';
  const guarda = { get: () => JSON.parse(disco), set: (v) => { disco = JSON.stringify(v); } };
  const ids = CASOS.map((c) => Journal.create(guarda).record({ actionId: 'registry-tweak', title: c.tipo, previousRawValue: c.bytes, previousRegType: c.tipo }).id);
  const reaberto = Journal.create(guarda);
  CASOS.forEach((c, i) => {
    const e = reaberto.get(ids[i]);
    assert.equal(e.previousRegType, c.tipo);
    assert.deepEqual([...reaberto.rawBytes(e)], [...c.bytes], `${c.tipo} ${c.impresso}`);
  });
});
