using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace Nexo.PrivilegeHost;

/* As chamadas do Windows que mudam alguma coisa. Separadas de Nativo.cs para a revisão achar todas num lugar só. */
internal static partial class Nativo
{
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
    internal static bool LigarBackup() => LigarPrivilegio("SeBackupPrivilege");

    internal static bool LigarPrivilegio(string nome)
    {
        const uint TOKEN_ADJUST_PRIVILEGES = 0x20, TOKEN_QUERY = 0x8, SE_PRIVILEGE_ENABLED = 0x2;
        using var eu = new SafeProcessHandle(GetCurrentProcess(), false);
        if (!OpenProcessToken(eu, TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, out SafeAccessTokenHandle token)) return false;
        using (token)
        {
            if (!LookupPrivilegeValueW(null, nome, out long luid)) return false;
            // Devolve sucesso mesmo sem ligar tudo: o último erro é que diz se ligou.
            return AdjustTokenPrivileges(token, false, new TOKEN_PRIVILEGES { Count = 1, Luid = luid, Attributes = SE_PRIVILEGE_ENABLED }, 0, IntPtr.Zero, IntPtr.Zero) && Marshal.GetLastWin32Error() == 0;
        }
    }

    internal static bool SalvarChave(RegistryKey chave, string arquivo)
    {
        const uint REG_LATEST_FORMAT = 2;
        return RegSaveKeyExW(chave.Handle, arquivo, IntPtr.Zero, REG_LATEST_FORMAT) == 0;
    }

    // ---- Grupo "Performance Log Users" (medir FPS) ----
    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] private static extern uint NetLocalGroupAddMembers(string? server, string group, uint level, in IntPtr sid, uint total);
    [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] private static extern uint NetLocalGroupDelMembers(string? server, string group, uint level, in IntPtr sid, uint total);

    /// <summary>Põe ou tira uma pessoa do grupo que lê os eventos de desempenho. -> mudou alguma coisa.</summary>
    internal static bool AcessoAoFps(SecurityIdentifier pessoa, bool entrar)
    {
        const uint JA_ESTA = 1378, NAO_ESTA = 1377; // ERROR_MEMBER_IN_ALIAS e ERROR_MEMBER_NOT_IN_ALIAS
        // O nome do grupo muda com o idioma do Windows; o SID, não.
        string grupo = ((NTAccount)new SecurityIdentifier("S-1-5-32-559").Translate(typeof(NTAccount))).Value.Split('\\')[^1];
        byte[] sid = new byte[pessoa.BinaryLength];
        pessoa.GetBinaryForm(sid, 0);
        IntPtr memoria = Marshal.AllocHGlobal(sid.Length);
        try
        {
            Marshal.Copy(sid, 0, memoria, sid.Length);
            uint codigo = entrar ? NetLocalGroupAddMembers(null, grupo, 0, in memoria, 1) : NetLocalGroupDelMembers(null, grupo, 0, in memoria, 1);
            if (codigo == (entrar ? JA_ESTA : NAO_ESTA)) return false;
            Conferir(codigo);
            return true;
        }
        finally { Marshal.FreeHGlobal(memoria); }
    }
}
