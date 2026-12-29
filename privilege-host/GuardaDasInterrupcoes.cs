using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/// <summary>Um valor do Registro como ele está gravado: o tipo e os bytes, sem interpretar.</summary>
internal sealed record ValorCru(uint Tipo, byte[] Bytes);

/// <summary>O caminho de volta: quantas das duas chaves já existiam (0 a 2) e cada valor de antes. Valor nulo = não existia.</summary>
internal sealed partial record Volta(int Chaves, IReadOnlyDictionary<string, ValorCru?> Valores)
{
    private const int MaxBytes = 128;
    private const uint MaxTipo = 11; // REG_QWORD, o último tipo que o Windows define

    /// <summary>{ keys, values: { NOME: null | { type, hex } } }, com exatamente os nomes desta parte.</summary>
    public static Volta Ler(string id, string parte, JsonNode? no)
    {
        if (no is not JsonObject { Count: 2 } de || de["values"] is not JsonObject valores) throw new ArgumentException($"{id}: volta inválida");
        string[] nomes = Interrupcao.Nomes(parte);
        if (valores.Count != nomes.Length) throw new ArgumentException($"{id}: volta com outros valores");
        return new Volta(Inteiro(id, de["keys"], 2), nomes.ToDictionary(nome => nome, nome => valores.TryGetPropertyValue(nome, out JsonNode? valor) ? Valor(id, valor) : throw new ArgumentException($"{id}: volta sem {nome}")));
    }

    public JsonObject Json() => new()
    {
        ["keys"] = Chaves,
        ["values"] = new JsonObject(Valores.Select(par => KeyValuePair.Create(par.Key, par.Value is { } v ? (JsonNode)new JsonObject { ["type"] = v.Tipo, ["hex"] = Convert.ToHexString(v.Bytes) } : null)))
    };

    private static ValorCru? Valor(string id, JsonNode? no)
    {
        if (no is null) return null;
        if (no is not JsonObject { Count: 2 } valor || valor["hex"] is not JsonValue texto || !texto.TryGetValue(out string? hex) || !Bytes().IsMatch(hex) || hex.Length > MaxBytes * 2) throw new ArgumentException($"{id}: valor de volta inválido");
        return new ValorCru((uint)Inteiro(id, valor["type"], (int)MaxTipo), Convert.FromHexString(hex));
    }

    private static int Inteiro(string id, JsonNode? no, int max) =>
        no is JsonValue dado && dado.TryGetValue(out int valor) && valor >= 0 && valor <= max ? valor : throw new ArgumentException($"{id}: número de volta inválido");

    [GeneratedRegex(@"^([0-9A-F]{2})*\z")] private static partial Regex Bytes();
}

/// <summary>
/// Como um aparelho interno chama o processador (v0.11.21, item 16). Parte "msi": por mensagem, no lugar da linha
/// compartilhada. Parte "nucleos": em quais núcleos ele pode cair. De nulo = aplicar; senão, devolver exatamente aquilo.
/// </summary>
internal sealed partial record Interrupcao(string Id, string Aparelho, string Parte, Volta? De) : Passo(Id)
{
    internal const string Msi = "msi", Nucleos = "nucleos";

    /// <summary>Os únicos valores que o serviço toca. DevicePriority não está aqui, e nunca muda.</summary>
    internal static string[] Nomes(string parte) => parte switch
    {
        Msi => ["MSISupported"],
        Nucleos => ["DevicePolicy", "AssignmentSetOverride"],
        _ => throw new ArgumentException("parte desconhecida")
    };

    public static Interrupcao Ler(string id, string aparelho, string parte, JsonNode? volta)
    {
        if (!Pci().IsMatch(aparelho)) throw new ArgumentException($"{id}: aparelho inválido");
        if (parte is not (Msi or Nucleos)) throw new ArgumentException($"{id}: parte inválida");
        return new Interrupcao(id, aparelho, parte, volta is null ? null : Volta.Ler(id, parte, volta));
    }

    [GeneratedRegex(@"^PCI\\VEN_[0-9A-Fa-f]{4}&DEV_[0-9A-Fa-f]{4}[&A-Za-z0-9_]{0,60}\\[A-Za-z0-9&_.-]{1,80}\z")] private static partial Regex Pci();
}

/*
 * Uma placa que não aceita a mudança pode deixar o Windows sem imagem ou sem abrir, e aí a pessoa não tem como clicar em
 * "desfazer". Por isso cada mudança fica anotada como esperando até alguém confirmar, no app, que o PC abriu bem:
 *  - o Windows abriu, caiu e abriu de novo sem ninguém confirmar: o serviço devolve sozinho;
 *  - abriu duas vezes e ninguém confirmou (tela preta e botão de desligar também dão um desligamento limpo): devolve também.
 * Aqui só estão as contas; quem lê e grava no Windows é Interrupcoes.cs.
 */
internal sealed class GuardaDasInterrupcoes
{
    private const int MaxInicios = 2;
    internal sealed record Espera(string Aparelho, string Parte, Volta Volta);

    /// <summary>Quantas vezes o Windows já abriu com a mudança, e se da última vez ele fechou direito.</summary>
    public int Inicios { get; private set; }
    private bool _limpo;
    private readonly List<Espera> _esperando = [];
    private readonly List<(string Aparelho, string Parte)> _devolvidas = [];
    public IReadOnlyList<Espera> Esperando => _esperando;
    public bool Vazia => _esperando.Count == 0 && _devolvidas.Count == 0;

    public static GuardaDasInterrupcoes Ler(string? texto)
    {
        var guarda = new GuardaDasInterrupcoes();
        if (string.IsNullOrEmpty(texto)) return guarda;
        JsonObject de = JsonNode.Parse(texto)!.AsObject();
        guarda.Inicios = (int)de["boots"]!;
        guarda._limpo = (bool)de["clean"]!;
        foreach (JsonNode? item in de["waiting"]!.AsArray())
        {
            Interrupcao lida = Interrupcao.Ler("guarda", (string)item!["device"]!, (string)item["what"]!, item["back"]);
            guarda._esperando.Add(new Espera(lida.Aparelho, lida.Parte, lida.De ?? throw new ArgumentException("guarda sem volta")));
        }
        foreach (JsonNode? item in de["returned"]!.AsArray()) guarda._devolvidas.Add(((string)item!["device"]!, (string)item["what"]!));
        return guarda;
    }

    public string Texto()
    {
        JsonObject tudo = Estado();
        tudo["clean"] = _limpo;
        foreach ((JsonNode? item, Espera espera) in tudo["waiting"]!.AsArray().Zip(_esperando)) item!["back"] = espera.Volta.Json();
        return tudo.ToJsonString();
    }

    /// <summary>{ boots, waiting: [{ device, what }], returned: [{ device, what }] }: o que o app pode ver.</summary>
    public JsonObject Estado() => new()
    {
        ["boots"] = Inicios,
        ["waiting"] = new JsonArray([.. _esperando.Select(e => Par(e.Aparelho, e.Parte))]),
        ["returned"] = new JsonArray([.. _devolvidas.Select(d => Par(d.Aparelho, d.Parte))])
    };

    /// <summary>Antes de gravar. Mudar de novo a mesma parte guarda a volta mais antiga, que é a do Windows da pessoa.</summary>
    public Volta Anotar(string aparelho, string parte, Volta volta)
    {
        Inicios = 0;
        _limpo = false;
        _devolvidas.RemoveAll(d => Mesmo(d.Aparelho, d.Parte, aparelho, parte));
        if (_esperando.Find(e => Mesmo(e.Aparelho, e.Parte, aparelho, parte)) is { } ja) return ja.Volta;
        _esperando.Add(new Espera(aparelho, parte, volta));
        return volta;
    }

    public void Esquecer(string aparelho, string parte) => _esperando.RemoveAll(e => Mesmo(e.Aparelho, e.Parte, aparelho, parte));

    /// <summary>O serviço abriu. true: é hora de devolver tudo o que está esperando.</summary>
    public bool Abriu(bool mesmoInicio)
    {
        bool caiu = !_limpo;
        _limpo = false;
        if (_esperando.Count == 0 || mesmoInicio) return false;
        Inicios++;
        return Inicios > 1 && (caiu || Inicios > MaxInicios);
    }

    public void Fechou() => _limpo = true;

    /// <summary>Uma pessoa está usando o PC depois do reinício. Antes dele, a mudança ainda não vale e não há o que confirmar.</summary>
    public bool Confirmar()
    {
        if (Inicios == 0) return false;
        _esperando.Clear();
        return true;
    }

    public void Devolvida(Espera espera)
    {
        _esperando.Remove(espera);
        _devolvidas.Add((espera.Aparelho, espera.Parte));
    }

    public void Vistas() => _devolvidas.Clear();

    private static JsonObject Par(string aparelho, string parte) => new() { ["device"] = aparelho, ["what"] = parte };
    private static bool Mesmo(string umAparelho, string umaParte, string aparelho, string parte) => umaParte == parte && string.Equals(umAparelho, aparelho, StringComparison.OrdinalIgnoreCase);
}
