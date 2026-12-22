using System.IO.MemoryMappedFiles;

namespace Nexo.SensorHost;

/*
 * O anel de sensores (0.11.18, item 53): 320 bytes de memória compartilhada com o app, no lugar de uma linha de JSON por
 * leitura. O app lê quando quer, sem conversa (native/shm copia; electron/shm-reader.cjs dá nome aos números).
 *
 *   0  u32  marca "NXR1"           12  u32  quantos números valem
 *   4  u32  versão do formato      16  f64  hora da leitura (ms desde 1970, UTC)
 *   8  u32  sequência (seqlock)    64  f64 × 32  os números; NaN é "não sei"
 *
 * A sequência fica ímpar durante a escrita; quem lê só aceita a cópia com a mesma sequência par antes e depois.
 */
internal sealed class ShmRing : IDisposable
{
    public const int Size = 320, Slots = 32, Zones = 8;
    /// <summary>Posição de cada número; a mesma ordem de CAMPOS em electron/shm-reader.cjs.</summary>
    public enum Slot { Cpu, Dpc, Intr, IntrSeg, Gpu, Gpu3d, VramDedMB, VramShrMB, FgPid, FgTelaCheia, Zonas, Zona0 }

    private const uint Magic = 0x3152584E, Format = 1; // "NXR1"
    private const int SequenceAt = 8, TimeAt = 16, ValuesAt = 64;

    private readonly MemoryMappedFile _file;
    private readonly MemoryMappedViewAccessor _view;
    private readonly double[] _values = new double[Slots];
    private uint _sequence;

    /// <summary>O nome vem do app, sorteado a cada abertura. CreateNew: nunca escreve no anel de outro programa.</summary>
    public ShmRing(string name)
    {
        _file = MemoryMappedFile.CreateNew(name, Size);
        _view = _file.CreateViewAccessor(0, Size);
        _view.Write(0, Magic);
        _view.Write(4, Format);
        _view.Write(12, (uint)Slots);
    }

    public static bool ValidName(string name) =>
        name.StartsWith(@"Local\NexoAnel-", StringComparison.Ordinal) && name.Length <= 64 && name.AsSpan(6).IndexOfAnyExcept(NameCharacters) < 0;

    private static readonly System.Buffers.SearchValues<char> NameCharacters =
        System.Buffers.SearchValues.Create("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-");

    public void Write(GpuPdhProbe counters, Janela? window)
    {
        Array.Fill(_values, double.NaN);
        counters.Collect();
        Set(Slot.Cpu, counters.CpuTime);
        Set(Slot.Dpc, counters.DpcTime);
        Set(Slot.Intr, counters.InterruptTime);
        Set(Slot.IntrSeg, counters.InterruptsPerSec);
        (double busiest, double d3) = counters.GpuTotal();
        Set(Slot.Gpu, busiest);
        Set(Slot.Gpu3d, d3);
        Set(Slot.VramDedMB, counters.GpuDedicatedBytes / (1024 * 1024));
        Set(Slot.VramShrMB, counters.GpuSharedBytes / (1024 * 1024));
        Set(Slot.FgPid, window?.Pid ?? 0);
        Set(Slot.FgTelaCheia, window?.Fullscreen == true ? 1 : 0);
        if (counters.ThermalZones() is { } zones)
        {
            Set(Slot.Zonas, Math.Min(zones.Count, Zones));
            for (int index = 0; index < Math.Min(zones.Count, Zones); index++) _values[(int)Slot.Zona0 + index] = zones[index];
        }
        Publish(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    }

    private void Set(Slot slot, double value) => _values[(int)slot] = value;

    private void Publish(double time)
    {
        _view.Write(SequenceAt, ++_sequence); // ímpar: escrevendo
        Thread.MemoryBarrier();
        _view.Write(TimeAt, time);
        _view.WriteArray(ValuesAt, _values, 0, Slots);
        Thread.MemoryBarrier();
        if (_sequence == uint.MaxValue) _sequence = 1; // 0 é "nunca escrito"
        _view.Write(SequenceAt, ++_sequence);
    }

    public void Dispose()
    {
        _view.Dispose();
        _file.Dispose();
    }
}
