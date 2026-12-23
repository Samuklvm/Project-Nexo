namespace Nexo.SensorHost;

/*
 * O PC arrumado para o jogo aberto (0.11.20, item 62), a parte que fala com o Windows. Quem decide é o app
 * (electron/perf/jogo-aberto.cjs); aqui cada pedido faz uma coisa e tudo é desfeito no "fim", que o coletor também faz ao abrir (o que uma queda deixou) e ao sair.
 *   "ler"                    → o que este PC tem: núcleos, caches, energia e se há um anti-cheat aberto
 *   "nucleos <pid> <ids>"    → o programa passa a preferir esses núcleos (NucleosDoPc.cs)
 *   "fundo <nomes com ;>"    → esses programas de fundo ficam no modo de eficiência (FundoLeve.cs)
 *   "abas <nomes com ;>"     → as páginas desses programas também, quando ninguém os vê nem ouve (AbasParadas.cs)
 *   "nexo <pids com ,>"      → as peças do próprio Nexo que trabalham escondidas; sem números, voltam ao normal
 *   "energia <guid>"         → o modo de energia (ModoDeEnergia.cs)
 *   "memoria"                → a memória do PC agora e o número do programa da frente (MemoriaDoPc.cs)
 *   "fim"                    → tudo como antes
 */
internal sealed class JogoAberto
{
    private readonly FundoLeve _fundo = new("Fundo"), _nexo = new("Nexo");
    private readonly AbasParadas _abas = new();
    private int _pid;

    public object? Pedir(string pedido)
    {
        string[] partes = pedido.Split(' ', 3);
        return partes[0] switch
        {
            "ler" => new { K = "jogo", Fato = "ler", Nucleos = NucleosDoPc.Ler(), Caches = NucleosDoPc.Caches(), Energia = ModoDeEnergia.Agora(), AntiCheat = AntiCheats.Aberto(Processos.Ler()) },
            "nucleos" when partes.Length == 3 && int.TryParse(partes[1], out int pid) && pid > 4 => Preferir(pid, partes[2]),
            "fundo" when partes.Length > 1 => Aliviar(pedido["fundo ".Length..]),
            "abas" when partes.Length > 1 => Parar(pedido["abas ".Length..]),
            "nexo" => AliviarNexo(partes.Length > 1 ? partes[1] : ""),
            "energia" when partes.Length == 2 && Guid.TryParse(partes[1], out Guid modo) => new { K = "jogo", Fato = "energia", Ok = ModoDeEnergia.Trocar(modo) },
            "memoria" => new { K = "jogo", Fato = "memoria", Memoria = MemoriaDoPc.Resumo(), Frente = PrimeiroPlano.Ler()?.Pid },
            "fim" => Desfazer(),
            _ => null
        };
    }

    private object Preferir(int pid, string texto)
    {
        uint[] ids = [.. texto.Split(',').Select(parte => uint.TryParse(parte, out uint id) ? id : 0).Where(id => id != 0)];
        if (_pid != 0 && _pid != pid) Soltar(); // um jogo por vez: o anterior volta antes
        int erro = ids.Length == 0 ? -1 : NucleosDoPc.Preferir(pid, ids);
        if (erro == 0) _pid = pid;
        return new { K = "jogo", Fato = "nucleos", Pid = pid, Erro = erro };
    }

    private object Aliviar(string nomes)
    {
        HashSet<string> lista = Nomes(nomes);
        _fundo.Manter(Processos.Ler(), p => lista.Contains(p.Name));
        return new { K = "jogo", Fato = "fundo", _fundo.Total };
    }

    private object Parar(string nomes)
    {
        _abas.Cuidar(Nomes(nomes));
        return new { K = "jogo", Fato = "abas", _abas.Total };
    }

    private object AliviarNexo(string texto)
    {
        HashSet<int> pids = [.. texto.Split(',').Select(parte => int.TryParse(parte, out int pid) ? pid : 0).Where(pid => pid > 4)];
        _nexo.Manter(Processos.Ler(), p => pids.Contains(p.Pid));
        return new { K = "jogo", Fato = "nexo", _nexo.Total };
    }

    /// <summary>A sessão chama a cada ronda (3 s) e quando a janela da frente troca.</summary>
    public void Ronda(bool trocou) => _abas.Ronda(trocou);

    private static HashSet<string> Nomes(string texto) => new(texto.Split(';', StringSplitOptions.RemoveEmptyEntries), StringComparer.OrdinalIgnoreCase);

    private void Soltar()
    {
        if (_pid != 0) _ = NucleosDoPc.Preferir(_pid, []); // o jogo costuma já ter fechado: aí não há o que tirar
        _pid = 0;
    }

    private object Desfazer()
    {
        Soltar();
        return new { K = "jogo", Fato = "fim", Fundo = _fundo.Devolver(), Abas = _abas.Devolver(), Nexo = _nexo.Devolver(), Energia = ModoDeEnergia.Devolver() };
    }
}
