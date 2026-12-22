using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace Nexo.PrivilegeHost;

/* As chamadas do Windows que mudam alguma coisa. Separadas de Nativo.cs para a revisão achar todas num lugar só. */
internal static partial class Nativo
{
    // ---- DNS de uma placa ----
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DNS_INTERFACE_SETTINGS
    {
        public uint Version; public ulong Flags;
        [MarshalAs(UnmanagedType.LPWStr)] public string? Domain;
        [MarshalAs(UnmanagedType.LPWStr)] public string? NameServer;
        [MarshalAs(UnmanagedType.LPWStr)] public string? SearchList;
        public uint RegistrationEnabled, RegisterAdapterName, EnableLLMNR, QueryAdapterName;
        [MarshalAs(UnmanagedType.LPWStr)] public string? ProfileNameServer;
    }

    [DllImport("iphlpapi.dll")] private static extern uint ConvertInterfaceIndexToLuid(uint index, out ulong luid);
    [DllImport("iphlpapi.dll")] private static extern uint ConvertInterfaceLuidToGuid(in ulong luid, out Guid guid);
    [DllImport("iphlpapi.dll", CharSet = CharSet.Unicode)] private static extern uint SetInterfaceDnsSettings(Guid adapter, in DNS_INTERFACE_SETTINGS settings);
    [DllImport("dnsapi.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool DnsFlushResolverCache();

    /// <summary>Texto vazio volta a família para os servidores da rede.</summary>
    internal static void TrocarDns(uint placa, string v4, string v6)
    {
        Conferir(ConvertInterfaceIndexToLuid(placa, out ulong luid));
        Conferir(ConvertInterfaceLuidToGuid(luid, out Guid guid));
        const ulong IPV6 = 0x1, NAMESERVER = 0x2;
        Conferir(SetInterfaceDnsSettings(guid, new DNS_INTERFACE_SETTINGS { Version = 1, Flags = NAMESERVER, NameServer = v4 }));
        uint seis = SetInterfaceDnsSettings(guid, new DNS_INTERFACE_SETTINGS { Version = 1, Flags = NAMESERVER | IPV6, NameServer = v6 });
        if (v6.Length > 0) Conferir(seis); // placa com o IPv6 desligado: não há o que limpar nela
        DnsFlushResolverCache();
    }

    internal static bool LimparDns() => DnsFlushResolverCache();

    private static void Conferir(uint codigo) { if (codigo != 0) throw new Win32Exception((int)codigo); }

    // ---- Cópia de uma chave inteira do Registro (precisa do privilégio de backup) ----
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegSaveKeyExW(SafeRegistryHandle key, string file, IntPtr attributes, uint format);

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct TOKEN_PRIVILEGES { public uint Count; public long Luid; public uint Attributes; }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool LookupPrivilegeValueW(string? system, string name, out long luid);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AdjustTokenPrivileges(SafeAccessTokenHandle token, [MarshalAs(UnmanagedType.Bool)] bool disableAll, in TOKEN_PRIVILEGES state, int length, IntPtr previous, IntPtr needed);

    [DllImport("kernel32.dll")] private static extern IntPtr GetCurrentProcess();

    /// <summary>O SYSTEM já tem o privilégio de backup, desligado; liga só neste processo.</summary>
    internal static bool LigarBackup()
    {
        const uint TOKEN_ADJUST_PRIVILEGES = 0x20, TOKEN_QUERY = 0x8, SE_PRIVILEGE_ENABLED = 0x2;
        using var eu = new SafeProcessHandle(GetCurrentProcess(), false);
        if (!OpenProcessToken(eu, TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, out SafeAccessTokenHandle token)) return false;
        using (token)
        {
            if (!LookupPrivilegeValueW(null, "SeBackupPrivilege", out long luid)) return false;
            // Devolve sucesso mesmo sem ligar tudo: o último erro é que diz se ligou.
            return AdjustTokenPrivileges(token, false, new TOKEN_PRIVILEGES { Count = 1, Luid = luid, Attributes = SE_PRIVILEGE_ENABLED }, 0, IntPtr.Zero, IntPtr.Zero) && Marshal.GetLastWin32Error() == 0;
        }
    }

    internal static bool SalvarChave(RegistryKey chave, string arquivo)
    {
        const uint REG_LATEST_FORMAT = 2;
        return RegSaveKeyExW(chave.Handle, arquivo, IntPtr.Zero, REG_LATEST_FORMAT) == 0;
    }
}
