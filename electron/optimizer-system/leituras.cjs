/*
 * Leituras do sistema: parte de electron/optimizer-system.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { t } = require('../../src/i18n.js');

module.exports = function instalar(ctx) {
  const {
    Actions, GAME_SKIP, STARTUP_SCRIPT, asList, clean, deepLast, env, fs, gameStateScript, library, nicScript,
    packagedName, parseJson, path, platform, powerPlans, run, runPowerShell
  } = ctx;
  let counter = 0;
  const nextId = () => { counter = (counter % 999) + 1; return `c${counter}`; };

  /* ---------- Leituras ---------- */
  async function readStartup() {
    if (platform !== 'win32') return [];
    const result = await runPowerShell(STARTUP_SCRIPT, 20000);
    return asList(parseJson(result.stdout, [])).map((item) => {
      const source = Actions.STARTUP_SOURCES[item?.source] ? item.source : null;
      if (!source) return null;
      const packaged = source === 'packaged';
      const state = packaged ? Number(item.approved) : null;
      const approved = packaged ? null : (/^[0-9A-F]+$/i.test(String(item.approved || '')) ? String(item.approved).toUpperCase() : null);
      return { source, name: clean(item.name, 200), exe: clean(item.exe, 80), description: clean(packaged ? packagedName(item.name) : item.description, 80), company: clean(item.company, 60), arquivo: clean(item.file, 300), dentro: clean(item.inner, 80),
        approved, state: packaged ? state : null, enabled: packaged ? Actions.packagedEnabled(state) : Actions.approvedEnabled(approved), elevated: Actions.STARTUP_SOURCES[source].elevated };
    }).filter(Boolean).filter((item) => { try { Actions.validStartupTarget(item); return true; } catch { return false; } });
  }

  async function readNics() {
    if (platform !== 'win32') return [];
    const result = await runPowerShell(nicScript(), 20000);
    return asList(parseJson(result.stdout, [])).filter((nic) => Actions.IF_GUID.test(String(nic?.guid || '')) && ['ethernet', 'wifi'].includes(nic.media))
      .map((nic) => ({ guid: nic.guid, name: clean(nic.name, 80), media: nic.media, props: asList(nic.props).map((prop) => ({ keyword: clean(prop.keyword, 40), value: clean(prop.value, 8), display: clean(prop.display, 40), valid: asList(prop.valid).map((value) => clean(value, 8)) })) }));
  }

  async function readPower() {
    if (platform !== 'win32') return null;
    const plans = await powerPlans().catch(() => []);
    const active = plans.find((plan) => plan.active)?.guid || null;
    const overlay = await run('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes', '/v', 'ActiveOverlayAcPowerScheme']).catch(() => ({ stdout: '' }));
    const match = String(overlay.stdout || '').match(/ActiveOverlayAcPowerScheme\s+REG_SZ\s+([0-9a-f-]{36})/i);
    return { active, overlayAc: match ? match[1].toLowerCase() : null, plans };
  }

  /* ---------- O jogo ---------- */
  async function exists(file) { try { return (await fs.stat(file)).isFile(); } catch { return false; } }
  /** Roblox (e os iniciadores Bloxstrap e Fishstrap): a versão mais nova do RobloxPlayerBeta.exe instalada. */
  async function findRoblox() {
    const roots = [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Roblox', 'Versions'), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Bloxstrap', 'Versions'), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Fishstrap', 'Versions'),
      env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Roblox', 'Versions')].filter(Boolean);
    let best = null;
    for (const root of roots) {
      let entries = [];
      try { entries = await fs.readdir(root); } catch { continue; }
      for (const entry of entries) {
        const file = path.join(root, entry, 'RobloxPlayerBeta.exe');
        try { const stat = await fs.stat(file); if (stat.isFile() && (!best || stat.mtimeMs > best.mtimeMs)) best = { file, mtimeMs: stat.mtimeMs }; } catch { /* outra pasta */ }
      }
    }
    return best ? best.file : null;
  }
  /** Sem executável no catálogo: o maior .exe da pasta do jogo (até dois níveis), sem instaladores e ajudantes. */
  async function guessExe(dir) {
    let best = null;
    const walk = async (folder, depth) => {
      let entries = [];
      try { entries = await fs.readdir(folder, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory() && depth < 2 && !/^(_commonredist|redist|redistributables|directx|support|tools|crashreport\w*|__installer|installers?|engine)$/i.test(entry.name)) await walk(full, depth + 1);
        else if (entry.isFile() && /\.exe$/i.test(entry.name) && !GAME_SKIP.test(entry.name)) {
          try { const stat = await fs.stat(full); if (!best || stat.size > best.size) best = { file: full, size: stat.size }; } catch { /* sem acesso */ }
        }
      }
    };
    await walk(dir, 0);
    return best?.file || null;
  }
  const exeInfo = (file, name) => { try { const exe = Actions.validExePath(file); return { name: clean(name, 80), exe, exeName: exe.split('\\').pop() }; } catch { return null; } };

  /** Jogos que dá para escolher: o Roblox (se instalado), os da biblioteca com executável e os vistos na análise. */
  async function games() {
    if (platform !== 'win32') return [];
    const out = [];
    const roblox = await findRoblox();
    if (roblox) out.push({ key: 'roblox', name: 'Roblox', exeName: 'RobloxPlayerBeta.exe', source: 'roblox' });
    for (const game of library().filter((item) => item && item.installed !== false && item.kind !== 'app').slice(0, 300)) {
      if (/roblox/i.test(game.name || '')) continue;
      out.push({ key: `lib:${String(game.id).slice(0, 80)}`, name: clean(game.name, 80), exeName: game.exe ? String(game.exe).split('\\').pop() : null, source: game.source || 'biblioteca' });
    }
    const report = await deepLast().catch(() => null);
    for (const seen of report?.observation?.games || []) {
      const exeName = /\.exe$/i.test(String(seen.name || '')) ? seen.name : `${seen.name}.exe`;
      try { Actions.validExeName(exeName); } catch { continue; }
      if (out.some((item) => (item.exeName || '').toLowerCase() === exeName.toLowerCase())) continue;
      out.push({ key: `proc:${exeName}`, name: clean(seen.label || seen.name, 80), exeName, source: 'analise' });
    }
    return out;
  }
  /** Resolve a escolha da interface (só a chave) para o executável de verdade, conferido. */
  async function resolveGame(key) {
    const value = String(key || '');
    if (value === 'roblox') { const file = await findRoblox(); return file ? exeInfo(file, 'Roblox') : null; }
    if (value.startsWith('lib:')) {
      const game = library().find((item) => String(item.id) === value.slice(4));
      if (!game) return null;
      if (game.exe && await exists(game.exe)) return exeInfo(game.exe, game.name);
      if (game.installDir) { const file = await guessExe(game.installDir); return file ? exeInfo(file, game.name) : null; }
      return null;
    }
    if (value.startsWith('proc:')) {
      try { const exeName = Actions.validExeName(value.slice(5)); return { name: exeName.replace(/\.exe$/i, ''), exe: null, exeName }; } catch { return null; }
    }
    return null;
  }
  async function readGameState(game) {
    if (!game) return null;
    const result = await runPowerShell(gameStateScript(game), 15000);
    const state = parseJson(result.stdout, {});
    return { gpu: typeof state?.gpu === 'string' && state.gpu ? state.gpu : null, priority: Number.isInteger(state?.priority) ? state.priority : null, qos: state?.qos === true, nla: state?.nla === '0' || state?.nla === '1' ? state.nla : null, alheia: state?.alheia === true };
  }

  /* ---------- Aplicar e reverter ---------- */
  const regKey = (key) => key.replace(/^HKCU:/, 'HKCU').replace(/^HKLM:/, 'HKLM');
  async function regAddBinary(key, name, hex) { return run('reg', ['add', regKey(key), '/v', name, '/t', 'REG_BINARY', '/d', hex, '/f']); }
  /** Apagar um valor que já não existe também é "voltou ao que era": confere com uma leitura. */
  async function regDelete(key, name) {
    const outcome = await run('reg', ['delete', regKey(key), '/v', name, '/f']);
    if (outcome.code === 0) return outcome;
    const query = await run('reg', ['query', regKey(key), '/v', name]);
    return query.code === 0 ? outcome : { code: 0, stdout: '' };
  }

  function interpretRestore(raw, declined) {
    if (declined) return { ok: false, created: false, note: t('system.otimizador.semPermissaoWindows') };
    if (!raw || typeof raw !== 'object') return { ok: false, created: false, note: t('system.otimizador.windowsNaoRespondeu') };
    return { ok: raw.ok === true, created: raw.created === true, note: clean(raw.note, 160) };
  }
  Object.assign(ctx, {
    games, interpretRestore, nextId, readGameState, readNics, readPower, readStartup, regAddBinary, regDelete,
    regKey, resolveGame
  });
};
