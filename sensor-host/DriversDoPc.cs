using System.Buffers.Binary;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace Nexo.SensorHost;

/// <summary>
/// Um aparelho ligado ao PC e o driver que ele usa. Rank é a nota que o Windows deu ao driver (menor é melhor). Extensoes são
/// os outros pacotes que completam o driver, e Pai é a posição, na mesma lista, do aparelho de que este faz parte.
/// </summary>
internal sealed record AparelhoComDriver(string Nome, string Classe, string? Provedor, string? Fabricante, string? Versao, string? Data, string? Inf, uint? Rank,
    int Problema, string Barramento, string[] Ids, string[] Compativeis, string[] Extensoes, int? Pai);

/*
 * Todos os aparelhos ligados e os drivers deles, direto do Plug and Play (v0.11.21, item 52). Só leitura, sem administrador.
 * No lugar do Win32_PnPSignedDriver, que abre a assinatura de cada pacote e leva de dezenas de segundos a mais de um minuto.
 * O código de cada aparelho (o "instance id") não sai daqui: nos aparelhos USB, ele tem o número de série.
 */
internal static class DriversDoPc
{
    private const uint Presentes = 0x100;    // CM_GETIDLIST_FILTER_PRESENT
    private const uint ComProblema = 0x400;  // DN_HAS_PROBLEM
    private const int MaxAparelhos = 2000, MaxBytes = 64 * 1024, MaxCodigos = 12;
    private static readonly Guid Comuns = new("a45c254e-df1c-4efd-8020-67d146a850e0"), Pacote = new("a8b865dd-2e3d-4094-ad97-e593a70c75d6");
    private static readonly Chave Descricao = new(Comuns, 2), Codigos = new(Comuns, 3), Parecidos = new(Comuns, 4), Classe = new(Comuns, 9), Fabricante = new(Comuns, 13), NomeAmigavel = new(Comuns, 14);
    private static readonly Chave Data = new(Pacote, 2), Versao = new(Pacote, 3), Inf = new(Pacote, 5), Provedor = new(Pacote, 9), Rank = new(Pacote, 14);
    private static readonly Chave Pai = new(new Guid("4340a6c5-93fa-4706-972c-7b648008a5a7"), 8), Extensoes = new(new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), 15);

    public static List<AparelhoComDriver> Ler()
    {
        var pais = new List<string?>();
        var posicoes = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var lista = new List<AparelhoComDriver>();
        foreach (string id in Ids().Take(MaxAparelhos))
        {
            if (CM_Locate_DevNodeW(out uint no, id, 0) != 0 || Um(no, id) is not { } aparelho) continue;
            posicoes[id] = lista.Count;
            lista.Add(aparelho);
            pais.Add(Texto(no, Pai));
        }
        return [.. lista.Select((aparelho, i) => pais[i] is { } pai && posicoes.TryGetValue(pai, out int posicao) ? aparelho with { Pai = posicao } : aparelho)];
    }

    /// <summary>
    /// Só nestas classes o nome do aparelho diz mais que o do driver ("Virtual_Disk NVME" no lugar de "Disk drive"). Nas outras ele
    /// muda de número sozinho ("Ethernet #3") ou é a pessoa quem escreve (o nome do pen drive, o do fone).
    /// </summary>
    private static readonly HashSet<string> ComApelido = new(StringComparer.OrdinalIgnoreCase) { "DiskDrive", "Ports", "Monitor" };

    private static AparelhoComDriver? Um(uint no, string id)
    {
        string classe = Texto(no, Classe) ?? "";
        string? nome = ComApelido.Contains(classe) ? Texto(no, NomeAmigavel) ?? Texto(no, Descricao) : Texto(no, Descricao) ?? Texto(no, NomeAmigavel);
        int problema = CM_Get_DevNode_Status(out uint estado, out uint codigo, no, 0) == 0 && (estado & ComProblema) != 0 ? (int)codigo : 0;
        if (nome is null && problema == 0) return null;
        string[] ids = Lista(no, Codigos);
        return new AparelhoComDriver(nome ?? "", classe, Texto(no, Provedor), Texto(no, Fabricante), Texto(no, Versao), Dia(no), Texto(no, Inf),
            Bytes(no, Rank) is { Length: 4 } rank ? BinaryPrimitives.ReadUInt32LittleEndian(rank) : null, problema, id.Split('\\')[0], ids, Lista(no, Parecidos), Lista(no, Extensoes), null);
    }

    private static string? Dia(uint no) =>
        Bytes(no, Data) is { Length: 8 } data && BinaryPrimitives.ReadInt64LittleEndian(data) is > 0 and var quando && quando < DateTime.MaxValue.ToFileTimeUtc()
            ? DateTime.FromFileTimeUtc(quando).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;

    private static string[] Ids()
    {
        if (CM_Get_Device_ID_List_SizeW(out uint tamanho, null, Presentes) != 0 || tamanho < 2) return [];
        var texto = new char[tamanho];
        return CM_Get_Device_ID_ListW(null, texto, tamanho, Presentes) == 0 ? new string(texto).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    }

    private static string[] Lista(uint no, in Chave chave) =>
        Bytes(no, chave) is { } bytes ? [.. Encoding.Unicode.GetString(bytes).Split('\0', StringSplitOptions.RemoveEmptyEntries).Take(MaxCodigos)] : [];

    private static string? Texto(uint no, in Chave chave)
    {
        string? texto = Bytes(no, chave) is { } bytes ? Encoding.Unicode.GetString(bytes).TrimEnd('\0').Trim() : null;
        return string.IsNullOrEmpty(texto) ? null : texto;
    }

    /// <summary>Duas passadas: a primeira só pergunta o tamanho.</summary>
    private static byte[]? Bytes(uint no, in Chave chave)
    {
        uint tamanho = 0;
        _ = CM_Get_DevNode_PropertyW(no, in chave, out _, null, ref tamanho, 0);
        if (tamanho is 0 or > MaxBytes) return null;
        var bytes = new byte[tamanho];
        return CM_Get_DevNode_PropertyW(no, in chave, out _, bytes, ref tamanho, 0) == 0 ? bytes[..(int)Math.Min(tamanho, bytes.Length)] : null;
    }

    [StructLayout(LayoutKind.Sequential)]
    private readonly struct Chave(Guid grupo, uint numero) { public readonly Guid Grupo = grupo; public readonly uint Numero = numero; }

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_ID_List_SizeW(out uint size, string? filter, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_ID_ListW(string? filter, [Out] char[] list, uint size, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_Status(out uint status, out uint problem, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_PropertyW(uint node, in Chave key, out uint type, [Out] byte[]? value, ref uint size, uint flags);
}
