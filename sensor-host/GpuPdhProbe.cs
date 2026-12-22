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
    private readonly nint _gpuEngine, _gpuDedicated, _gpuShared, _dpc, _interrupt, _interruptsPerSec;

    public GpuPdhProbe()
    {
        if (PdhOpenQueryW(null, 0, out _query) != 0) _query = 0;
        _gpuEngine = Add(@"\GPU Engine(*)\Utilization Percentage");
        _gpuDedicated = Add(@"\GPU Adapter Memory(*)\Dedicated Usage");
        _gpuShared = Add(@"\GPU Adapter Memory(*)\Shared Usage");
        _dpc = Add(@"\Processor(_Total)\% DPC Time");
        _interrupt = Add(@"\Processor(_Total)\% Interrupt Time");
        _interruptsPerSec = Add(@"\Processor(_Total)\Interrupts/sec");
        Collect(); // os percentuais são a diferença entre duas coletas: esta é a primeira
    }

    /// <summary>Uma coleta nova de todos os contadores; as leituras abaixo usam a última.</summary>
    public void Collect()
    {
        if (_query != 0) _ = PdhCollectQueryData(_query);
    }

    public double DpcTime => Sum(_dpc);
    public double InterruptTime => Sum(_interrupt);
    public double InterruptsPerSec => Sum(_interruptsPerSec);
    public double GpuDedicatedBytes => Sum(_gpuDedicated);
    public double GpuSharedBytes => Sum(_gpuShared);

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

    private nint Add(string path) => _query != 0 && PdhAddEnglishCounterW(_query, path, 0, out nint counter) == 0 ? counter : 0;

    /// <summary>Soma das instâncias de um contador, ou NaN se ele não respondeu.</summary>
    private double Sum(nint counter) => ReadAll(counter) is { Count: > 0 } values ? values.Sum(item => item.Value) : double.NaN;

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
