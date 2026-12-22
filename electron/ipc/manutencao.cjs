/*
 * Processo principal · manutenção: limpeza de temporários e lixeira, saúde do disco, otimizar unidade, planos de
 * energia e programas que iniciam com o sistema.
 */
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { toolLauncher } = require('../elevate.cjs');
const { decodeConsole } = require('../console-text.cjs');
const { systemTool } = require('../system-path.cjs');
const { linuxPrivileged } = require('../elevate.cjs');

module.exports = function instalar(nx) {
  const {
    CLEANUP_MAX_FILES, CLEANUP_MIN_AGE_MS, IS_LINUX, LabParsers, execFileAsync, linux, publishUpdateStatus,
    registerIpcHandler, releaseFields, runCode, runPowerShell, runPowerShellCode
  } = nx;

  const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const CLEANUP_CATEGORIES = IS_LINUX ? linux.cleanupCategories() : [
    { id: 'temp', label: 'Temporários antigos', description: 'Arquivos com mais de 7 dias na pasta temporária do usuário (sem subpastas).', recursive: false, roots: () => [os.tmpdir()] },
    { id: 'crashdumps', label: 'Relatórios de falha de programas', description: 'Despejos de memória (.dmp) de programas que travaram, com mais de 7 dias.', recursive: true, roots: () => [path.join(LOCAL_APPDATA, 'CrashDumps')] },
    { id: 'wer', label: 'Relatórios de erro do Windows', description: 'Relatórios antigos, enviados ou pendentes, do Relatório de Erros do Windows.', recursive: true,
      roots: () => [path.join(LOCAL_APPDATA, 'Microsoft', 'Windows', 'WER', 'ReportArchive'), path.join(LOCAL_APPDATA, 'Microsoft', 'Windows', 'WER', 'ReportQueue')] },
    { id: 'recycle', label: 'Lixeira', description: 'Esvazia a sua Lixeira, em todas as unidades. Os arquivos não poderão ser recuperados.', special: true }
  ];

  async function walkFiles(root, recursive, cutoff, limit, depth = 0, out = []) {
    let entries;
    try { entries = await fs.readdir(root, { withFileTypes: true }); } catch { return out; }
    for (const entry of entries) {
      if (out.length >= limit) break;
      const full = path.join(root, entry.name);
      try {
        const stats = await fs.lstat(full);
        if (stats.isSymbolicLink()) continue;
        if (stats.isDirectory()) {
          if (recursive && depth < 4) await walkFiles(full, recursive, cutoff, limit, depth + 1, out);
          continue;
        }
        if (stats.isFile() && stats.mtimeMs < cutoff) out.push({ path: full, size: stats.size });
      } catch { continue; }
    }
    return out;
  }

  async function collectCategoryFiles(category) {
    const cutoff = Date.now() - CLEANUP_MIN_AGE_MS;
    const found = [];
    for (const candidate of category.roots()) {
      let root;
      try { root = await fs.realpath(path.resolve(candidate)); } catch { continue; }
      const files = await walkFiles(root, category.recursive, cutoff, CLEANUP_MAX_FILES - found.length);
      for (const file of files) {
        // Linux: pastas como /tmp e /var/crash são compartilhadas; só entram arquivos do próprio usuário.
        if (IS_LINUX && typeof process.getuid === 'function') { const stats = await fs.lstat(file.path).catch(() => null); if (!stats || stats.uid !== process.getuid()) continue; }
        found.push({ ...file, root });
      }
      if (found.length >= CLEANUP_MAX_FILES) break;
    }
    return found;
  }

  async function collectOldTempFiles() {
    const files = await collectCategoryFiles(CLEANUP_CATEGORIES[0]);
    return { root: files[0]?.root || os.tmpdir(), files };
  }

  async function pruneEmptyDirectories(root, depth = 0) {
    let entries;
    try { entries = await fs.readdir(root, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || depth >= 4) continue;
      const full = path.join(root, entry.name);
      await pruneEmptyDirectories(full, depth + 1);
      try { await fs.rmdir(full); } catch { /* não está vazia ou está em uso */ }
    }
  }

  async function scanRecycleBin() {
    if (IS_LINUX) return linux.scanTrash();
    if (process.platform !== 'win32') return { fileCount: 0, bytes: 0 };
    try {
      const { stdout } = await runPowerShell(String.raw`$ErrorActionPreference='SilentlyContinue'; $items=@((New-Object -ComObject Shell.Application).Namespace(0xA).Items()); $b=[int64]0; foreach($i in $items){ $b += [int64]$i.Size }; '{0};{1}' -f $items.Count, $b`, 12000);
      const [count, bytes] = stdout.trim().split(';').map(Number);
      return { fileCount: Number.isFinite(count) ? count : 0, bytes: Number.isFinite(bytes) ? bytes : 0 };
    } catch { return { fileCount: 0, bytes: 0 }; }
  }

  function isInsideDirectory(root, candidate) {
    const relative = path.relative(root, candidate);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  }
  const healthState = { running: false };
  async function personHealth(skill, target, fn) {
    healthState.running = true;
    try {
      const result = await fn();
      nx.cortex.observeHealth({ skill, target, ok: result?.ok !== false && !result?.code, code: Number.isFinite(result?.code) ? result.code : 0, resumo: result?.detail || (result?.code ? `concluída com avisos (código ${result.code})` : 'concluída') }, 'pessoa');
      return result;
    } catch (error) {
      const declined = /recusou a permissão/i.test(String(error?.message || ''));
      nx.cortex.observeHealth({ skill, target, ok: false, declined, resumo: String(error?.message || error).slice(0, 300) }, 'pessoa');
      throw error;
    } finally { healthState.running = false; }
  }
  registerIpcHandler('drives:optimize', async (_event, driveLetter) => {
    await nx.yieldCortex();
    // Só a letra do Windows vira maiúscula; o ponto de montagem do Linux fica exatamente como é (I-4).
    const target = typeof driveLetter === 'string' ? (/^[A-Z]$/i.test(driveLetter) ? driveLetter.toUpperCase() : driveLetter).slice(0, 120) : null;
    return personHealth('otimizar-unidade', target, () => optimizeDriveNow(driveLetter));
  });
  async function optimizeDriveNow(driveLetter) {
    if (IS_LINUX) {
      const drive = (await linux.drives()).find((item) => item.driveLetter === driveLetter);
      if (!drive) throw new Error('Unidade inválida.');
      const SEM_TRIM = 'O sistema não aceitou o TRIM nesta unidade (HD comum ou sistema de arquivos sem suporte).';
      // O ajudante do pacote .deb faz sem senha para quem administra o PC; sem ele (AppImage), o pkexec pede.
      const feito = await nx.manutencao.trim(drive.driveLetter);
      if (feito.ok) return { ok: true, driveLetter: drive.driveLetter, detail: feito.resumo };
      if (!feito.usarSenha) throw new Error(SEM_TRIM);
      const [file, args] = linuxPrivileged('fstrim', drive.driveLetter);
      const result = await runCode(file, args, 60 * 60 * 1000);
      if (result.code === 126 || result.code === 127) throw new Error('A senha de administrador foi recusada (ou o pkexec não está instalado).');
      if (result.code !== 0) throw new Error(SEM_TRIM);
      return { ok: true, driveLetter: drive.driveLetter, detail: result.stdout.trim().slice(0, 200) };
    }
    if (process.platform !== 'win32') {
      throw new Error('A otimização de unidades está disponível somente no Windows.');
    }
    if (typeof driveLetter !== 'string' || !/^[A-Z]$/i.test(driveLetter)) {
      throw new Error('Unidade inválida.');
    }

    const letter = driveLetter.toUpperCase();
    // runPowerShell lançaria "Command failed: powershell.exe …" (o script inteiro) como mensagem para a pessoa.
    const result = await runPowerShellCode(toolLauncher('defrag', letter), 60 * 60 * 1000);
    if (result.code === 1223) throw new Error('Você recusou a permissão do Windows; nada foi feito.');
    if (result.code !== 0) throw new Error(`O Windows não concluiu a otimização de ${letter}: (código ${result.code}). A unidade pode não aceitar otimização.`);
    return { ok: true, driveLetter: letter };
  }

  registerIpcHandler('cleanup:scan', async () => {
    const categories = [];
    for (const category of CLEANUP_CATEGORIES) {
      const base = { id: category.id, label: category.label, description: category.description, destructive: Boolean(category.special) };
      if (category.special) {
        categories.push({ ...base, ...(await scanRecycleBin()) });
        continue;
      }
      const files = await collectCategoryFiles(category);
      categories.push({ ...base, fileCount: files.length, bytes: files.reduce((total, file) => total + file.size, 0) });
    }
    return { categories, minAgeDays: CLEANUP_MIN_AGE_MS / (24 * 60 * 60 * 1000), maxFiles: CLEANUP_MAX_FILES };
  });

  // Usado pela limpeza automática: somente a categoria "temp", como descrito no consentimento.
  registerIpcHandler('cleanup:preview', async () => {
    const { files } = await collectOldTempFiles();
    return {
      fileCount: files.length,
      bytes: files.reduce((total, file) => total + file.size, 0),
      minAgeDays: CLEANUP_MIN_AGE_MS / (24 * 60 * 60 * 1000),
      maxFiles: CLEANUP_MAX_FILES
    };
  });

  registerIpcHandler('cleanup:run', async (_event, ids) => {
    const known = new Map(CLEANUP_CATEGORIES.map((category) => [category.id, category]));
    const selected = [...new Set(Array.isArray(ids) && ids.length ? ids : ['temp'])].filter((id) => known.has(id));
    const results = [];
    for (const id of selected) {
      const category = known.get(id);
      let removedCount = 0;
      let bytesFreed = 0;
      if (category.special) {
        const before = await scanRecycleBin();
        if (IS_LINUX) await linux.emptyTrash();
        if (process.platform === 'win32') {
          try { await runPowerShell("Clear-RecycleBin -Force -ErrorAction SilentlyContinue", 60000); } catch { /* o Windows pode recusar itens em uso */ }
        }
        const after = await scanRecycleBin();
        removedCount = Math.max(0, before.fileCount - after.fileCount);
        bytesFreed = Math.max(0, before.bytes - after.bytes);
      } else {
        const files = await collectCategoryFiles(category);
        for (const file of files) {
          if (!isInsideDirectory(file.root, file.path)) continue;
          try {
            const stats = await fs.lstat(file.path);
            if (!stats.isFile() || stats.isSymbolicLink() || stats.mtimeMs >= Date.now() - CLEANUP_MIN_AGE_MS) continue;
            await fs.unlink(file.path);
            removedCount += 1;
            bytesFreed += stats.size;
          } catch { continue; }
        }
        if (category.recursive) {
          for (const root of new Set(files.map((file) => file.root))) await pruneEmptyDirectories(root);
        }
      }
      results.push({ id, removedCount, bytesFreed });
    }
    return {
      results,
      removedCount: results.reduce((total, item) => total + item.removedCount, 0),
      bytesFreed: results.reduce((total, item) => total + item.bytesFreed, 0)
    };
  });

  registerIpcHandler('system:repair', async () => {
    await nx.yieldCortex();
    if (process.platform !== 'win32') {
      throw new Error('O SFC é do Windows. No Linux, a verificação do sistema de arquivos é feita pelo próprio sistema na inicialização (fsck).');
    }
    return personHealth('sfc', null, async () => {
      const result = await runPowerShellCode(toolLauncher('sfc'), 60 * 60 * 1000);
      if (result.code === 1223) throw new Error('Você recusou a permissão do Windows; nada foi feito.');
      // O SFC devolve código diferente de 0 quando encontra (e às vezes corrige) problemas: não é falha do Nexo.
      return { ok: true, code: result.code };
    });
  });

  const downloadedStatus = () => ({ state: 'downloaded', version: nx.updateAvailableVersion, currentVersion: app.getVersion(), releaseName: nx.updateReleaseInfo?.releaseName, releaseDate: nx.updateReleaseInfo?.releaseDate, releaseNotes: nx.updateReleaseInfo?.releaseNotes });
  registerIpcHandler('updates:check', async () => {
    if (!app.isPackaged) return { state: 'development', version: app.getVersion() };
    if (nx.updateDownloaded) return downloadedStatus();
    if (nx.updateDownloadInProgress) return { state: 'downloading', version: nx.updateAvailableVersion, ...releaseFields(), ...nx.updateProgress };
    if (nx.updateCheckInProgress) return { state: 'checking', currentVersion: app.getVersion() };

    nx.updateCheckInProgress = true;
    try {
      const result = await autoUpdater.checkForUpdates();
      if (result?.isUpdateAvailable) {
        nx.updateAvailableVersion = result.updateInfo.version;
        nx.updateReleaseInfo = result.updateInfo;
        return {
          state: 'available',
          version: nx.updateAvailableVersion,
          currentVersion: app.getVersion(),
          releaseName: result.updateInfo.releaseName,
          releaseDate: result.updateInfo.releaseDate,
          releaseNotes: result.updateInfo.releaseNotes
        };
      }
      if (nx.updateDownloaded) return downloadedStatus();
      nx.updateAvailableVersion = null;
      nx.updateReleaseInfo = null;
      return {
        state: 'current',
        version: app.getVersion(),
        currentVersion: app.getVersion(),
        checkedAt: new Date().toISOString()
      };
    } catch (error) {
      return { state: 'error', message: error.message };
    } finally {
      nx.updateCheckInProgress = false;
    }
  });

  registerIpcHandler('updates:download', async () => {
    if (!app.isPackaged) return { state: 'development', version: app.getVersion() };
    if (nx.updateDownloaded) return downloadedStatus();
    if (nx.updateCheckInProgress) return { state: 'checking', currentVersion: app.getVersion() };
    if (!nx.updateAvailableVersion) return { state: 'current', version: app.getVersion() };
    if (nx.updateDownloadInProgress) return { state: 'downloading', version: nx.updateAvailableVersion, ...releaseFields(), ...nx.updateProgress };

    nx.updateDownloadInProgress = true;
    nx.updateProgress = { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 };
    publishUpdateStatus('downloading', { version: nx.updateAvailableVersion, ...releaseFields(), ...nx.updateProgress });
    try {
      await autoUpdater.downloadUpdate();
      // O evento "update-downloaded" já publicou o estado com as notas; a resposta precisa ser igual, senão sobrescreve a tela sem elas.
      return nx.updateDownloaded ? downloadedStatus() : { state: 'downloading', version: nx.updateAvailableVersion, ...releaseFields(), ...nx.updateProgress };
    } catch (error) {
      return {
        state: 'error',
        message: error.message,
        version: nx.updateAvailableVersion,
        releaseName: nx.updateReleaseInfo?.releaseName,
        releaseDate: nx.updateReleaseInfo?.releaseDate,
        releaseNotes: nx.updateReleaseInfo?.releaseNotes,
        percent: nx.updateProgress?.percent || 0,
        transferred: nx.updateProgress?.transferred,
        total: nx.updateProgress?.total,
        bytesPerSecond: nx.updateProgress?.bytesPerSecond || 0,
        canRetry: true
      };
    } finally {
      nx.updateDownloadInProgress = false;
    }
  });

  registerIpcHandler('updates:install', async () => {
    if (!nx.updateDownloaded) throw new Error('Nenhuma atualização foi baixada ainda.');
    autoUpdater.quitAndInstall(true, true);
    return { ok: true };
  });

  const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const UTF8_PS = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'; ";

  /** Nomes dos planos padrão do Windows (a saída do powercfg vem na página de código do console e estraga acentos). */
  const KNOWN_PLANS = { '381b4222-f694-41f0-9685-ff5bb260df2e': 'Equilibrado', '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c': 'Alto desempenho', 'a1841308-3541-4fab-bc81-f71556f20b4a': 'Economia de energia', 'e9a42b02-d5df-448d-aa00-03f14749eb61': 'Desempenho máximo' };
  async function listPowerPlans() {
    if (process.platform !== 'win32') return [];
    let plans = [];
    try {
      const script = UTF8_PS + String.raw`$p=@(Get-CimInstance -Namespace root\cimv2\power -ClassName Win32_PowerPlan | ForEach-Object { [pscustomobject]@{ guid = ([string]$_.InstanceID -replace '.*\{|\}.*',''); name = [string]$_.ElementName; active = [bool]$_.IsActive } }); ConvertTo-Json -InputObject $p -Compress`;
      const { stdout } = await runPowerShell(script, 10000);
      if (stdout.trim()) {
        const parsed = JSON.parse(stdout);
        plans = (Array.isArray(parsed) ? parsed : [parsed]).filter((plan) => GUID_PATTERN.test(plan?.guid || ''))
          .map((plan) => ({ guid: plan.guid.toLowerCase(), name: String(plan.name || 'Plano'), active: Boolean(plan.active) }));
      }
    } catch { /* em alguns PCs o CIM de energia não responde; o powercfg abaixo resolve */ }
    if (plans.length) return plans;
    // Alternativa: o próprio powercfg (lista independente do idioma; nomes conhecidos traduzidos pelo GUID).
    // Bytes crus: a saída vem na página de código do console (CP850), e lida como UTF-8 estragava os acentos ("M�ximo").
    const { stdout } = await execFileAsync(systemTool('powercfg'), ['/list'], { windowsHide: true, timeout: 10000, encoding: 'buffer' }).catch(() => ({ stdout: Buffer.alloc(0) }));
    return LabParsers.parseList(decodeConsole(stdout)).filter((plan) => GUID_PATTERN.test(plan.guid)).map((plan) => ({ ...plan, name: KNOWN_PLANS[plan.guid] || plan.name }));
  }

  registerIpcHandler('power:list', async () => (IS_LINUX ? linux.powerProfiles() : listPowerPlans()));

  registerIpcHandler('power:set', async (_event, guid) => {
    if (nx.labState.running) throw new Error('O laboratório está usando o plano de energia agora; espere ele terminar.');
    if (IS_LINUX) { await linux.setPowerProfile(String(guid)); return { ok: true, plans: await linux.powerProfiles() }; }
    const plans = await listPowerPlans();
    const target = plans.find((plan) => plan.guid === String(guid || '').toLowerCase());
    if (!target) throw new Error('Plano de energia não reconhecido.');
    await nx.copias.guardar({ origem: 'energia', plano: true });
    await execFileAsync(systemTool('powercfg'), ['/setactive', target.guid], { windowsHide: true, timeout: 10000 });
    return { ok: true, plans: await listPowerPlans() };
  });

  async function listStartupItems() {
    if (IS_LINUX) return linux.startupItems();
    if (process.platform !== 'win32') return [];
    const script = UTF8_PS + String.raw`$s=@(Get-CimInstance Win32_StartupCommand | ForEach-Object { [pscustomobject]@{ name = [string]$_.Name; command = [string]$_.Command; location = [string]$_.Location; user = [string]$_.User } }); ConvertTo-Json -InputObject $s -Compress`;
    const { stdout } = await runPowerShell(script, 12000);
    if (!stdout.trim()) return [];
    const parsed = JSON.parse(stdout);
    return (Array.isArray(parsed) ? parsed : [parsed]).map((item) => ({
      name: String(item.name || 'Programa').slice(0, 80),
      command: String(item.command || '').slice(0, 220),
      location: String(item.location || '').slice(0, 120),
      user: String(item.user || '').slice(0, 60)
    }));
  }
  registerIpcHandler('startup:list', listStartupItems);
  Object.assign(nx, { UTF8_PS, healthState, listPowerPlans, listStartupItems });
};
