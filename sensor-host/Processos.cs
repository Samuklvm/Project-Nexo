using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/** Um programa rodando: o tempo de processador somado desde que abriu. O início separa um número de processo reaproveitado. Itens: arquivos, chaves e afins abertos no sistema. Propria: a memória só dele, em bytes. */
internal readonly record struct Processo(int Pid, string Name, long StartedAt, long CpuTicks, long WorkingSet, int Itens = 0, long Propria = 0);

/*
 * Lista de processos por uma chamada só (NtQuerySystemInformation, a mesma do Gerenciador de Tarefas). Traz o tempo de
 * processador de todos, inclusive os do sistema, sem administrador; abrir um por um, como o PowerShell, não consegue.
 */
internal static class Processos
{
    private const int SystemProcessInformation = 5;
    private const int StatusLengthMismatch = unchecked((int)0xC0000004);
    // Posições em SYSTEM_PROCESS_INFORMATION no Windows de 64 bits (o Nexo só existe em x64).
    private const int CreateTime = 32, UserTime = 40, KernelTime = 48, NameLength = 56, NamePointer = 64, ProcessId = 80, HandleCount = 96, WorkingSetSize = 144, PrivateBytes = 200;

    /// <summary>Todos os processos agora (sem o ocioso), ou lista vazia se o Windows recusar.</summary>
    public static List<Processo> Ler()
    {
        int size = 1 << 20;
        while (true)
        {
            nint buffer = Marshal.AllocHGlobal(size);
            try
            {
                int status = NtQuerySystemInformation(SystemProcessInformation, buffer, size, out int needed);
                if (status == StatusLengthMismatch && size < (1 << 26)) { size = Math.Max(size * 2, needed + (1 << 16)); continue; }
                return status == 0 ? Percorrer(buffer) : [];
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
    }

    private static List<Processo> Percorrer(nint buffer)
    {
        var list = new List<Processo>(256);
        for (nint entry = buffer; ;)
        {
            int pid = (int)Marshal.ReadInt64(entry, ProcessId);
            if (pid != 0)
            {
                int length = (ushort)Marshal.ReadInt16(entry, NameLength) / 2;
                nint text = Marshal.ReadIntPtr(entry, NamePointer);
                string name = text == 0 ? "" : Marshal.PtrToStringUni(text, length);
                list.Add(new Processo(pid, SemExtensao(name), Marshal.ReadInt64(entry, CreateTime),
                    Marshal.ReadInt64(entry, UserTime) + Marshal.ReadInt64(entry, KernelTime), Marshal.ReadInt64(entry, WorkingSetSize),
                    Marshal.ReadInt32(entry, HandleCount), Marshal.ReadInt64(entry, PrivateBytes)));
            }
            int next = Marshal.ReadInt32(entry);
            if (next == 0) return list;
            entry += next;
        }
    }

    internal static string SemExtensao(string name) => name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name[..^4] : name;

    [DllImport("ntdll.dll", ExactSpelling = true)]
    private static extern int NtQuerySystemInformation(int infoClass, nint buffer, int size, out int needed);
}
