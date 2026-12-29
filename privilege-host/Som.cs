using System.ServiceProcess;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * Reinicia o som do Windows (v0.11.21, A8): só os dois serviços dele, sempre na mesma ordem. Um serviço que alguém
 * desativou de propósito continua desativado e volta na resposta.
 */
internal static class Som
{
    private static readonly string[] Servicos = ["AudioEndpointBuilder", "Audiosrv"]; // o segundo precisa do primeiro
    private static readonly TimeSpan Prazo = TimeSpan.FromSeconds(15);

    /// <summary>→ { ok, desativados }: ok só com os dois rodando no fim.</summary>
    public static JsonObject Reiniciar()
    {
        ServiceController[] servicos = [.. Servicos.Select(nome => new ServiceController(nome))];
        try
        {
            string[] desativados = [.. servicos.Where(servico => servico.StartType == ServiceStartMode.Disabled).Select(servico => servico.ServiceName)];
            if (desativados.Length == 0)
            {
                foreach (ServiceController servico in servicos.Reverse()) Parar(servico);
                foreach (ServiceController servico in servicos)
                {
                    servico.Refresh();
                    if (servico.Status != ServiceControllerStatus.Running) servico.Start();
                    servico.WaitForStatus(ServiceControllerStatus.Running, Prazo);
                }
            }
            return new JsonObject { ["ok"] = desativados.Length == 0, ["desativados"] = new JsonArray([.. desativados.Select(nome => (JsonNode)nome)]) };
        }
        finally { foreach (ServiceController servico in servicos) servico.Dispose(); }
    }

    private static void Parar(ServiceController servico)
    {
        servico.Refresh();
        if (servico.Status == ServiceControllerStatus.Stopped) return;
        if (servico.CanStop) servico.Stop();
        servico.WaitForStatus(ServiceControllerStatus.Stopped, Prazo);
    }
}
