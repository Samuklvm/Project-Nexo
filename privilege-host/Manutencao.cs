using System.ComponentModel;
using System.Diagnostics;
using System.Management;
using System.ServiceProcess;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Nexo.PrivilegeHost;

/*
 * As manutenções do Windows que o Cortex faz com o PC parado: conferir os arquivos do sistema (sfc) e otimizar uma
 * unidade (defrag). É o único lugar do serviço que abre um programa, e só estes três, sempre da pasta System32, com
 * argumentos fixos; de fora vem no máximo a letra da unidade.
 *
 * Demoram muitos minutos, então rodam como um trabalho por vez: começar, perguntar e parar. Se o Nexo sumir e ninguém
 * perguntar por dois minutos, o trabalho para sozinho.
 */
internal static partial class Manutencao
{
    private const int MaxSaida = 96 * 1024, MaxCalado = 8;
    private static readonly TimeSpan ReverDono = TimeSpan.FromSeconds(15);
    private static readonly Lock Trava = new();
    private static Trabalho? _atual;

    private sealed class Trabalho(string ferramenta, Process processo)
    {
        public readonly string Id = Guid.NewGuid().ToString("N"), Ferramenta = ferramenta;
        public readonly Process Processo = processo;
        public readonly MemoryStream Saida = new();
        public Task Leitura = Task.CompletedTask;
        public Timer? Vigia;
        public int Calado;
        public bool Rodando = true;
    }

    public static JsonObject Comecar(JsonObject args)
    {
        string ferramenta = Ferramenta(args);
        string[] argumentos = ferramenta == "sfc" ? ["/scannow"] : [$"{Unidade(args)}:", "/O", "/U", "/V"];
        lock (Trava)
        {
            if (_atual is { Rodando: true }) throw new InvalidOperationException("já tem uma manutenção rodando");
            var trabalho = new Trabalho(ferramenta, Abrir($"{ferramenta}.exe", argumentos));
            trabalho.Leitura = Task.WhenAll(Guardar(trabalho, trabalho.Processo.StandardOutput.BaseStream), Guardar(trabalho, trabalho.Processo.StandardError.BaseStream));
            trabalho.Vigia = new Timer(_ => Vigiar(trabalho), null, ReverDono, ReverDono);
            _atual = trabalho;
            return new JsonObject { ["ok"] = true, ["id"] = trabalho.Id };
        }
    }

    public static JsonObject Andamento(JsonObject args)
    {
        Trabalho trabalho = Achar(args);
        lock (Trava)
        {
            trabalho.Calado = 0;
            // A saída pode terminar um instante depois do programa.
            if (trabalho.Rodando && trabalho.Processo.HasExited) { trabalho.Leitura.Wait(2000); Terminar(trabalho); }
            if (trabalho.Rodando) return new JsonObject { ["ok"] = true, ["running"] = true };
            byte[] saida;
            lock (trabalho.Saida) saida = trabalho.Saida.ToArray();
            return new JsonObject { ["ok"] = true, ["running"] = false, ["code"] = trabalho.Processo.ExitCode, ["output"] = Convert.ToBase64String(saida) };
        }
    }

    public static JsonObject Parar(JsonObject args)
    {
        Trabalho trabalho = Achar(args);
        lock (Trava) return new JsonObject { ["ok"] = true, ["stopped"] = Cortar(trabalho) };
    }

    /// <summary>O serviço está saindo (atualização ou desligamento): não deixa um trabalho sem dono.</summary>
    public static void Encerrar() { lock (Trava) if (_atual is { } trabalho) Cortar(trabalho); }

    /// <summary>
    /// A CPU que o trabalho do Windows já usou. Duas leituras, com uma espera no meio, dizem se ele ainda trabalha: fechar o
    /// programa não garante que o serviço do Windows por trás dele parou.
    /// </summary>
    public static JsonObject Cpu(JsonObject args)
    {
        bool sfc = Ferramenta(args) == "sfc";
        var saida = new JsonArray();
        foreach (string nome in sfc ? new[] { "sfc", "TiWorker", "TrustedInstaller" } : ["defrag"])
            foreach (Process processo in Process.GetProcessesByName(nome)) Somar(saida, processo, false);
        if (!sfc && ProcessoDoDefragsvc() is var (pid, dividido) && pid != 0)
        {
            try { Somar(saida, Process.GetProcessById(pid), dividido); }
            catch (ArgumentException) { /* saiu agora */ }
        }
        return new JsonObject { ["ok"] = true, ["work"] = saida };
    }

    /// <summary>Quantos temporizadores podem acordar o PC agora (powercfg /waketimers só responde a administradores).</summary>
    public static JsonObject Temporizadores() => Powercfg("/waketimers") is { } texto
        ? new JsonObject { ["ok"] = true, ["count"] = texto.Split('\n').Count(linha => Temporizador().IsMatch(linha)) }
        : new JsonObject { ["ok"] = false };

    /// <summary>Quem pediu para o PC não dormir agora: só o nome do programa, do serviço ou do driver, nunca o caminho.</summary>
    public static JsonObject Pedidos() => Powercfg("/requests") is { } texto
        ? new JsonObject { ["ok"] = true, ["names"] = new JsonArray([.. PedidosDeEnergia.Ler(texto).Select(nome => (JsonNode)nome)]) }
        : new JsonObject { ["ok"] = false };

    private static string? Powercfg(string argumento)
    {
        using Process processo = Abrir("powercfg.exe", [argumento]);
        Task<string> texto = processo.StandardOutput.ReadToEndAsync();
        processo.ErrorDataReceived += (_, _) => { };
        processo.BeginErrorReadLine();
        if (processo.WaitForExit(10000)) return texto.Result;
        processo.Kill();
        return null;
    }

    private static Process Abrir(string programa, string[] argumentos) => Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, programa), argumentos)
    {
        UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = Environment.SystemDirectory
    }) ?? throw new InvalidOperationException("o Windows não abriu a ferramenta");

    private static string Ferramenta(JsonObject args) => (string?)args["tool"] switch { "sfc" => "sfc", "defrag" => "defrag", _ => throw new ArgumentException("ferramenta desconhecida") };

    private static string Unidade(JsonObject args) =>
        (string?)args["drive"] is { Length: 1 } letra && letra[0] is >= 'A' and <= 'Z' ? letra : throw new ArgumentException("unidade inválida");

    private static Trabalho Achar(JsonObject args)
    {
        lock (Trava) return _atual is { } trabalho && trabalho.Id == (string?)args["id"] ? trabalho : throw new ArgumentException("trabalho desconhecido");
    }

    private static async Task Guardar(Trabalho trabalho, Stream fluxo)
    {
        byte[] pedaco = new byte[4096];
        try
        {
            for (int lidos; (lidos = await fluxo.ReadAsync(pedaco)) > 0;)
                lock (trabalho.Saida) if (trabalho.Saida.Length + lidos <= MaxSaida) trabalho.Saida.Write(pedaco, 0, lidos);
        }
        catch (Exception erro) when (erro is IOException or ObjectDisposedException) { /* o programa foi fechado */ }
    }

    private static void Vigiar(Trabalho trabalho)
    {
        lock (Trava) if (trabalho.Rodando && ++trabalho.Calado > MaxCalado) Cortar(trabalho);
    }

    private static void Terminar(Trabalho trabalho)
    {
        trabalho.Rodando = false;
        trabalho.Vigia?.Dispose();
    }

    /// <summary>Fecha só o programa que o serviço abriu. O TrustedInstaller nunca é tocado: pode estar no meio de um reparo.</summary>
    private static bool Cortar(Trabalho trabalho)
    {
        if (!trabalho.Rodando) return false;
        try { trabalho.Processo.Kill(); trabalho.Processo.WaitForExit(5000); }
        catch (Exception erro) when (erro is InvalidOperationException or Win32Exception) { /* já tinha saído */ }
        Terminar(trabalho);
        if (trabalho.Ferramenta == "defrag") PararDefragsvc();
        return true;
    }

    /// <summary>
    /// Fechar o defrag.exe não para o serviço que otimiza. Ele é um só para o PC inteiro: se a pessoa ou o Windows
    /// estiver otimizando também, fica como está.
    /// </summary>
    private static void PararDefragsvc()
    {
        if (new[] { "defrag", "dfrgui" }.Any(nome => Process.GetProcessesByName(nome).Length > 0)) return;
        try
        {
            using var servico = new ServiceController("defragsvc");
            if (servico.Status == ServiceControllerStatus.Running) servico.Stop();
        }
        catch (Exception erro) when (erro is InvalidOperationException or Win32Exception) { /* já parou, ou não aceita parar agora */ }
    }

    private static void Somar(JsonArray saida, Process processo, bool dividido)
    {
        using (processo)
        {
            try { saida.Add(new JsonObject { ["id"] = processo.Id, ["name"] = processo.ProcessName, ["cpu"] = processo.TotalProcessorTime.TotalSeconds, ["shared"] = dividido }); }
            catch (InvalidOperationException) { /* saiu agora */ }
        }
    }

    /// <summary>O processo do serviço, e se ele divide esse processo com outros (aí a CPU não é só dele).</summary>
    private static (int Pid, bool Dividido) ProcessoDoDefragsvc()
    {
        using var busca = new ManagementObjectSearcher("SELECT ProcessId FROM Win32_Service WHERE Name='defragsvc'");
        using ManagementObject? servico = busca.Get().Cast<ManagementObject>().FirstOrDefault();
        int pid = Convert.ToInt32(servico?["ProcessId"] ?? 0);
        if (pid == 0) return (0, false);
        using var vizinhos = new ManagementObjectSearcher($"SELECT Name FROM Win32_Service WHERE ProcessId={pid}");
        return (pid, vizinhos.Get().Count > 1);
    }

    [GeneratedRegex("Timer set by|Temporizador|Minuteur", RegexOptions.IgnoreCase)] private static partial Regex Temporizador();
}
