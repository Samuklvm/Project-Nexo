using System.ComponentModel;
using System.ServiceProcess;

namespace Nexo.SensorHost;

/// <summary>Como está um serviço do Windows. Ler devolve null quando este Windows não tem o serviço.</summary>
internal sealed record ServicoDoWindows(string Nome, bool Rodando, bool Desativado)
{
    public static ServicoDoWindows? Ler(string nome)
    {
        using var servico = new ServiceController(nome);
        try { return new ServicoDoWindows(nome, servico.Status == ServiceControllerStatus.Running, servico.StartType == ServiceStartMode.Disabled); }
        catch (Exception erro) when (erro is InvalidOperationException or Win32Exception) { return null; }
    }
}
