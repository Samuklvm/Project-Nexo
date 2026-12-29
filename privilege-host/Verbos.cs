using System.Diagnostics;
using System.Management;
using System.Security.Principal;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * Tudo o que o serviço sabe fazer. Um pedido é { verb, args }; um verbo que não está aqui é recusado. Nenhum verbo
 * recebe comando, caminho de arquivo ou chave livre do Registro.
 */
internal sealed class Verbos(ILogger<Verbos> log)
{
    private const string FrequenciaChave = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore", FrequenciaNome = "SystemRestorePointCreationFrequency";
    private static readonly string[] Todos = ["status", "registry-set", "net-dns", "net-flush", "restore-point", "health", "crash-dumps", "update-pause", "update-resume", "fps-access",
        "solo-off", "job-start", "job-status", "job-stop", "work-cpu", "wake-timers", "power-requests", "optimizer-set", "boot-events", "stutter-watch", "memory-standby", "gpu-fans", "irq-guard", "audio-restart", "usb-reset"];
    private const int CopiasGuardadas = 10;
    private static readonly TimeSpan PrazoDasCopias = TimeSpan.FromMilliseconds(400);
    private readonly Catalogo _catalogo = Catalogo.Embutido();
    private readonly bool _backup = Nativo.LigarBackup();

    public JsonObject Executar(JsonObject pedido, SecurityIdentifier pessoa)
    {
        string verbo = (string?)pedido["verb"] ?? "";
        JsonObject args = pedido["args"] as JsonObject ?? [];
        JsonObject resultado = verbo switch
        {
            "status" => new JsonObject { ["ok"] = true, ["verbs"] = new JsonArray([.. Todos.Select(nome => (JsonNode)nome)]), ["catalog"] = _catalogo.Total, ["account"] = pessoa.Value, ["solo"] = Permissao.Vale(pessoa) },
            "registry-set" => Gravar(_catalogo.Ler(args)),
            "optimizer-set" => Otimizador.Aplicar(_catalogo.Passos.Ler(args), log),
            "net-dns" => Dns(args),
            "net-flush" => new JsonObject { ["ok"] = Nativo.LimparDns() },
            "restore-point" => PontoDeRestauracao(Catalogo.LerDescricao(args)),
            "health" => Leituras.Saude(),
            "crash-dumps" => Leituras.TelasAzuis(),
            "update-pause" => AdiarUpdate.Adiar(args),
            "update-resume" => AdiarUpdate.Desfazer(),
            "fps-access" => AcessoAoFps(args, pessoa),
            "solo-off" => SemTestarSozinho(pessoa),
            "job-start" => Permissao.Vale(pessoa) ? Manutencao.Comecar(args) : throw new UnauthorizedAccessException("falta a permissão do modo Testar sozinho"),
            "job-status" => Manutencao.Andamento(args),
            "job-stop" => Manutencao.Parar(args),
            "work-cpu" => Manutencao.Cpu(args),
            "wake-timers" => Manutencao.Temporizadores(),
            "power-requests" => Manutencao.Pedidos(),
            "boot-events" => InicioDoWindows.Eventos(),
            "stutter-watch" => VigiaDeTravadas.Pedir(args),
            "memory-standby" => MemoriaDeEspera.Limpar(),
            "gpu-fans" => Ventoinhas.Pedir(args),
            "irq-guard" => Interrupcoes.Pedir(args),
            "audio-restart" => Som.Reiniciar(),
            "usb-reset" => UsbReset.Todos(),
            _ => throw new ArgumentException("verbo desconhecido")
        };
        if (verbo is not ("status" or "job-status" or "work-cpu" or "stutter-watch" or "gpu-fans" or "irq-guard")) log.LogInformation("{Verbo}: ok={Ok}", verbo, (bool?)resultado["ok"]);
        return resultado;
    }

    /// <summary>Grava ajuste por ajuste. O que o Windows recusar volta em "failed" e os outros seguem.</summary>
    private JsonObject Gravar(IReadOnlyList<Ajuste> ajustes)
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        int copiadas = CopiarChaves(hklm, [.. ajustes.SelectMany(ajuste => ajuste.Valores).Select(valor => valor.Chave).Distinct(StringComparer.OrdinalIgnoreCase)]);
        var falhas = new JsonArray();
        int feitos = 0;
        foreach (Ajuste ajuste in ajustes)
        {
            try
            {
                foreach (Gravacao valor in ajuste.Valores) Um(hklm, valor);
                feitos++;
            }
            catch (Exception erro)
            {
                log.LogWarning("registry-set: {Id} falhou: {Erro}", ajuste.Id, erro.Message);
                falhas.Add(ajuste.Id);
            }
        }
        return new JsonObject { ["ok"] = true, ["steps"] = feitos, ["failed"] = falhas, ["keys"] = copiadas };
    }

    private static void Um(RegistryKey hklm, Gravacao valor)
    {
        if (valor.Dado is null)
        {
            using RegistryKey? aberta = hklm.OpenSubKey(valor.Chave, true);
            aberta?.DeleteValue(valor.Nome, false);
            return;
        }
        using RegistryKey chave = hklm.CreateSubKey(valor.Chave, true);
        chave.SetValue(valor.Nome, valor.Dado, valor.Texto ? RegistryValueKind.String : RegistryValueKind.DWord);
    }

    /// <summary>
    /// Antes de gravar, uma cópia das chaves inteiras, até o prazo. É um cuidado a mais: o valor anterior de cada ajuste
    /// já está no Diário e na pasta de cópias do app. Uma falha aqui não impede a mudança.
    /// </summary>
    private int CopiarChaves(RegistryKey hklm, IReadOnlyList<string> chaves)
    {
        if (!_backup) return 0;
        var relogio = Stopwatch.StartNew();
        int copiadas = 0;
        try
        {
            DirectoryInfo pasta = Instalacao.PastaDasChaves();
            DirectoryInfo desta = pasta.CreateSubdirectory(DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fff"));
            foreach (string nome in chaves)
            {
                if (relogio.Elapsed > PrazoDasCopias) break;
                using RegistryKey? chave = hklm.OpenSubKey(nome);
                if (chave is not null && Nativo.SalvarChave(chave, Path.Combine(desta.FullName, $"{copiadas:00}-{nome.Replace('\\', '_')}.hiv"))) copiadas++;
            }
            foreach (DirectoryInfo velha in pasta.GetDirectories().OrderByDescending(item => item.Name, StringComparer.Ordinal).Skip(CopiasGuardadas)) velha.Delete(true);
        }
        catch (Exception erro) { log.LogWarning("cópia das chaves: {Erro}", erro.Message); }
        return copiadas;
    }

    /// <summary>A pessoa desligou o modo: a permissão acaba, e uma manutenção em andamento também.</summary>
    private static JsonObject SemTestarSozinho(SecurityIdentifier pessoa)
    {
        Permissao.Tirar(pessoa);
        Manutencao.Encerrar();
        return new JsonObject { ["ok"] = true };
    }

    private static JsonObject AcessoAoFps(JsonObject args, SecurityIdentifier pessoa)
    {
        bool entrar = (string?)args["action"] switch { "add" => true, "remove" => false, _ => throw new ArgumentException("ação inválida") };
        return new JsonObject { ["ok"] = true, ["changed"] = Nativo.AcessoAoFps(pessoa, entrar) };
    }

    private static JsonObject Dns(JsonObject args)
    {
        (uint placa, string v4, string v6) = Catalogo.LerDns(args);
        return new JsonObject { ["ok"] = true, ["doh"] = Nativo.TrocarDns(placa, v4, v6, (bool?)args["doh"] == true) };
    }

    /// <summary>O mesmo que o Checkpoint-Computer faz, sem o limite de um ponto a cada 24 h; o valor do limite volta no fim.</summary>
    private static JsonObject PontoDeRestauracao(string descricao)
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey chave = hklm.CreateSubKey(FrequenciaChave, true);
        object? antes = chave.GetValue(FrequenciaNome);
        try
        {
            chave.SetValue(FrequenciaNome, 0, RegistryValueKind.DWord);
            using var classe = new ManagementClass(@"\\.\root\default", "SystemRestore", null);
            const uint MODIFY_SETTINGS = 12, BEGIN_SYSTEM_CHANGE = 100;
            uint codigo = Convert.ToUInt32(classe.InvokeMethod("CreateRestorePoint", [descricao, MODIFY_SETTINGS, BEGIN_SYSTEM_CHANGE]));
            const uint DESLIGADA = 1058; // ERROR_SERVICE_DISABLED
            string nota = codigo == 0 ? "" : codigo == DESLIGADA ? "a Proteção do Sistema está desligada nesta unidade" : $"o Windows não criou o ponto (código {codigo})";
            return new JsonObject { ["ok"] = codigo == 0, ["created"] = codigo == 0, ["note"] = nota };
        }
        catch (ManagementException) { return new JsonObject { ["ok"] = false, ["created"] = false, ["note"] = "este Windows não tem a Restauração do Sistema" }; }
        finally
        {
            if (antes is null) chave.DeleteValue(FrequenciaNome, false);
            else chave.SetValue(FrequenciaNome, antes);
        }
    }
}
