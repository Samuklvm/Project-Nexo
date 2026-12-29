using System.Runtime.InteropServices;

namespace Nexo.PrivilegeHost;

/*
 * O DNS de uma placa. No Windows 11 (e no 10 a partir da compilação 19645), as perguntas aos servidores que o Windows já
 * conhece (Cloudflare, Google e Quad9) podem ir criptografadas (DoH), com volta para o DNS comum se a rede não deixar.
 */
internal static partial class Nativo
{
    private const ulong IPV6 = 0x1, NAMESERVER = 0x2, DOH = 0x1000; // DNS_SETTING_*
    private const ulong DohAutomatico = 0x1 | 0x4; // DNS_DOH_SERVER_SETTINGS_ENABLE_AUTO | _FALLBACK_TO_UDP

    /// <summary>DNS_INTERFACE_SETTINGS3; com Version = 1, o Windows só lê até ProfileNameServer.</summary>
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DNS_INTERFACE_SETTINGS
    {
        public uint Version; public ulong Flags;
        [MarshalAs(UnmanagedType.LPWStr)] public string? Domain;
        [MarshalAs(UnmanagedType.LPWStr)] public string? NameServer;
        [MarshalAs(UnmanagedType.LPWStr)] public string? SearchList;
        public uint RegistrationEnabled, RegisterAdapterName, EnableLLMNR, QueryAdapterName;
        [MarshalAs(UnmanagedType.LPWStr)] public string? ProfileNameServer;
        public uint DisableUnconstrainedQueries;
        [MarshalAs(UnmanagedType.LPWStr)] public string? SupplementalSearchList;
        public uint QuantosServidores; public nint Servidores;
        public uint QuantosDoPerfil; public nint DoPerfil;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct DNS_SERVER_PROPERTY { public uint Version, ServerIndex, Type; public nint DohSettings; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DNS_DOH_SERVER_SETTINGS { public nint Template; public ulong Flags; }

    [DllImport("iphlpapi.dll")] private static extern uint ConvertInterfaceIndexToLuid(uint index, out ulong luid);
    [DllImport("iphlpapi.dll")] private static extern uint ConvertInterfaceLuidToGuid(in ulong luid, out Guid guid);
    [DllImport("iphlpapi.dll", CharSet = CharSet.Unicode)] private static extern uint SetInterfaceDnsSettings(Guid adapter, in DNS_INTERFACE_SETTINGS settings);
    [DllImport("dnsapi.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool DnsFlushResolverCache();

    /// <summary>Texto vazio volta a família para os servidores da rede. → se as perguntas vão criptografadas.</summary>
    internal static bool TrocarDns(uint placa, string v4, string v6, bool doh)
    {
        Conferir(ConvertInterfaceIndexToLuid(placa, out ulong luid));
        Conferir(ConvertInterfaceLuidToGuid(luid, out Guid guid));
        bool cripto = Gravar(guid, 0, v4, doh, true);
        Gravar(guid, IPV6, v6, doh, v6.Length > 0); // placa com o IPv6 desligado: não há o que limpar nela
        DnsFlushResolverCache();
        return cripto;
    }

    private static bool Gravar(Guid placa, ulong familia, string servidores, bool doh, bool conferir)
    {
        bool cripto = doh && servidores.Length > 0;
        // Sem servidores, a lista vazia tira também a criptografia que o Nexo tinha posto. A que a pessoa escolheu nos dela fica.
        if ((cripto || servidores.Length == 0) && GravarComDoh(placa, familia, servidores, cripto) == 0) return cripto;
        uint codigo = SetInterfaceDnsSettings(placa, new DNS_INTERFACE_SETTINGS { Version = 1, Flags = NAMESERVER | familia, NameServer = servidores });
        if (conferir) Conferir(codigo);
        return false;
    }

    private static uint GravarComDoh(Guid placa, ulong familia, string servidores, bool cripto)
    {
        int quantos = cripto ? servidores.Split(',').Length : 0;
        int cada = Marshal.SizeOf<DNS_SERVER_PROPERTY>();
        nint jeito = Marshal.AllocHGlobal(Marshal.SizeOf<DNS_DOH_SERVER_SETTINGS>());
        nint lista = Marshal.AllocHGlobal(cada * Math.Max(1, quantos));
        try
        {
            Marshal.StructureToPtr(new DNS_DOH_SERVER_SETTINGS { Flags = DohAutomatico }, jeito, false);
            for (int i = 0; i < quantos; i++) Marshal.StructureToPtr(new DNS_SERVER_PROPERTY { Version = 1, ServerIndex = (uint)i, Type = 1, DohSettings = jeito }, lista + (i * cada), false); // DnsServerDohProperty
            return SetInterfaceDnsSettings(placa, new DNS_INTERFACE_SETTINGS { Version = 3, Flags = NAMESERVER | DOH | familia, NameServer = servidores, QuantosServidores = (uint)quantos, Servidores = quantos > 0 ? lista : 0 });
        }
        finally { Marshal.FreeHGlobal(lista); Marshal.FreeHGlobal(jeito); }
    }

    internal static bool LimparDns() => DnsFlushResolverCache();
}
