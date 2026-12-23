using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/// <summary>Um volume fixo: o formato, o tamanho e as marcas que o Windows guarda dele. Erro e Marcas nunca vêm juntos.</summary>
internal sealed record VolumeMarcado(string Letra, string Formato, long Tamanho, uint? Marcas, int? Erro);

/*
 * Quais discos são Dev Drive e quais o Windows trata como confiáveis (0.11.21, item 5), só leitura. É a mesma resposta do
 * "fsutil devdrv query", sem administrador e sem depender do idioma do Windows. Quem lê as marcas é electron/criacao/dev-drive.cjs.
 * learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/ni-ntifs-fsctl_query_persistent_volume_state
 */
internal static class DevDrive
{
    private const uint PedirMarcas = 0x9023C; // FSCTL_QUERY_PERSISTENT_VOLUME_STATE
    private const uint EhDevDrive = 0x2000, EhConfiavel = 0x4000;
    private const uint LerAtributos = 0x80, Compartilhar = 7, Existente = 3, Pasta = 0x02000000;
    private const int Tamanho = 16; // FILE_FS_PERSISTENT_VOLUME_INFORMATION: marcas, máscara, versão e um campo reservado

    public static List<VolumeMarcado> Ler() => [.. DriveInfo.GetDrives().Where(d => d is { DriveType: DriveType.Fixed, IsReady: true }).Take(26).Select(Ler)];

    private static VolumeMarcado Ler(DriveInfo disco)
    {
        using SafeFileHandle raiz = CreateFileW(disco.Name, LerAtributos, Compartilhar, 0, Existente, Pasta, 0);
        byte[] pergunta = new byte[Tamanho], resposta = new byte[Tamanho];
        BitConverter.TryWriteBytes(pergunta.AsSpan(4), EhDevDrive | EhConfiavel);
        BitConverter.TryWriteBytes(pergunta.AsSpan(8), 1u);
        bool ok = !raiz.IsInvalid && DeviceIoControl(raiz, PedirMarcas, pergunta, pergunta.Length, resposta, resposta.Length, out int veio, 0) && veio >= 4;
        int? erro = ok ? null : Marshal.GetLastPInvokeError();
        return new VolumeMarcado(disco.Name[..1], disco.DriveFormat, disco.TotalSize, ok ? BitConverter.ToUInt32(resposta) : null, erro);
    }

    [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string nome, uint acesso, uint compartilhar, nint seguranca, uint criar, uint opcoes, nint modelo);

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool DeviceIoControl(SafeFileHandle onde, uint pedido, byte[] entra, int entram, byte[] sai, int saem, out int veio, nint depois);
}
