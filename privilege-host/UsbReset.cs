using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Nexo.SensorHost;

namespace Nexo.PrivilegeHost;

/*
 * Reinicia os aparelhos USB que o Windows parou com o código 43 (v0.11.21, A8), como tirar e pôr na porta, só no Windows.
 * Quem escolhe é o próprio serviço, pela lista de UsbTravado.cs lida na hora: o pedido não diz qual aparelho.
 */
internal static class UsbReset
{
    private const uint MudarPropriedade = 0x12, Reiniciar = 3, SoNestePerfil = 2; // DIF_PROPERTYCHANGE, DICS_PROPCHANGE, DICS_FLAG_CONFIGSPECIFIC
    private static readonly TimeSpan Assentar = TimeSpan.FromSeconds(3);

    /// <summary>→ { ok, tentados, voltaram }. O erro costuma voltar um instante depois: só conta quem continua bem.</summary>
    public static JsonObject Todos()
    {
        string[] ids = [.. UsbTravado.Ler().Where(aparelho => aparelho.Pode).Select(aparelho => aparelho.Id)];
        int voltaram = 0;
        if (ids.Length > 0)
        {
            string[] aceitos = [.. ids.Where(Um)];
            Thread.Sleep(Assentar);
            voltaram = aceitos.Count(id => !UsbTravado.Travado(id));
        }
        return new JsonObject { ["ok"] = true, ["tentados"] = ids.Length, ["voltaram"] = voltaram };
    }

    internal static bool Um(string id)
    {
        nint lista = SetupDiCreateDeviceInfoList(0, 0);
        if (lista == -1) return false;
        try
        {
            var aparelho = new Aparelho { Tamanho = Marshal.SizeOf<Aparelho>() };
            var pedido = new Pedido { Cabecalho = 8, Funcao = MudarPropriedade, Estado = Reiniciar, Alcance = SoNestePerfil };
            return SetupDiOpenDeviceInfoW(lista, id, 0, 0, ref aparelho)
                && SetupDiSetClassInstallParamsW(lista, ref aparelho, ref pedido, Marshal.SizeOf<Pedido>())
                && SetupDiCallClassInstaller(MudarPropriedade, lista, ref aparelho);
        }
        finally { SetupDiDestroyDeviceInfoList(lista); }
    }

    /// <summary>SP_DEVINFO_DATA.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct Aparelho { public int Tamanho; public Guid Classe; public uint No; public nint Reservado; }

    /// <summary>SP_PROPCHANGE_PARAMS, com o cabeçalho (os dois primeiros campos) junto.</summary>
    [StructLayout(LayoutKind.Sequential)]
    private struct Pedido { public int Cabecalho; public uint Funcao; public uint Estado; public uint Alcance; public uint Perfil; }

    [DllImport("setupapi.dll", ExactSpelling = true, SetLastError = true)] private static extern nint SetupDiCreateDeviceInfoList(nint classe, nint janela);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetupDiOpenDeviceInfoW(nint lista, string id, nint janela, uint opcoes, ref Aparelho aparelho);
    [DllImport("setupapi.dll", ExactSpelling = true, SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetupDiSetClassInstallParamsW(nint lista, ref Aparelho aparelho, ref Pedido pedido, int tamanho);
    [DllImport("setupapi.dll", ExactSpelling = true, SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetupDiCallClassInstaller(uint funcao, nint lista, ref Aparelho aparelho);
    [DllImport("setupapi.dll", ExactSpelling = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool SetupDiDestroyDeviceInfoList(nint lista);
}
