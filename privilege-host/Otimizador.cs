using System.Globalization;
using System.Management;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * Aplica os passos do "Otimizar este PC" que precisam de administrador. Cada passo dá certo ou falha sozinho, e a
 * resposta diz quais. O valor anterior de cada um já está no Diário do app, que manda o caminho de volta por aqui também.
 */
internal static class Otimizador
{
    private const string Jogos = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options", Classe = "CpuPriorityClass";
    private const string Placas = @"SYSTEM\CurrentControlSet\Control\Class\{4D36E972-E325-11CE-BFC1-08002BE10318}";

    public static JsonObject Aplicar(IReadOnlyList<Passo> passos, ILogger log)
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        var feitos = new JsonArray();
        var falhas = new JsonArray();
        var voltas = new JsonObject();
        var reiniciar = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Passo passo in passos)
        {
            try
            {
                if (passo is Interrupcao interrupcao) { if (Interrupcoes.Um(interrupcao) is { } volta) voltas[passo.Id] = volta; }
                else Um(hklm, passo);
                if (passo is OpcaoDaPlaca opcao) reiniciar.Add(opcao.Placa);
                feitos.Add(passo.Id);
            }
            catch (Exception erro)
            {
                log.LogWarning("optimizer-set: {Id} ({Tipo}) falhou: {Erro}", passo.Id, passo.GetType().Name, erro.Message);
                falhas.Add(passo.Id);
            }
        }
        // Um reinício só por placa, no fim: a internet cai por alguns segundos uma vez. Sem ele, a opção vale no próximo boot.
        foreach (string placa in reiniciar)
        {
            try { ReiniciarPlaca(placa); }
            catch (Exception erro) { log.LogWarning("optimizer-set: a placa não reiniciou: {Erro}", erro.Message); }
        }
        return new JsonObject { ["ok"] = true, ["done"] = feitos, ["failed"] = falhas, ["backups"] = voltas };
    }

    private static void Um(RegistryKey hklm, Passo passo)
    {
        switch (passo)
        {
            case ItemDoInicio item: Inicio(hklm, item); break;
            case Prioridade jogo: PrioridadeDoJogo(hklm, jogo); break;
            case OpcaoDaPlaca opcao: Placa(hklm, opcao); break;
            case Paginacao pagina: ArquivoDePaginacao(pagina.Automatica); break;
            case Compressao memoria: CompressaoDeMemoria(memoria.Ligada); break;
            default: throw new InvalidOperationException("passo sem execução");
        }
    }

    private static void Inicio(RegistryKey hklm, ItemDoInicio item)
    {
        if (item.Dado is null)
        {
            using RegistryKey? aberta = hklm.OpenSubKey(item.Chave, true);
            aberta?.DeleteValue(item.Nome, false);
            return;
        }
        using RegistryKey chave = hklm.CreateSubKey(item.Chave, true);
        chave.SetValue(item.Nome, item.Dado, RegistryValueKind.Binary);
    }

    private static void PrioridadeDoJogo(RegistryKey hklm, Prioridade jogo)
    {
        string doJogo = $@"{Jogos}\{jogo.Exe}", opcoes = $@"{doJogo}\PerfOptions";
        if (jogo.Classe is int classe)
        {
            using RegistryKey chave = hklm.CreateSubKey(opcoes, true);
            chave.SetValue(Classe, classe, RegistryValueKind.DWord);
            return;
        }
        using (RegistryKey? aberta = hklm.OpenSubKey(opcoes, true)) aberta?.DeleteValue(Classe, false);
        ApagarSeVazia(hklm, opcoes);
        ApagarSeVazia(hklm, doJogo);
    }

    private static void ApagarSeVazia(RegistryKey hklm, string nome)
    {
        using (RegistryKey? chave = hklm.OpenSubKey(nome))
            if (chave is null || chave.ValueCount > 0 || chave.SubKeyCount > 0) return;
        hklm.DeleteSubKey(nome, false);
    }

    /// <summary>Só muda uma opção que o driver desta placa oferece, para um valor que ele aceita.</summary>
    private static void Placa(RegistryKey hklm, OpcaoDaPlaca opcao)
    {
        using RegistryKey todas = hklm.OpenSubKey(Placas) ?? throw new InvalidOperationException("sem placas de rede");
        foreach (string nome in todas.GetSubKeyNames().Where(nome => nome.Length == 4 && nome.All(char.IsAsciiDigit)))
        {
            using RegistryKey? leitura = todas.OpenSubKey(nome);
            if (leitura is null || !string.Equals(leitura.GetValue("NetCfgInstanceId") as string, opcao.Placa, StringComparison.OrdinalIgnoreCase)) continue;
            using RegistryKey oferta = leitura.OpenSubKey($@"Ndi\Params\{opcao.Palavra}") ?? throw new InvalidOperationException("a placa não tem essa opção");
            using RegistryKey? aceitos = oferta.OpenSubKey("Enum");
            if (aceitos is not null && !aceitos.GetValueNames().Contains(opcao.Valor)) throw new InvalidOperationException("a placa não aceita esse valor");
            using RegistryKey chave = todas.OpenSubKey(nome, true)!;
            chave.SetValue(opcao.Palavra, opcao.Valor, RegistryValueKind.String);
            return;
        }
        throw new InvalidOperationException("placa de rede não encontrada");
    }

    private static void ReiniciarPlaca(string guid)
    {
        // O texto do guid saiu de Guid.ToString: não há como fechar a aspa da consulta.
        using var busca = new ManagementObjectSearcher(new ManagementScope(@"\\.\root\StandardCimv2"), new ObjectQuery($"SELECT * FROM MSFT_NetAdapter WHERE InterfaceGuid = '{guid}'"));
        foreach (ManagementObject placa in busca.Get().Cast<ManagementObject>())
            using (placa) placa.InvokeMethod("Restart", null, null)?.Dispose();
    }

    /// <summary>O mesmo que o Enable-MMAgent -MemoryCompression faz; vale na hora.</summary>
    private static void CompressaoDeMemoria(bool ligar)
    {
        string metodo = ligar ? "Enable" : "Disable";
        using var agente = new ManagementClass(@"\\.\root\Microsoft\Windows\PS_MMAgent", "PS_MMAgent", null);
        using ManagementBaseObject pedido = agente.GetMethodParameters(metodo) ?? throw new InvalidOperationException("sem os campos do pedido");
        pedido["MemoryCompression"] = true; // qual das partes ligar ou desligar
        // Esta classe pode não devolver nada quando dá certo; erro de verdade vira ManagementException.
        using ManagementBaseObject? resposta = agente.InvokeMethod(metodo, pedido, null);
        long codigo = Convert.ToInt64(resposta?["ReturnValue"], CultureInfo.InvariantCulture);
        if (codigo != 0) throw new InvalidOperationException($"o Windows respondeu {codigo}");
    }

    private static void ArquivoDePaginacao(bool automatico)
    {
        const string PROPRIEDADE = "AutomaticManagedPagefile";
        var escopo = new ManagementScope(@"\\.\root\cimv2", new ConnectionOptions { EnablePrivileges = true });
        using var busca = new ManagementObjectSearcher(escopo, new ObjectQuery("SELECT * FROM Win32_ComputerSystem"));
        using ManagementObject pc = busca.Get().Cast<ManagementObject>().First();
        if (pc[PROPRIEDADE] is bool atual && atual == automatico) return;
        pc[PROPRIEDADE] = automatico;
        pc.Put();
    }
}
