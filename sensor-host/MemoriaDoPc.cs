using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * A memória do PC e quem está inchando (0.11.20, item 65). Uma leitura só, a cada poucos minutos ("--memory-map"); quem
 * compara uma leitura com a outra é o app (electron/memoria/vazamentos.cjs).
 *
 * Itens abertos e memória própria vêm da lista de programas do Windows, sem abrir nenhum. Os objetos de desenho e de janela
 * (o Windows dá 10 mil a cada programa) só saem perguntando a um por um: com um anti-cheat aberto, ou com "sem-janelas",
 * essa parte não é feita.
 */
internal static class MemoriaDoPc
{
    private const int Maximo = 80, MuitosItens = 2000, MuitosObjetos = 1000;
    private const long MuitaMemoria = 200L << 20;
    private const uint PodePerguntarPouco = 0x1000; // PROCESS_QUERY_LIMITED_INFORMATION
    private const uint Desenho = 0, Janelas = 1;    // GR_GDIOBJECTS e GR_USEROBJECTS

    public static object Ler(bool comJanelas)
    {
        List<Processo> todos = Processos.Ler();
        bool perguntar = comJanelas && !AntiCheats.Aberto(todos);
        return new
        {
            Memoria = Resumo(),
            Programas = todos.Where(p => p.Pid > 4).Select(p => (Programa: p, Objetos: perguntar ? Objetos(p.Pid) : null))
                .Where(x => x.Programa.Itens >= MuitosItens || x.Programa.Propria >= MuitaMemoria || x.Objetos is { } o && Math.Max(o.Desenho, o.Janelas) >= MuitosObjetos)
                .OrderByDescending(x => x.Programa.Propria).Take(Maximo)
                .Select(x => new { x.Programa.Pid, Nome = x.Programa.Name, Inicio = x.Programa.StartedAt.ToString(), x.Programa.Itens, x.Programa.Propria, x.Objetos?.Desenho, x.Objetos?.Janelas })
        };
    }

    /// <summary>Em bytes. Livre: vazia de verdade. Espera: arquivos que o Windows guardou e solta se alguém precisar. null: o contador não respondeu.</summary>
    public static object Resumo()
    {
        double[] lidos = GpuPdhProbe.Agora(@"\Memory\Free & Zero Page List Bytes", @"\Memory\Standby Cache Core Bytes", @"\Memory\Standby Cache Normal Priority Bytes",
            @"\Memory\Standby Cache Reserve Bytes", @"\Memory\Modified Page List Bytes", @"\Memory\Committed Bytes", @"\Memory\Commit Limit");
        long? Bytes(double valor) => double.IsFinite(valor) ? (long)valor : null;
        var estado = new Estado { Tamanho = (uint)Marshal.SizeOf<Estado>() };
        bool lido = GlobalMemoryStatusEx(ref estado);
        return new
        {
            Total = lido ? (long)estado.Total : (long?)null, Livre = Bytes(lidos[0]), Espera = Bytes(lidos[1] + lidos[2] + lidos[3]),
            Modificada = Bytes(lidos[4]), Prometida = Bytes(lidos[5]), Limite = Bytes(lidos[6])
        };
    }

    private static (int Desenho, int Janelas)? Objetos(int pid)
    {
        nint programa = OpenProcess(PodePerguntarPouco, false, pid);
        if (programa == 0) return null; // de outra pessoa ou protegido
        try { return ((int)GetGuiResources(programa, Desenho), (int)GetGuiResources(programa, Janelas)); }
        finally { _ = CloseHandle(programa); }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Estado { public uint Tamanho, Uso; public ulong Total, Disponivel, TotalPaginas, LivrePaginas, TotalVirtual, LivreVirtual, Extra; }

    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool GlobalMemoryStatusEx(ref Estado state);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern uint GetGuiResources(nint process, uint kind);
}
