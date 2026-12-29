using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * A internet em uso tem limite de dados? O número que o Windows dá para a conexão (NLM_CONNECTION_COST), uma leitura só, com
 * as permissões da pessoa (v0.11.21, A11). 0 = o Windows não sabe. Quem interpreta é o app (electron/net/bandwidth-guard.cjs).
 */
internal static class InternetMedida
{
    private static readonly Guid Gerente = new("DCB00C01-570F-4A9B-8D69-199FDBA5723B"); // CLSID_NetworkListManager

    public static uint Custo()
    {
        try
        {
            object? pronto = Type.GetTypeFromCLSID(Gerente) is { } tipo ? Activator.CreateInstance(tipo) : null;
            return pronto is ICusto custo && custo.GetCost(out uint valor, 0) == 0 ? valor : 0;
        }
        catch (COMException) { return 0; }
    }

    /// <summary>INetworkCostManager (netlistmgr.h). Só o primeiro método é usado.</summary>
    [ComImport, Guid("DCB00008-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ICusto { [PreserveSig] int GetCost(out uint custo, nint destino); }
}
