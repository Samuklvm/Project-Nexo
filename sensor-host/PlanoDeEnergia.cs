using System.Runtime.InteropServices;
using System.Text;

namespace Nexo.SensorHost;

internal sealed record ValorDeEnergia(uint Ac, uint Dc, uint? Min, uint? Max, uint[]? Indexes);
internal sealed record PlanoLido(Guid Guid, string Name, bool Active);

/*
 * Os planos de energia pela powrprof.dll (0.11.20, item 66): lê todas as opções de um plano, inclusive as escondidas, e
 * grava várias de uma vez, no lugar de abrir o powercfg.exe para cada uma. Duas travas valem aqui, não no app:
 *  - só se grava num plano que o Nexo criou (o nome começa com "Nexo"): o plano da pessoa nunca é editado;
 *  - o que a política da empresa (GPO ou Intune) decidiu não é mudado. O powercfg confere isso; as funções da dll não.
 */
internal static class PlanoDeEnergia
{
    private const uint EscolherPlano = 19, UmPlano = 16, UmGrupo = 17, UmaOpcao = 18, NaTomada = 0, NaBateria = 1, Politica = 1260;
    private static readonly Guid SemGrupo = new("fea3413e-7e05-4911-9a71-700331f1c294");

    /// <summary>O pedido vem nos argumentos; a resposta é um objeto só. Recusa vira { erro }, com um código que o app entende.</summary>
    public static object Atender(string[] args)
    {
        try
        {
            return args switch
            {
                ["ativo"] => new { guid = Ativo() },
                ["planos"] => Planos(),
                ["ler", var plano] => Ler(plano == "ativo" ? Ativo() : Guid.Parse(plano)),
                ["copiar", var plano, var nome, var explica] => new { guid = Copiar(Guid.Parse(plano), nome, explica) },
                ["gravar", var plano, .. var valores] => new { recusados = Gravar(Guid.Parse(plano), valores) },
                ["ativar", var plano] => Ativar(Guid.Parse(plano)),
                _ => new { erro = "pedido" },
            };
        }
        catch (Exception erro) when (erro is Recusa or FormatException or OverflowException)
        {
            return new { erro = erro is Recusa ? erro.Message : "pedido" };
        }
    }

    private delegate uint Enumerar(uint indice, out Guid achado, ref uint tamanho);

    private static Guid Ativo()
    {
        Conferir(PowerGetActiveScheme(0, out nint onde));
        try { return Marshal.PtrToStructure<Guid>(onde); }
        finally { _ = LocalFree(onde); }
    }

    private static List<PlanoLido> Planos()
    {
        Guid ativo = Ativo();
        return Listar((uint i, out Guid achado, ref uint tamanho) => PowerEnumerate(0, 0, 0, UmPlano, i, out achado, ref tamanho)).ConvertAll(plano => new PlanoLido(plano, Nome(plano), plano == ativo));
    }

    /// <summary>Todas as opções do plano, na chave "grupo/opção". A que o Windows não deixa ler fica de fora.</summary>
    private static Dictionary<string, ValorDeEnergia> Ler(Guid plano)
    {
        var tudo = new Dictionary<string, ValorDeEnergia>();
        List<Guid> grupos = Listar((uint i, out Guid achado, ref uint tamanho) => PowerEnumerate(0, plano, 0, UmGrupo, i, out achado, ref tamanho));
        foreach (Guid grupo in grupos.Prepend(SemGrupo).Distinct())
        {
            foreach (Guid opcao in Listar((uint i, out Guid achado, ref uint tamanho) => PowerEnumerate(0, plano, grupo, UmaOpcao, i, out achado, ref tamanho)))
            {
                if (PowerReadACValueIndex(0, plano, grupo, opcao, out uint ac) != 0 || PowerReadDCValueIndex(0, plano, grupo, opcao, out uint dc) != 0) continue;
                bool faixa = PowerIsSettingRangeDefined(grupo, opcao) != 0;
                uint? min = faixa && PowerReadValueMin(0, grupo, opcao, out uint de) == 0 ? de : null;
                uint? max = faixa && PowerReadValueMax(0, grupo, opcao, out uint ate) == 0 ? ate : null;
                tudo[$"{grupo}/{opcao}"] = new ValorDeEnergia(ac, dc, min, max, faixa ? null : Possiveis(grupo, opcao));
            }
        }
        return tudo;
    }

    /// <summary>Os números que a opção aceita, quando ela é uma lista e não uma faixa.</summary>
    private static uint[]? Possiveis(Guid grupo, Guid opcao)
    {
        var aceitos = new List<uint>();
        for (uint i = 0; i < 256; i++)
        {
            uint tamanho = 0;
            uint codigo = PowerReadPossibleFriendlyName(0, grupo, opcao, i, null, ref tamanho);
            if (codigo is not 0 and not MaisDados) break;
            aceitos.Add(i);
        }
        return aceitos.Count > 0 ? [.. aceitos] : null;
    }

    private static Guid Copiar(Guid origem, string nome, string explica)
    {
        if (!nome.StartsWith("Nexo", StringComparison.Ordinal)) throw new Recusa("alheio");
        nint onde = 0; // zero pede ao Windows um plano com identificador novo
        Conferir(PowerDuplicateScheme(0, origem, ref onde));
        Guid novo;
        try { novo = Marshal.PtrToStructure<Guid>(onde); }
        finally { _ = LocalFree(onde); }
        byte[] textoNome = Encoding.Unicode.GetBytes(nome + '\0'), textoExplica = Encoding.Unicode.GetBytes(explica + '\0');
        uint codigo = PowerWriteFriendlyName(0, novo, 0, 0, textoNome, (uint)textoNome.Length);
        if (codigo == 0) codigo = PowerWriteDescription(0, novo, 0, 0, textoExplica, (uint)textoExplica.Length);
        if (codigo == 0) return novo;
        _ = PowerDeleteScheme(0, novo); // sem nome, a cópia ficaria igual ao plano da pessoa na lista do Windows
        throw new Recusa($"codigo-{codigo}");
    }

    /// <summary>Cada valor é "grupo/opção=tomada" ou "grupo/opção=tomada,bateria". Devolve as opções que o Windows recusou.</summary>
    private static List<string> Gravar(Guid plano, string[] valores)
    {
        if (!Nome(plano).StartsWith("Nexo", StringComparison.Ordinal)) throw new Recusa("alheio");
        var recusados = new List<string>();
        // Entende tudo antes de gravar a primeira: um pedido torto não deixa o plano pela metade.
        foreach (var (onde, ac, dc) in valores.Select(Entender).ToList())
        {
            string[] partes = onde.Split('/');
            Guid grupo = Guid.Parse(partes[0]), opcao = Guid.Parse(partes[1]);
            bool livre = PowerSettingAccessCheck(NaTomada, opcao) != Politica && (dc is null || PowerSettingAccessCheck(NaBateria, opcao) != Politica);
            if (!livre || PowerWriteACValueIndex(0, plano, grupo, opcao, ac) != 0 || (dc is { } bateria && PowerWriteDCValueIndex(0, plano, grupo, opcao, bateria) != 0)) recusados.Add(onde);
        }
        return recusados;
    }

    private static (string Onde, uint Ac, uint? Dc) Entender(string valor)
    {
        if (valor.Split('=') is not [var onde, var numeros] || onde.Split('/').Length != 2 || !onde.Split('/').All(parte => Guid.TryParse(parte, out _))) throw new FormatException();
        string[] dois = numeros.Split(',');
        return (onde, uint.Parse(dois[0]), dois.Length > 1 ? uint.Parse(dois[1]) : null);
    }

    /// <summary>Ativar o plano que já é o ativo também serve: é o que faz o Windows usar os valores recém-gravados.</summary>
    private static object Ativar(Guid plano)
    {
        Conferir(PowerSettingAccessCheck(EscolherPlano, 0));
        Conferir(PowerSetActiveScheme(0, plano));
        return new { guid = Ativo() };
    }

    private static List<Guid> Listar(Enumerar enumerar)
    {
        var achados = new List<Guid>();
        for (uint i = 0; i < 4096; i++)
        {
            uint tamanho = 16;
            if (enumerar(i, out Guid achado, ref tamanho) != 0) break;
            achados.Add(achado);
        }
        return achados;
    }

    private static string Nome(Guid plano)
    {
        uint tamanho = 0;
        if (PowerReadFriendlyName(0, plano, 0, 0, null, ref tamanho) is not 0 and not MaisDados || tamanho == 0) return "";
        byte[] texto = new byte[tamanho];
        return PowerReadFriendlyName(0, plano, 0, 0, texto, ref tamanho) == 0 ? Encoding.Unicode.GetString(texto).TrimEnd('\0') : "";
    }

    private static void Conferir(uint codigo)
    {
        if (codigo != 0) throw new Recusa(codigo == Politica ? "politica" : $"codigo-{codigo}");
    }

    private sealed class Recusa(string motivo) : Exception(motivo);

    private const uint MaisDados = 234;
    private const string Dll = "powrprof.dll";
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint LocalFree(nint memory);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerGetActiveScheme(nint root, out nint scheme);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerSetActiveScheme(nint root, in Guid scheme);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerSettingAccessCheck(uint access, in Guid setting);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerSettingAccessCheck(uint access, nint setting);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerEnumerate(nint root, nint scheme, nint group, uint access, uint index, out Guid found, ref uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerEnumerate(nint root, in Guid scheme, nint group, uint access, uint index, out Guid found, ref uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerEnumerate(nint root, in Guid scheme, in Guid group, uint access, uint index, out Guid found, ref uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadACValueIndex(nint root, in Guid scheme, in Guid group, in Guid setting, out uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadDCValueIndex(nint root, in Guid scheme, in Guid group, in Guid setting, out uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerWriteACValueIndex(nint root, in Guid scheme, in Guid group, in Guid setting, uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerWriteDCValueIndex(nint root, in Guid scheme, in Guid group, in Guid setting, uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern byte PowerIsSettingRangeDefined(in Guid group, in Guid setting);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadValueMin(nint root, in Guid group, in Guid setting, out uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadValueMax(nint root, in Guid group, in Guid setting, out uint value);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadPossibleFriendlyName(nint root, in Guid group, in Guid setting, uint index, byte[]? text, ref uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerReadFriendlyName(nint root, in Guid scheme, nint group, nint setting, byte[]? text, ref uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerDuplicateScheme(nint root, in Guid source, ref nint copy);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerWriteFriendlyName(nint root, in Guid scheme, nint group, nint setting, byte[] text, uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerWriteDescription(nint root, in Guid scheme, nint group, nint setting, byte[] text, uint size);
    [DllImport(Dll, ExactSpelling = true)] private static extern uint PowerDeleteScheme(nint root, in Guid scheme);
}
