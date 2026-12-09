'use strict';
/*
 * "Quem está usando mais agora" no Windows (0.11.16, item 36). Antes, um PowerShell fazia tudo (Get-Process duas
 * vezes, objetos, Group-Object, Sort-Object, ConvertTo-Json): ~1,8 s de processador justamente quando o PC já estava
 * pesado (é quando a tela pede essa lista), e o Nexo aparecia "travado por 2 s" no registro. Agora o PowerShell só lê os
 * números crus, em prioridade baixa, e a conta (porcentagem, soma por programa, ordem) é feita aqui, em microssegundos.
 * Duas telas pedindo ao mesmo tempo dividem a mesma leitura, e uma leitura de menos de 3 s é reaproveitada.
 */
const SCRIPT = [
  "try { [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch {}",
  '$first = @{}',
  'foreach ($p in [System.Diagnostics.Process]::GetProcesses()) { try { $first[$p.Id] = [long]$p.TotalProcessorTime.TotalMilliseconds } catch {} }',
  '$watch = [System.Diagnostics.Stopwatch]::StartNew()',
  'Start-Sleep -Milliseconds 1000',
  '$out = New-Object System.Text.StringBuilder',
  'foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {',
  '  $cpu = -1; try { $cpu = [long]$p.TotalProcessorTime.TotalMilliseconds } catch {}',
  '  $before = -1; if ($first.ContainsKey($p.Id)) { $before = $first[$p.Id] }',
  '  $mem = 0; try { $mem = [long]$p.WorkingSet64 } catch {}',
  '  [void]$out.Append([string]$p.Id + "`t" + $p.ProcessName + "`t" + [string]$before + "`t" + [string]$cpu + "`t" + [string]$mem + "`n")',
  '}',
  '[Console]::Out.Write("@" + [string][long]$watch.ElapsedMilliseconds + "`t" + [string][Environment]::ProcessorCount + "`n" + $out.ToString())'
].join('\n');

/** Texto do SCRIPT → { byCpu, byMemory, programsByCpu, programsByMemory } (o mesmo formato de antes). */
function parse(text, totalMemBytes = 0) {
  const lines = String(text || '').split(/\r?\n/).filter(Boolean);
  const head = lines[0] && lines[0].startsWith('@') ? lines.shift().slice(1).split('\t') : [];
  const elapsed = Math.max(1, Number(head[0]) || 1000);
  const cpus = Math.max(1, Number(head[1]) || 1);
  const round = (v) => Math.round(v * 10) / 10;
  const pct = (bytes) => (totalMemBytes ? Math.round((bytes / totalMemBytes) * 100) : 0);
  const samples = [];
  for (const line of lines) {
    const [id, name, before, after, mem] = line.split('\t');
    const processId = Number(id);
    if (!Number.isInteger(processId) || !name) continue;
    const b = Number(before);
    const a = Number(after);
    const cpuPercent = b >= 0 && a >= 0 ? round(Math.max(0, ((a - b) / elapsed) * 100 / cpus)) : 0;
    const memoryBytes = Math.max(0, Number(mem) || 0);
    samples.push({ processId, name: String(name).slice(0, 120), cpuPercent, memoryBytes, memoryPercent: pct(memoryBytes) });
  }
  // Programas: todos os processos com o mesmo nome somados (o Chrome e o Discord abrem dezenas).
  const byName = new Map();
  for (const s of samples) {
    const g = byName.get(s.name) || { processId: 0, name: s.name, count: 0, cpuPercent: 0, memoryBytes: 0 };
    g.count += 1;
    g.cpuPercent += s.cpuPercent;
    g.memoryBytes += s.memoryBytes;
    byName.set(s.name, g);
  }
  const programs = [...byName.values()].map((g) => ({ ...g, cpuPercent: round(g.cpuPercent), memoryPercent: pct(g.memoryBytes) }));
  const top = (list, key, n) => [...list].sort((x, y) => y[key] - x[key] || x.name.localeCompare(y.name)).slice(0, n);
  return { byCpu: top(samples, 'cpuPercent', 5), byMemory: top(samples, 'memoryBytes', 5), programsByCpu: top(programs, 'cpuPercent', 8), programsByMemory: top(programs, 'memoryBytes', 8) };
}

/** Leitura com fila única e reaproveitamento curto. run(script, timeoutMs) → stdout (texto). */
function createTopProcesses({ run, totalMem = () => 0, now = Date.now, reuseMs = 3000 }) {
  let inflight = null;
  let last = null;
  return function topProcesses() {
    if (last && now() - last.at < reuseMs) return Promise.resolve(last.value);
    if (inflight) return inflight;
    inflight = Promise.resolve()
      .then(() => run(SCRIPT, 15000))
      .then((stdout) => {
        const value = parse(stdout, totalMem());
        last = { at: now(), value };
        return value;
      })
      .finally(() => { inflight = null; });
    return inflight;
  };
}

module.exports = { SCRIPT, parse, createTopProcesses };
