using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * Programas no modo de eficiência do Windows enquanto o jogo está aberto (0.11.20, item 62). Quem já escolheu o próprio
 * modo fica como está, quem não deixa é perguntado uma vez só, e no fim cada um volta para "o Windows decide" (0, 0), que é
 * como estava. Quem está leve fica anotado com o nome desta lista (Anotado.cs), para uma queda não deixar ninguém assim.
 */
internal sealed class FundoLeve(string nome)
{
    private const uint PodeAjustar = 0x0200, PodeConsultar = 0x1000;
    private const int ModoDeEnergia = 4; // ProcessPowerThrottling
    private const uint Velocidade = 1;
    private readonly HashSet<(int Pid, long Inicio)> _vistos = [], _leves = [];
    private string _anotado = "";

    public int Total => _leves.Count;

    /// <summary>Daqui em diante, leves são só os que servem: quem deixou de servir volta agora.</summary>
    public void Manter(List<Processo> agora, Func<Processo, bool> serve)
    {
        if (agora.Count == 0) return;
        _vistos.IntersectWith(agora.Select(Chave)); // quem fechou sai da conta
        _leves.IntersectWith(_vistos);
        HashSet<(int Pid, long Inicio)> alvo = [.. agora.Where(serve).Select(Chave)];
        foreach ((int Pid, long Inicio) programa in _leves.Where(p => !alvo.Contains(p)).ToList())
        {
            _ = Mudar(programa.Pid, leve: false);
            _leves.Remove(programa);
        }
        _vistos.IntersectWith(alvo); // quem voltou pode servir de novo depois
        foreach ((int Pid, long Inicio) programa in alvo)
            if (_vistos.Add(programa) && Mudar(programa.Pid, leve: true)) _leves.Add(programa);
        string anotar = string.Join(';', _leves.Select(p => $"{p.Pid}:{p.Inicio}"));
        if (anotar != _anotado) Anotado.Gravar(nome, _anotado = anotar);
    }

    public int Devolver()
    {
        foreach (string item in Anotado.Ler(nome).Split(';'))
            if (item.Split(':') is [var pid, var inicio] && int.TryParse(pid, out int numero) && long.TryParse(inicio, out long aberto)) _leves.Add((numero, aberto));
        // O número de um programa que fechou pode já ser de outro: confere quem ainda é o mesmo.
        _leves.IntersectWith(Processos.Ler().Select(Chave));
        int voltaram = _leves.Count(programa => Mudar(programa.Pid, leve: false));
        _leves.Clear();
        _vistos.Clear();
        Anotado.Gravar(nome, _anotado = "");
        return voltaram;
    }

    public static (int, long) Chave(Processo p) => (p.Pid, p.StartedAt);

    private static bool Mudar(int pid, bool leve)
    {
        nint programa = OpenProcess(PodeAjustar | PodeConsultar, false, pid);
        if (programa == 0) return false;
        try
        {
            if (leve && Ler(programa) is { Controle: not 0 }) return false;
            uint marca = leve ? Velocidade : 0;
            var modo = new Modo { Versao = 1, Controle = marca, Estado = marca };
            return SetProcessInformation(programa, ModoDeEnergia, ref modo, Marshal.SizeOf<Modo>());
        }
        finally { _ = CloseHandle(programa); }
    }

    /// <summary>O modo de um programa, ou null: antes do Windows 11 22H2 dá para mudar, mas não para ler.</summary>
    private static Modo? Ler(nint programa)
    {
        var modo = new Modo { Versao = 1 };
        return GetProcessInformation(programa, ModoDeEnergia, ref modo, Marshal.SizeOf<Modo>()) ? modo : null;
    }

    [StructLayout(LayoutKind.Sequential)] private struct Modo { public uint Versao, Controle, Estado; }

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern nint OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool SetProcessInformation(nint process, int what, ref Modo data, int size);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool GetProcessInformation(nint process, int what, ref Modo data, int size);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
}
