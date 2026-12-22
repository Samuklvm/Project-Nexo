using System.Security.Principal;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * A permissão que a pessoa dá uma vez, pela janela do Windows, ao ligar o "Testar sozinho" do Cortex: um valor em HKLM
 * com o SID dela. Só um administrador grava ali, então o serviço nunca dá a permissão: ele confere e, quando o modo é
 * desligado, tira. Vale também depois de reiniciar o PC.
 */
internal static class Permissao
{
    private const string Chave = Instalacao.Raiz + @"\Sozinho";

    public static bool Vale(SecurityIdentifier pessoa)
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey? chave = hklm.OpenSubKey(Chave);
        return chave?.GetValue(pessoa.Value) is 1;
    }

    public static void Tirar(SecurityIdentifier pessoa)
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey? chave = hklm.OpenSubKey(Chave, true);
        chave?.DeleteValue(pessoa.Value, false);
    }
}
