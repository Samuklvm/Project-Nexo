/* Um despejo pequeno de tela azul (64 bits, parada 0x116, em 1º/12/2026 às 20h UTC) com dois drivers na lista e cinco endereços deles na pilha. */
function despejoFalso() {
  const buf = Buffer.alloc(0x4000);
  buf.write('PAGEDU64', 0, 'latin1');
  buf.writeUInt32LE(0x116, 0x38);
  buf.writeBigUInt64LE(0xffffa001n, 0x40);
  buf.writeUInt32LE(4, 0xf98);
  buf.writeBigUInt64LE(BigInt(Date.UTC(2026, 11, 1, 20) + 11644473600000) * 10000n, 0xfa8);
  const T = 0x2000;
  buf.writeUInt32LE(0x3000, T + 0x28); buf.writeUInt32LE(0x40, T + 0x2c);
  buf.writeUInt32LE(0x2100, T + 0x30); buf.writeUInt32LE(2, T + 0x34);
  buf.writeUInt32LE(0x2800, T + 0x38); buf.writeUInt32LE(0x200, T + 0x3c);
  const name = (o, s) => { buf.writeUInt32LE(s.length, o); buf.write(s, o + 4, 'utf16le'); };
  name(0x2800, 'nvlddmkm.sys'); name(0x2840, 'ntoskrnl.exe');
  const entry = (i, nameOff, base, size) => { const e = 0x2100 + i * 0xa0; buf.writeUInt32LE(nameOff, e); buf.writeBigUInt64LE(base, e + 0x38); buf.writeUInt32LE(size, e + 0x48); };
  entry(0, 0x2800, 0xfffff80012340000n, 0x100000);
  entry(1, 0x2840, 0xfffff80000000000n, 0x1000000);
  [0xfffff80012340100n, 0x1234n, 0xfffff80012350000n, 0xfffff80000001000n, 0xfffff80012341000n, 0xfffff80000002000n, 0n, 7n].forEach((v, i) => buf.writeBigUInt64LE(v, 0x3000 + i * 8));
  return { buf, T };
}

module.exports = { despejoFalso };
