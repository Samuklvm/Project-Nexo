using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * As páginas de navegadores e de programas feitos como navegador (Notion, VS Code) no modo de eficiência, enquanto o jogo
 * está aberto e ninguém está vendo nem ouvindo aquele programa (0.11.21, item 1). Só as páginas: as partes que cuidam do
 * som, da placa de vídeo e da rede ficam como estão. Uma janela dele apareceu ou começou um som: volta na hora ou, no
 * máximo, na conferência seguinte. Um programa que toca som ou usa o microfone fica inteiro de fora, e quem já escolheu o
 * próprio modo (o navegador faz isso com abas antigas) também.
 */
internal sealed class AbasParadas
{
    private const int LinhaDeComando = 60; // ProcessCommandLineInformation
    private const uint PodeConsultar = 0x1000;
    private const long Passo = 15000;
    private readonly FundoLeve _leves = new("Abas");
    private readonly Dictionary<(int, long), bool> _paginas = [];
    private HashSet<string> _nomes = [];
    private long _em;

    public int Total => _leves.Total;

    public void Cuidar(HashSet<string> nomes)
    {
        _nomes = nomes;
        Olhar();
    }

    /// <summary>A cada ronda da sessão; quando a janela da frente troca, a conferência é na hora.</summary>
    public void Ronda(bool trocou)
    {
        if (_nomes.Count > 0 && (trocou || Environment.TickCount64 - _em >= Passo)) Olhar();
    }

    public int Devolver()
    {
        _nomes = [];
        _paginas.Clear();
        return _leves.Devolver();
    }

    private void Olhar()
    {
        _em = Environment.TickCount64;
        List<Processo> agora = Processos.Ler();
        List<Processo> deles = [.. agora.Where(p => _nomes.Contains(p.Name))];
        if (deles.Count == 0) { _leves.Manter(agora, _ => false); return; }
        HashSet<int>? som = SomAberto.Donos();
        HashSet<int> vistos = JanelasAVista.Donos();
        // Sem saber do som, todos contam como tocando.
        var protegidos = deles.Where(p => som is null || som.Contains(p.Pid) || vistos.Contains(p.Pid)).Select(p => p.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
        HashSet<(int, long)> abertos = [.. deles.Select(FundoLeve.Chave)];
        foreach ((int, long) fechou in _paginas.Keys.Where(chave => !abertos.Contains(chave)).ToList()) _paginas.Remove(fechou);
        _leves.Manter(agora, p => _nomes.Contains(p.Name) && !protegidos.Contains(p.Name) && Pagina(p));
    }

    private bool Pagina(Processo p)
    {
        (int, long) chave = FundoLeve.Chave(p);
        if (!_paginas.TryGetValue(chave, out bool sim)) _paginas[chave] = sim = Comando(p.Pid).Contains("--type=renderer", StringComparison.Ordinal);
        return sim;
    }

    /// <summary>Como o programa foi aberto, ou vazio se ele não deixa ver.</summary>
    private static string Comando(int pid)
    {
        nint programa = OpenProcess(PodeConsultar, false, pid);
        if (programa == 0) return "";
        try
        {
            _ = NtQueryInformationProcess(programa, LinhaDeComando, 0, 0, out int tamanho);
            if (tamanho is <= 0 or > (1 << 20)) return "";
            nint lugar = Marshal.AllocHGlobal(tamanho);
            try
            {
                if (NtQueryInformationProcess(programa, LinhaDeComando, lugar, tamanho, out _) != 0) return "";
                nint texto = Marshal.ReadIntPtr(lugar, 8);
                return texto == 0 ? "" : Marshal.PtrToStringUni(texto, (ushort)Marshal.ReadInt16(lugar) / 2);
            }
            finally { Marshal.FreeHGlobal(lugar); }
        }
        finally { _ = CloseHandle(programa); }
    }

    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
    [DllImport("ntdll.dll", ExactSpelling = true)] private static extern int NtQueryInformationProcess(nint process, int what, nint data, int size, out int needed);
}
