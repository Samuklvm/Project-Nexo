using System.IO.Pipes;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;

namespace Nexo.PrivilegeHost;

/*
 * Quem está do outro lado do pipe é mesmo o Nexo instalado?
 *
 * O número do processo (PID) sozinho não prova nada: um programa pode conectar e sair, e o Windows dar o número dele a
 * outro. Por isso o serviço segura o processo aberto durante a conversa inteira (o número não é reaproveitado enquanto
 * alguém segura o processo) e confere:
 *  - o executável é o do Nexo em Arquivos de Programas, onde só administrador grava;
 *  - o processo nasceu antes da conexão e continua vivo;
 *  - a pessoa e a entrada no Windows de quem conectou são as mesmas do processo;
 *  - a conta é de administrador deste PC. Uma conta comum continua precisando da senha de um administrador.
 *
 * Limite conhecido: um programa que já consiga mandar no próprio Nexo (mesma pessoa, mesma permissão) fala como ele.
 * Contra isso existe a lista fechada de verbos: não há como pedir "rode este comando".
 */
internal sealed class Cliente : IDisposable
{
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, SYNCHRONIZE = 0x100000, WAIT_TIMEOUT = 0x102;
    private readonly SafeProcessHandle _processo;

    public uint Pid { get; }

    /// <summary>Quem está usando o Nexo, lido do processo: um verbo sobre "a pessoa" nunca aceita outra no pedido.</summary>
    public SecurityIdentifier Pessoa { get; private set; } = null!;

    private Cliente(uint pid, SafeProcessHandle processo) { Pid = pid; _processo = processo; }

    public bool Vivo => Nativo.WaitForSingleObject(_processo, 0) == WAIT_TIMEOUT;

    /// <summary>Lança com o motivo quando o cliente não é o Nexo. Chamar só depois de ler algo do pipe (o Windows exige para saber quem escreveu).</summary>
    public static Cliente Conferir(NamedPipeServerStream pipe, string executavelEsperado, DateTime conectouEm)
    {
        if (!Nativo.GetNamedPipeClientProcessId(pipe.SafePipeHandle, out uint pid)) throw new UnauthorizedAccessException("cliente sem processo");
        SafeProcessHandle processo = Nativo.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, false, pid);
        if (processo.IsInvalid) { processo.Dispose(); throw new UnauthorizedAccessException("o processo do cliente não abriu"); }
        var cliente = new Cliente(pid, processo);
        try
        {
            cliente.Validar(pipe, executavelEsperado, conectouEm);
            return cliente;
        }
        catch { cliente.Dispose(); throw; }
    }

    private void Validar(NamedPipeServerStream pipe, string executavelEsperado, DateTime conectouEm)
    {
        string executavel = Nativo.ExecutavelDe(_processo);
        if (!string.Equals(Path.GetFullPath(executavel), executavelEsperado, StringComparison.OrdinalIgnoreCase)) throw new UnauthorizedAccessException("o programa que conectou não é o Nexo instalado");
        if (Nativo.NasceuEm(_processo) > conectouEm) throw new UnauthorizedAccessException("o processo nasceu depois da conexão");
        (string? pessoa, string? logon) = (null, null);
        pipe.RunAsClient(() =>
        {
            using WindowsIdentity quem = WindowsIdentity.GetCurrent(TokenAccessLevels.Query);
            (pessoa, logon) = (quem.User?.Value, Nativo.LogonDe(quem));
        });
        using (WindowsIdentity dono = Nativo.DonoDe(_processo))
        {
            if (pessoa is null || pessoa != dono.User?.Value || logon != Nativo.LogonDe(dono)) throw new UnauthorizedAccessException("quem conectou não é o dono do processo");
            if (!ContaAdministradora(dono)) throw new UnauthorizedAccessException("a conta não é de administrador deste PC");
            Pessoa = dono.User!;
        }
        if (!Vivo) throw new UnauthorizedAccessException("o processo do cliente já saiu");
    }

    /// <summary>Sem elevar, o grupo Administradores aparece no token só para negar; os dois casos contam.</summary>
    private static bool ContaAdministradora(WindowsIdentity pessoa) => pessoa.Claims.Any(item => item.Value == "S-1-5-32-544");

    public void Dispose() => _processo.Dispose();
}
