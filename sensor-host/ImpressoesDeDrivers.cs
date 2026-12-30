using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.ServiceProcess;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/// <summary>As duas impressões digitais de um driver: a do arquivo e a que a assinatura cobre (o Authentihash), em SHA-256.</summary>
internal sealed record ImpressaoDeDriver(string Nome, string Sha256, string? Authentihash);

/*
 * As impressões digitais dos drivers (v0.11.21, item 60), para comparar com a lista pública de drivers perigosos. Só leitura, sem
 * administrador: os que o Windows está usando agora, ou os que vieram dentro de um pacote ainda não instalado. O nome do arquivo
 * nunca decide nada (há driver bom e ruim com o mesmo nome); ele só vai junto para a pessoa saber de qual se fala.
 */
internal static class ImpressoesDeDrivers
{
    private const int MaxArquivos = 1000;
    private const long MaxBytes = 512L * 1024 * 1024;
    private const string Servicos = @"SYSTEM\CurrentControlSet\Services\";

    public static List<ImpressaoDeDriver> EmUso() => Ler(ServiceController.GetDevices().Where(Rodando).Select(driver => Caminho(driver.ServiceName)));

    public static List<ImpressaoDeDriver> DaPasta(string pasta) => Ler(Directory.EnumerateFiles(pasta, "*.sys",
        new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint }));

    private static List<ImpressaoDeDriver> Ler(IEnumerable<string?> caminhos) =>
        [.. caminhos.OfType<string>().Distinct(StringComparer.OrdinalIgnoreCase).Take(MaxArquivos).Select(Um).OfType<ImpressaoDeDriver>()];

    private static bool Rodando(ServiceController driver)
    {
        try { return driver.Status == ServiceControllerStatus.Running; }
        catch (Exception erro) when (erro is InvalidOperationException or Win32Exception) { return false; }
    }

    /// <summary>O registro escreve o caminho de três jeitos: "\SystemRoot\...", "System32\..." e "\??\C:\...". Sem nada, é o da pasta de drivers.</summary>
    private static string? Caminho(string servico)
    {
        using RegistryKey? chave = Registry.LocalMachine.OpenSubKey(Servicos + servico);
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        string caminho = Environment.ExpandEnvironmentVariables(chave?.GetValue("ImagePath") as string ?? "").Trim('"');
        if (caminho.Length == 0) return Path.Combine(windows, "System32", "drivers", servico + ".sys");
        if (caminho.StartsWith(@"\??\", StringComparison.Ordinal)) return caminho[4..];
        if (caminho.StartsWith(@"\SystemRoot\", StringComparison.OrdinalIgnoreCase)) return Path.Combine(windows, caminho[12..]);
        return Path.IsPathFullyQualified(caminho) ? caminho : Path.Combine(windows, caminho.TrimStart('\\'));
    }

    private static ImpressaoDeDriver? Um(string caminho)
    {
        try
        {
            using FileStream arquivo = new(caminho, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 128 * 1024, FileOptions.SequentialScan);
            if (arquivo.Length is 0 or > MaxBytes) return null;
            string sha256 = Convert.ToHexStringLower(SHA256.HashData(arquivo));
            arquivo.Position = 0;
            return new ImpressaoDeDriver(Path.GetFileName(caminho), sha256, Authentihash(arquivo.SafeFileHandle));
        }
        catch (Exception erro) when (erro is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return null; }
    }

    private static string? Authentihash(SafeFileHandle arquivo)
    {
        if (!CryptCATAdminAcquireContext2(out nint catalogo, 0, "SHA256", 0, 0)) return null;
        try
        {
            byte[] impressao = new byte[32];
            uint tamanho = (uint)impressao.Length;
            return CryptCATAdminCalcHashFromFileHandle2(catalogo, arquivo, ref tamanho, impressao, 0) && tamanho == 32 ? Convert.ToHexStringLower(impressao) : null;
        }
        finally { _ = CryptCATAdminReleaseContext(catalogo, 0); }
    }

    [DllImport("wintrust.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CryptCATAdminAcquireContext2(out nint catalogo, nint subsistema, string algoritmo, nint regra, uint sinais);
    [DllImport("wintrust.dll", SetLastError = true)]
    private static extern bool CryptCATAdminCalcHashFromFileHandle2(nint catalogo, SafeFileHandle arquivo, ref uint tamanho, byte[] impressao, uint sinais);
    [DllImport("wintrust.dll")]
    private static extern bool CryptCATAdminReleaseContext(nint catalogo, uint sinais);
}
