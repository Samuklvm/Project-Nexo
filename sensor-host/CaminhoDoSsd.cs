using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/// <summary>Um volume: o tipo de ligação do disco e o que o Windows respondeu sobre o atalho de leitura dos jogos.</summary>
internal sealed record VolumeLido(string Letra, int? Barramento, int? Erro, uint? Estado, string? Driver, string? Motivo, uint? Marcas);

/*
 * O caminho do SSD até o jogo (0.11.20, item 66), só leitura. O DirectStorage lê do SSD por um atalho do Windows 11 chamado
 * BypassIO, e qualquer driver no meio que não o conheça (antivírus, backup, criptografia) faz a leitura voltar ao caminho comum
 * sem avisar ninguém. O Windows diz quem é, a mesma resposta do "fsutil bypassio state", sem precisar de administrador:
 * learn.microsoft.com/windows-hardware/drivers/ifs/bypassio
 */
internal static class CaminhoDoSsd
{
    private const uint Perguntar = 3; // FS_BPIO_OP_QUERY: só pergunta, não liga nada
    private const uint PedirBypassIo = 0x90448, PedirPropriedade = 0x2D1400; // FSCTL_MANAGE_BYPASS_IO e IOCTL_STORAGE_QUERY_PROPERTY
    private const uint LerAtributos = 0x80, Compartilhar = 7, Existente = 3, Pasta = 0x02000000;
    private const uint SemCache = 0x20000000; // o atalho é da leitura sem cache: aberto do jeito comum, o NTFS responde "não" sobre a própria abertura
    private const int TamanhoDaPergunta = 24, TamanhoDaResposta = 352;

    public static List<VolumeLido> Ler() => [.. DriveInfo.GetDrives().Where(d => d is { DriveType: DriveType.Fixed, IsReady: true }).Take(12).Select(d => Ler(d.Name))];

    private static VolumeLido Ler(string raiz)
    {
        string letra = raiz[..1];
        int? barramento = Barramento(letra);
        using SafeFileHandle pasta = CreateFileW(raiz, LerAtributos, Compartilhar, 0, Existente, Pasta | SemCache, 0);
        if (pasta.IsInvalid) return new VolumeLido(letra, barramento, Marshal.GetLastPInvokeError(), null, null, null, null);
        byte[] pergunta = new byte[TamanhoDaPergunta], resposta = new byte[TamanhoDaResposta];
        BitConverter.TryWriteBytes(pergunta, Perguntar);
        bool ok = DeviceIoControl(pasta, PedirBypassIo, pergunta, pergunta.Length, resposta, resposta.Length, out int veio, 0);
        int? erro = ok ? null : Marshal.GetLastPInvokeError();
        if (veio < TamanhoDaResposta) return new VolumeLido(letra, barramento, erro ?? 0, null, null, null, null);
        return new VolumeLido(letra, barramento, erro, BitConverter.ToUInt32(resposta, 24), Texto(resposta, 30, 32), Texto(resposta, 96, 128), BitConverter.ToUInt32(resposta, 4));
    }

    /// <summary>As letras até o zero: o campo pode vir cheio, sem o zero no fim.</summary>
    private static string? Texto(byte[] de, int onde, int letras)
    {
        string tudo = Encoding.Unicode.GetString(de, onde, letras * 2).Split('\0')[0].Trim();
        return tudo.Length > 0 ? tudo : null;
    }

    /// <summary>STORAGE_BUS_TYPE do disco: 17 é NVMe, 11 é SATA. null quando o disco não responde.</summary>
    private static int? Barramento(string letra)
    {
        using SafeFileHandle disco = CreateFileW($@"\\.\{letra}:", 0, Compartilhar, 0, Existente, 0, 0);
        if (disco.IsInvalid) return null;
        byte[] pergunta = new byte[12], resposta = new byte[1024]; // zeros: a descrição do disco
        return DeviceIoControl(disco, PedirPropriedade, pergunta, pergunta.Length, resposta, resposta.Length, out int veio, 0) && veio >= 32 ? BitConverter.ToInt32(resposta, 28) : null;
    }

    [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string nome, uint acesso, uint compartilhar, nint seguranca, uint criar, uint opcoes, nint modelo);

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool DeviceIoControl(SafeFileHandle onde, uint pedido, byte[] entra, int entram, byte[] sai, int saem, out int veio, nint depois);
}
