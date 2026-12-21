using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Nexo.PrivilegeHost;

/*
 * As chamadas do Windows que o .NET não oferece: o pipe com as travas certas, quem está do outro lado dele, as sessões
 * abertas, o DNS de uma placa e a cópia de uma chave do Registro. Nenhuma abre programa.
 */
internal static partial class Nativo
{
    // ---- Pipe ----
    internal const uint PIPE_ACCESS_DUPLEX = 0x3, FILE_FLAG_OVERLAPPED = 0x40000000, FILE_FLAG_FIRST_PIPE_INSTANCE = 0x00080000;
    internal const uint PIPE_REJECT_REMOTE_CLIENTS = 0x8;

    [StructLayout(LayoutKind.Sequential)]
    internal struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafePipeHandle CreateNamedPipeW(string name, uint openMode, uint pipeMode, uint maxInstances, uint outBuffer, uint inBuffer, uint timeout, ref SECURITY_ATTRIBUTES attributes);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, uint revision, out IntPtr descriptor, IntPtr size);

    [DllImport("kernel32.dll")] private static extern IntPtr LocalFree(IntPtr memory);

    /// <summary>
    /// Uma instância só, a primeira com este nome (se outro programa já tomou o nome, falha em vez de dividir), sem
    /// clientes pela rede e com a lista de quem pode abrir.
    /// </summary>
    internal static SafePipeHandle CriarPipe(string nome, string sddl)
    {
        if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, out IntPtr descritor, IntPtr.Zero)) throw new Win32Exception();
        try
        {
            var atributos = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf<SECURITY_ATTRIBUTES>(), lpSecurityDescriptor = descritor };
            SafePipeHandle pipe = CreateNamedPipeW(@"\\.\pipe\" + nome, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_REJECT_REMOTE_CLIENTS, 1, 65536, 65536, 0, ref atributos);
            return pipe.IsInvalid ? throw new Win32Exception() : pipe;
        }
        finally { LocalFree(descritor); }
    }

    // ---- Quem está do outro lado ----
    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern SafeProcessHandle OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint pid);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageNameW(SafeProcessHandle process, uint flags, StringBuilder name, ref uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetProcessTimes(SafeProcessHandle process, out long created, out long exited, out long kernel, out long user);

    [DllImport("kernel32.dll")] internal static extern uint WaitForSingleObject(SafeProcessHandle handle, uint ms);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool OpenProcessToken(SafeProcessHandle process, uint access, out SafeAccessTokenHandle token);

    internal static string ExecutavelDe(SafeProcessHandle processo)
    {
        var nome = new StringBuilder(32768);
        uint tamanho = (uint)nome.Capacity;
        return QueryFullProcessImageNameW(processo, 0, nome, ref tamanho) ? nome.ToString() : throw new Win32Exception();
    }

    internal static DateTime NasceuEm(SafeProcessHandle processo) =>
        GetProcessTimes(processo, out long criado, out _, out _, out _) ? DateTime.FromFileTimeUtc(criado) : throw new Win32Exception();

    internal static WindowsIdentity DonoDe(SafeProcessHandle processo)
    {
        const uint TOKEN_QUERY = 0x8, TOKEN_DUPLICATE = 0x2;
        if (!OpenProcessToken(processo, TOKEN_QUERY | TOKEN_DUPLICATE, out SafeAccessTokenHandle token)) throw new Win32Exception();
        using (token) return new WindowsIdentity(token.DangerousGetHandle());
    }

    // ---- Sessões abertas (o SID de logon de cada uma entra na lista do pipe) ----
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WTS_SESSION_INFO { public uint SessionId; public IntPtr Station; public int State; }

    [DllImport("wtsapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool WTSEnumerateSessionsW(IntPtr server, uint reserved, uint version, out IntPtr sessions, out uint count);

    [DllImport("wtsapi32.dll")] private static extern void WTSFreeMemory(IntPtr memory);

    [DllImport("wtsapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool WTSQueryUserToken(uint session, out SafeAccessTokenHandle token);

    /// <summary>S-1-5-5-X-Y de cada pessoa com a sessão ativa. Sem ninguém na tela, a lista vem vazia.</summary>
    internal static IReadOnlyList<string> LogonsAtivos()
    {
        var sids = new SortedSet<string>(StringComparer.Ordinal);
        if (!WTSEnumerateSessionsW(IntPtr.Zero, 0, 1, out IntPtr lista, out uint total)) return [];
        try
        {
            int passo = Marshal.SizeOf<WTS_SESSION_INFO>();
            for (int i = 0; i < total; i++)
            {
                var sessao = Marshal.PtrToStructure<WTS_SESSION_INFO>(lista + i * passo);
                if (sessao.State != 0 || !WTSQueryUserToken(sessao.SessionId, out SafeAccessTokenHandle token)) continue;
                using (token)
                using (var pessoa = new WindowsIdentity(token.DangerousGetHandle()))
                    if (LogonDe(pessoa) is { } sid) sids.Add(sid);
            }
        }
        finally { WTSFreeMemory(lista); }
        return [.. sids];
    }

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetTokenInformation(IntPtr token, int infoClass, IntPtr info, int length, out int needed);

    /// <summary>O SID de logon (S-1-5-5-X-Y): um por entrada no Windows, igual em todos os processos dela.</summary>
    internal static string? LogonDe(WindowsIdentity pessoa)
    {
        IntPtr token = pessoa.Token;
        const int TokenLogonSid = 28;
        GetTokenInformation(token, TokenLogonSid, IntPtr.Zero, 0, out int tamanho);
        if (tamanho <= 0) return null;
        IntPtr memoria = Marshal.AllocHGlobal(tamanho);
        try
        {
            // TOKEN_GROUPS: a contagem e, alinhado ao ponteiro, o primeiro SID_AND_ATTRIBUTES.
            if (!GetTokenInformation(token, TokenLogonSid, memoria, tamanho, out _) || Marshal.ReadInt32(memoria) < 1) return null;
            return new SecurityIdentifier(Marshal.ReadIntPtr(memoria, IntPtr.Size)).Value;
        }
        finally { Marshal.FreeHGlobal(memoria); }
    }
}
