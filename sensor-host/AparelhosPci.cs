using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

namespace Nexo.SensorHost;

/// <summary>
/// Como um aparelho interno chama o processador. AceitaMensagem: a placa sabe usar MSI ou MSI-X; PorMensagem: é o que ela
/// usa agora (null: o Windows não disse). Msi, Politica, Prioridade e Nucleos são os valores do Registro, ou null se não existem.
/// </summary>
internal sealed record AparelhoPci(string Id, string? Nome, string Tipo, bool AceitaMensagem, bool? PorMensagem, int Mensagens, int? Msi, int? Politica, int? Prioridade, string? Nucleos);

/*
 * As interrupções da placa de vídeo, da rede e do som interno (v0.11.21, item 16). Só leitura, sem administrador.
 * Compartilhado: o coletor mostra ("--irq") e o serviço de ajustes confere de novo antes de mudar. Discos e controladores
 * USB ficam de fora de propósito: um erro neles deixa o PC sem iniciar ou sem teclado.
 */
internal static class AparelhosPci
{
    internal const string Enumeracao = @"SYSTEM\CurrentControlSet\Enum", Interrupcoes = @"Device Parameters\Interrupt Management";
    internal const string Mensagens = "MessageSignaledInterruptProperties", Afinidade = "Affinity Policy";
    private const uint SoPci = 1, Presentes = 0x100; // CM_GETIDLIST_FILTER_ENUMERATOR | _PRESENT
    private const uint EmUso = 2, Irq = 4;           // ALLOC_LOG_CONF e ResType_IRQ
    private const int Msi = 2, MsiX = 4, NumeroNoIrq = 12, MaxInterrupcoes = 4096;
    private static readonly Guid Video = new("4d36e968-e325-11ce-bfc1-08002be10318"), Rede = new("4d36e972-e325-11ce-bfc1-08002be10318");

    private static readonly Guid Comuns = new("a45c254e-df1c-4efd-8020-67d146a850e0");
    private static readonly Chave Descricao = new(Comuns, 2), Servico = new(Comuns, 6), Classe = new(Comuns, 10), NomeAmigavel = new(Comuns, 14);
    private static readonly Chave SuporteAInterrupcao = new(new Guid("3ab22e31-8264-4b4e-9af5-a8d2d8e33e62"), 14);

    public static List<AparelhoPci> Ler() => [.. Ids().Select(Um).OfType<AparelhoPci>()];

    /// <summary>null: não está no PC, ou não é placa de vídeo, rede nem som interno.</summary>
    public static AparelhoPci? Um(string id)
    {
        if (CM_Locate_DevNodeW(out uint no, id, 0) != 0 || TipoDe(no) is not { } tipo) return null;
        byte[]? suporte = Bytes(no, SuporteAInterrupcao);
        bool aceita = suporte is { Length: >= 4 } && (BitConverter.ToInt32(suporte) & (Msi | MsiX)) != 0;
        List<int> numeros = Numeros(no);
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey? mensagens = hklm.OpenSubKey($@"{Enumeracao}\{id}\{Interrupcoes}\{Mensagens}"), afinidade = hklm.OpenSubKey($@"{Enumeracao}\{id}\{Interrupcoes}\{Afinidade}");
        return new AparelhoPci(id, Texto(no, NomeAmigavel) ?? Texto(no, Descricao), tipo, aceita,
            numeros.Count == 0 ? null : numeros.Exists(numero => numero < 0), numeros.Count(numero => numero < 0), // o Windows numera as mensagens de -2 para baixo
            mensagens?.GetValue("MSISupported") as int?, afinidade?.GetValue("DevicePolicy") as int?, afinidade?.GetValue("DevicePriority") as int?,
            afinidade?.GetValue("AssignmentSetOverride") is byte[] nucleos ? Convert.ToHexString(nucleos) : null);
    }

    private static string? TipoDe(uint no)
    {
        byte[]? classe = Bytes(no, Classe);
        if (classe is { Length: 16 })
        {
            var guid = new Guid(classe);
            if (guid == Video) return "video";
            if (guid == Rede) return "rede";
        }
        return string.Equals(Texto(no, Servico), "HDAudBus", StringComparison.OrdinalIgnoreCase) ? "som" : null;
    }

    /// <summary>Os números das interrupções que o Windows deu ao aparelho.</summary>
    private static List<int> Numeros(uint no)
    {
        var numeros = new List<int>();
        if (CM_Get_First_Log_Conf(out nint conjunto, no, EmUso) != 0) return numeros;
        nint item = conjunto;
        while (numeros.Count < MaxInterrupcoes && CM_Get_Next_Res_Des(out nint proximo, item, Irq, out _, 0) == 0)
        {
            if (item != conjunto) _ = CM_Free_Res_Des_Handle(item);
            item = proximo;
            if (CM_Get_Res_Des_Data_Size(out uint tamanho, item, 0) != 0 || tamanho < NumeroNoIrq + 4) continue;
            var dados = new byte[tamanho];
            if (CM_Get_Res_Des_Data(item, dados, tamanho, 0) == 0) numeros.Add(BitConverter.ToInt32(dados, NumeroNoIrq));
        }
        if (item != conjunto) _ = CM_Free_Res_Des_Handle(item);
        _ = CM_Free_Log_Conf_Handle(conjunto);
        return numeros;
    }

    private static string[] Ids()
    {
        if (CM_Get_Device_ID_List_SizeW(out uint tamanho, "PCI", SoPci | Presentes) != 0 || tamanho < 2) return [];
        var texto = new char[tamanho];
        return CM_Get_Device_ID_ListW("PCI", texto, tamanho, SoPci | Presentes) == 0 ? new string(texto).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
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
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_PropertyW(uint node, in Chave key, out uint type, [Out] byte[] value, ref uint size, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_First_Log_Conf(out nint conf, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Next_Res_Des(out nint next, nint current, uint kind, out uint found, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Res_Des_Data_Size(out uint size, nint resource, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Res_Des_Data(nint resource, [Out] byte[] data, uint size, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Free_Res_Des_Handle(nint resource);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Free_Log_Conf_Handle(nint conf);
}
