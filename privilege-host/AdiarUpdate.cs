using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * Adia o Windows Update por 1 a 8 horas, com os mesmos valores que a tela de Configurações grava, e desfaz. O serviço
 * guarda sozinho o que havia antes: um pedido nunca escolhe a data, então não há como desligar as atualizações por aqui.
 */
internal static class AdiarUpdate
{
    private const string Chave = @"SOFTWARE\Microsoft\WindowsUpdate\UX\Settings", Antes = "PausaAntes", Ate = "PausaAte", Fim = "PauseUpdatesExpiryTime";
    private static readonly string[] Nomes = ["PauseUpdatesStartTime", Fim, "PauseFeatureUpdatesStartTime", "PauseFeatureUpdatesEndTime", "PauseQualityUpdatesStartTime", "PauseQualityUpdatesEndTime"];

    public static JsonObject Adiar(JsonObject args)
    {
        if (args["hours"] is not JsonValue valor || !valor.TryGetValue(out int horas) || horas is < 1 or > 8) throw new ArgumentException("quantidade de horas inválida");
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey chave = hklm.CreateSubKey(Chave, true), nossa = hklm.CreateSubKey(Instalacao.Raiz, true);
        // Adiar de novo por cima de um adiamento do Nexo: o "antes" continua sendo o de antes do primeiro.
        if (!EhNossa(chave, nossa))
            nossa.SetValue(Antes, Nomes.Where(nome => chave.GetValue(nome) is string).Select(nome => $"{nome}={chave.GetValue(nome)}").ToArray(), RegistryValueKind.MultiString);
        string agora = Texto(DateTime.UtcNow), ate = Texto(DateTime.UtcNow.AddHours(horas));
        nossa.SetValue(Ate, ate, RegistryValueKind.String); // antes de mexer: se a luz cair no meio, ainda dá para desfazer
        foreach (string nome in Nomes) chave.SetValue(nome, nome.Contains("Start") ? agora : ate, RegistryValueKind.String);
        return new JsonObject { ["ok"] = true, ["until"] = ate };
    }

    public static JsonObject Desfazer()
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey chave = hklm.CreateSubKey(Chave, true), nossa = hklm.CreateSubKey(Instalacao.Raiz, true);
        if (nossa.GetValue(Antes) is not string[] linhas) return new JsonObject { ["ok"] = false, ["note"] = "sem adiamento do Nexo" };
        // A pessoa mudou o adiamento nas Configurações depois do Nexo: o dela fica.
        if (EhNossa(chave, nossa))
        {
            Dictionary<string, string> antes = linhas.Select(linha => linha.Split('=', 2)).Where(par => par.Length == 2).ToDictionary(par => par[0], par => par[1]);
            foreach (string nome in Nomes)
                if (antes.TryGetValue(nome, out string? valor)) chave.SetValue(nome, valor, RegistryValueKind.String);
                else chave.DeleteValue(nome, false);
        }
        nossa.DeleteValue(Antes, false);
        nossa.DeleteValue(Ate, false);
        return new JsonObject { ["ok"] = true };
    }

    private static bool EhNossa(RegistryKey chave, RegistryKey nossa) =>
        nossa.GetValue(Antes) is string[] && nossa.GetValue(Ate) is string ate && chave.GetValue(Fim) as string == ate;

    private static string Texto(DateTime quando) => quando.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
}
