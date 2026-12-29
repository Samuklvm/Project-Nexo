using System.Globalization;

namespace Nexo.SensorHost;

/// <summary>Um driver que o Windows Update tem para este PC. Id é o mesmo no Catálogo do Microsoft Update; Aparelho é o código do hardware.</summary>
internal sealed record DriverOferecido(string Id, string Titulo, string Aparelho, string? Data, string? Provedor, string? Fabricante, string? Modelo, string? Classe, long Bytes, string[] Falhas, bool SoAPedido);

/// <summary>Resultado 2 = conferido; 3 = conferido com avisos. Erro é o código do Windows quando não deu.</summary>
internal sealed record DriversNoWindowsUpdate(int Resultado, string? Erro, List<DriverOferecido> Drivers);

/*
 * Os drivers que o Windows Update tem para este PC (v0.11.21, item 53), até os que ele só mostra em "opcionais". Só procura: não
 * baixa, não instala e não muda nada. Usa o servidor que o PC já usa; num PC de empresa, é o da empresa, e assim fica.
 */
internal static class WindowsUpdateDrivers
{
    private const int MaxDrivers = 60, MaxFalhas = 10;

    public static DriversNoWindowsUpdate Procurar()
    {
        try
        {
            dynamic sessao = Activator.CreateInstance(Type.GetTypeFromProgID("Microsoft.Update.Session", true)!)!;
            sessao.ClientApplicationID = "Nexo";
            dynamic achado = sessao.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Driver'");
            var drivers = new List<DriverOferecido>();
            foreach (dynamic item in achado.Updates)
            {
                if (drivers.Count >= MaxDrivers) break;
                drivers.Add(Um(item));
            }
            return new DriversNoWindowsUpdate((int)achado.ResultCode, null, drivers);
        }
        catch (Exception erro) { return new DriversNoWindowsUpdate(0, $"0x{erro.HResult:X8}", []); }
    }

    private static DriverOferecido Um(dynamic item) => new((string)item.Identity.UpdateID, (string)item.Title, (string?)item.DriverHardwareID ?? "", Dia((DateTime)item.DriverVerDate),
        (string?)item.DriverProvider, (string?)item.DriverManufacturer, (string?)item.DriverModel, (string?)item.DriverClass, (long)(decimal)item.MaxDownloadSize, Falhas(item), SoAPedido(item));

    private static string? Dia(DateTime data) => data.Year > 1980 ? data.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;

    /// <summary>Os códigos das falhas de segurança que este driver corrige.</summary>
    private static string[] Falhas(dynamic item)
    {
        var codigos = new List<string>();
        try { foreach (dynamic codigo in item.CveIDs) if (codigos.Count < MaxFalhas) codigos.Add((string)codigo); }
        catch (Exception) { /* Windows sem este campo: sem a lista */ }
        return [.. codigos];
    }

    private static bool SoAPedido(dynamic item)
    {
        try { return (bool)item.BrowseOnly; } catch (Exception) { return false; }
    }
}
