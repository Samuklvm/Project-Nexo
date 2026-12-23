using System.Text.Json.Nodes;
using Nexo.PrivilegeHost;

/// <summary>
/// Uma placa de vídeo de mentira para as regras de CuidadoDasVentoinhas.cs. { ventoinhas, alvo, manual, passos: [{ calor, outro, presa, recusa, fim }] }
/// → uma linha por passo: { motivo, giro, modos, segurando }. outro: outro programa pôs esse giro; presa: o driver não devolve.
/// </summary>
internal sealed class PlacaFalsa(int quantas, int alvo, bool manual) : IVentoinhas
{
    private readonly int[] _giros = [.. Enumerable.Repeat(alvo, quantas)];
    private readonly bool[] _manual = [.. Enumerable.Repeat(manual, quantas)];
    private int? _calor;
    private bool _presa, _recusa;

    public IReadOnlyList<Ventoinha> Todas() => [.. Enumerable.Range(0, _giros.Length).Select(i => new Ventoinha(0, (uint)i))];
    public int? Calor(uint placa) => _calor;
    public (bool Manual, int Alvo)? Ler(Ventoinha v) => (_manual[v.Numero], _giros[v.Numero]);
    public (int Min, int Max)? Faixa(uint placa) => (0, 100);
    public bool Por(Ventoinha v, int porcento) { if (_recusa) return false; (_manual[v.Numero], _giros[v.Numero]) = (true, porcento); return true; }
    public bool Devolver(Ventoinha v) { if (!_presa) _manual[v.Numero] = false; return !_presa; }

    public static JsonNode Rodar(JsonObject dados)
    {
        var placa = new PlacaFalsa((int)dados["ventoinhas"]!, (int)dados["alvo"]!, (bool?)dados["manual"] == true);
        var cuidado = new CuidadoDasVentoinhas(placa);
        var saida = new JsonArray();
        foreach (JsonNode? um in dados["passos"]!.AsArray())
        {
            JsonObject passo = um!.AsObject();
            placa._calor = (int?)passo["calor"];
            placa._presa = (bool?)passo["presa"] == true;
            placa._recusa = (bool?)passo["recusa"] == true;
            if (passo["outro"] is { } outro) (placa._manual[0], placa._giros[0]) = (true, (int)outro);
            if ((bool?)passo["fim"] == true) cuidado.Desistir("parado");
            else if (saida.Count == 0) cuidado.Comecar();
            else cuidado.Rodada();
            saida.Add(new JsonObject { ["motivo"] = cuidado.Motivo, ["giro"] = cuidado.Giro, ["manual"] = new JsonArray([.. placa._manual.Select(m => (JsonNode)m)]) });
        }
        return saida;
    }
}
