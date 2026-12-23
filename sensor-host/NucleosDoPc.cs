using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/// <summary>Um núcleo como o Windows o vê. Cache: o primeiro núcleo do grupo que divide o mesmo cache L3; Classe: quanto maior, mais rápido.</summary>
internal readonly record struct Nucleo(uint Id, int Grupo, int Logico, int Fisico, int Cache, int Classe, bool Parado);

/// <summary>O tamanho do cache L3 que começa neste núcleo.</summary>
internal readonly record struct Cache3(int Grupo, int Logico, long Bytes);

/*
 * Os núcleos do processador e em quais deles um programa roda de preferência (0.11.20, item 62). A preferência é a "leve"
 * do Windows (CPU Sets): ele ainda pode usar os outros núcleos se precisar, e ela acaba junto com o programa.
 */
internal static class NucleosDoPc
{
    private const uint PodeAjustarPouco = 0x2000; // PROCESS_SET_LIMITED_INFORMATION: não dá para ler nem mexer na memória dele
    private const int ComCache = 2;

    public static List<Nucleo> Ler()
    {
        _ = GetSystemCpuSetInformation(0, 0, out uint tamanho, 0, 0);
        var lista = new List<Nucleo>();
        if (tamanho == 0) return lista;
        nint onde = Marshal.AllocHGlobal((int)tamanho);
        try
        {
            if (!GetSystemCpuSetInformation(onde, tamanho, out tamanho, 0, 0)) return lista;
            for (nint item = onde; item < onde + (int)tamanho; item += Marshal.ReadInt32(item))
            {
                // SYSTEM_CPU_SET_INFORMATION: tamanho, tipo, Id, grupo, lógico, físico, cache, NUMA, classe, marcas.
                byte Campo(int posicao) => Marshal.ReadByte(item, posicao);
                lista.Add(new Nucleo((uint)Marshal.ReadInt32(item, 8), (ushort)Marshal.ReadInt16(item, 12), Campo(14), Campo(15), Campo(16), Campo(18), (Campo(19) & 1) != 0));
            }
            return lista;
        }
        finally { Marshal.FreeHGlobal(onde); }
    }

    public static List<Cache3> Caches()
    {
        uint tamanho = 0;
        _ = GetLogicalProcessorInformationEx(ComCache, 0, ref tamanho);
        var lista = new List<Cache3>();
        if (tamanho == 0) return lista;
        nint onde = Marshal.AllocHGlobal((int)tamanho);
        try
        {
            if (!GetLogicalProcessorInformationEx(ComCache, onde, ref tamanho)) return lista;
            for (nint item = onde; item < onde + (int)tamanho; item += Marshal.ReadInt32(item, 4))
            {
                // CACHE_RELATIONSHIP depois de 8 bytes: nível em 0, tamanho em 4, e a máscara do primeiro grupo em 32.
                if (Marshal.ReadByte(item, 8) != 3) continue;
                ulong mascara = (ulong)Marshal.ReadInt64(item, 40);
                lista.Add(new Cache3((ushort)Marshal.ReadInt16(item, 48), System.Numerics.BitOperations.TrailingZeroCount(mascara), (uint)Marshal.ReadInt32(item, 12)));
            }
            return lista;
        }
        finally { Marshal.FreeHGlobal(onde); }
    }

    /// <summary>0 se deu certo, ou o código do Windows (5: o programa não deixa). Sem núcleos, tira a preferência.</summary>
    public static int Preferir(int pid, uint[] ids)
    {
        nint programa = OpenProcess(PodeAjustarPouco, false, pid);
        if (programa == 0) return Marshal.GetLastPInvokeError();
        try { return SetProcessDefaultCpuSets(programa, ids.Length == 0 ? null : ids, (uint)ids.Length) ? 0 : Marshal.GetLastPInvokeError(); }
        finally { _ = CloseHandle(programa); }
    }

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool GetSystemCpuSetInformation(nint data, uint size, out uint needed, nint process, uint flags);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool GetLogicalProcessorInformationEx(int relation, nint data, ref uint size);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern nint OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool SetProcessDefaultCpuSets(nint process, uint[]? ids, uint count);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
}
