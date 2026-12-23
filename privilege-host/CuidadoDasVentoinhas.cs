namespace Nexo.PrivilegeHost;

/// <summary>Uma ventoinha de uma placa de vídeo, como o driver numera.</summary>
internal readonly record struct Ventoinha(uint Placa, uint Numero);

/// <summary>O que o driver sabe fazer (Nvml.cs). null: ele não respondeu.</summary>
internal interface IVentoinhas
{
    IReadOnlyList<Ventoinha> Todas();
    int? Calor(uint placa);
    (bool Manual, int Alvo)? Ler(Ventoinha ventoinha);
    (int Min, int Max)? Faixa(uint placa);
    bool Por(Ventoinha ventoinha, int porcento);
    /// <summary>De volta ao controle da placa, conferido: true só se o driver disser que voltou.</summary>
    bool Devolver(Ventoinha ventoinha);
}

/*
 * Quanto girar as ventoinhas da placa de vídeo com um jogo aberto (v0.11.20, item 64). As regras, sem Windows nem driver:
 *  - a curva só esfria: nunca abaixo de 30%, 100% a partir de 78 °C, e nunca menos do que a placa já pedia nesse calor;
 *  - sobe na hora e desce devagar, para o barulho não ficar indo e voltando;
 *  - qualquer dúvida (leitura que falha, outro programa mexendo) devolve tudo ao controle da placa, na mesma rodada;
 *  - uma ventoinha que o driver não devolveu continua na lista, a 100%, e é tentada de novo até voltar.
 */
internal sealed class CuidadoDasVentoinhas(IVentoinhas placas)
{
    internal const int Minimo = 30;
    private const int Folga = 3, Descida = 3, Respiro = 4; // % de diferença aceita, % por rodada, °C antes de descer
    private static readonly (int Calor, int Giro)[] Pontos = [(40, 35), (50, 42), (60, 55), (70, 75), (78, 100)];

    private sealed class Presa(Ventoinha qual, int calor, int alvo, (int Min, int Max) faixa)
    {
        public readonly Ventoinha Qual = qual;
        public int Posto = -1;
        public int Giro(int agora) => Math.Clamp(Math.Max(Curva(agora), agora >= calor ? alvo : 0), Math.Max(Minimo, faixa.Min), Math.Max(Minimo, faixa.Max));
    }

    private readonly List<Presa> _presas = [];
    /// <summary>Por que não está cuidando: sem-ventoinha, outro-programa, sem-leitura ou negado. null: está.</summary>
    public string? Motivo { get; private set; } = "parado";
    /// <summary>Alguma ventoinha ainda está fora do controle da placa.</summary>
    public bool Segurando => _presas.Count > 0;
    public int? Calor { get; private set; }
    public int? Giro => Segurando ? _presas.Max(p => p.Posto) : null;

    public static int Curva(int calor)
    {
        if (calor <= Pontos[0].Calor) return Pontos[0].Giro;
        for (int i = 1; i < Pontos.Length; i++)
        {
            (int c0, int g0) = Pontos[i - 1];
            (int c1, int g1) = Pontos[i];
            if (calor < c1) return g0 + (int)Math.Ceiling((g1 - g0) * (calor - c0) / (double)(c1 - c0));
        }
        return 100;
    }

    public void Comecar()
    {
        if (Segurando) return;
        IReadOnlyList<Ventoinha> todas = placas.Todas();
        if (todas.Count == 0) { Motivo = "sem-ventoinha"; return; }
        var novas = new List<Presa>();
        foreach (Ventoinha v in todas)
        {
            if (placas.Ler(v) is not { } lida || placas.Calor(v.Placa) is not { } calor || placas.Faixa(v.Placa) is not { } faixa) { Motivo = "sem-leitura"; return; }
            if (lida.Manual) { Motivo = "outro-programa"; return; } // a pessoa já escolheu um giro, ou outro programa cuida disso
            novas.Add(new Presa(v, calor, lida.Alvo, faixa));
        }
        _presas.AddRange(novas);
        Motivo = null;
        Rodada();
    }

    /// <summary>Uma volta do cuidado. Depois de uma desistência, só tenta devolver o que faltou.</summary>
    public void Rodada()
    {
        if (Motivo is not null) { Devolver(); return; }
        int maior = int.MinValue;
        foreach (IGrouping<uint, Presa> placa in _presas.GroupBy(p => p.Qual.Placa).ToList())
        {
            if (placas.Calor(placa.Key) is not { } calor) { Desistir("sem-leitura"); return; }
            maior = Math.Max(maior, calor);
            foreach (Presa p in placa) if (Uma(p, calor) is { } motivo) { Desistir(motivo); return; }
        }
        Calor = maior;
    }

    public bool Desistir(string motivo) { Motivo = motivo; Calor = null; return Devolver(); }

    private string? Uma(Presa p, int calor)
    {
        if (p.Posto >= 0)
        {
            if (placas.Ler(p.Qual) is not { } lida) return "sem-leitura";
            if (!lida.Manual || Math.Abs(lida.Alvo - p.Posto) > Folga) return "outro-programa";
        }
        int quer = p.Giro(calor), giro = quer >= p.Posto ? quer : Math.Min(p.Posto, Math.Max(p.Giro(calor + Respiro), p.Posto - Descida));
        if (giro == p.Posto) return null;
        if (!placas.Por(p.Qual, giro)) return "negado";
        p.Posto = giro;
        return null;
    }

    private bool Devolver()
    {
        _presas.RemoveAll(p => placas.Devolver(p.Qual));
        foreach (Presa p in _presas) if (placas.Por(p.Qual, 100)) p.Posto = 100;
        return _presas.Count == 0;
    }
}
