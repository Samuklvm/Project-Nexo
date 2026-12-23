/*
 * Eventos do Windows (ETW) montados byte a byte, como o Windows os entrega, para conferir privilege-host/Instante.cs pelo
 * mesmo caminho do serviço. As posições vêm dos manifestos do próprio Windows. O relógio é em µs; a hora 0 vale 1.000.000 ms.
 */
'use strict';

const assert = require('node:assert/strict');

const JOGO = 777;
const partes = (...campos) => Buffer.concat(campos.map(([bytes, valor]) => { const b = Buffer.alloc(bytes); if (bytes === 8) b.writeBigInt64LE(BigInt(valor)); else b.writeUIntLE(valor, 0, bytes); return b; })).toString('hex');
const u64 = (v) => [8, v];
const u32 = (v) => [4, v];
const texto = (s) => Buffer.from(`${s}\0`, 'utf16le').toString('hex');

const PLACAS = 'ce1dbfb4';
/** Um driver (endereço 0x2000 = nvlddmkm.sys, 0x1000 = ndis.sys) atendeu uma placa de `de` a `ate`. */
const atendeu = (de, ate, rotina = 0x2010, nucleo = 0, codigo = 68) => [PLACAS, codigo, 2, ate, nucleo, 0, 0, partes(u64(de), u64(rotina))];
const linha = (tid, pid, codigo = 3) => ['3d6fa8d1', codigo, 3, 0, 0, 0, 0, partes(u32(pid), u32(tid))];
const pagina = (de, ate, tid) => ['3d6fa8d3', 32, 2, ate, 0, 0, 0, partes(u64(de), u64(0), u64(0), u64(0), u32(tid), u32(4096))];
const disco = (ate, durou, tid) => ['3d6fa8d4', 10, 3, ate, 0, 0, 0, partes(u32(0), u32(0), u32(65536), u32(0), u64(0), u64(0), u64(0), u64(durou), u32(tid))];
const evento = (fonte, id, em, dados = '', { pid = JOGO, tid = 1, v = 0 } = {}) => [fonte, id, v, em, 0, pid, tid, dados];
const compositor = (id, em, induzido = 0) => evento('9e9bba3c', id, em, id === 172 ? partes(u32(induzido)) : partes(u64(0), u64(0), u64(0), u32(induzido)));
const SID = '010100000000000512000000'; // S-1-5-18
const programa = (id, v, em, pid, nome) => evento('22fb2cd6', id, em, {
  '1/0': partes(u32(pid), u64(0), u32(1), u32(1)), '1/2': partes(u32(pid), u64(0), u32(1), u32(1), u32(0)), '15/0': partes(u32(pid), u64(0), u32(1), u32(1), u32(0)),
  '1/3': partes(u32(pid), u64(0), u64(0), u32(1), u64(0), u32(1), u32(0), u32(1), u32(0)) + SID, '15/1': partes(u32(pid), u64(0), u64(0), u32(1), u64(0), u32(1), u32(0), u32(1), u32(0)) + SID
}[`${id}/${v}`] + texto(nome), { v });

/** pedir(verbo, args) fala com o C# de verdade (privilege-host/testes). */
async function conferirTravadas(pedir) {
  const ler = async (nucleo, eventos, extra = {}) => (await pedir('stutter-watch', { jogo: JOGO, nucleo, eventos, ate: 10e6, ...extra })).result.feito;
  const marcas = async (...args) => (await ler(...args)).marcas.map(({ tipo, de, at, valor, quem }) => [tipo, de, at, valor, quem]);

  // Um driver que segurou o núcleo por 3 ms tem nome, hora e tempo; os de 0,1 ms só entram na conta do pior.
  assert.deepEqual(await marcas(true, [atendeu(1000, 1100), atendeu(2000, 5000), atendeu(6000, 6100, 0x1010)]), [['irq', 1000002, 1000005, 3, 'nvlddmkm.sys']]);
  const calmo = await ler(true, [atendeu(1000, 1900), atendeu(2000, 2100, 0x9999)]);
  assert.deepEqual([calmo.marcas, calmo.pior, calmo.eventos], [[], { ms: 0.9, quem: 'nvlddmkm.sys' }, 2]);
  // Na pilha USB, meio milissegundo já conta; nos outros drivers, não. A partir de 2 ms é um driver como qualquer outro.
  assert.deepEqual(await marcas(true, [atendeu(1000, 1700, 0x3010), atendeu(2000, 2400, 0x3010), atendeu(3000, 3700)]), [['usb-lento', 1000001, 1000001.7, 0.7, 'USBXHCI.SYS']]);
  assert.deepEqual(await marcas(true, [atendeu(1000, 4000, 0x3010)]), [['irq', 1000001, 1000004, 3, 'USBXHCI.SYS']]);
  assert.deepEqual(await marcas(true, [atendeu(1000, 9000, 0x9999)]), [], 'endereço sem dono não acusa ninguém');
  assert.deepEqual(await marcas(true, [[PLACAS, 68, 2, 5000, 0, 0, 0, '00'], ['ffffffff', 68, 2, 5000, 0, 0, 0, '']]), [], 'evento cortado ou desconhecido');
  // Muitos curtos também param um núcleo: 200 de 0,7 ms em 250 ms são 56% dele. Espalhados em dois núcleos, não.
  const muitos = (nucleos) => Array.from({ length: 200 }, (_, i) => atendeu(i * 1250, i * 1250 + 700, 0x1010, i % nucleos));
  assert.deepEqual(await marcas(true, muitos(1)), [['driver-soma', 1000000, 1000250, 56, 'ndis.sys']]);
  assert.deepEqual(await marcas(true, muitos(2)), []);
  // Memória que estava no disco: só a do jogo, somada por linha de execução.
  const espera = (tid) => [0, 1, 2].map((i) => pagina(i * 10000, i * 10000 + 8000, tid));
  assert.deepEqual(await marcas(true, [linha(5, JOGO), linha(6, 42), ...espera(5), ...espera(6)]), [['pagina', 1000000, 1000028, 24, null]]);
  assert.deepEqual(await marcas(true, [linha(5, JOGO), linha(5, JOGO, 2), ...espera(5)]), [], 'a linha acabou');
  assert.deepEqual(await marcas(true, [disco(200000, 150000, 5), disco(201000, 99000, 5), linha(9, 4), disco(400000, 120000, 9)]),
    [['disco-lento', 1000050, 1000200, 150, null], ['disco-lento', 1000280, 1000400, 120, 'Windows']]);

  // O compositor avisa a mesma falha duas vezes; a de teste ("induzida") não conta.
  assert.deepEqual(await marcas(false, [compositor(24, 1000), compositor(172, 20000), compositor(172, 90000), compositor(172, 180000, 1)]), [['compositor', 1000001, 1000090, 2, null]]);
  const som = (em, pid) => evento('ae4bd3be', 48, em, '', { pid });
  assert.deepEqual(await marcas(false, [programa(15, 0, 0, 90, '\\Device\\HarddiskVolume3\\Windows\\System32\\audiodg.exe'), programa(15, 1, 0, 91, 'C:\\Discord.exe'), som(100, 90), som(200, 90), som(300, 91)]),
    [['som', 1000000.1, 1000000.2, 2, 'Windows'], ['som', 1000000.3, 1000000.3, 1, 'Discord.exe']]);
  // Os quatro formatos do aviso de programa aberto; o retrato (15) só dá nome.
  assert.deepEqual(await marcas(false, [[1, 0], [1, 2], [1, 3], [15, 1]].map(([id, v], i) => programa(id, v, i * 300000, 50 + i, `\\Device\\X\\p${i}.exe`))),
    [0, 1, 2].map((i) => ['programa', 1000000 + i * 300, 1000000 + i * 300, 1, `p${i}.exe`]));
  const shader = (id, em, opcoes) => evento('5d8087dd', id, em, partes(u64(1), u64(2)), opcoes);
  assert.deepEqual(await marcas(false, [shader(63, 0), shader(64, 30000), shader(63, 0, { pid: 5, tid: 2 }), shader(64, 90000, { pid: 5, tid: 2 }), shader(63, 100000), shader(64, 101000)]), [['shader-novo', 1000000, 1000101, 31, null]]);
  const vram = (novo, antes, pid) => evento('802ec45a', 370, 1000, partes(u64(novo * 1048576), u64(antes * 1048576), u64(1), u32(pid)), { pid: 4 });
  assert.deepEqual(await marcas(false, [vram(300, 100, JOGO), vram(900, 0, 5), vram(0, 300, JOGO)]), [['vram-saiu', 1000001, 1000001, 200, null]]);
  assert.deepEqual(await marcas(false, [evento('0f67e49f', 37, 1000, partes([2, 0], [1, 3], u32(71), u32(0), u32(0), u32(0))), evento('c26c4f3c', 17, 1000)]), [['freio', 1000001, 1000001, 71, null], ['whea', 1000001, 1000001, 1, null]]);

  // A resposta não espera a fatia de 250 ms fechar; o que ainda não chegou ao limite segue somando até lá.
  const abriu = [programa(1, 3, 1000, 50, 'C:\\p.exe')];
  assert.deepEqual(await marcas(false, abriu, { ate: 2000 }), [['programa', 1000001, 1000001, 1, 'p.exe']]);
  assert.deepEqual(await marcas(true, [linha(5, JOGO), pagina(0, 8000, 5)], { ate: 9000 }), []);

  // Quem já leu pede só o que veio depois.
  const tudo = [atendeu(0, 3000), atendeu(300000, 303000), atendeu(600000, 603000)];
  assert.deepEqual([(await ler(true, tudo)).n, (await marcas(true, tudo, { desde: 2 })).length, (await marcas(true, tudo, { desde: 9 })).length], [3, 1, 0]);
}

/** Uma porta USB como o hub a descreve (sensor-host/PortaUsb.cs). canais: [endereço, tipo, intervalo]. */
async function conferirPortaUsb(pedir) {
  const porta = (velocidade, canais, { hub = 0, estado = 1 } = {}) => {
    const b = Buffer.alloc(35 + canais.length * 11);
    b[23] = velocidade; b[24] = hub; b.writeUInt32LE(canais.length, 27); b.writeUInt32LE(estado, 31);
    canais.forEach(([endereco, tipo, intervalo], i) => { b[35 + i * 11 + 2] = endereco; b[35 + i * 11 + 3] = tipo; b[35 + i * 11 + 6] = intervalo; });
    return b.toString('hex');
  };
  const ler = async (hex) => /Ligada = (\w+), Hub = (\w+), VezesPorSegundo = (\d+)/.exec((await pedir('usb-porta', { hex })).result.feito).slice(1).join(' ');
  assert.equal(await ler(porta(2, [[0x81, 3, 4], [0x82, 3, 1], [0x03, 2, 0]])), 'True False 8000', 'vale o canal mais rápido que manda para o PC');
  assert.equal(await ler(porta(1, [[0x81, 3, 1]])), 'True False 1000');
  assert.equal(await ler(porta(0, [[0x81, 3, 10]])), 'True False 100');
  assert.equal(await ler(porta(2, [[0x01, 3, 1], [0x82, 2, 1], [0x83, 3, 0]])), 'True False 0', 'saída, dados em bloco e intervalo zero não contam');
  assert.equal(await ler(porta(3, [], { hub: 1 })), 'True True 0');
  assert.equal(await ler(porta(2, [[0x81, 3, 1]], { estado: 0 })), 'False False 0', 'porta vazia');
  assert.equal(await ler('00'), 'False False 0');
}

module.exports = { conferirPortaUsb, conferirTravadas };
