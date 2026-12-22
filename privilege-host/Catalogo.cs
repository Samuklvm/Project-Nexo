using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/// <summary>Um valor a gravar em HKLM, já conferido. Dado nulo = apagar o valor.</summary>
internal sealed record Gravacao(string Chave, string Nome, bool Texto, object? Dado);

/// <summary>Um ajuste do Raio-X: os valores dele dão certo ou falham juntos.</summary>
internal sealed record Ajuste(string Id, IReadOnlyList<Gravacao> Valores);

/*
 * O que o serviço aceita gravar: só os valores de HKLM que estão em catalogo.json, embutido no executável e gerado do
 * catálogo do Raio-X por scripts/privilege-catalog.cjs. Um pedido nunca escolhe a chave livremente. Este arquivo não
 * toca no Windows: dá para testar em qualquer sistema.
 */
internal sealed partial class Catalogo
{
    internal const int MaxAjustes = 160;
    private readonly Dictionary<string, bool> _textoPorValor = new(StringComparer.OrdinalIgnoreCase);

    public static Catalogo Embutido()
    {
        using Stream fluxo = typeof(Catalogo).Assembly.GetManifestResourceStream("catalogo.json") ?? throw new InvalidOperationException("catálogo ausente");
        return new Catalogo(JsonNode.Parse(fluxo)!.AsObject());
    }

    internal Catalogo(JsonObject raiz)
    {
        foreach (JsonNode? item in raiz["valores"]!.AsArray())
            _textoPorValor.Add(Id((string)item!["key"]!, (string)item["name"]!), (string)item["type"]! == "sz");
        Passos = new Passos(raiz["otimizador"]!.AsObject());
    }

    /// <summary>O que o "Otimizar este PC" pode pedir.</summary>
    public Passos Passos { get; }

    public int Total => _textoPorValor.Count;

    private static string Id(string chave, string nome) => $"{chave}\n{nome}";

    /// <summary>Lê { changes: [{ id, values: [{ key, name, value }] }] }. Qualquer coisa fora do catálogo recusa o pedido inteiro.</summary>
    public IReadOnlyList<Ajuste> Ler(JsonObject args)
    {
        JsonArray mudancas = args["changes"] as JsonArray ?? throw new ArgumentException("pedido sem mudanças");
        if (mudancas.Count is 0 or > MaxAjustes) throw new ArgumentException("quantidade de mudanças inválida");
        return [.. mudancas.Select(mudanca =>
        {
            string id = (string?)mudanca?["id"] ?? "";
            if (!IdSeguro().IsMatch(id)) throw new ArgumentException("ajuste sem nome válido");
            JsonArray valores = mudanca!["values"] as JsonArray ?? throw new ArgumentException($"{id}: sem valores");
            if (valores.Count is 0 or > 8) throw new ArgumentException($"{id}: quantidade de valores inválida");
            return new Ajuste(id, [.. valores.Select(valor => Um(id, valor))]);
        })];
    }

    private Gravacao Um(string id, JsonNode? valor)
    {
        string chave = (string?)valor?["key"] ?? "", nome = (string?)valor?["name"] ?? "";
        if (!_textoPorValor.TryGetValue(Id(chave, nome), out bool texto)) throw new ArgumentException($"{id}: valor fora do catálogo");
        if (valor!["value"] is not JsonValue dado) return new Gravacao(chave, nome, texto, null);
        if (texto)
        {
            if (dado.GetValueKind() != JsonValueKind.String || !TextoSeguro().IsMatch((string)dado!)) throw new ArgumentException($"{id}: texto inválido");
            return new Gravacao(chave, nome, true, (string)dado!);
        }
        if (dado.GetValueKind() != JsonValueKind.Number || !dado.TryGetValue(out uint numero)) throw new ArgumentException($"{id}: número inválido");
        // O Registro guarda DWORD como Int32 com os mesmos bits.
        return new Gravacao(chave, nome, false, unchecked((int)numero));
    }

    /// <summary>Índice da placa e servidores de DNS, separados por família. Listas vazias = voltar aos da rede.</summary>
    public static (uint Placa, string V4, string V6) LerDns(JsonObject args)
    {
        if (args["ifIndex"] is not JsonValue indice || !indice.TryGetValue(out uint placa) || placa is 0 or > 1_000_000) throw new ArgumentException("placa de rede inválida");
        if ((bool?)args["reset"] == true) return (placa, "", "");
        JsonArray lista = args["servers"] as JsonArray ?? [];
        if (lista.Count is 0 or > 6) throw new ArgumentException("servidores de DNS inválidos");
        IPAddress[] ips = [.. lista.Select(item => IPAddress.TryParse((string?)item, out IPAddress? ip) ? ip : throw new ArgumentException("servidor de DNS inválido"))];
        string Juntar(System.Net.Sockets.AddressFamily familia) => string.Join(',', ips.Where(ip => ip.AddressFamily == familia).Select(ip => ip.ToString()));
        return (placa, Juntar(System.Net.Sockets.AddressFamily.InterNetwork), Juntar(System.Net.Sockets.AddressFamily.InterNetworkV6));
    }

    /// <summary>Descrição do ponto de restauração: só o que aparece bem na lista do Windows, até 64 caracteres.</summary>
    public static string LerDescricao(JsonObject args)
    {
        string limpa = ForaDaDescricao().Replace((string?)args["description"] ?? "", " ").Trim();
        if (limpa.Length == 0) limpa = "Nexo Device Care";
        return limpa.Length > 64 ? limpa[..64] : limpa;
    }

    [GeneratedRegex(@"^[a-z0-9-]{1,48}\z")] private static partial Regex IdSeguro();
    [GeneratedRegex(@"^[A-Za-z0-9 _.\-=;]{0,200}\z")] private static partial Regex TextoSeguro();
    [GeneratedRegex(@"[^\p{L}\p{N} .,:()\-]")] private static partial Regex ForaDaDescricao();
}
