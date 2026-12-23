using Microsoft.Win32;

namespace Nexo.SensorHost;

/// <summary>O que está mudado por causa do jogo aberto, no Registro da pessoa: se o coletor for encerrado no meio, o próximo desfaz.</summary>
internal static class Anotado
{
    private const string Chave = @"Software\NexoDeviceCare\JogoAberto";

    public static string Ler(string nome)
    {
        using RegistryKey? chave = Registry.CurrentUser.OpenSubKey(Chave);
        return chave?.GetValue(nome) as string ?? "";
    }

    public static void Gravar(string nome, string texto)
    {
        using RegistryKey chave = Registry.CurrentUser.CreateSubKey(Chave);
        if (texto.Length > 0) chave.SetValue(nome, texto);
        else chave.DeleteValue(nome, false);
    }
}
