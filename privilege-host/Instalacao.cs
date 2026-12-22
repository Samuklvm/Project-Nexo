using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * O que o serviço guarda no Windows, em HKLM\SOFTWARE\NexoDeviceCare\Broker (só administrador grava):
 *  - App: o caminho do Nexo instalado (quem escreve é o instalador);
 *  - Publica: a chave pública do serviço, que o app lê para saber que fala com ele;
 *  - Segredo\Privada: a chave privada, que só o SYSTEM lê.
 */
internal static class Instalacao
{
    internal const string Raiz = @"SOFTWARE\NexoDeviceCare\Broker";

    /// <summary>O executável do Nexo. Fora de Arquivos de Programas, qualquer programa poderia trocá-lo: o serviço não atende.</summary>
    public static string Aplicativo()
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey? raiz = hklm.OpenSubKey(Raiz);
        string caminho = raiz?.GetValue("App") as string ?? throw new InvalidOperationException("caminho do Nexo não registrado");
        string completo = Path.GetFullPath(caminho);
        string programas = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) + Path.DirectorySeparatorChar;
        if (!completo.StartsWith(programas, StringComparison.OrdinalIgnoreCase) || !completo.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("o Nexo não está em Arquivos de Programas");
        return completo;
    }

    /// <summary>A identidade do serviço: criada na primeira vez e reaproveitada.</summary>
    public static ECDsa Identidade()
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using RegistryKey raiz = hklm.CreateSubKey(Raiz, true);
        var regras = new RegistrySecurity();
        regras.SetAccessRuleProtection(true, false);
        regras.AddAccessRule(new RegistryAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), RegistryRights.FullControl, AccessControlType.Allow));
        // O administrador não lê, mas troca a permissão: é o que deixa a desinstalação apagar a chave.
        regras.AddAccessRule(new RegistryAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), RegistryRights.ReadPermissions | RegistryRights.ChangePermissions, AccessControlType.Allow));
        using RegistryKey segredo = raiz.CreateSubKey("Segredo", RegistryKeyPermissionCheck.ReadWriteSubTree, regras);
        // A chave pode já existir com permissões herdadas: reaplica antes de ler ou gravar.
        segredo.SetAccessControl(regras);
        var identidade = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        if (segredo.GetValue("Privada") is byte[] guardada) identidade.ImportPkcs8PrivateKey(guardada, out _);
        else segredo.SetValue("Privada", identidade.ExportPkcs8PrivateKey(), RegistryValueKind.Binary);
        raiz.SetValue("Publica", Convert.ToBase64String(Protocolo.Ponto(identidade.ExportParameters(false).Q)), RegistryValueKind.String);
        return identidade;
    }

    /// <summary>Pasta das cópias de chaves inteiras, que só o SYSTEM e administradores leem.</summary>
    public static DirectoryInfo PastaDasChaves()
    {
        var regras = new DirectorySecurity();
        regras.SetAccessRuleProtection(true, false);
        foreach (WellKnownSidType quem in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            regras.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(quem, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        // Dentro de Arquivos de Programas, e não em ProgramData: lá qualquer pessoa cria pastas e poderia chegar antes.
        var pasta = new DirectoryInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Nexo Device Care", "Copias"));
        if (!pasta.Exists) pasta.Create(regras);
        else pasta.SetAccessControl(regras);
        return pasta;
    }
}
