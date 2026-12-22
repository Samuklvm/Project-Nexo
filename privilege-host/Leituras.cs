using System.Management;
using System.Text.Json.Nodes;
using Microsoft.Win32.SafeHandles;

namespace Nexo.PrivilegeHost;

/*
 * O que só um administrador lê e a tela do Nexo mostra: a saúde dos discos, a proteção do BitLocker e os despejos de
 * tela azul. Só leitura; uma parte que falhar volta vazia e as outras seguem.
 */
internal static class Leituras
{
    private const int MaxDiscos = 12, MaxDespejos = 12;
    private const long MaxDespejo = 16 * 1024 * 1024;
    private static readonly System.Management.EnumerationOptions Prazo = new() { Timeout = TimeSpan.FromSeconds(15), ReturnImmediately = true };

    public static JsonObject Saude() => new()
    {
        ["ok"] = true,
        ["discos"] = Tentar(Discos) ?? new JsonArray(),
        ["bitlocker"] = Tentar(BitLocker)
    };

    private static JsonNode? Tentar(Func<JsonNode?> ler)
    {
        try { return ler(); }
        catch (Exception erro) when (erro is ManagementException or System.Runtime.InteropServices.COMException or UnauthorizedAccessException or IOException) { return null; }
    }

    private static JsonArray Discos()
    {
        var saida = new JsonArray();
        const ushort NVME = 17;
        using var busca = new ManagementObjectSearcher(new ManagementScope(@"\\.\root\Microsoft\Windows\Storage"), new ObjectQuery("SELECT * FROM MSFT_PhysicalDisk"), Prazo);
        foreach (ManagementObject disco in busca.Get().Cast<ManagementObject>().Take(MaxDiscos))
        {
            using (disco)
            {
                if (!int.TryParse(disco["DeviceId"] as string, out int numero) || numero is < 0 or > 64) continue;
                var item = new JsonObject { ["n"] = numero, ["contadores"] = Tentar(() => Contadores(disco)) };
                if (Convert.ToUInt16(disco["BusType"] ?? 0) == NVME)
                {
                    (byte[]? registro, int erro) = Nativo.SaudeNvme(numero);
                    if (registro is null) item["err"] = erro.ToString(); else item["hex"] = Convert.ToHexString(registro);
                }
                saida.Add(item);
            }
        }
        return saida;
    }

    private static JsonObject? Contadores(ManagementObject disco)
    {
        using ManagementObjectCollection achados = disco.GetRelated("MSFT_StorageReliabilityCounter");
        using ManagementObject? c = achados.Cast<ManagementObject>().FirstOrDefault();
        if (c is null) return null;
        JsonNode? Numero(string nome) => c[nome] is { } valor ? JsonValue.Create(Convert.ToInt64(valor)) : null;
        return new JsonObject { ["wear"] = Numero("Wear"), ["temp"] = Numero("Temperature"), ["poh"] = Numero("PowerOnHours"), ["readErr"] = Numero("ReadErrorsUncorrected"), ["writeErr"] = Numero("WriteErrorsUncorrected") };
    }

    /// <summary>Só a unidade do Windows, no mesmo formato do Get-BitLockerVolume.</summary>
    private static JsonObject? BitLocker()
    {
        string unidade = Path.GetPathRoot(Environment.SystemDirectory)![..2];
        using var busca = new ManagementObjectSearcher(new ManagementScope(@"\\.\root\cimv2\Security\MicrosoftVolumeEncryption"), new ObjectQuery($"SELECT ProtectionStatus, ConversionStatus FROM Win32_EncryptableVolume WHERE DriveLetter='{unidade}'"), Prazo);
        using ManagementObject? volume = busca.Get().Cast<ManagementObject>().FirstOrDefault();
        if (volume is null) return null;
        string protecao = Convert.ToUInt32(volume["ProtectionStatus"] ?? 2u) switch { 0 => "Off", 1 => "On", _ => "Unknown" };
        string conversao = Convert.ToUInt32(volume["ConversionStatus"] ?? 99u) switch { 0 => "FullyDecrypted", 1 => "FullyEncrypted", _ => "InProgress" };
        return new JsonObject { ["protection"] = protecao, ["volume"] = conversao };
    }

    /// <summary>As telas azuis dos últimos 180 dias, da mais nova para a mais velha.</summary>
    public static JsonObject TelasAzuis()
    {
        var pasta = new DirectoryInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Minidump"));
        var saida = new JsonArray();
        if (pasta.Exists)
        {
            DateTime desde = DateTime.UtcNow.AddDays(-180);
            foreach (FileInfo arquivo in pasta.EnumerateFiles("*.dmp").Where(f => f.Length <= MaxDespejo && f.LastWriteTimeUtc >= desde && f.LinkTarget is null).OrderByDescending(f => f.LastWriteTimeUtc).Take(MaxDespejos))
            {
                JsonObject? lido;
                try { lido = Despejo.Ler(File.ReadAllBytes(arquivo.FullName)); }
                catch (Exception erro) when (erro is IOException or UnauthorizedAccessException) { continue; } // o Windows ainda está gravando
                if (lido is null) continue;
                lido["arquivo"] = arquivo.Name;
                lido["at"] = new DateTimeOffset(arquivo.LastWriteTimeUtc).ToUnixTimeMilliseconds();
                saida.Add(lido);
            }
        }
        return new JsonObject { ["ok"] = true, ["despejos"] = saida };
    }
}
