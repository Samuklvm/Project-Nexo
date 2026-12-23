/*
 * Leitura do Windows e a fábrica: parte de electron/imunidade.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { t } = require('../../src/i18n.js');
const { streamScript } = require('../deep-scan.cjs');
const { comSaude } = require('../broker/leituras.cjs');
const { createCacheLinux } = require('./cache-linux.cjs');
const { createForja } = require('./forja.cjs');
const {
  DAY, MAX_DUMPS, MAX_DUMP_BYTES, PAUSE_SCRIPT, UNPAUSE_SCRIPT, WINDOWS_SCRIPT, parseKernelDump
} = require('./despejo.cjs');

/* ======================================================================================================
 * Saneamento (o que sai daqui para a tela)
 * ==================================================================================================== */
const num = (v, min = -Infinity, max = Infinity) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const text = (v, max = 80) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, max) : null);
const list = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
const fileName = (v) => { const t = text(String(v || '').split(/[\\/]/).pop(), 80); return t && /^[\w.\- ()]+$/.test(t) ? t : null; };

function parseWindows(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    admin: r.admin === true,
    nvme: list(r.nvme).slice(0, 6).map((d) => ({
      n: num(d.n, 0, 64), model: text(d.model, 60), serial: text(d.serial, 40),
      hex: typeof d.hex === 'string' && /^[0-9A-F]{1024}$/i.test(d.hex) ? d.hex : null, err: text(String(d.err ?? ''), 20) || null,
      wmi: d.wmi && typeof d.wmi === 'object' ? { wear: num(d.wmi.wear, 0, 255), temp: num(d.wmi.temp, 0, 150), poh: num(d.wmi.poh, 0, 1e7), readErr: num(d.wmi.readErr, 0, 1e9), writeErr: num(d.wmi.writeErr, 0, 1e9) } : null
    })),
    whea: list(r.whea).slice(0, 300).map((e) => ({ at: num(e.t, 0), id: num(e.id, 0, 100000) })).filter((e) => e.at),
    tdr: list(r.tdr).slice(0, 100).map((e) => ({ at: num(e.t, 0), driver: fileName(e.d) })).filter((e) => e.at),
    fw37: num(r.fw37, 0, 100000) || 0,
    drivers: list(r.drivers).slice(0, 300).map((d) => ({ nome: fileName(d.n), status: text(d.s, 30), assinante: text(d.sig, 80) })).filter((d) => d.nome),
    hvci: r.hvci && typeof r.hvci === 'object' ? { configured: r.hvci.cfg === true, running: r.hvci.run === true, emulado: r.hvci.run === true && r.hvci.mbec === false } : null,
    blocklist: r.blocklist === 1 || r.blocklist === '1' ? true : r.blocklist === 0 || r.blocklist === '0' ? false : null,
    certPadding: String(r.certPadding ?? '') === '1' ? true : null,
    gpus: list(r.gpus).slice(0, 4).map((g) => ({ name: text(g.name, 80), ver: text(g.ver, 40) })),
    tarefas: list(r.tasks).slice(0, 80).map((t) => ({ nome: text(t.n, 80), proxima: num(t.next, 0) })).filter((t) => t.proxima),
    servicing: { reinicioPendente: r.reboot === true, trabalhando: r.tiworker === true },
    waketimers: num(r.waketimers, 0, 100) || 0,
    pausadoAte: typeof r.pause === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(r.pause) ? Date.parse(r.pause) || null : null,
    discoLivreGB: num(r.freeGB, 0, 1e6)
  };
}

/** Os 512 bytes em hexadecimal → o registro de saúde (pela função pura da Imunidade). */
function hexLog(hex) {
  const Imunidade = require('../../src/cortex/imunidade.js');
  return Imunidade.nvmeLog(Buffer.from(hex, 'hex'));
}
/** Identificador curto (o número de série não sai daqui). */
function hashLite(s) {
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

/* ======================================================================================================
 * Coletor
 * ==================================================================================================== */
function createImunidade({ platform = process.platform, userData, spawnFn, readDir = fs.promises.readdir, readFile = fs.promises.readFile, stat = fs.promises.stat, unlink = fs.promises.unlink, env = process.env, home = os.homedir(), now = Date.now, gameSessionsSince = () => null, jogosSteam = () => [], raizSteam = () => null, conexao = () => [], gameRunning = () => false, run, leituras = null, aoLer = () => {} } = {}) {
  const statePath = userData ? path.join(userData, 'imunidade.json') : null;
  let state = { nvme: {}, driver: null, pausa: null };
  try { if (statePath) state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch { /* primeira vez */ }
  const save = () => { try { if (statePath) fs.writeFileSync(statePath, JSON.stringify(state)); } catch { /* sem disco: só perde a história */ } };

  const runScript = run || ((script, envExtra = {}, timeoutMs = 150000) => new Promise((resolve) => {
    let line = '';
    const s = streamScript({ spawnFn, script, env: envExtra, timeoutMs, onLine: (l) => { if (l.trim().startsWith('{')) line = l; } });
    s.done.then(() => { try { resolve(JSON.parse(line)); } catch { resolve(null); } }).catch(() => resolve(null));
  }));

  /** Caches de shader conhecidos deste sistema (caminho completo fica aqui; a tela recebe id, nome, tamanho). */
  function shaderDirs() {
    if (platform === 'win32') {
      const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
      return [
        ['d3d', 'DirectX (D3DSCache)', path.join(local, 'D3DSCache')],
        ['nv-dx', 'NVIDIA DXCache', path.join(local, 'NVIDIA', 'DXCache')],
        ['nv-gl', 'NVIDIA GLCache', path.join(local, 'NVIDIA', 'GLCache')],
        ['nv-cache', 'NVIDIA NV_Cache', path.join(local, 'NVIDIA Corporation', 'NV_Cache')],
        ['amd-dx', 'AMD DxCache', path.join(local, 'AMD', 'DxCache')],
        ['amd-dxc', 'AMD DxcCache', path.join(local, 'AMD', 'DxcCache')],
        ['amd-gl', 'AMD GLCache', path.join(local, 'AMD', 'GLCache')],
        ['amd-vk', 'AMD VkCache', path.join(local, 'AMD', 'VkCache')],
        ['intel', 'Intel ShaderCache', path.join(local, 'Intel', 'ShaderCache')]
      ];
    }
    return [
      ['mesa', 'Mesa (mesa_shader_cache)', path.join(home, '.cache', 'mesa_shader_cache')],
      ['mesa-db', 'Mesa (mesa_shader_cache_db)', path.join(home, '.cache', 'mesa_shader_cache_db')],
      ['nv-gl', 'NVIDIA GLCache', path.join(home, '.cache', 'nvidia', 'GLCache')],
      ['steam', 'Steam (shadercache)', path.join(home, '.local', 'share', 'Steam', 'steamapps', 'shadercache')]
    ];
  }
  /** Tamanho e arquivos de uma pasta, com teto de entradas (cache grande não trava a coleta). */
  async function sizeOf(dir, budgetIn = null) {
    const budget = budgetIn || { left: 20000 };
    let bytes = 0; let files = 0;
    let entries;
    try { entries = await readDir(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of entries) {
      if (budget.left-- <= 0) break;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { const s = await sizeOf(p, budget); if (s) { bytes += s.bytes; files += s.files; } } else if (e.isFile()) { try { bytes += (await stat(p)).size; files += 1; } catch { /* sumiu */ } }
    }
    return { bytes, files };
  }
  async function shaders() {
    const out = [];
    for (const [id, nome, dir] of shaderDirs()) {
      const s = await sizeOf(dir);
      if (s) out.push({ id, nome, bytes: s.bytes, arquivos: s.files });
    }
    return out;
  }

  async function minidumps() {
    const dir = path.join(env.SystemRoot || env.windir || 'C:\\Windows', 'Minidump');
    let names;
    try { names = (await readDir(dir)).filter((n) => /\.dmp$/i.test(String(n))); } catch (error) {
      // A pasta é só de administradores: sem isso, quem lê é o serviço de ajustes (o conteúdo do despejo não sai dele).
      return ['EPERM', 'EACCES'].includes(error?.code) ? (await leituras?.telasAzuis()) || [] : [];
    }
    const withTime = [];
    for (const n of names) { try { const s = await stat(path.join(dir, n)); if (s.size <= MAX_DUMP_BYTES && now() - s.mtimeMs <= 180 * DAY) withTime.push({ n, at: s.mtimeMs }); } catch { /* sem acesso */ } }
    const out = [];
    for (const { n, at } of withTime.toSorted((a, b) => b.at - a.at).slice(0, MAX_DUMPS)) {
      try {
        const d = parseKernelDump(await readFile(path.join(dir, n)));
        if (d) out.push({ arquivo: fileName(n), at, bugcheck: d.bugcheck, params: d.params, modulos: d.modulos });
      } catch { /* arquivo preso ou sem permissão */ }
    }
    return out;
  }

  /** Histórico de desgaste por SSD (1 ponto por dia, 400 dias). */
  function noteWear(serial, used, tb) {
    if (!serial || !Number.isFinite(used)) return [];
    const h = Array.isArray(state.nvme[serial]) ? state.nvme[serial] : [];
    const day = Math.floor(now() / DAY);
    if (!h.length || Math.floor(h[h.length - 1].at / DAY) !== day) h.push({ at: now(), used, tb: Number.isFinite(tb) ? tb : null });
    state.nvme[serial] = h.slice(-400);
    return state.nvme[serial].slice(0, -1);
  }
  /** A versão do driver de vídeo mudou? A data em que o Nexo viu a troca começa a carência do cache de shader. */
  function noteDriver(ver) {
    if (!ver) return state.driver;
    if (!state.driver || state.driver.versao !== ver) state.driver = { versao: ver, desde: state.driver ? now() : null };
    return state.driver;
  }

  const forja = createForja({ estado: () => state, salvar: save, sessoesDoJogo: gameSessionsSince, now });
  const cacheLinux = platform === 'linux' ? createCacheLinux({ readDir, readFile, stat, env, home, now, jogos: jogosSteam, raizSteam }) : null;
  const carencia = async (drv) => (drv?.desde ? { driverMudouEm: drv.desde, aberturasDesde: await gameSessionsSince(drv.desde) } : { driverMudouEm: null, aberturasDesde: null });

  async function windows() {
    const lido = await runScript(WINDOWS_SCRIPT);
    if (lido && lido.admin !== true && leituras) {
      lido.nvme = comSaude(lido.nvme, await leituras.saude(), (d, disco) => ({ hex: disco.hex || d.hex, err: d.hex ? null : d.err ?? disco.err, wmi: disco.wmi || d.contadores }));
      lido.waketimers = (await leituras.temporizadores()) ?? lido.waketimers;
    }
    const raw = parseWindows(lido);
    const nvme = raw.nvme.map((d) => {
      const log = d.hex ? { ...hexLog(d.hex) } : d.wmi ? { fonte: 'wmi', used: d.wmi.wear, tempC: d.wmi.temp, powerOnHours: d.wmi.poh, mediaErrors: d.wmi.readErr } : null;
      const hist = log ? noteWear(d.serial, log.used, log.unitsWritten ? (log.unitsWritten * 512000) / 1e12 : null) : [];
      return { id: d.serial ? `s${hashLite(d.serial)}` : `n${d.n}`, nome: d.model, log, historico: hist, err: d.err };
    });
    const ver = raw.gpus.map((g) => g.ver).filter(Boolean).join('|');
    const drv = noteDriver(ver || null);
    save();
    const dumps = await minidumps();
    return {
      platform: 'win32', admin: raw.admin, nvme, dumps, eventos: { whea: raw.whea, tdr: raw.tdr, firmware37: raw.fw37 },
      drivers: { platform: 'win32', drivers: raw.drivers, hvci: raw.hvci, blocklist: raw.blocklist, certPadding: raw.certPadding,
        pawnio: (() => { const p = raw.drivers.find((d) => /^pawnio/i.test(d.nome)); return p ? { presente: true, assinado: /^valid$/i.test(p.status || '') } : null; })() },
      gpus: raw.gpus, ...await carencia(drv),
      shaders: await shaders(), discoLivreGB: raw.discoLivreGB,
      windowsUpdate: { tarefas: raw.tarefas, servicing: raw.servicing, waketimers: raw.waketimers, pausadoAte: raw.pausadoAte, nexoPausou: Boolean(state.pausa && state.pausa.ate > now()) }
    };
  }

  async function linux() {
    const read = async (p) => { try { return String(await readFile(p, 'utf8')).trim(); } catch { return null; } };
    const tainted = Number(await read('/proc/sys/kernel/tainted'));
    const modulos = [];
    try {
      for (const m of (await readDir('/sys/module')).slice(0, 600)) {
        const t = await read(`/sys/module/${m}/taint`);
        if (t) modulos.push({ nome: text(String(m), 60), letras: text(t, 20) });
      }
    } catch { /* sem /sys */ }
    const nvme = [];
    const smart = await new Promise((resolve) => {
      const nvmeBin = ['/usr/sbin/nvme', '/usr/bin/nvme', '/sbin/nvme'].find((b) => { try { return fs.existsSync(b); } catch { return false; } });
      if (!nvmeBin) { resolve(null); return; }
      try { execFile(nvmeBin, ['smart-log', '/dev/nvme0', '-o', 'json'], { timeout: 8000 }, (e, out) => resolve(e ? null : out)); } catch { resolve(null); }
    });
    try {
      const j = smart ? JSON.parse(smart) : null;
      if (j) {
        const log = { fonte: 'nvme-cli', critical: num(j.critical_warning, 0, 255), tempC: num(j.temperature, 0, 500) !== null ? j.temperature - 273 : null, spare: num(j.avail_spare, 0, 255), spareThreshold: num(j.spare_thresh, 0, 255),
          used: num(j.percent_used, 0, 255), unitsRead: num(j.data_units_read, 0), unitsWritten: num(j.data_units_written, 0), powerOnHours: num(j.power_on_hours, 0), unsafeShutdowns: num(j.unsafe_shutdowns, 0), mediaErrors: num(j.media_errors, 0), powerCycles: num(j.power_cycles, 0) };
        nvme.push({ id: 'nvme0', nome: 'nvme0', log, historico: noteWear('linux-nvme0', log.used, null), err: null });
        save();
      }
    } catch { /* nvme-cli sem JSON */ }
    const drv = noteDriver(await cacheLinux.driver());
    forja.notarProtons(await cacheLinux.protons());
    save();
    const caches = await shaders();
    return { platform: 'linux', admin: false, nvme, dumps: [], eventos: { whea: [], tdr: [], firmware37: 0 },
      drivers: { platform: 'linux', tainted: { valor: Number.isInteger(tainted) ? tainted : null, modulos } }, gpus: [], ...await carencia(drv),
      shaders: caches, steam: await cacheLinux.problemas(caches.find((c) => c.id === 'nv-gl')?.bytes), discoLivreGB: null, windowsUpdate: null };
  }

  let last = null; let lastAt = 0; let running = null;
  async function scan({ force = false } = {}) {
    if (!force && last && now() - lastAt < 10 * 60000) return last;
    if (running) return running;
    running = (async () => {
      try {
        last = platform === 'win32' ? await windows() : platform === 'linux' ? await linux() : { platform, nvme: [], dumps: [], eventos: {}, drivers: {}, shaders: [] };
        last.at = now();
        last.conexao = conexao();
        lastAt = now();
        try { aoLer(last); } catch { /* quem escuta não derruba a leitura */ }
        return last;
      } finally { running = null; }
    })();
    return running;
  }

  async function adiar(horas = 2) {
    if (platform !== 'win32') return { ok: false, reason: t('imunidade.update.soWindows') };
    const h = Math.max(1, Math.min(8, Math.round(Number(horas) || 2)));
    // Um adiamento do script (com o "antes" guardado aqui) termina pelo mesmo caminho em que começou.
    const peloServico = state.pausa && state.pausa.ate > now() && !state.pausa.servico ? null : await leituras?.adiarUpdate(h);
    if (peloServico) {
      state.pausa = { servico: true, ate: peloServico.ate };
      save();
      last = null;
      return { ok: true, ate: state.pausa.ate };
    }
    if (state.pausa?.servico && state.pausa.ate > now()) return { ok: false, reason: t('imunidade.update.serviceSilent') };
    const r = await runScript(PAUSE_SCRIPT, { NEXO_HOURS: String(h) }, 30000);
    if (!r || r.ok !== true) return { ok: false, reason: t('imunidade.update.pauseRefused') };
    const before = {};
    for (const [k, v] of Object.entries(r.before || {})) if (/^Pause\w+Time$/.test(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)) before[k] = v;
    // Adiar de novo por cima de um adiamento do Nexo: o "antes" continua sendo o de antes do primeiro.
    const antes = state.pausa && state.pausa.ate > now() ? state.pausa.antes : before;
    state.pausa = { antes, ate: Date.parse(r.until) || now() + h * 3600000 };
    save();
    last = null;
    return { ok: true, ate: state.pausa.ate };
  }
  async function desfazer() {
    if (platform !== 'win32' || !state.pausa) return { ok: false, reason: t('imunidade.update.nothingToUndo') };
    const r = state.pausa.servico ? { ok: await leituras?.desfazerUpdate() } : await runScript(UNPAUSE_SCRIPT, { NEXO_BEFORE: JSON.stringify(state.pausa.antes || {}) }, 30000);
    if (!r || r.ok !== true) return { ok: false, reason: t('imunidade.update.undoRefused') };
    state.pausa = null;
    save();
    last = null;
    return { ok: true };
  }

  /** Apaga só os arquivos de dentro de um cache (nunca pastas), se o oráculo deixar. `pode` vem da análise pura. O da Steam no Linux é dela: o Nexo só lê. */
  async function limparShader(id, { pode } = {}) {
    const hit = shaderDirs().find(([cid]) => cid === id);
    if (!hit || id === 'steam') return { ok: false, reason: t('imunidade.tela.cacheDesconhecido') };
    if (pode !== true) return { ok: false, reason: t('imunidade.tela.oraculoNaoLibera') };
    if ((await gameRunning()) === true) return { ok: false, reason: t('imunidade.tela.jogoAbertoDepois') };
    let apagados = 0; let presos = 0; let bytes = 0; let budget = 50000;
    async function walk(dir) {
      let entries;
      try { entries = await readDir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (budget-- <= 0) return;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.isFile()) { try { const s = await stat(p); await unlink(p); apagados += 1; bytes += s.size; } catch { presos += 1; } }
      }
    }
    await walk(hit[2]);
    last = null;
    return { ok: true, apagados, presos, bytes };
  }

  /** A última leitura, sem coletar de novo (a Conversa usa: uma pergunta nunca espera o PowerShell). */
  const peek = () => last;

  return { scan, peek, adiar, desfazer, limparShader, shaderDirs, forja: forja.selo, _state: () => state };
}

module.exports = { createImunidade, hashLite, parseWindows };
