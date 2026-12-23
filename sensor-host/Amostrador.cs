namespace Nexo.SensorHost;

/*
 * A leitura completa da sonda de sessão, no mesmo formato que a sonda em PowerShell mandava (electron/probe.cjs):
 * primeiro plano, os 5 programas que mais usaram processador e placa de vídeo, interrupções, memória da placa, o
 * compositor (DWM) e o custo do próprio coletor.
 */
internal sealed class Amostrador : IDisposable
{
    private const int Maiores = 5;
    private const double MB = 1024 * 1024;

    private readonly GpuPdhProbe _counters = new();
    private Dictionary<int, Processo> _antes = Processos.Ler().ToDictionary(process => process.Pid);
    private long _antesEm = Environment.TickCount64;
    private long? _semRespostaDesde;

    public object Ler()
    {
        _counters.Collect();
        List<Processo> agora = Processos.Ler();
        long tick = Environment.TickCount64;
        double capacidade = Math.Max(1, tick - _antesEm) * TimeSpan.TicksPerMillisecond * (double)Environment.ProcessorCount;
        var uso = new Dictionary<int, double>();
        foreach (Processo process in agora)
            if (_antes.TryGetValue(process.Pid, out Processo before) && before.StartedAt == process.StartedAt)
                uso[process.Pid] = Math.Max(0, (process.CpuTicks - before.CpuTicks) * 100 / capacidade);
        Dictionary<int, Processo> porPid = agora.ToDictionary(process => process.Pid);
        _antes = porPid;
        _antesEm = tick;

        List<GpuUse>? gpu = _counters.GpuByProcess();
        int dwm = agora.FirstOrDefault(process => process.Name.Equals("dwm", StringComparison.OrdinalIgnoreCase)).Pid;
        Processo eu = porPid.GetValueOrDefault(Environment.ProcessId);
        Janela? fg = PrimeiroPlano.Ler();
        return new
        {
            K = "sonda",
            T = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            Fg = fg,
            Cpu = uso.Where(entry => entry.Value > 0.5).OrderByDescending(entry => entry.Value).Take(Maiores)
                .Select(entry => new { Pid = entry.Key, porPid[entry.Key].Name, Cpu = Math.Round(entry.Value, 1) }),
            Gpu = gpu?.OrderByDescending(use => use.Util).Take(Maiores)
                .Select(use => new { use.Pid, Name = porPid.GetValueOrDefault(use.Pid).Name ?? "", Util = Math.Round(use.Util, 1), use.Engine, D3 = Math.Round(use.D3, 1) }),
            Self = new { Cpu = Math.Round(uso.GetValueOrDefault(Environment.ProcessId), 2), Wmi = 0, MemMB = Math.Round(eu.WorkingSet / MB, 1) },
            Sys = Sistema(fg),
            Dwm = new
            {
                Cpu = uso.TryGetValue(dwm, out double dwmCpu) ? Math.Round(dwmCpu, 1) : (double?)null,
                Gpu = gpu is null ? null : Math.Round(gpu.FirstOrDefault(use => use.Pid == dwm)?.Util ?? 0, 1) as double?
            }
        };
    }

    /// <summary>Interrupções e memória da placa; staleSince diz desde quando algum contador não responde.</summary>
    private object Sistema(Janela? fg)
    {
        (double dentro, double fora) = fg is null ? (double.NaN, double.NaN) : _counters.MemoryOf(fg.Pid);
        double? dpc = Numero(_counters.DpcTime), intr = Numero(_counters.InterruptTime), porSegundo = Numero(_counters.InterruptsPerSec);
        double? dedicada = Numero(_counters.GpuDedicatedBytes / MB), compartilhada = Numero(_counters.GpuSharedBytes / MB);
        bool falhou = dpc is null || intr is null || porSegundo is null || dedicada is null || compartilhada is null;
        _semRespostaDesde = falhou ? _semRespostaDesde ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() : null;
        return new { Dpc = dpc, Intr = intr, IntrSeg = porSegundo, VramDedMB = dedicada, VramShrMB = compartilhada, VramJogoMB = Numero(dentro / MB), VramForaMB = Numero(fora / MB), StaleSince = _semRespostaDesde };
    }

    /// <summary>NaN (o contador falhou) vira null: o JSON não tem NaN e o app lê null como "não sei".</summary>
    private static double? Numero(double value) => double.IsFinite(value) ? Math.Round(value, 2) : null;

    public void Dispose() => _counters.Dispose();
}
