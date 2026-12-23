using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.EventLog;

namespace Nexo.PrivilegeHost;

/*
 * Serviço do Nexo com permissão de sistema (v0.11.18, item 59). Existe para a tela do Nexo rodar SEM administrador: ela
 * pede, por um pipe local, um dos poucos ajustes que o serviço conhece (Verbos.cs).
 *  - "--service": roda como o serviço do Windows "NexoBroker".
 *  - "--version": imprime a versão.
 */
internal static class Program
{
    internal static string Versao => typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    private static int Main(string[] args)
    {
        if (args.Contains("--version")) { Console.WriteLine(Versao); return 0; }
        if (!args.Contains("--service")) { Console.Error.WriteLine("Este programa é um serviço do Windows; o Nexo cuida dele."); return 2; }
        HostApplicationBuilder builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { ContentRootPath = AppContext.BaseDirectory });
        builder.Services.AddWindowsService(options => options.ServiceName = Servico.Pipe);
        // O que foi feito e o que foi recusado fica no Visualizador de Eventos, para a pessoa poder conferir.
        builder.Logging.AddFilter<EventLogLoggerProvider>("Nexo.PrivilegeHost", LogLevel.Information);
        builder.Services.AddSingleton<Verbos>();
        builder.Services.AddHostedService<Servico>();
        // Toda saída em que ainda dá para rodar código, inclusive um erro sem dono, passa por aqui.
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Ventoinhas.Sair();
        AppDomain.CurrentDomain.UnhandledException += (_, _) => Ventoinhas.Sair();
        builder.Build().Run();
        return 0;
    }
}
