using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/// <summary>Quem pediu para o PC não dormir, pela saída do "powercfg /requests". Sem tocar no Windows: o teste roda em qualquer lugar.</summary>
internal static partial class PedidosDeEnergia
{
    /// <summary>
    /// O powercfg traduz os títulos das seções, mas não a ordem: tela, sistema, ausência, execução, desempenho e tela de
    /// bloqueio. As duas últimas não impedem o PC de dormir e ficam de fora.
    /// </summary>
    internal static List<string> Ler(string texto)
    {
        var nomes = new List<string>();
        int secao = -1;
        foreach (string linha in texto.Split('\n').Select(linha => linha.Trim()))
        {
            if (linha.Length > 1 && linha[0] != '[' && linha.EndsWith(':')) { secao++; continue; }
            if (secao is < 0 or > 3 || Pedinte().Match(linha) is not { Success: true } pedido) continue;
            string nome = NomeDoPedinte(pedido.Groups[1].Value, pedido.Groups[2].Value.Trim());
            // "Legacy Kernel Caller" aparece sozinho e não diz quem pediu: não conta.
            if (nome.Length is > 0 and <= 80 && !nome.StartsWith("Legacy Kernel", StringComparison.OrdinalIgnoreCase) && !nomes.Contains(nome)) nomes.Add(nome);
        }
        return nomes;
    }

    /// <summary>[PROCESS] caminho\programa.exe, [SERVICE] caminho\svchost.exe (serviço), [DRIVER] descrição (id do aparelho).</summary>
    private static string NomeDoPedinte(string tipo, string texto)
    {
        int parentese = texto.IndexOf(" (", StringComparison.Ordinal);
        if (parentese > 0 && tipo.Equals("SERVICE", StringComparison.OrdinalIgnoreCase)) return texto[(parentese + 2)..].TrimEnd(')');
        if (parentese > 0 && tipo.Equals("DRIVER", StringComparison.OrdinalIgnoreCase)) return texto[..parentese];
        string arquivo = texto.Split('\\')[^1];
        return arquivo.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? arquivo[..^4] : arquivo;
    }

    [GeneratedRegex(@"^\[(PROCESS|SERVICE|DRIVER)\]\s+(.+)$", RegexOptions.IgnoreCase)] private static partial Regex Pedinte();
}
