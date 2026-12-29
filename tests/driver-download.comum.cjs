// O comum de driver-download.test.cjs e das partes driver-download-N.test.cjs: preparação, dublês e ajudantes.
const Sig = require('../electron/driver-signature.cjs');

const DIR = 'C:\\Users\\a\\AppData\\Roaming\\Nexo\\driver-downloads';

/* ---------------- Tarefa de administrador: driver-install ---------------- */
const E = require('../electron/elevate.cjs');
const fakeFs = () => ({ mkdir: async () => {}, readFile: async () => { throw new Error('sem resposta'); }, rm: async () => {} });

/* ---------------- Motor de download e fila de instalação ---------------- */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const DL = require('../electron/driver-download.cjs');

const sha512 = (buf) => crypto.createHash('sha512').update(buf).digest('hex');
const NV = 'https://us.download.nvidia.com/Windows/621.14/x.exe';
const plan = (extra = {}) => ({ url: NV, domains: ['nvidia.com'], fileName: 'nvidia-621.14.exe', signer: 'NVIDIA Corporation', ...extra });
const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (engine, id, phases = ['ready', 'error', 'canceled', 'installed']) => {
  for (let i = 0; i < 2500; i += 1) { const item = engine.list().find((x) => x.id === id); if (item && phases.includes(item.phase)) return item; await new Promise((resolve) => setTimeout(resolve, 2)); }
  throw new Error(`não terminou: ${JSON.stringify(engine.list().find((x) => x.id === id))}`);
};

/** Servidor falso: url → { status, headers, location, chunks, cut, gate }. Guarda cada pedido (url e cabeçalhos). */
function server(routes) {
  const calls = [];
  calls.aborts = 0;
  const request = async (url, { headers = {} } = {}) => {
    calls.push({ url, headers });
    const route = typeof routes[url] === 'function' ? routes[url]({ url, headers, calls }) : routes[url];
    if (!route) throw Object.assign(new Error('offline'), { code: 'ENOTFOUND' });
    let aborted = false;
    return {
      status: route.status || 200, headers: route.headers || {}, location: route.location || null,
      abort: () => { aborted = true; calls.aborts += 1; },
      body: (async function* body() {
        for (const chunk of route.chunks || []) {
          if (route.gate) await route.gate();
          if (aborted) throw Object.assign(new Error('aborted'), { code: 'ABORTED' });
          yield chunk;
        }
        if (route.cut) throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      })()
    };
  };
  return { request, calls };
}

function engineWith({ routes, signer = 'NVIDIA Corporation', fsApi = fs.promises, elevate = async () => ({ result: { ok: true, code: 0 } }), now = () => Date.now(), max, guarda } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-dl-'));
  const srv = server(routes);
  const events = [];
  const engine = DL.createDriverDownloads({
    request: srv.request, fs: fsApi, path, crypto, dir, now, max, guarda,
    runPowerShell: async () => ({ stdout: JSON.stringify({ status: 'Valid', org: signer }) }),
    elevate, emit: (channel, item) => events.push({ channel, ...item })
  });
  return { engine, dir, calls: srv.calls, events };
}

const BODY = Buffer.alloc(3000, 7);
const chunks = (buf, size = 1000) => { const out = []; for (let i = 0; i < buf.length; i += size) out.push(buf.subarray(i, i + size)); return out; };

/* ---------------- Correções da revisão (cada uma com o cenário que quebrava) ---------------- */
const quiet = (extra = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-dl-'));
  const srv = server(extra.routes || {});
  const engine = DL.createDriverDownloads({ request: extra.request || srv.request, fs: extra.fs || fs.promises, path, crypto, dir, max: extra.max,
    runPowerShell: async () => ({ stdout: JSON.stringify({ status: 'Valid', org: 'NVIDIA Corporation' }) }), elevate: async () => ({}), emit: () => {} });
  return { engine, dir, calls: srv.calls };
};

/* ---------------- Projeto 2: pacotes do fabricante (zip, cab, inf) e vários assinantes ---------------- */
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex'); // NOSONAR: a Dell publica o MD5 do pacote; o teste só confere esse formato (o Nexo também confere SHA-256)
const DELL = 'https://dl.dell.com/FOLDER1/1/Realtek-Audio_R1VKP.EXE';
const ASUS = 'https://dlcdnets.asus.com/pub/ASUS/mb/Realtek_Audio.zip';

/* ---------------- Instalação sem janela ---------------- */
const SDIR = 'C:\\N\\driver-downloads';

module.exports = { Sig, DIR, E, fakeFs, fs, os, path, crypto, DL, sha512, NV, plan, tick, settle, server, engineWith, BODY, chunks, quiet, sha256, md5, DELL, ASUS, SDIR };
