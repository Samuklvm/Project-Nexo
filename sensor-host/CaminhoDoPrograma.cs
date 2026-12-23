using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * O caminho de um programa sem abri-lo (v0.11.20, item 16). Durante um jogo o coletor olha a janela da frente o tempo todo,
 * e um anti-cheat pode estranhar quem abre o processo do jogo: aqui quem responde é a lista do próprio Windows.
 */
internal static class CaminhoDoPrograma
{
    private const int NomePeloPid = 88; // SystemProcessIdInformation
    private const int MaxBytes = 2048;
    private static readonly Lock Trava = new();
    private static Dictionary<string, string> _unidades = [];

    /// <summary>"C:\Jogos\jogo.exe", ou null se o Windows não disse.</summary>
    public static string? Ler(uint pid)
    {
        nint texto = Marshal.AllocHGlobal(MaxBytes);
        try
        {
            var pedido = new Pedido { Pid = (nint)pid, Nome = new Texto { Maximo = MaxBytes, Onde = texto } };
            if (NtQuerySystemInformation(NomePeloPid, ref pedido, Marshal.SizeOf<Pedido>(), out _) != 0 || pedido.Nome.Bytes == 0) return null;
            return ComLetra(Marshal.PtrToStringUni(texto, pedido.Nome.Bytes / 2));
        }
        finally { Marshal.FreeHGlobal(texto); }
    }

    /// <summary>O Windows responde "\Device\HarddiskVolume3\Jogos\jogo.exe": troca o começo pela letra da unidade.</summary>
    private static string? ComLetra(string caminho)
    {
        lock (Trava)
        {
            string? pronto = Trocar(caminho);
            if (pronto is not null) return pronto;
            _unidades = Unidades(); // um disco que chegou depois
            return Trocar(caminho);
        }
    }

    private static string? Trocar(string caminho)
    {
        foreach ((string volume, string letra) in _unidades)
            if (caminho.StartsWith(volume, StringComparison.OrdinalIgnoreCase)) return letra + caminho[(volume.Length - 1)..];
        return null;
    }

    private static Dictionary<string, string> Unidades()
    {
        var unidades = new Dictionary<string, string>();
        var nome = new char[512];
        for (char letra = 'A'; letra <= 'Z'; letra++)
        {
            uint tamanho = QueryDosDeviceW($"{letra}:", nome, (uint)nome.Length);
            if (tamanho > 0) unidades[new string(nome, 0, Array.IndexOf(nome, '\0')) + '\\'] = $"{letra}:";
        }
        return unidades;
    }

    [StructLayout(LayoutKind.Sequential)] private struct Texto { public ushort Bytes, Maximo; public nint Onde; }
    [StructLayout(LayoutKind.Sequential)] private struct Pedido { public nint Pid; public Texto Nome; }

    [DllImport("ntdll.dll", ExactSpelling = true)] private static extern int NtQuerySystemInformation(int what, ref Pedido data, int size, out int needed);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern uint QueryDosDeviceW(string device, [Out] char[] target, uint size);
}
