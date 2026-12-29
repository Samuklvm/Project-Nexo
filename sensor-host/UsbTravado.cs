using System.Runtime.InteropServices;
using System.Text;

namespace Nexo.SensorHost;

/// <summary>Um aparelho USB que o Windows parou com o código 43. Pode: reiniciar só ele não tira nada que esteja em uso.</summary>
internal sealed record AparelhoTravado(string Id, string? Nome, bool Pode);

/*
 * Os aparelhos USB ligados que o Windows parou porque informaram um erro (código 43; v0.11.21, A8). Só leitura, sem
 * administrador. Compartilhado: o coletor mostra ("--usb-stuck") e o serviço de ajustes confere de novo antes de reiniciar.
 * Teclado, mouse, disco e quem tem outro aparelho atrás dele nunca podem: neles, quem age é a pessoa, tirando da porta.
 */
internal static class UsbTravado
{
    private const uint SoUsb = 1, Presentes = 0x100; // CM_GETIDLIST_FILTER_ENUMERATOR | _PRESENT
    private const uint ComProblema = 0x400, Codigo43 = 43; // DN_HAS_PROBLEM e CM_PROB_FAILED_POST_START
    private static readonly Guid Comuns = new("a45c254e-df1c-4efd-8020-67d146a850e0");
    private static readonly Chave Descricao = new(Comuns, 2), Servico = new(Comuns, 6), Classe = new(Comuns, 10), NomeAmigavel = new(Comuns, 14);
    private static readonly HashSet<Guid> Nunca =
    [
        new("4d36e96b-e325-11ce-bfc1-08002be10318"), new("4d36e96f-e325-11ce-bfc1-08002be10318"), new("745a17a0-74d3-11d0-b6fe-00a0c90f57da"), // teclado, mouse, HID
        new("4d36e967-e325-11ce-bfc1-08002be10318"), new("4d36e97b-e325-11ce-bfc1-08002be10318"), new("4d36e965-e325-11ce-bfc1-08002be10318"), // disco, controlador de disco, CD
        new("eec5ad98-8080-425f-922a-dabf3de3f69a"), new("533c5b84-ec70-11d2-9505-00c04f79deaf") // celular ou câmera com arquivos, cópia de volume
    ];
    private static readonly HashSet<string> NuncaServico = new(StringComparer.OrdinalIgnoreCase) { "USBSTOR", "UASPStor", "HidUsb" };

    public static List<AparelhoTravado> Ler() => [.. Ids().Select(Um).OfType<AparelhoTravado>()];

    private static AparelhoTravado? Um(string id)
    {
        if (CM_Locate_DevNodeW(out uint no, id, 0) != 0 || !Travado(no)) return null;
        bool pode = CM_Get_Child(out _, no, 0) != 0 && !(Bytes(no, Classe) is { Length: 16 } classe && Nunca.Contains(new Guid(classe))) && !NuncaServico.Contains(Texto(no, Servico) ?? "");
        return new AparelhoTravado(id, Texto(no, NomeAmigavel) ?? Texto(no, Descricao), pode);
    }

    public static bool Travado(string id) => CM_Locate_DevNodeW(out uint no, id, 0) == 0 && Travado(no);
    private static bool Travado(uint no) => CM_Get_DevNode_Status(out uint estado, out uint problema, no, 0) == 0 && (estado & ComProblema) != 0 && problema == Codigo43;

    private static string[] Ids()
    {
        if (CM_Get_Device_ID_List_SizeW(out uint tamanho, "USB", SoUsb | Presentes) != 0 || tamanho < 2) return [];
        var texto = new char[tamanho];
        return CM_Get_Device_ID_ListW("USB", texto, tamanho, SoUsb | Presentes) == 0 ? new string(texto).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    }

    private static byte[]? Bytes(uint no, in Chave chave)
    {
        var bytes = new byte[1024];
        uint tamanho = (uint)bytes.Length;
        return CM_Get_DevNode_PropertyW(no, in chave, out _, bytes, ref tamanho, 0) == 0 ? bytes[..(int)Math.Min(tamanho, bytes.Length)] : null;
    }

    private static string? Texto(uint no, in Chave chave)
    {
        string? texto = Bytes(no, chave) is { } bytes ? Encoding.Unicode.GetString(bytes).TrimEnd('\0').Trim() : null;
        return string.IsNullOrEmpty(texto) ? null : texto;
    }

    [StructLayout(LayoutKind.Sequential)]
    private readonly struct Chave(Guid grupo, uint numero) { public readonly Guid Grupo = grupo; public readonly uint Numero = numero; }

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_ID_List_SizeW(out uint size, string filter, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_ID_ListW(string filter, [Out] char[] list, uint size, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_Status(out uint status, out uint problem, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Child(out uint child, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_PropertyW(uint node, in Chave key, out uint type, [Out] byte[] value, ref uint size, uint flags);
}
