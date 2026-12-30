using System.Globalization;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Nexo.SensorHost;

/*
 * Coletor de sensores do Nexo (LibreHardwareMonitor).
 *  - Sem argumentos: modo filho. O app escreve uma linha no stdin e recebe uma leitura no stdout (JSON, ou só os números
 *    quando ele já conhece os sensores: CanalBinario.cs).
 *    Roda com as permissões do usuário; sem o driver PawnIO, temperaturas do processador e da placa-mãe ficam sem acesso.
 *  - "--service": serviço do Windows "NexoSensors" (instalado pelo app com a permissão da pessoa, UAC).
 *    Roda com permissão de sistema, usa o driver PawnIO e responde SOMENTE leituras pelo pipe local
 *    \\.\pipe\NexoSensors: qualquer linha recebida = "me mande uma leitura". Não aceita nenhum outro comando,
 *    não lê arquivos e não executa nada. O pipe recusa conexões pela rede.
 *  - "--session" e "--foreground": a sonda de sessão, também com as permissões do usuário (SessaoAoVivo.cs).
 *  - "--reboot-check": o que se perderia num reinício agora, uma leitura só (HoraDeReiniciar.cs).
 *  - "--usb-map": quem está em qual porta USB, uma leitura só (MapaUsb.cs).
 *  - "--memory-map": a memória do PC e os programas que mais têm, uma leitura só (MemoriaDoPc.cs); "sem-janelas" não pergunta nada aos programas.
 *  - "--power": os planos de energia pela powrprof.dll, um pedido só (PlanoDeEnergia.cs). Só grava em plano criado pelo Nexo.
 *  - "--power-mode": o modo de energia de agora, uma leitura só; com um modo, troca antes de ler (ModoDeEnergia.cs).
 *  - "--ssd-path": o caminho dos SSDs até os jogos, uma leitura só (CaminhoDoSsd.cs); com "<pasta> <MB>", mede também a fila num
 *    arquivo do Nexo dentro dela (FilaDoSsd.cs).
 *  - "--irq": como a placa de vídeo, a rede e o som interno chamam o processador, uma leitura só (AparelhosPci.cs).
 *  - "--timer": quanto dura um cochilo de 1 ms num programa que não pediu relógio preciso, uma medida só (RelogioDoWindows.cs).
 *  - "--battery": a saúde das baterias do PC, uma leitura só (BateriaDoPc.cs).
 *  - "--mics": os microfones ligados e o padrão, uma leitura só; com um deles, troca o padrão antes de ler (Microfones.cs).
 *  - "--screens": as telas ligadas e a taxa de cada uma; "--screen <id> <hz>" troca a taxa e espera a resposta (Telas.cs).
 *  - "--usb-stuck": os aparelhos USB que o Windows parou com o código 43, uma leitura só (UsbTravado.cs).
 *  - "--ping-df <ip> <tamanhos>": se pacotes desses tamanhos, sem poder ser divididos, passam no caminho (PacoteInteiro.cs).
 *  - "--net-cost": se a internet em uso tem limite de dados, uma leitura só (InternetMedida.cs).
 *  - "--drivers": todos os aparelhos ligados e os drivers deles, uma leitura só (DriversDoPc.cs).
 *  - "--wu-drivers": os drivers que o Windows Update tem para este PC, uma busca só, pela internet (WindowsUpdateDrivers.cs).
 *  - "--sys": as impressões digitais dos drivers em uso, uma leitura só; com uma pasta, as dos .sys de dentro dela (ImpressoesDeDrivers.cs).
 *  - "--version": imprime a versão (o app reinstala o serviço quando ela muda).
 */
internal static class Program
{
    internal const string PipeName = "NexoSensors";
    internal static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>Escolhe o modo pelo argumento: versão, remoção do serviço, serviço do Windows ou processo filho do app.</summary>
    private static int Main(string[] args)
    {
        if (args.Contains("--version"))
        {
            Console.WriteLine(typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "0.0.0");
            return 0;
        }
        if (args.Contains("--remove-service")) return ServiceRemoval.Run();
        if (args.Contains("--session") || args.Contains("--foreground") || args.Contains("--reboot-check") || args.Contains("--usb-map") || args.Contains("--memory-map") || args.Contains("--dev-drives") || args is ["--power" or "--power-mode" or "--ssd-path" or "--irq" or "--timer" or "--battery" or "--mics" or "--screens" or "--screen" or "--usb-stuck" or "--ping-df" or "--net-cost" or "--drivers" or "--wu-drivers" or "--sys", ..])
        {
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" });
            if (args is ["--power", .. var pedido])
            {
                Console.WriteLine(JsonSerializer.Serialize(PlanoDeEnergia.Atender(pedido), JsonOptions));
                return 0;
            }
            if (args is ["--power-mode", .. var pedida])
            {
                if (pedida is [var qual] && Guid.TryParse(qual, out Guid novo)) _ = ModoDeEnergia.Por(novo);
                Console.WriteLine(JsonSerializer.Serialize(ModoDeEnergia.Agora(), JsonOptions));
                return 0;
            }
            if (args is ["--ssd-path", .. var onde])
            {
                List<PontoDaFila>? fila = onde is [var pasta, var mb] && int.TryParse(mb, out int tamanho) ? FilaDoSsd.Medir(pasta, Math.Clamp(tamanho, 64, 1024)) : null;
                Console.WriteLine(JsonSerializer.Serialize(new { Volumes = CaminhoDoSsd.Ler(), Fila = fila }, JsonOptions));
                return 0;
            }
            if (args is ["--irq"])
            {
                List<Nucleo> nucleos = NucleosDoPc.Ler();
                byte[]? escolhidos = NucleosDaPlaca.Escolher(nucleos);
                Console.WriteLine(JsonSerializer.Serialize(new { Aparelhos = AparelhosPci.Ler(), Nucleos = escolhidos is null ? null : Convert.ToHexString(escolhidos) }, JsonOptions));
                return 0;
            }
            if (args is ["--mics", .. var escolhido])
            {
                bool trocou = escolhido is [var microfone] && Microfones.Usar(microfone);
                Console.WriteLine(JsonSerializer.Serialize(new { Trocou = trocou, Servicos = Microfones.Servicos(), Agora = Microfones.Ler() }, JsonOptions));
                return 0;
            }
            if (args is ["--screens"])
            {
                Console.WriteLine(JsonSerializer.Serialize(new { Telas = Telas.Ler(), Servico = ServicoDoWindows.Ler("DispBrokerDesktopSvc")?.Rodando }, JsonOptions));
                return 0;
            }
            if (args is ["--screen", var tela, var taxa] && int.TryParse(taxa, out int hz))
            {
                bool ficou = Telas.Trocar(tela, hz, mudou => Console.WriteLine(JsonSerializer.Serialize(new { Mudou = mudou }, JsonOptions)));
                Console.WriteLine(JsonSerializer.Serialize(new { Ficou = ficou }, JsonOptions));
                return 0;
            }
            if (args is ["--usb-stuck"])
            {
                Console.WriteLine(JsonSerializer.Serialize(UsbTravado.Ler().Select(aparelho => new { aparelho.Nome, aparelho.Pode }), JsonOptions));
                return 0;
            }
            if (args is ["--ping-df", var destino, .. var tamanhos])
            {
                Console.WriteLine(JsonSerializer.Serialize(PacoteInteiro.Sondar(destino, tamanhos), JsonOptions));
                return 0;
            }
            if (args is ["--net-cost"])
            {
                Console.WriteLine(InternetMedida.Custo().ToString(CultureInfo.InvariantCulture));
                return 0;
            }
            if (args is ["--drivers"])
            {
                Console.WriteLine(JsonSerializer.Serialize(DriversDoPc.Ler(), JsonOptions));
                return 0;
            }
            if (args is ["--wu-drivers"])
            {
                Console.WriteLine(JsonSerializer.Serialize(WindowsUpdateDrivers.Procurar(), JsonOptions));
                return 0;
            }
            if (args is ["--sys", .. var doPacote])
            {
                Console.WriteLine(JsonSerializer.Serialize(doPacote.Length == 0 ? ImpressoesDeDrivers.EmUso() : ImpressoesDeDrivers.DaPasta(doPacote[0]), JsonOptions));
                return 0;
            }
            if (args is ["--battery"])
            {
                Console.WriteLine(JsonSerializer.Serialize(BateriaDoPc.Todas(), JsonOptions));
                return 0;
            }
            if (args is ["--timer", .. var como])
            {
                if (como is [RelogioDoWindows.SemPedir]) Console.WriteLine(RelogioDoWindows.Cochilo().ToString(CultureInfo.InvariantCulture));
                else Console.WriteLine(JsonSerializer.Serialize(RelogioDoWindows.Medir(), JsonOptions));
                return 0;
            }
            if (args.Contains("--dev-drives"))
            {
                Console.WriteLine(JsonSerializer.Serialize(DevDrive.Ler(), JsonOptions));
                return 0;
            }
            if (args.Contains("--reboot-check"))
            {
                Console.WriteLine(JsonSerializer.Serialize(HoraDeReiniciar.Ler(), JsonOptions));
                return 0;
            }
            if (args.Contains("--usb-map"))
            {
                Console.WriteLine(JsonSerializer.Serialize(MapaUsb.Ler(), JsonOptions));
                return 0;
            }
            if (args.Contains("--memory-map"))
            {
                Console.WriteLine(JsonSerializer.Serialize(MemoriaDoPc.Ler(!args.Contains("sem-janelas")), JsonOptions));
                return 0;
            }
            return args.Contains("--session") ? SessaoAoVivo.Run() : SessaoAoVivo.RunOnce();
        }
        if (args.Contains("--service"))
        {
            HostApplicationBuilder builder = Host.CreateApplicationBuilder();
            builder.Services.AddWindowsService(options => options.ServiceName = PipeName);
            builder.Services.AddHostedService<PipeService>();
            builder.Build().Run();
            return 0;
        }
        return RunChild();
    }

    /// <summary>Modo filho: cada linha recebida no stdin vira uma leitura no stdout, em JSON ou só os números (CanalBinario.cs).</summary>
    private static int RunChild()
    {
        using var reader = new SensorReader("child");
        using Stream saida = Console.OpenStandardOutput();
        while (Console.ReadLine() is { } pedido)
        {
            saida.Write(reader.Read(CanalBinario.MapaPedido(pedido)));
            saida.Flush();
        }
        return 0;
    }
}

/** Desinstalação (chamada elevada pelo desinstalador do Nexo): serviço, pasta protegida, registro e o PawnIO se foi o Nexo que instalou. */
internal static class ServiceRemoval
{
    /// <summary>
    /// Remove o serviço, a pasta protegida, a chave do Registro e o PawnIO (só se foi o Nexo que instalou).
    /// Cada passo é de melhor esforço: a desinstalação não pode parar no meio porque um item já não existe.
    /// </summary>
    public static int Run()
    {
        string dest = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Nexo Device Care", "SensorService");
        try
        {
            using var service = new System.ServiceProcess.ServiceController(Program.PipeName);
            if (service.Status != System.ServiceProcess.ServiceControllerStatus.Stopped)
            {
                service.Stop();
                service.WaitForStatus(System.ServiceProcess.ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(15));
            }
        }
        catch (Exception)
        {
            // Serviço ausente ou já parado: segue para o "sc delete", que resolve os dois casos.
        }
        // Caminho completo da pasta do sistema: este processo roda como administrador, então nada vem do PATH.
        Exec(Path.Combine(Environment.SystemDirectory, "sc.exe"), $"delete {Program.PipeName}");
        WaitForServiceProcess(Path.Combine(dest, "host", "Nexo.SensorHost.exe"));
        BestEffort(() =>
        {
            using var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\NexoDeviceCare\SensorService");
            bool byNexo = key?.GetValue("PawnIOByNexo") is int flag && flag == 1;
            string setup = Path.Combine(dest, "PawnIO_setup.exe");
            if (byNexo && File.Exists(setup)) Exec(setup, "-uninstall -silent", 120000);
        });
        BestEffort(() =>
        {
            if (Directory.Exists(dest)) Directory.Delete(dest, true);
        });
        BestEffort(() =>
        {
            string parent = Path.GetDirectoryName(dest)!;
            if (Directory.Exists(parent) && !Directory.EnumerateFileSystemEntries(parent).Any()) Directory.Delete(parent);
        });
        // Só a chave dos sensores: ao lado fica a do serviço de ajustes (privilege-host/).
        BestEffort(() => Microsoft.Win32.Registry.LocalMachine.DeleteSubKeyTree(@"SOFTWARE\NexoDeviceCare\SensorService", false));
        return 0;
    }

    /// <summary>Roda um passo de limpeza que pode falhar sem impedir os outros (arquivo em uso, pasta já apagada).</summary>
    private static void BestEffort(Action step)
    {
        try
        {
            step();
        }
        catch (Exception)
        {
            // O que sobrar fica para o Windows remover no próximo reinício; a desinstalação continua.
        }
    }

    /// <summary>O processo do serviço segura os arquivos da pasta protegida; espera ele sair (e encerra se passar do tempo).</summary>
    private static void WaitForServiceProcess(string exePath)
    {
        for (int attempt = 0; attempt < 40; attempt++)
        {
            List<System.Diagnostics.Process> left = ServiceProcesses(exePath);
            if (left.Count == 0) return;
            if (attempt == 30) KillAll(left);
            Thread.Sleep(250);
        }
    }

    /// <summary>Processos do coletor que rodam a partir da pasta do serviço (nunca este próprio processo).</summary>
    private static List<System.Diagnostics.Process> ServiceProcesses(string exePath)
    {
        int self = Environment.ProcessId;
        return System.Diagnostics.Process.GetProcessesByName("Nexo.SensorHost").Where(process => process.Id != self && RunsFrom(process, exePath)).ToList();
    }

    /// <summary>Compara o executável do processo; um processo que já saiu ou sem acesso conta como "não é o serviço".</summary>
    private static bool RunsFrom(System.Diagnostics.Process process, string exePath)
    {
        try
        {
            return string.Equals(process.MainModule?.FileName, exePath, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception)
        {
            // Processo que já saiu ou de outro usuário (sem acesso ao módulo): não é o coletor desta pasta.
            return false;
        }
    }

    /// <summary>Encerra os processos que não saíram sozinhos; um que já saiu entre a leitura e o Kill é ignorado.</summary>
    private static void KillAll(IEnumerable<System.Diagnostics.Process> processes)
    {
        foreach (var process in processes)
        {
            try
            {
                process.Kill();
            }
            catch (Exception)
            {
                // Já saiu ou não pode ser encerrado: a espera continua e a pasta é apagada no que der.
            }
        }
    }

    /// <summary>Roda uma ferramenta do sistema sem janela e espera até o tempo limite.</summary>
    private static void Exec(string file, string arguments, int timeoutMs = 20000)
    {
        try
        {
            using var process = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file, arguments) { CreateNoWindow = true, UseShellExecute = false });
            process?.WaitForExit(timeoutMs);
        }
        catch (Exception)
        {
            // Ferramenta ausente ou bloqueada: o passo é de melhor esforço e a desinstalação segue.
        }
    }
}

/** Serviço: atende o pipe local com leituras. Até 4 clientes ao mesmo tempo; nada além de leitura. */
internal sealed class PipeService : BackgroundService
{
    private readonly SensorReader _reader = new("service");

    /// <summary>Aceita conexões no pipe local até o serviço parar; cada cliente é atendido em paralelo (até 4).</summary>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var clients = new List<Task>();
        while (!stoppingToken.IsCancellationRequested)
        {
            NamedPipeServerStream server = NamedPipeServerStreamAcl.Create(Program.PipeName, PipeDirection.InOut, 4,
                PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 4096, 1 << 20, Security());
            try { await server.WaitForConnectionAsync(stoppingToken); }
            catch (OperationCanceledException) { await server.DisposeAsync(); break; }
            catch (IOException) { await server.DisposeAsync(); await Task.Delay(500, stoppingToken); continue; }
            clients.RemoveAll(task => task.IsCompleted);
            clients.Add(Serve(server, stoppingToken));
        }
        await Task.WhenAll(clients);
        _reader.Dispose();
    }

    /** Usuários conectados à máquina podem pedir leituras; acesso pela rede é negado. */
    private static PipeSecurity Security()
    {
        var security = new PipeSecurity();
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.InteractiveSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        return security;
    }

    /// <summary>Atende um cliente: cada linha recebida (até 256 caracteres; só o número do mapa é olhado) recebe uma leitura.</summary>
    private async Task Serve(NamedPipeServerStream pipe, CancellationToken token)
    {
        await using (pipe)
        {
            using var reader = new StreamReader(pipe, Encoding.UTF8, false, 1024, leaveOpen: true);
            try
            {
                var buffer = new char[256];
                while (!token.IsCancellationRequested && pipe.IsConnected)
                {
                    // Lê até o fim da linha, mas nunca guarda mais que 256 caracteres.
                    var pedido = new StringBuilder(256);
                    int read;
                    bool sawNewline = false;
                    while (!sawNewline && (read = await reader.ReadAsync(buffer.AsMemory(), token)) > 0)
                    {
                        pedido.Append(buffer, 0, Math.Min(read, 256 - pedido.Length));
                        sawNewline = Array.IndexOf(buffer, '\n', 0, read) >= 0;
                    }
                    if (!sawNewline) break;
                    await pipe.WriteAsync(_reader.Read(CanalBinario.MapaPedido(pedido.ToString())), token);
                }
            }
            catch (Exception) when (token.IsCancellationRequested || !pipe.IsConnected)
            {
                // O serviço está parando ou o app desconectou: fim normal da conversa com este cliente.
            }
            catch (IOException)
            {
                // Pipe quebrado pelo outro lado: o cliente reconecta quando precisar de outra leitura.
            }
        }
    }
}
