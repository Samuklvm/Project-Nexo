using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/// <summary>Quem segura um programa parado: outro programa (Quem) ou ele mesmo, com partes esperando umas pelas outras (Ciclo).</summary>
internal sealed record Espera(int Pid, string? Quem, bool Ciclo, string? Motivo);

/*
 * A cadeia de espera de um programa que parou (0.11.20, item 7): o Windows conta por quem cada linha de execução dele
 * espera (Wait Chain Traversal, a mesma do "Analisar cadeia de espera" do Gerenciador de Tarefas). Só roda na hora em
 * que o programa parou, nunca de tempos em tempos.
 *
 * Com um anti-cheat aberto, nem começa: ele poderia estranhar a pergunta. E se o Windows negar uma linha, para ali, sem
 * pedir mais permissão.
 */
internal static class WctProbe
{
    // Os mesmos nomes de electron/detect/anticheat.cjs (tests/win-events.test.cjs confere).
    private static readonly HashSet<string> AntiCheats = new(StringComparer.OrdinalIgnoreCase)
    {
        "vgc", "vgtray", "easyanticheat", "easyanticheat_eos", "start_protected_game", "beservice", "beservice_x64", "faceit", "faceitclient", "faceitservice", "randgrid"
    };
    private const int MaxLinhas = 64, MaxNos = 16;
    private static readonly TimeSpan Prazo = TimeSpan.FromMilliseconds(500);
    // WAITCHAIN_NODE_INFO no Windows de 64 bits: tipo, estado e, numa linha de execução, o processo dela.
    private const int TamanhoDoNo = 280, Estado = 4, ProcessoDoNo = 8;
    private const int LinhaDeExecucao = 8, SemAcesso = 1;
    private const uint TodasAsInformacoes = 0x7;
    private const int AcessoNegado = 5;

    /// <summary>primeira: a linha da janela, que é a que trava o programa. As outras vêm depois, até o prazo.</summary>
    public static Espera Ler(int pid, uint primeira = 0)
    {
        List<Processo> processos = Processos.Ler();
        if (processos.Any(p => AntiCheats.Contains(p.Name))) return new Espera(pid, null, false, "anticheat");
        nint sessao = OpenThreadWaitChainSession(0, 0);
        if (sessao == 0) return new Espera(pid, null, false, "sem-sessao");
        nint nos = Marshal.AllocHGlobal(TamanhoDoNo * MaxNos);
        try
        {
            long comecou = Stopwatch.GetTimestamp();
            bool ciclo = false;
            foreach (uint linha in Linhas(pid, primeira))
            {
                if (Stopwatch.GetElapsedTime(comecou) > Prazo) break;
                int total = MaxNos;
                if (!GetThreadWaitChain(sessao, 0, TodasAsInformacoes, linha, ref total, nos, out bool emCiclo))
                {
                    if (Marshal.GetLastWin32Error() == AcessoNegado) return new Espera(pid, null, false, "negado");
                    continue; // a linha acabou neste instante
                }
                int? dono = Dono(nos, Math.Min(total, MaxNos), pid, out bool negado);
                if (negado) return new Espera(pid, null, false, "negado");
                if (dono is { } outro && processos.Find(p => p.Pid == outro).Name is { Length: > 0 } nome) return new Espera(pid, nome, false, null);
                ciclo |= emCiclo;
            }
            return new Espera(pid, null, ciclo, null);
        }
        finally { Marshal.FreeHGlobal(nos); CloseThreadWaitChainSession(sessao); }
    }

    /// <summary>O último programa da cadeia que não é o que parou: é ele que segura todos os de trás.</summary>
    private static int? Dono(nint nos, int total, int pid, out bool negado)
    {
        negado = false;
        int? dono = null;
        for (int i = 0; i < total; i++)
        {
            nint no = nos + i * TamanhoDoNo;
            if (Marshal.ReadInt32(no) != LinhaDeExecucao) continue;
            if (Marshal.ReadInt32(no, Estado) == SemAcesso) { negado = i == 0; return dono; }
            int de = Marshal.ReadInt32(no, ProcessoDoNo);
            if (de != 0 && de != pid) dono = de;
        }
        return dono;
    }

    private static IEnumerable<uint> Linhas(int pid, uint primeira)
    {
        const uint TodasAsLinhas = 0x4;
        if (primeira != 0) yield return primeira;
        nint retrato = CreateToolhelp32Snapshot(TodasAsLinhas, 0);
        if (retrato == -1) yield break;
        try
        {
            var linha = new Linha { Tamanho = (uint)Marshal.SizeOf<Linha>() };
            int achadas = 0;
            for (bool tem = Thread32First(retrato, ref linha); tem && achadas < MaxLinhas; tem = Thread32Next(retrato, ref linha))
            {
                if (linha.Dono != pid || linha.Id == primeira) continue;
                achadas++;
                yield return linha.Id;
            }
        }
        finally { _ = CloseHandle(retrato); }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Linha { public uint Tamanho, Uso, Id, Dono; public int Prioridade, Diferenca; public uint Opcoes; }

    [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)] private static extern nint OpenThreadWaitChainSession(uint flags, nint callback);
    [DllImport("advapi32.dll", ExactSpelling = true)] private static extern void CloseThreadWaitChainSession(nint session);
    [DllImport("advapi32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool GetThreadWaitChain(nint session, nint context, uint flags, uint thread, ref int count, nint nodes, out bool cycle);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern nint CreateToolhelp32Snapshot(uint flags, uint process);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool Thread32First(nint snapshot, ref Linha entry);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool Thread32Next(nint snapshot, ref Linha entry);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
}
