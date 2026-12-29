using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/// <summary>Um passo do "Otimizar este PC", já conferido.</summary>
internal abstract record Passo(string Id);
/// <summary>Liga ou desliga um item do início, como o Gerenciador de Tarefas. Dado nulo = apagar o valor.</summary>
internal sealed record ItemDoInicio(string Id, string Chave, string Nome, byte[]? Dado) : Passo(Id);
/// <summary>Prioridade de um jogo. Classe nula = voltar ao padrão.</summary>
internal sealed record Prioridade(string Id, string Exe, int? Classe) : Passo(Id);
internal sealed record OpcaoDaPlaca(string Id, string Placa, string Palavra, string Valor) : Passo(Id);
internal sealed record Paginacao(string Id, bool Automatica) : Passo(Id);
internal sealed record Compressao(string Id, bool Ligada) : Passo(Id);

/*
 * Lê os passos do otimizador. As listas fechadas (origens do início, opções de placa de rede e programas em que o Nexo
 * não mexe) vêm de catalogo.json, gerado das mesmas listas do app. Este arquivo não toca no Windows.
 */
internal sealed partial class Passos(JsonObject raiz)
{
    internal const int MaxPassos = 160;
    private readonly Dictionary<string, string> _inicio = raiz["inicio"]!.AsObject().ToDictionary(par => par.Key, par => (string)par.Value!);
    private readonly HashSet<string> _placa = [.. raiz["placa"]!.AsArray().Select(palavra => (string)palavra!)];
    private readonly Regex _protegidos = new((string)raiz["protegidos"]!, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Lê { changes: [{ id, kind, … }] }. Um passo inválido recusa o pedido inteiro, antes de qualquer mudança.</summary>
    public IReadOnlyList<Passo> Ler(JsonObject args)
    {
        JsonArray mudancas = args["changes"] as JsonArray ?? throw new ArgumentException("pedido sem mudanças");
        if (mudancas.Count is 0 or > MaxPassos) throw new ArgumentException("quantidade de mudanças inválida");
        Passo[] passos = [.. mudancas.Select(mudanca => Um(mudanca as JsonObject ?? throw new ArgumentException("mudança inválida")))];
        if (passos.Select(passo => passo.Id).Distinct().Count() != passos.Length) throw new ArgumentException("identificador repetido");
        return passos;
    }

    private Passo Um(JsonObject mudanca)
    {
        string id = Texto(mudanca, "id");
        if (!IdSeguro().IsMatch(id)) throw new ArgumentException("mudança sem identificador válido");
        return Texto(mudanca, "kind") switch
        {
            "startup" => Inicio(id, mudanca),
            "priority" => new Prioridade(id, Jogo(id, Texto(mudanca, "exe")), Classe(id, mudanca["value"])),
            "nic" => Placa(id, mudanca),
            "pagefile" => new Paginacao(id, Bool(id, mudanca["auto"])),
            "compressao" => new Compressao(id, Bool(id, mudanca["ligada"])),
            "irq" => Interrupcao.Ler(id, Texto(mudanca, "device"), Texto(mudanca, "what"), mudanca["back"]),
            _ => throw new ArgumentException($"{id}: tipo de mudança desconhecido")
        };
    }

    private ItemDoInicio Inicio(string id, JsonObject mudanca)
    {
        if (!_inicio.TryGetValue(Texto(mudanca, "source"), out string? chave)) throw new ArgumentException($"{id}: origem do item inválida");
        string nome = Texto(mudanca, "name");
        if (!NomeDoInicio().IsMatch(nome)) throw new ArgumentException($"{id}: nome do item inválido");
        if (mudanca["value"] is null) return new ItemDoInicio(id, chave, nome, null);
        string hex = Texto(mudanca, "value");
        if (!Bytes().IsMatch(hex)) throw new ArgumentException($"{id}: valor do item inválido");
        return new ItemDoInicio(id, chave, nome, Convert.FromHexString(hex));
    }

    private string Jogo(string id, string exe) =>
        NomeDeExe().IsMatch(exe) && !_protegidos.IsMatch(exe) ? exe : throw new ArgumentException($"{id}: o Nexo não mexe nesse programa");

    private static int? Classe(string id, JsonNode? valor)
    {
        if (valor is null) return null;
        return valor is JsonValue dado && dado.TryGetValue(out int classe) && classe is >= 1 and <= 6 ? classe : throw new ArgumentException($"{id}: prioridade inválida");
    }

    private OpcaoDaPlaca Placa(string id, JsonObject mudanca)
    {
        string placa = Texto(mudanca, "guid"), palavra = Texto(mudanca, "keyword"), valor = Texto(mudanca, "value");
        if (!Guid.TryParseExact(placa, "B", out Guid guid)) throw new ArgumentException($"{id}: placa de rede inválida");
        if (!_placa.Contains(palavra)) throw new ArgumentException($"{id}: opção da placa fora do catálogo");
        if (!ValorDaPlaca().IsMatch(valor)) throw new ArgumentException($"{id}: valor da placa inválido");
        return new OpcaoDaPlaca(id, guid.ToString("B"), palavra, valor);
    }

    private static bool Bool(string id, JsonNode? valor) =>
        valor is JsonValue dado && dado.TryGetValue(out bool ligado) ? ligado : throw new ArgumentException($"{id}: valor inválido");

    private static string Texto(JsonObject de, string campo) =>
        de[campo] is JsonValue valor && valor.GetValueKind() == JsonValueKind.String ? (string)valor! : "";

    [GeneratedRegex(@"^c[0-9]{1,3}\z")] private static partial Regex IdSeguro();
    [GeneratedRegex(@"^[^\u0000-\u001f""\\`]{1,200}\z")] private static partial Regex NomeDoInicio();
    [GeneratedRegex(@"^([0-9A-F]{2}){1,32}\z")] private static partial Regex Bytes();
    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9 _.()+-]{0,80}\.[eE][xX][eE]\z")] private static partial Regex NomeDeExe();
    [GeneratedRegex(@"^[0-9]{1,4}\z")] private static partial Regex ValorDaPlaca();
}
