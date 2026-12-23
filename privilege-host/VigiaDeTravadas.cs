using System.ComponentModel;
using System.Diagnostics;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * O vigia de travadas do Windows (v0.11.20, itens 1 a 6). O Nexo pede para ligar quando há um jogo na frente e repete o
 * pedido de tempos em tempos: sem pedido por 30 s (o app fechou, o jogo acabou), tudo para sozinho.
 *
 * Duas sessões de eventos: a do núcleo (drivers, disco, memória que estava no disco) e a das outras partes (compositor,
 * som, Direct3D 12, memória de vídeo, programas que abrem, freio do processador e erros de hardware). Instante.cs soma tudo.
 *
 * O vigia também se vigia: se ele mesmo passar de 0,5% do processador, larga os eventos dos drivers, que são os mais
 * numerosos, e continua com o resto.
 */
internal static class VigiaDeTravadas
{
    private const string DoNucleo = "NexoTravadas-Nucleo", DasPartes = "NexoTravadas-Partes";
    private const double MaxCpu = 0.5;
    private const int EntregaMs = 2500, PassoMs = 20;
    private static readonly Guid Programas = new("22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716");
    private const ulong AbreEFecha = 0x10;
    private static readonly TimeSpan Ronda = TimeSpan.FromSeconds(5), Prazo = TimeSpan.FromSeconds(30), PorCpu = TimeSpan.FromSeconds(30);
    private static readonly Lock Trava = new();
    private static Ligado? _atual;

    private sealed class Ligado(Instante instante) : IDisposable
    {
        public readonly Instante Instante = instante;
        public Rastro? Nucleo, Partes;
        public Timer? Relogio;
        public long PedidoEm = Stopwatch.GetTimestamp(), CpuEm = Stopwatch.GetTimestamp();
        public TimeSpan CpuAntes = Gasto();
        public double Cpu;
        public bool Leve;
        public void Dispose() { Relogio?.Dispose(); Nucleo?.Dispose(); Partes?.Dispose(); }
    }

    /// <summary>
    /// { on, pid, since, now } → { ok, n, marcas, eventos, perdidos, cpu, leve, pior, entrega }. pid é o do jogo. now: o jogo
    /// acabou de travar, e vale esperar os eventos deste instante; sem ele, responde na hora com o que já chegou.
    /// </summary>
    public static JsonObject Pedir(JsonObject args)
    {
        if ((bool?)args["on"] != true) { Encerrar(); return new JsonObject { ["ok"] = true }; }
        uint pid = args["pid"] is { } jogo ? (uint)Math.Clamp((long)jogo, 0, uint.MaxValue) : 0;
        long desde = args["since"] is { } n ? (long)n : 0;
        lock (Trava)
        {
            bool novo = _atual is null;
            Ligado vigia = _atual ??= Comecar();
            vigia.Instante.Jogo = pid;
            vigia.PedidoEm = Stopwatch.GetTimestamp();
            double entrega = !novo && (bool?)args["now"] == true ? EsperarAteAgora(vigia) : 0;
            long agora = Acertar(vigia.Instante);
            JsonObject lido = vigia.Instante.Ler(novo ? 0 : desde, agora);
            lido["perdidos"] = (vigia.Nucleo?.Perdidos ?? 0) + (vigia.Partes?.Perdidos ?? 0);
            lido["cpu"] = Math.Round(vigia.Cpu, 3);
            lido["leve"] = vigia.Leve;
            lido["novo"] = novo;
            lido["entrega"] = Math.Round(entrega);
            return lido;
        }
    }

    /// <summary>
    /// O Windows entrega os eventos aos poucos, com até alguns segundos de atraso. Pede um retrato dos programas (um evento
    /// com a hora de agora) e espera as duas sessões chegarem até esta hora: aí nada de antes ficou no caminho.
    /// </summary>
    private static double EsperarAteAgora(Ligado vigia)
    {
        long pedido = Stopwatch.GetTimestamp();
        vigia.Partes?.Retrato(Programas, AbreEFecha);
        vigia.Nucleo?.Apressar();
        vigia.Partes?.Apressar();
        double passou = 0;
        while (passou < EntregaMs && !vigia.Instante.ChegouAte(pedido))
        {
            Thread.Sleep(PassoMs);
            passou = Stopwatch.GetElapsedTime(pedido).TotalMilliseconds;
        }
        return passou;
    }

    public static void Encerrar()
    {
        lock (Trava) { _atual?.Dispose(); _atual = null; }
    }

    /// <summary>O serviço caiu com o vigia ligado: as sessões ficaram abertas no Windows.</summary>
    public static void LimparSobras() { Rastro.Encerrar(DoNucleo); Rastro.Encerrar(DasPartes); }

    private static long Acertar(Instante instante)
    {
        long agora = Stopwatch.GetTimestamp();
        instante.Acertar(agora, (DateTime.UtcNow - DateTime.UnixEpoch).TotalMilliseconds);
        return agora;
    }

    private static Ligado Comecar()
    {
        Nativo.LigarPrivilegio("SeDebugPrivilege"); // sem ele, o Windows 11 não diz de que driver é cada endereço
        var instante = new Instante(Stopwatch.Frequency, DriversCarregados.Em);
        Acertar(instante);
        var vigia = new Ligado(instante);
        try
        {
            vigia.Nucleo = new Rastro(DoNucleo, Rastro.PLACAS | Rastro.PAGINAS | Rastro.DISCOS | Rastro.LINHAS, (fonte, _, _, codigo, quando, nucleo, _, _, dados) => instante.DoNucleo(fonte, codigo, quando, nucleo, dados));
            vigia.Partes = new Rastro(DasPartes, 0, (fonte, id, versao, _, quando, _, pid, linha, dados) => instante.DaParte(fonte, id, versao, quando, pid, linha, dados));
            LigarPartes(vigia.Partes);
        }
        catch (Win32Exception erro) { vigia.Dispose(); throw new InvalidOperationException($"o Windows não abriu os eventos (código {erro.NativeErrorCode})"); }
        vigia.Relogio = new Timer(_ => Conferir(vigia), null, Ronda, Ronda);
        return vigia;
    }

    private static void LigarPartes(Rastro partes)
    {
        const byte Aviso = 3, Info = 4, Tudo = 5;
        const ulong QuadroInconsistente = 0x4, VidaDosObjetos = 0x80, Referencias = 0x4;
        partes.Ligar(Programas, AbreEFecha, Info, 1, 15);
        partes.Retrato(Programas, AbreEFecha);
        partes.Ligar(new Guid("9e9bba3c-2e38-40cb-99f4-9e8281425164"), QuadroInconsistente, Info, 24, 172);
        // As falhas do som ao tocar. O 11, que o plano cita, é a configuração de uma faixa, não uma falha.
        partes.Ligar(new Guid("ae4bd3be-f36f-45b6-8d21-bdd6fb832853"), 0, Tudo, 26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 41, 44, 48, 49, 142);
        partes.Ligar(new Guid("5d8087dd-3a9b-4f56-90df-49196cdc4f11"), VidaDosObjetos, Info, 63, 64);
        partes.Ligar(new Guid("802ec45a-1e99-4b83-9920-87c98277ba9d"), Referencias, Info, 370);
        partes.Ligar(new Guid("0f67e49f-fe51-4e9f-b490-6f2948cc6027"), 0, Aviso, 37);
        partes.Ligar(new Guid("c26c4f3c-3f66-4e99-8f8a-39405cfed220"), 0, Info, 1, 17, 18, 19, 46, 47);
    }

    private static TimeSpan Gasto() { using Process eu = Process.GetCurrentProcess(); return eu.TotalProcessorTime; }

    private static void Conferir(Ligado vigia)
    {
        lock (Trava)
        {
            if (_atual != vigia) return;
            if (Stopwatch.GetElapsedTime(vigia.PedidoEm) > Prazo) { Encerrar(); return; }
            TimeSpan passou = Stopwatch.GetElapsedTime(vigia.CpuEm);
            if (passou < PorCpu) return;
            TimeSpan gasto = Gasto();
            vigia.Cpu = (gasto - vigia.CpuAntes) / passou * 100 / Environment.ProcessorCount;
            (vigia.CpuAntes, vigia.CpuEm) = (gasto, Stopwatch.GetTimestamp());
            if (!vigia.Leve && vigia.Cpu > MaxCpu) vigia.Leve = vigia.Nucleo?.Trocar(Rastro.PAGINAS | Rastro.DISCOS | Rastro.LINHAS) == true;
        }
    }
}
