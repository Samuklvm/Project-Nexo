using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Nexo.SensorHost;

/*
 * Contadores de desempenho do Windows pelo PDH (0.11.18, item 52), sem WMI e sem depender do idioma do sistema
 * (PdhAddEnglishCounterW). Contador que falha vira NaN (vai para o app como null, "não sei"), nunca 0.
 */
internal sealed partial class GpuPdhProbe : IDisposable
{
    private const uint FormatDouble = 0x200 | 0x8000; // PDH_FMT_DOUBLE | PDH_FMT_NOCAP100
    private const uint MoreData = 0x800007D2;

    private readonly nint _query;
    private readonly nint _gpuEngine, _gpuDedicated, _gpuShared, _programLocal, _programRemote, _cpu, _dpc, _interrupt, _interruptsPerSec, _zones, _zonesCoarse;

    public GpuPdhProbe()
    {
        if (PdhOpenQueryW(null, 0, out _query) != 0) _query = 0;
        _gpuEngine = Add(@"\GPU Engine(*)\Utilization Percentage");
        _gpuDedicated = Add(@"\GPU Adapter Memory(*)\Dedicated Usage");
        _gpuShared = Add(@"\GPU Adapter Memory(*)\Shared Usage");
        _programLocal = Add(@"\GPU Process Memory(*)\Local Usage");
        _programRemote = Add(@"\GPU Process Memory(*)\Non Local Usage");
        _cpu = Add(@"\Processor(_Total)\% Processor Time");
        _dpc = Add(@"\Processor(_Total)\% DPC Time");
        _interrupt = Add(@"\Processor(_Total)\% Interrupt Time");
        _interruptsPerSec = Add(@"\Processor(_Total)\Interrupts/sec");
        _zones = Add(@"\Thermal Zone Information(*)\High Precision Temperature");
        _zonesCoarse = Add(@"\Thermal Zone Information(*)\Temperature");
        Collect(); // os percentuais são a diferença entre duas coletas: esta é a primeira
    }

    /// <summary>Uma leitura avulsa de contadores que já são o valor de agora (tamanhos, não percentuais); NaN em quem não respondeu.</summary>
    public static double[] Agora(params string[] paths)
    {
        if (PdhOpenQueryW(null, 0, out nint query) != 0) return [.. paths.Select(_ => double.NaN)];
        nint[] counters = [.. paths.Select(path => PdhAddEnglishCounterW(query, path, 0, out nint counter) == 0 ? counter : 0)];
        _ = PdhCollectQueryData(query);
        double[] values = [.. counters.Select(Sum)];
        _ = PdhCloseQuery(query);
        return values;
    }

    /// <summary>Uma coleta nova de todos os contadores; as leituras abaixo usam a última.</summary>
    public void Collect()
    {
        if (_query != 0) _ = PdhCollectQueryData(_query);
    }

    public double CpuTime => Sum(_cpu);
    public double DpcTime => Sum(_dpc);
    public double InterruptTime => Sum(_interrupt);
    public double InterruptsPerSec => Sum(_interruptsPerSec);
    public double GpuDedicatedBytes => Sum(_gpuDedicated);
    public double GpuSharedBytes => Sum(_gpuShared);

    /// <summary>
    /// A memória de vídeo de um programa: dentro da placa e fora dela (na RAM, bem mais lenta), em bytes. O
    /// QueryVideoMemoryInfo só conta a de quem pergunta; estes contadores contam a de todos, sem abrir programa nenhum.
    /// </summary>
    public (double Local, double Remote) MemoryOf(int pid) => (SumOf(_programLocal, pid), SumOf(_programRemote, pid));

    /// <summary>
    /// Uso da placa por programa, como no Gerenciador de Tarefas: soma os motores do mesmo tipo e fica com o tipo mais
    /// ocupado. null quando o contador falhou (lista vazia é "ninguém usando a placa").
    /// </summary>
    public List<GpuUse>? GpuByProcess()
    {
        List<(string Name, double Value)>? engines = ReadAll(_gpuEngine);
        if (engines is null) return null;
        var totals = new Dictionary<int, Dictionary<string, double>>();
        foreach ((string name, double value) in engines)
        {
            if (value <= 0) continue;
            Match match = EngineName().Match(name);
            if (!match.Success || !int.TryParse(match.Groups[1].Value, out int pid)) continue;
            if (!totals.TryGetValue(pid, out Dictionary<string, double>? types)) totals[pid] = types = [];
            string type = match.Groups[2].Value;
            types[type] = types.GetValueOrDefault(type) + value;
        }
        return totals.Select(entry =>
        {
            KeyValuePair<string, double> busiest = entry.Value.MaxBy(type => type.Value);
            return new GpuUse(entry.Key, Math.Min(100, busiest.Value), busiest.Key, Math.Min(100, entry.Value.GetValueOrDefault("3D")));
        }).ToList();
    }

    /// <summary>
    /// A placa inteira, como a aba Desempenho do Gerenciador de Tarefas: soma os programas em cada motor e devolve o motor
    /// mais ocupado (e o 3D mais ocupado). NaN quando o contador falhou.
    /// </summary>
    public (double Busiest, double D3) GpuTotal()
    {
        List<(string Name, double Value)>? engines = ReadAll(_gpuEngine);
        if (engines is null) return (double.NaN, double.NaN);
        var totals = new Dictionary<string, double>();
        foreach ((string name, double value) in engines)
        {
            int engine = name.IndexOf("_luid_", StringComparison.Ordinal); // "pid_1234_luid_…_eng_0_engtype_3D"
            string key = engine < 0 ? name : name[engine..];
            totals[key] = totals.GetValueOrDefault(key) + value;
        }
        double Max(string suffix) => Math.Min(100, totals.Where(entry => entry.Key.EndsWith(suffix, StringComparison.Ordinal)).Select(entry => entry.Value).DefaultIfEmpty(0).Max());
        return (Max(""), Max("engtype_3D"));
    }

    /// <summary>
    /// Zonas de temperatura da placa-mãe em °C, sem administrador (o WMI de antes, MSAcpi_ThermalZoneTemperature, só
    /// responde com ele). Zona sem sensor de verdade marca 0 °C ou menos e sai da lista; null se não há contador.
    /// </summary>
    public List<double>? ThermalZones()
    {
        double divide = 10;
        List<(string Name, double Value)>? zones = ReadAll(_zones);
        if (zones is not { Count: > 0 }) (zones, divide) = (ReadAll(_zonesCoarse), 1); // Windows sem o contador de precisão
        return zones?.OrderBy(zone => zone.Name, StringComparer.Ordinal).Select(zone => Math.Round((zone.Value / divide) - 273.15, 1))
            .Where(celsius => celsius is > 5 and <= 125).ToList();
    }

    private nint Add(string path) => _query != 0 && PdhAddEnglishCounterW(_query, path, 0, out nint counter) == 0 ? counter : 0;

    /// <summary>Soma das instâncias de um contador, ou NaN se ele não respondeu.</summary>
    private static double Sum(nint counter) => ReadAll(counter) is { Count: > 0 } values ? values.Sum(item => item.Value) : double.NaN;

    /// <summary>Soma das instâncias de um programa ("pid_1234_luid_…"), ou NaN se ele não aparece.</summary>
    private static double SumOf(nint counter, int pid)
    {
        List<(string Name, double Value)>? mine = ReadAll(counter)?.FindAll(item => item.Name.StartsWith($"pid_{pid}_", StringComparison.Ordinal));
        return mine is { Count: > 0 } ? mine.Sum(item => item.Value) : double.NaN;
    }

    private static List<(string Name, double Value)>? ReadAll(nint counter)
    {
        if (counter == 0) return null;
        uint size = 0;
        if (PdhGetFormattedCounterArrayW(counter, FormatDouble, ref size, out _, 0) != MoreData || size == 0) return null;
        nint buffer = Marshal.AllocHGlobal((int)size);
        try
        {
            if (PdhGetFormattedCounterArrayW(counter, FormatDouble, ref size, out uint count, buffer) != 0) return null;
            var values = new List<(string, double)>((int)count);
            int step = Marshal.SizeOf<CounterItem>();
            for (int index = 0; index < count; index++)
            {
                var item = Marshal.PtrToStructure<CounterItem>(buffer + (index * step));
                // 0 e 1 são leituras válidas (PDH_CSTATUS_VALID_DATA e NEW_DATA); o resto é instância que acabou de sair.
                if (item.Status <= 1 && double.IsFinite(item.Value)) values.Add((Marshal.PtrToStringUni(item.Name) ?? "", item.Value));
            }
            return values;
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    public void Dispose()
    {
        if (_query != 0) _ = PdhCloseQuery(_query);
    }

    [GeneratedRegex(@"pid_(\d+)_.*engtype_(.+)$")]
    private static partial Regex EngineName();

    [StructLayout(LayoutKind.Sequential)]
    private struct CounterItem
    {
        public nint Name;
        public uint Status;
        public double Value;
    }

    [DllImport("pdh.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern uint PdhOpenQueryW(string? source, nint userData, out nint query);
    [DllImport("pdh.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern uint PdhAddEnglishCounterW(nint query, string path, nint userData, out nint counter);
    [DllImport("pdh.dll", ExactSpelling = true)]
    private static extern uint PdhCollectQueryData(nint query);
    [DllImport("pdh.dll", ExactSpelling = true)]
    private static extern uint PdhGetFormattedCounterArrayW(nint counter, uint format, ref uint bufferSize, out uint itemCount, nint buffer);
    [DllImport("pdh.dll", ExactSpelling = true)]
    private static extern uint PdhCloseQuery(nint query);
}

/** Uso da placa de vídeo por um programa: o tipo de motor mais ocupado e quanto disso é 3D. */
internal sealed record GpuUse(int Pid, double Util, string Engine, double D3);
