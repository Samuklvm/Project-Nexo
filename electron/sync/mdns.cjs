/*
 * mDNS / DNS-SD mínimo (RFC 6762/6763) para o Sync LAN: anunciar e achar `_nexo-sync._tcp.local` na rede de casa,
 * sem nada instalado. Só o que o Nexo precisa: perguntas PTR e respostas PTR + SRV + TXT. O endereço do outro PC vem
 * do próprio pacote UDP (rinfo), então registro A não é preciso.
 *
 * Nada aqui confia no que chega: nomes com mais de 255 bytes, ponteiros em laço ou pacote cortado são descartados.
 */
'use strict';
const dgram = require('node:dgram');

const GROUP = '224.0.0.251'; // NOSONAR: o grupo do mDNS, fixo na RFC 6762; não é o endereço de ninguém
const PORT = 5353;
const SERVICE = '_nexo-sync._tcp.local';
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 };

function encodeName(name) {
  const parts = String(name).split('.').filter(Boolean).map((label) => Buffer.from(label, 'utf8'));
  if (parts.some((p) => p.length > 63)) throw new Error('rótulo DNS grande demais');
  return Buffer.concat([...parts.flatMap((p) => [Buffer.from([p.length]), p]), Buffer.from([0])]);
}
function decodeName(buffer, offset) {
  const labels = [];
  let at = offset; let end = null; let jumps = 0; let size = 0;
  for (;;) {
    if (at >= buffer.length) throw new Error('nome cortado');
    const len = buffer[at];
    if (len === 0) { at += 1; break; }
    if ((len & 0xc0) === 0xc0) {
      if (at + 1 >= buffer.length || (jumps += 1) > 16) throw new Error('ponteiro inválido');
      if (end === null) end = at + 2;
      at = ((len & 0x3f) << 8) | buffer[at + 1];
      continue;
    }
    if (at + 1 + len > buffer.length || (size += len + 1) > 255) throw new Error('nome inválido');
    labels.push(buffer.toString('utf8', at + 1, at + 1 + len));
    at += 1 + len;
  }
  return { name: labels.join('.'), next: end ?? at };
}
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
function record(name, type, data, { ttl = 120, flush = false } = {}) {
  return Buffer.concat([encodeName(name), u16(type), u16(flush ? 0x8001 : 1), u32(ttl), u16(data.length), data]);
}
const txtData = (map) => Buffer.concat(Object.entries(map).map(([k, v]) => { const s = Buffer.from(`${k}=${v}`, 'utf8').subarray(0, 255); return Buffer.concat([Buffer.from([s.length]), s]); }));

/** Pergunta "quem oferece o serviço?". */
const query = (service = SERVICE) => Buffer.concat([u16(0), u16(0), u16(1), u16(0), u16(0), u16(0), encodeName(service), u16(TYPE.PTR), u16(1)]);

/** Resposta anunciando um PC: PTR → instância; SRV → porta; TXT → dados curtos (sem segredo). */
function answer({ instance, host, port, txt = {}, service = SERVICE, ttl = 120 }) {
  const full = `${instance}.${service}`;
  const answers = [
    record(service, TYPE.PTR, encodeName(full), { ttl }),
    record(full, TYPE.SRV, Buffer.concat([u16(0), u16(0), u16(port), encodeName(`${host}.local`)]), { ttl, flush: true }),
    record(full, TYPE.TXT, txtData(txt), { ttl, flush: true })
  ];
  return Buffer.concat([u16(0), u16(0x8400), u16(0), u16(answers.length), u16(0), u16(0), ...answers]);
}

/** Lê um pacote: { response, questions: [{ name, type }], records: [{ name, type, data }] }. */
function parse(buffer) {
  if (buffer.length < 12) throw new Error('pacote curto');
  const flags = buffer.readUInt16BE(2);
  const counts = [4, 6, 8, 10].map((o) => buffer.readUInt16BE(o));
  let at = 12;
  const questions = [];
  for (let i = 0; i < counts[0]; i += 1) {
    const { name, next } = decodeName(buffer, at);
    if (next + 4 > buffer.length) throw new Error('pergunta cortada');
    questions.push({ name: name.toLowerCase(), type: buffer.readUInt16BE(next) });
    at = next + 4;
  }
  const records = [];
  for (let i = 0; i < counts[1] + counts[2] + counts[3]; i += 1) {
    const { name, next } = decodeName(buffer, at);
    if (next + 10 > buffer.length) throw new Error('registro cortado');
    const type = buffer.readUInt16BE(next);
    const len = buffer.readUInt16BE(next + 8);
    const start = next + 10;
    if (start + len > buffer.length) throw new Error('dados cortados');
    let data = null;
    if (type === TYPE.PTR) data = decodeName(buffer, start).name;
    else if (type === TYPE.SRV && len >= 7) data = { port: buffer.readUInt16BE(start + 4), target: decodeName(buffer, start + 6).name };
    else if (type === TYPE.TXT) {
      data = {};
      for (let p = start; p < start + len;) { const l = buffer[p]; const s = buffer.toString('utf8', p + 1, Math.min(p + 1 + l, start + len)); const eq = s.indexOf('='); if (eq > 0) data[s.slice(0, eq)] = s.slice(eq + 1); p += 1 + l; }
    }
    records.push({ name: name.toLowerCase(), type, data });
    at = start + len;
  }
  return { response: Boolean(flags & 0x8000), questions, records };
}

/** Socket mDNS na porta 5353 (compartilhada com o mDNS do sistema), no grupo multicast. */
function openSocket({ create = dgram.createSocket } = {}) {
  return new Promise((resolve, reject) => {
    const socket = create({ type: 'udp4', reuseAddr: true });
    socket.once('error', reject);
    socket.bind(PORT, () => {
      try { socket.addMembership(GROUP); socket.setMulticastTTL(255); socket.setMulticastLoopback(true); } catch (error) { socket.close(); reject(error); return; }
      socket.removeListener('error', reject);
      resolve(socket);
    });
  });
}

module.exports = { GROUP, PORT, SERVICE, TYPE, encodeName, decodeName, query, answer, parse, openSocket };
