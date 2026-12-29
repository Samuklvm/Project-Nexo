using System.Buffers.Binary;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/*
 * Lê um despejo de tela azul (C:\Windows\Minidump) e devolve só o que a Imunidade usa: o código da parada, os quatro
 * parâmetros, a hora e os drivers que aparecem na pilha. O arquivo tem pedaços da memória do Windows e nunca sai do serviço.
 * É a mesma leitura do parseKernelDump (electron/imunidade/despejo.cjs), e o teste compara as duas.
 */
internal static partial class Despejo
{
    private const ulong KernelDe64 = 0xffff800000000000, KernelDe32 = 0x80000000;
    private sealed class Modulo(string nome, ulong inicio, ulong fim) { public string Nome = nome; public ulong Inicio = inicio, Fim = fim; public int Vezes; }

    public static JsonObject? Ler(ReadOnlySpan<byte> d)
    {
        if (d.Length < 0x1000) return null;
        string marca = Encoding.Latin1.GetString(d[..8]);
        bool de64 = marca == "PAGEDU64";
        if (!de64 && marca != "PAGEDUMP") return null;
        var parametros = new JsonArray();
        for (int i = 0; i < 4; i++) parametros.Add($"0x{(de64 ? U64(d, 0x40 + i * 8) : U32(d, 0x2c + i * 4)):x}");
        var modulos = new JsonArray();
        try { foreach (Modulo modulo in Triagem(d, de64)) modulos.Add(new JsonObject { ["nome"] = modulo.Nome, ["hits"] = modulo.Vezes }); }
        catch (Exception erro) when (erro is ArgumentOutOfRangeException or OverflowException) { modulos.Clear(); } // lista quebrada: fica só o código da parada
        return new JsonObject { ["bugcheck"] = U32(d, de64 ? 0x38 : 0x28), ["params"] = parametros, ["quando"] = de64 && d.Length >= 0xfb0 ? Hora(U64(d, 0xfa8)) : null, ["modulos"] = modulos };
    }

    /// <summary>A hora da parada em ms; nada quando o campo está vazio (fora de 2010 a 2100).</summary>
    private static JsonNode? Hora(ulong filetime)
    {
        long ms = (long)(filetime / 10000) - 11644473600000;
        return ms >= 1262304000000 && ms < 4102444800000 ? JsonValue.Create(ms) : null;
    }

    private static uint U32(ReadOnlySpan<byte> d, long onde) => BinaryPrimitives.ReadUInt32LittleEndian(d.Slice(checked((int)onde), 4));
    private static ulong U64(ReadOnlySpan<byte> d, long onde) => BinaryPrimitives.ReadUInt64LittleEndian(d.Slice(checked((int)onde), 8));
    private static ulong Endereco(ReadOnlySpan<byte> d, long onde, bool de64) => de64 ? U64(d, onde) : U32(d, onde);

    private static List<Modulo> Triagem(ReadOnlySpan<byte> d, bool de64)
    {
        int t = de64 ? 0x2000 : 0x1000, w = de64 ? 8 : 4;
        if (d.Length < t + 0x50) return [];
        long pilha = U32(d, t + 0x28), tamanhoDaPilha = U32(d, t + 0x2c), lista = U32(d, t + 0x30), total = U32(d, t + 0x34), nomes = U32(d, t + 0x38), tamanhoDosNomes = U32(d, t + 0x3c);
        if (total is 0 or > 1024 || tamanhoDaPilha > 1024 * 1024 || !Cabe(d, lista, 1) || !Cabe(d, nomes, tamanhoDosNomes) || !Cabe(d, pilha, tamanhoDaPilha)) return [];
        long passo = AcharPasso(d, lista, total, nomes, tamanhoDosNomes);
        if (passo == 0 || AcharBase(d, lista, total, passo, de64) is not var (inicio, tamanho)) return [];
        var modulos = new List<Modulo>();
        for (long i = 0; i < total; i++)
        {
            long e = lista + i * passo;
            ulong de = Endereco(d, e + inicio, de64);
            modulos.Add(new Modulo(Nome(d, U32(d, e), nomes, tamanhoDosNomes)!, de, de + U32(d, e + tamanho)));
        }
        for (long o = pilha; o + w <= pilha + tamanhoDaPilha; o += w)
        {
            ulong valor = Endereco(d, o, de64);
            if (modulos.Find(m => valor >= m.Inicio && valor < m.Fim) is { } achado) achado.Vezes++;
        }
        return [.. modulos.Where(m => m.Vezes > 0).OrderByDescending(m => m.Vezes).Take(8)];
    }

    private static bool Cabe(ReadOnlySpan<byte> d, long onde, long quanto) => onde > 0 && onde + quanto <= d.Length;

    private static string? Nome(ReadOnlySpan<byte> d, long onde, long nomes, long tamanho)
    {
        if (onde < nomes || onde + 4 > nomes + tamanho) return null;
        long letras = U32(d, onde);
        if (letras is 0 or > 260 || onde + 4 + letras * 2 > d.Length) return null;
        string nome = Encoding.Unicode.GetString(d.Slice((int)onde + 4, (int)letras * 2));
        return NomeDeDriver().IsMatch(nome) ? nome : null;
    }

    /// <summary>O tamanho de cada entrada muda entre versões do Windows: vale o que dá um nome certo em TODAS.</summary>
    private static long AcharPasso(ReadOnlySpan<byte> d, long lista, long total, long nomes, long tamanho)
    {
        for (long passo = 0x60; passo <= 0x180 && Cabe(d, lista, passo * total); passo += 8)
        {
            long i = 0;
            while (i < total && Nome(d, U32(d, lista + i * passo), nomes, tamanho) is not null) i++;
            if (i == total) return passo;
        }
        return 0;
    }

    /// <summary>Onde ficam o endereço e o tamanho do driver: um endereço do kernel em todas as entradas, com um tamanho possível logo depois.</summary>
    private static (long Inicio, long Tamanho)? AcharBase(ReadOnlySpan<byte> d, long lista, long total, long passo, bool de64)
    {
        int w = de64 ? 8 : 4;
        for (long o = w; o + 3 * w <= passo; o += w)
        {
            foreach (int salto in new[] { 2 * w, w })
            {
                long i = 0;
                while (i < total && Endereco(d, lista + i * passo + o, de64) >= (de64 ? KernelDe64 : KernelDe32) && U32(d, lista + i * passo + o + salto) is >= 0x1000 and <= 0x10000000) i++;
                if (i == total) return (o, o + salto);
            }
        }
        return null;
    }

    [GeneratedRegex(@"^[A-Za-z0-9_.\- ]+\.(sys|dll|exe)\z", RegexOptions.IgnoreCase)] private static partial Regex NomeDeDriver();
}
