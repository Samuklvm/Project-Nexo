/*
 * Sonda de sessão: o coletor do Nexo (win-events-s1.cjs; sem ele, um único PowerShell residente) que, a cada poucos
 * segundos, informa
 *  - o programa em primeiro plano (para detectar jogos),
 *  - os programas que mais usaram CPU,
 *  - o uso de GPU por programa (contador oficial do Windows, via CIM, independente de idioma): como o Gerenciador de
 *    Tarefas, soma os motores do MESMO tipo (3D, cópia, vídeo…) e fica com o tipo mais ocupado — antes somava todos
 *    os motores e cortava em 100% (três motores a 40% viravam "placa lotada"); a consulta de GPU roda a cada 8 s;
 *  - se a janela em primeiro plano está em tela cheia (jogo com o caminho protegido por anticheat);
 *  - quais programas que desenham por cima do jogo estão abertos (src/tela.js);
 *  - o custo da própria sonda (acima de 0,5% ela passa a olhar menos vezes, src/ritmo-da-sonda.js): o coletor, ou o PowerShell E o serviço WMI (WmiPrvSE) que responde às consultas dele.
 * O CAMINHO do executável é usado só aqui, para classificar o jogo, e NUNCA sai do processo principal.
 */
const { spawn } = require('child_process');
const os = require('os');
const Session = require('../src/session.js');
const { PROCESSOS_POR_CIMA } = require('../src/tela.js');
const Ritmo = require('../src/ritmo-da-sonda.js');
const { abrirFonte } = require('./sonda-fonte.cjs');
const { t } = require('../src/i18n.js');

/** O detector do primeiro plano (janela ativa, processo dono e tela cheia): o mesmo na sonda e na consulta única. */
const FG_TYPE = String.raw`Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NexoFg {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  public static bool IsFullscreen(IntPtr hWnd) {
    RECT r;
    if (hWnd == IntPtr.Zero || !GetWindowRect(hWnd, out r)) return false;
    MONITORINFO mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(MonitorFromWindow(hWnd, 2), ref mi)) return false;
    return r.L <= mi.rcMonitor.L && r.T <= mi.rcMonitor.T && r.R >= mi.rcMonitor.R && r.B >= mi.rcMonitor.B;
  }
}
'@`;

const PROBE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
${FG_TYPE}
$cores = [Math]::Max(1, [Environment]::ProcessorCount)
$prev = @{}
$prevSelf = 0.0
$prevTime = [DateTime]::UtcNow
$tick = 0
$gpu = @()
$sys = @{}
$dwmGpu = $null
$porCima = @(${PROCESSOS_POR_CIMA.map((nome) => `'${nome}'`).join(', ')})
$passos = @(${Ritmo.PASSOS.join(', ')})
$passo = 0
$media = 0.0
while ($true) {
  try {
    $tick += 1
    $fgPid = [uint32]0
    $hwnd = [NexoFg]::GetForegroundWindow()
    [void][NexoFg]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
    $now = [DateTime]::UtcNow
    $dt = ($now - $prevTime).TotalSeconds
    if ($dt -le 0) { $dt = 1 }
    $procs = @(Get-Process)
    $cur = @{}
    $list = @()
    $wmi = 0.0
    $dwmCpu = $null
    foreach ($p in $procs) {
      $cpu = 0.0
      try { $cpu = [double]$p.CPU } catch {}
      $id = [int]$p.Id
      $cur[$id] = $cpu
      if ($prev.ContainsKey($id)) {
        $pct = ($cpu - $prev[$id]) * 100 / ($dt * $cores)
        if ($p.ProcessName -eq 'dwm') { $dwmCpu = [Math]::Round([Math]::Max(0, $pct), 1) }
        if ($p.ProcessName -eq 'WmiPrvSE') { if ($pct -gt 0) { $wmi += $pct } }
        elseif ($pct -gt 0.5) { $list += [pscustomobject]@{ pid = $id; name = [string]$p.ProcessName; cpu = [Math]::Round($pct, 1) } }
      }
    }
    $prev = $cur
    $prevTime = $now
    $top = @($list | Sort-Object cpu -Descending | Select-Object -First 5)
    $fg = $null
    if ($fgPid -gt 0) {
      $fp = $procs | Where-Object { $_.Id -eq $fgPid } | Select-Object -First 1
      if ($fp) {
        $path = $null
        try { $path = $fp.Path } catch {}
        $full = $false
        try { $full = [NexoFg]::IsFullscreen($hwnd) } catch {}
        $fg = [pscustomobject]@{ pid = [int]$fgPid; name = [string]$fp.ProcessName; path = $path; fullscreen = [bool]$full }
      }
    }
    if ($tick % 2 -eq 1) {
      $gpu = @()
      $dwmGpu = 0.0
      try {
        $engines = @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop | Where-Object { $_.UtilizationPercentage -gt 0 })
        # Como o Gerenciador de Tarefas: soma por (programa, tipo de motor) e fica com o tipo mais ocupado.
        $by = @{}
        foreach ($e in $engines) {
          if ($e.Name -match 'pid_(\d+)_.*engtype_(.+)$') {
            $k = [int]$Matches[1]
            $type = [string]$Matches[2]
            if (-not $by.ContainsKey($k)) { $by[$k] = @{} }
            if (-not $by[$k].ContainsKey($type)) { $by[$k][$type] = 0.0 }
            $by[$k][$type] += [double]$e.UtilizationPercentage
          }
        }
        foreach ($k in $by.Keys) {
          $best = 0.0; $bestType = ''; $d3 = 0.0
          foreach ($t in $by[$k].Keys) { $v = $by[$k][$t]; if ($v -gt $best) { $best = $v; $bestType = $t }; if ($t -eq '3D') { $d3 = $v } }
          $nm = ($procs | Where-Object { $_.Id -eq $k } | Select-Object -First 1).ProcessName
          if ($nm -eq 'dwm') { $dwmGpu = [Math]::Round([Math]::Min(100, $best), 1) }
          $gpu += [pscustomobject]@{ pid = $k; name = [string]$nm; util = [Math]::Round([Math]::Min(100, $best), 1); engine = $bestType; d3 = [Math]::Round([Math]::Min(100, $d3), 1) }
        }
        $gpu = @($gpu | Sort-Object util -Descending | Select-Object -First 5)
      } catch {
        # Contador da GPU falhou: null (desconhecido), nunca 0 nem a lista da leitura anterior.
        $gpu = $null; $dwmGpu = $null
      }
    }
    # Caixa-preta (0.11.16), a cada 12 s: tempo de DPC e de interrupção, interrupções por segundo e a memória da placa
    # de vídeo (dedicada e compartilhada). Contadores oficiais via CIM, independentes de idioma.
    if ($tick % 3 -eq 1) {
      # Falha no CIM: os campos viram null (nunca o valor velho de 12 s atrás) e staleSince marca desde quando.
      $failed = $false
      try {
        $pr = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -ErrorAction Stop
        $sys.dpc = [double]$pr.PercentDPCTime; $sys.intr = [double]$pr.PercentInterruptTime; $sys.intrSeg = [double]$pr.InterruptsPersec
      } catch { $sys.dpc = $null; $sys.intr = $null; $sys.intrSeg = $null; $failed = $true }
      try {
        $ded = 0.0; $shr = 0.0
        foreach ($m in @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction Stop)) { $ded += [double]$m.DedicatedUsage; $shr += [double]$m.SharedUsage }
        $sys.vramDedMB = [Math]::Round($ded / 1MB); $sys.vramShrMB = [Math]::Round($shr / 1MB)
      } catch { $sys.vramDedMB = $null; $sys.vramShrMB = $null; $failed = $true }
      if ($failed) { if (-not $sys.staleSince) { $sys.staleSince = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } }
      else { $sys.staleSince = $null }
    }
    $me = Get-Process -Id $PID
    $selfNow = 0.0
    try { $selfNow = [double]$me.CPU } catch {}
    $selfPct = 0.0
    if ($prevSelf -gt 0) { $selfPct = ($selfNow - $prevSelf) * 100 / ($dt * $cores) }
    $prevSelf = $selfNow
    $self = [pscustomobject]@{ cpu = [Math]::Round($selfPct, 2); wmi = [Math]::Round($wmi, 2); memMB = [Math]::Round($me.WorkingSet64 / 1MB, 1) }
    $out = [pscustomobject]@{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); fg = $fg; cpu = $top; gpu = $gpu; self = $self; sys = $sys; dwm = @{ cpu = $dwmCpu; gpu = $dwmGpu }; camadas = @($procs | Where-Object { $porCima -contains $_.ProcessName } | ForEach-Object { [string]$_.ProcessName } | Select-Object -Unique) }
    $media += ${Ritmo.PESO} * ($selfPct + $wmi - $media)
    if ($media -gt ${Ritmo.TETO} -and $passo -lt $passos.Count - 1) { $passo += 1; $media = ${Ritmo.TETO / 2} }
    elseif ($media -lt ${Ritmo.FOLGA} -and $passo -gt 0) { $passo -= 1; $media = ${Ritmo.TETO / 2} }
    [Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 4 -Compress))
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine('{"error":"probe"}')
  }
  Start-Sleep -Seconds $passos[$passo]
}
`;

/** Consulta única do primeiro plano, com o mesmo detector da sonda (o Cortex pergunta "tem jogo aberto?" com o PC parado). */
const FOREGROUND_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
${FG_TYPE}
$fgPid = [uint32]0
$hwnd = [NexoFg]::GetForegroundWindow()
[void][NexoFg]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
$fg = $null
if ($fgPid -gt 0) {
  $fp = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
  if ($fp) {
    $path = $null
    try { $path = $fp.Path } catch {}
    $full = $false
    try { $full = [NexoFg]::IsFullscreen($hwnd) } catch {}
    $fg = [pscustomobject]@{ pid = [int]$fgPid; name = [string]$fp.ProcessName; path = $path; fullscreen = [bool]$full }
  }
}
[Console]::Out.WriteLine((@{ fg = $fg } | ConvertTo-Json -Compress))
`;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const text = (value, limit = 60) => String(value ?? '').slice(0, limit);
const asList = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []);

const maybe = (value, max) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : clamp(Number(value), 0, max));
function sysOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = { dpc: maybe(raw.dpc, 100), intr: maybe(raw.intr, 100), intrSeg: maybe(raw.intrSeg, 1e7), vramDedMB: maybe(raw.vramDedMB, 1e6), vramShrMB: maybe(raw.vramShrMB, 1e6) };
  const gpu = maybe(raw.gpu, 100); // o uso da placa inteira: no Linux ninguém conta por programa
  if (gpu !== null) out.gpu = gpu;
  // Só do programa da frente: dentro da placa e fora dela, na RAM (o coletor do Nexo conta; o PowerShell não).
  for (const campo of ['vramJogoMB', 'vramForaMB']) { const mb = maybe(raw[campo], 1e6); if (mb !== null) out[campo] = mb; }
  // staleSince: desde quando o Windows parou de responder aos contadores (os campos que falharam vêm null).
  const staleSince = Number.isFinite(Number(raw.staleSince)) && Number(raw.staleSince) > 0 ? Number(raw.staleSince) : null;
  if (staleSince) return { ...out, staleSince };
  return Object.values(out).some((v) => v !== null) ? out : null;
}
/** Sanitiza a leitura bruta e acrescenta a classificação de jogo. Remove o caminho do executável. */
function normalizeProbe(raw, match = () => null) {
  if (!raw || typeof raw !== 'object' || raw.error) return null;
  const foreground = raw.fg && raw.fg.name ? raw.fg : null;
  const libraryGame = foreground ? match(foreground.path) || (!foreground.path ? match.byName?.(foreground.name) || null : null) : null;
  const classification = libraryGame ? (libraryGame.kind === 'app' ? { isGame: false, reason: t('sonda.programaSuaBibliotecaNaoJogo') } : { isGame: true, reason: t('sonda.jogoSuaBiblioteca') }) : foreground ? Session.classifyForeground({ name: foreground.name, path: foreground.path, fullscreen: foreground.fullscreen === true }) : null;
  return {
    t: Number.isFinite(raw.t) ? raw.t : Date.now(),
    fg: foreground ? { pid: Number(foreground.pid) || 0, name: text(foreground.name), isGame: classification.isGame, reason: classification.reason, gameId: libraryGame?.id || null, gameName: libraryGame ? text(libraryGame.name, 80) : null, fullscreen: foreground.fullscreen === true } : null,
    cpu: asList(raw.cpu).slice(0, 5).map((item) => ({ pid: Number(item.pid) || 0, name: text(item.name), cpu: clamp(Number(item.cpu) || 0, 0, 100) })),
    // null: o contador da GPU falhou nesta leitura (desconhecido); [] é "nenhum programa usando a GPU".
    gpu: raw.gpu === null ? null : asList(raw.gpu).slice(0, 5).map((item) => ({ pid: Number(item.pid) || 0, name: text(item.name), util: clamp(Number(item.util) || 0, 0, 100), engine: /^[\w ]{1,20}$/.test(String(item.engine || '')) ? String(item.engine) : null, d3: Number.isFinite(Number(item.d3)) ? clamp(Number(item.d3), 0, 100) : null })),
    camadas: asList(raw.camadas).map((nome) => text(nome).toLowerCase()).filter((nome) => PROCESSOS_POR_CIMA.includes(nome)).slice(0, PROCESSOS_POR_CIMA.length),
    // Caixa-preta (0.11.16): DPC/interrupções, memória da placa e o compositor (DWM), quando o Windows informa.
    sys: sysOf(raw.sys),
    dwm: raw.dwm && typeof raw.dwm === 'object' ? { cpu: maybe(raw.dwm.cpu, 100), gpu: maybe(raw.dwm.gpu, 100) } : null,
    // Custo da sonda = o PowerShell dela + o serviço WMI que responde às consultas dela.
    self: raw.self ? { cpu: clamp((Number(raw.self.cpu) || 0) + (Number(raw.self.wmi) || 0), 0, 100), shell: clamp(Number(raw.self.cpu) || 0, 0, 100), wmi: clamp(Number(raw.self.wmi) || 0, 0, 100), memMB: clamp(Number(raw.self.memMB) || 0, 0, 4096) } : null
  };
}

function createProbe({ spawnFn = spawn, eventos = null, emit = () => {}, platform = process.platform, match = () => null } = {}) {
  let child = null;
  const waiters = new Set();

  function stop() {
    child?.fechar();
    child = null;
    return { ok: true };
  }

  function start() {
    if (child) return { ok: true };
    if (platform !== 'win32') return { ok: false, reason: t('sonda.sondaSoExisteWindows') };
    const aoLer = (lida) => {
      const sample = normalizeProbe(lida, match);
      if (!sample) return;
      emit(sample);
      for (const waiter of [...waiters]) waiter(sample);
    };
    const spawned = abrirFonte({ eventos, spawnFn, script: PROBE_SCRIPT, sonda: true, aoLer, aoSair: () => { if (child === spawned) child = null; } });
    child = spawned;
    return { ok: true };
  }

  /** Autodiagnóstico: espera a primeira leitura. Devolve o que foi lido ou o motivo da falha. */
  function test(timeoutMs = 20000) {
    const startedHere = !child;
    const started = start();
    if (!started.ok) return Promise.resolve({ ok: false, reason: started.reason });
    return new Promise((resolve) => {
      const finish = (result) => { clearTimeout(timer); waiters.delete(onSample); if (startedHere) { stop(); } resolve(result); };
      const onSample = (sample) => finish({ ok: true, sample });
      const timer = setTimeout(() => finish({ ok: false, reason: t('sonda.sondaNaoRespondeuTempoWindows') }), timeoutMs);
      waiters.add(onSample);
    });
  }

  return { start, stop, test, isRunning: () => child !== null, pid: () => child?.pid() || null };
}

/** Sonda do Linux, toda em Node: primeiro plano (xprop), CPU por programa (/proc) e o custo do próprio Nexo. GPU por programa não tem fonte padrão no Linux. */
function createLinuxProbe({ linux, anel = null, emit = () => {}, match = () => null, now = Date.now, custo = process.cpuUsage }) {
  let timer = null;
  let ritmo = Ritmo.createRitmo();
  let previous = null;
  let previousAt = 0;
  let generation = 0;
  let busy = false;
  const waiters = new Set();
  /* Geração (A22): leitura que termina depois de parar não é emitida nem vira base da próxima; nunca duas ao mesmo tempo. */
  async function tick() {
    if (busy) return;
    busy = true;
    const mine = generation;
    const antes = custo();
    const desde = now();
    try { await tickBody(mine); } finally { busy = false; }
    // O processador que o Nexo gastou enquanto lia, espalhado pelo intervalo até a próxima leitura.
    const { user, system } = custo(antes);
    const intervalo = Math.max(ritmo.segundos() * 1000, now() - desde);
    const antigo = ritmo.segundos();
    if (ritmo.anotar((user + system) / 10 / intervalo / Math.max(1, os.cpus().length)) !== antigo && timer && mine === generation) agendar();
  }
  async function tickBody(mine) {
    const [fg, snapshot, sys] = await Promise.all([linux.foreground().catch(() => null), linux.processSample(), anel?.ler().catch(() => null)]);
    if (mine !== generation || !timer) return;
    const at = now();
    const cores = Math.max(1, os.cpus().length);
    const cpu = [];
    if (previous) {
      const seconds = Math.max(0.5, (at - previousAt) / 1000);
      for (const proc of snapshot.values()) {
        const prev = previous.get(proc.pid);
        if (!prev) continue;
        const pct = ((proc.ticks - prev.ticks) / 100 / seconds / cores) * 100;
        if (pct > 0.5) cpu.push({ pid: proc.pid, name: proc.name, cpu: Math.round(pct * 10) / 10 });
      }
    }
    previous = snapshot; previousAt = at;
    const memory = process.memoryUsage().rss / 1048576;
    const sample = normalizeProbe({ t: at, fg, cpu: cpu.toSorted((a, b) => b.cpu - a.cpu).slice(0, 5), gpu: [], sys, camadas: [...snapshot.values()].map((proc) => proc.name), self: { cpu: 0, memMB: Math.round(memory) } }, match);
    if (!sample) return;
    emit(sample);
    for (const waiter of [...waiters]) waiter(sample);
  }
  function agendar() { clearInterval(timer); timer = setInterval(() => { tick().catch(() => {}); }, ritmo.segundos() * 1000); }
  function start() { if (!timer) { generation += 1; ritmo = Ritmo.createRitmo(); agendar(); tick().catch(() => {}); } return { ok: true }; }
  function stop() { generation += 1; clearInterval(timer); timer = null; previous = null; return { ok: true }; }
  function test(timeoutMs = 12000) {
    const startedHere = !timer;
    start();
    return new Promise((resolve) => {
      const finish = (result) => { clearTimeout(limit); waiters.delete(onSample); if (startedHere) { stop(); } resolve(result); };
      const onSample = (sample) => { if (sample.cpu.length || sample.fg || previous) finish({ ok: true, sample }); };
      const limit = setTimeout(() => finish({ ok: false, reason: t('sonda.sondaNaoRespondeuTempo') }), timeoutMs);
      waiters.add(onSample);
    });
  }
  return { start, stop, test, isRunning: () => Boolean(timer) };
}

/**
 * Tem jogo em primeiro plano? Mesma classificação da sonda (biblioteca de jogos primeiro, depois NexoSession).
 * null = não deu para saber (sem leitura, erro, ou nenhuma janela visível — no Wayland puro o sistema não revela).
 */
function foregroundIsGame(raw, match = () => null, learn = null) {
  const sample = raw && typeof raw === 'object' ? normalizeProbe({ ...raw, t: 0 }, match) : null;
  if (sample && sample.fg && sample.fg.isGame === true && sample.fg.name && typeof learn === 'function') { try { learn(sample.fg.name); } catch { /* aprender é opcional */ } }
  return sample && sample.fg ? sample.fg.isGame === true : null;
}

module.exports = { createProbe, createLinuxProbe, normalizeProbe, foregroundIsGame, PROBE_SCRIPT, FOREGROUND_SCRIPT };
