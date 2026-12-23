using System.Buffers.Binary;
using System.Text;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * O que os eventos do Windows contam sobre uma travada (v0.11.20, itens 1 a 6). Aqui só entram bytes e números: quem fala
 * com o Windows é RastroDoWindows.cs. Nada vai para o disco: os eventos são somados na hora, em fatias de 250 ms, e só o
 * que passa do limite vira marca, com a hora certa. O resto é esquecido.
 *
 * Uma marca: { n, tipo, de, at, valor, quem }. n cresce sempre: quem pergunta diz a última que já tem.
 */
internal sealed class Instante(long frequencia, Func<ulong, string?> driverEm)
{
    // O começo do GUID de cada fonte já separa todas. As quatro primeiras vêm do núcleo do Windows.
    internal const uint Placas = 0xce1dbfb4, Paginas = 0x3d6fa8d3, Discos = 0x3d6fa8d4, Linhas = 0x3d6fa8d1;
    internal const uint Compositor = 0x9e9bba3c, Som = 0xae4bd3be, Direct3D = 0x5d8087dd, Video = 0x802ec45a, Programas = 0x22fb2cd6, Energia = 0x0f67e49f, Hardware = 0xc26c4f3c;

    private const int Vagas = 1024, FatiasPorSegundo = 4, Nucleos = 1024, MaxEnderecos = 4096;
    private const double DriverMs = 2, UsbMs = 0.5, PaginaMs = 20, DiscoMs = 100, ShaderMs = 20, NucleoTomado = 50, VideoMb = 16;

    private sealed class Driver(string? nome) { public readonly string? Nome = nome; public readonly bool Usb = nome is not null && PilhaUsb.Contains(nome); public long Fatia; }
    /// <summary>Um mouse de 8 kHz chama a cada 0,125 ms: nestes, meio milissegundo já é fila (item 8).</summary>
    private static readonly HashSet<string> PilhaUsb = new(StringComparer.OrdinalIgnoreCase) { "usbxhci.sys", "ucx01000.sys", "usbhub3.sys", "usbhub.sys", "usbport.sys", "usbccgp.sys", "hidusb.sys", "hidclass.sys", "mouhid.sys", "mouclass.sys", "kbdhid.sys", "kbdclass.sys" };
    private sealed class Soma { public long De, At; public double Valor; }
    private readonly record struct Marca(long N, string Tipo, double De, double At, double Valor, string? Quem);

    private readonly Lock _trava = new();
    private readonly Marca[] _anel = new Marca[Vagas];
    private readonly long[] _tomado = new long[Nucleos];
    private readonly Dictionary<ulong, Driver> _enderecos = [];
    private readonly Dictionary<string, Driver> _drivers = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<uint, uint> _donoDaLinha = [];
    private readonly Dictionary<uint, string> _programas = [];
    private readonly Dictionary<uint, long> _shaders = [];
    private readonly Dictionary<(string Tipo, string? Quem, uint Linha), Soma> _somas = [];
    private readonly long _tamanhoDaFatia = frequencia / FatiasPorSegundo;
    private long _fimDaFatia, _qpcBase, _gravadas, _ultimoQuadro = long.MinValue;
    private long _doNucleoAte, _dasPartesAte;
    private double _msBase, _piorMs;
    private string? _piorQuem;

    public uint Jogo { get; set; }
    public long Eventos { get; private set; }

    /// <summary>As duas sessões já entregaram eventos desta hora em diante?</summary>
    public bool ChegouAte(long qpc) { lock (_trava) return _doNucleoAte >= qpc && _dasPartesAte >= qpc; }

    /// <summary>Liga o relógio dos eventos ao de parede. Chamado de novo a cada leitura: os dois se afastam com as horas.</summary>
    public void Acertar(long qpc, double unixMs)
    {
        lock (_trava) { _qpcBase = qpc; _msBase = unixMs; }
    }

    private double Ms(long ticks) => ticks * 1000.0 / frequencia;
    private double Hora(long qpc) => Math.Round(_msBase + Ms(qpc - _qpcBase), 1);

    // ---- Eventos do núcleo ----
    public void DoNucleo(uint fonte, int codigo, long quando, int nucleo, ReadOnlySpan<byte> d)
    {
        lock (_trava)
        {
            Eventos++;
            _doNucleoAte = Math.Max(_doNucleoAte, quando);
            if (quando >= _fimDaFatia) VirarFatia(quando);
            switch (fonte)
            {
                case Placas when codigo is 50 or (>= 66 and <= 69) && d.Length >= 16: Atendeu(quando, nucleo, Longo(d, 0), (ulong)Longo(d, 8)); break;
                case Paginas when codigo == 32 && d.Length >= 40: FaltouPagina(quando, Longo(d, 0), Curto(d, 32)); break;
                case Discos when codigo is 10 or 11 && d.Length >= 52: Disco(quando, Longo(d, 40), Curto(d, 48)); break;
                case Linhas when codigo is 1 or 3 && d.Length >= 8: _donoDaLinha[Curto(d, 4)] = Curto(d, 0); break;
                case Linhas when codigo == 2 && d.Length >= 8: _donoDaLinha.Remove(Curto(d, 4)); break;
            }
        }
    }

    /// <summary>Um driver parou um núcleo para atender uma placa (interrupção ou a continuação dela).</summary>
    private void Atendeu(long quando, int nucleo, long comecou, ulong rotina)
    {
        long durou = quando - comecou;
        if (durou <= 0 || durou > frequencia * 10) return;
        if (nucleo is >= 0 and < Nucleos) _tomado[nucleo] += durou;
        Driver driver = DonoDe(rotina);
        driver.Fatia += durou;
        double ms = Ms(durou);
        if (ms > _piorMs) { _piorMs = ms; _piorQuem = driver.Nome; }
        if (driver.Nome is null) return;
        if (ms >= DriverMs) Pior("irq", driver.Nome, comecou, quando, ms);
        else if (ms >= UsbMs && driver.Usb) Pior("usb-lento", driver.Nome, comecou, quando, ms);
    }

    private Driver DonoDe(ulong rotina)
    {
        if (_enderecos.TryGetValue(rotina, out Driver? driver)) return driver;
        if (_enderecos.Count >= MaxEnderecos) _enderecos.Clear();
        string? nome = driverEm(rotina);
        if (!_drivers.TryGetValue(nome ?? "", out driver)) _drivers[nome ?? ""] = driver = new Driver(nome);
        return _enderecos[rotina] = driver;
    }

    /// <summary>O jogo pediu um pedaço da memória que estava no disco, e ficou parado até ele chegar.</summary>
    private void FaltouPagina(long quando, long comecou, uint linha)
    {
        if (Jogo == 0 || !_donoDaLinha.TryGetValue(linha, out uint dono) || dono != Jogo || quando < comecou) return;
        Somar("pagina", null, linha, comecou, quando, Ms(quando - comecou));
    }

    private void Disco(long quando, long durou, uint linha)
    {
        double ms = Ms(durou);
        if (ms < DiscoMs || ms > 600000) return;
        Pior("disco-lento", _donoDaLinha.TryGetValue(linha, out uint dono) ? Nome(dono) : null, quando - durou, quando, ms);
    }

    // ---- Eventos das outras partes do Windows ----
    public void DaParte(uint fonte, int id, int versao, long quando, uint pid, uint linha, ReadOnlySpan<byte> d)
    {
        lock (_trava)
        {
            Eventos++;
            _dasPartesAte = Math.Max(_dasPartesAte, quando);
            if (quando >= _fimDaFatia) VirarFatia(quando);
            switch (fonte)
            {
                case Compositor: QuadroPerdido(id, quando, d); break;
                case Som: Somar("som", NomeDoSom(pid), 0, quando, quando, 1); break;
                case Direct3D when pid == Jogo && Jogo != 0: Shader(id, linha, quando); break;
                case Video when id == 370 && d.Length >= 28 && Curto(d, 24) == Jogo && Jogo != 0:
                    Somar("vram-saiu", null, 0, quando, quando, Math.Max(0, Longo(d, 0) - Longo(d, 8)) / 1048576.0); break;
                case Programas when id is 1 or 15: Programa(id == 1, versao, quando, d); break;
                case Energia when id == 37: Pior("freio", null, quando, quando, d.Length >= 7 ? Curto(d, 3) : 0); break;
                case Hardware: Somar("whea", null, 0, quando, quando, 1); break;
            }
        }
    }

    /// <summary>O Windows avisa a mesma falha por mais de um evento: em 50 ms, vale um só. "Induced" é falha pedida por um teste.</summary>
    private void QuadroPerdido(int id, long quando, ReadOnlySpan<byte> d)
    {
        int induzido = id == 172 ? 0 : 24;
        if (d.Length < induzido + 4 || Curto(d, induzido) != 0) return;
        if (_ultimoQuadro != long.MinValue && Ms(quando - _ultimoQuadro) < 50) return;
        _ultimoQuadro = quando;
        Somar("compositor", null, 0, quando, quando, 1);
    }

    private void Shader(int id, uint linha, long quando)
    {
        if (id == 63) { _shaders[linha] = quando; return; }
        if (id == 64 && _shaders.Remove(linha, out long comecou) && quando >= comecou) Somar("shader-novo", null, linha, comecou, quando, Ms(quando - comecou));
    }

    private void Programa(bool abriu, int versao, long quando, ReadOnlySpan<byte> d)
    {
        // O nome vem depois dos campos fixos; nas versões novas há ainda um SID, de tamanho variável, antes dele.
        bool comSid = abriu ? versao >= 3 : versao >= 1;
        int onde = comSid ? 48 : abriu && versao == 0 ? 20 : 24;
        if (comSid) { if (d.Length < onde + 8) return; onde += 8 + 4 * d[onde + 1]; }
        if (d.Length < onde + 2) return;
        ReadOnlySpan<byte> resto = d[onde..];
        int fim = 0;
        while (fim + 1 < resto.Length && (resto[fim] | resto[fim + 1]) != 0) fim += 2;
        string caminho = Encoding.Unicode.GetString(resto[..fim]);
        string nome = caminho[(caminho.LastIndexOf('\\') + 1)..];
        if (nome.Length is 0 or > 80) return;
        _programas[Curto(d, 0)] = nome;
        if (abriu) Pior("programa", nome, quando, quando, 1);
    }

    private string? Nome(uint pid) => pid == 4 ? "Windows" : _programas.GetValueOrDefault(pid);
    private string? NomeDoSom(uint pid) => Nome(pid) is { } nome && !nome.StartsWith("audiodg", StringComparison.OrdinalIgnoreCase) && !nome.StartsWith("svchost", StringComparison.OrdinalIgnoreCase) ? nome : "Windows";

    // ---- Das somas da fatia para as marcas ----
    private void Pior(string tipo, string? quem, long de, long at, double valor)
    {
        if (!_somas.TryGetValue((tipo, quem, 0), out Soma? soma)) _somas[(tipo, quem, 0)] = new Soma { De = de, At = at, Valor = valor };
        else if (valor > soma.Valor) (soma.De, soma.At, soma.Valor) = (de, at, valor);
    }

    private void Somar(string tipo, string? quem, uint linha, long de, long at, double valor)
    {
        if (!_somas.TryGetValue((tipo, quem, linha), out Soma? soma)) { _somas[(tipo, quem, linha)] = new Soma { De = de, At = at, Valor = valor }; return; }
        soma.De = Math.Min(soma.De, de);
        soma.At = Math.Max(soma.At, at);
        soma.Valor += valor;
    }

    private static double Minimo(string tipo) => tipo switch { "pagina" => PaginaMs, "shader-novo" => ShaderMs, "vram-saiu" => VideoMb, _ => 0 };

    private void VirarFatia(long quando)
    {
        long comeco = _fimDaFatia - _tamanhoDaFatia;
        GravarSomas();
        _somas.Clear();
        double pior = Ms(_tomado.Max()) * 100 * FatiasPorSegundo / 1000;
        if (pior >= NucleoTomado && _drivers.Values.MaxBy(driver => driver.Fatia) is { Nome: { } culpado }) Gravar("driver-soma", culpado, comeco, _fimDaFatia, Math.Min(100, pior));
        if (pior > 0) { Array.Clear(_tomado); foreach (Driver driver in _drivers.Values) driver.Fatia = 0; }
        _fimDaFatia = quando - quando % _tamanhoDaFatia + _tamanhoDaFatia;
    }

    /// <summary>O que já passou do limite vira marca e sai da conta; o resto continua somando até a fatia virar.</summary>
    private void GravarSomas()
    {
        foreach ((var chave, Soma soma) in _somas)
        {
            if (soma.Valor < Minimo(chave.Tipo)) continue;
            Gravar(chave.Tipo, chave.Quem, soma.De, soma.At, soma.Valor);
            _somas.Remove(chave);
        }
    }

    private void Gravar(string tipo, string? quem, long de, long at, double valor)
    {
        _anel[_gravadas % Vagas] = new Marca(_gravadas + 1, tipo, Hora(de), Hora(at), Math.Round(valor, 1), quem);
        _gravadas++;
    }

    /// <summary>As marcas depois da de número "desde" e o que foi visto até agora.</summary>
    public JsonObject Ler(long desde, long agora)
    {
        lock (_trava)
        {
            // As duas sessões não andam juntas: um evento atrasado cai na fatia ainda aberta, e quem perguntou não pode esperar ela fechar.
            if (agora >= _fimDaFatia) VirarFatia(agora); else GravarSomas();
            var marcas = new JsonArray();
            for (long n = Math.Max(Math.Max(0, desde), _gravadas - Vagas); n < _gravadas; n++)
            {
                Marca m = _anel[n % Vagas];
                marcas.Add(new JsonObject { ["tipo"] = m.Tipo, ["de"] = m.De, ["at"] = m.At, ["valor"] = m.Valor, ["quem"] = m.Quem });
            }
            return new JsonObject { ["ok"] = true, ["n"] = _gravadas, ["marcas"] = marcas, ["eventos"] = Eventos, ["pior"] = new JsonObject { ["ms"] = Math.Round(_piorMs, 3), ["quem"] = _piorQuem } };
        }
    }

    private static long Longo(ReadOnlySpan<byte> d, int onde) => BinaryPrimitives.ReadInt64LittleEndian(d[onde..]);
    private static uint Curto(ReadOnlySpan<byte> d, int onde) => BinaryPrimitives.ReadUInt32LittleEndian(d[onde..]);
}
