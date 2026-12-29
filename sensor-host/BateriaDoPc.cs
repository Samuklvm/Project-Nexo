using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/// <summary>Uma bateria do PC. Projeto e Cheia vêm em mWh (ou numa escala própria, quando Relativa); o que o fabricante não informa vem null.</summary>
internal sealed record BateriaLida(uint? Projeto, uint? Cheia, bool Relativa, uint? Ciclos, string? Quimica, double? Temperatura);

/*
 * A saúde da bateria (0.11.21, item 35), só leitura e sem administrador: o que o próprio driver da bateria responde
 * (IOCTL_BATTERY_QUERY_INFORMATION). Num PC de mesa não há bateria nenhuma e a lista sai vazia; no-break não entra.
 * learn.microsoft.com/windows/win32/power/battery-information
 */
internal static class BateriaDoPc
{
    private static readonly Guid Baterias = new("72631e54-78a4-11d0-bcf7-00aa00b7b32a"); // GUID_DEVICE_BATTERY
    private const uint PedirEtiqueta = 0x294040, PedirInformacao = 0x294044; // IOCTL_BATTERY_QUERY_TAG e _QUERY_INFORMATION
    private const uint Informacao = 0, Calor = 2; // BatteryInformation e BatteryTemperature
    private const uint DoSistema = 0x80000000, EscalaPropria = 0x40000000, NoBreak = 0x20000000, Desconhecida = 0xFFFFFFFF;
    private const uint Ler = 0x80000000, Compartilhar = 3, Existente = 3, Presentes = 0;
    private const int TamanhoDaResposta = 36; // BATTERY_INFORMATION

    public static List<BateriaLida> Todas() => [.. Interfaces().Take(4).Select(Uma).OfType<BateriaLida>()];

    private static BateriaLida? Uma(string caminho)
    {
        using SafeFileHandle bateria = CreateFileW(caminho, Ler, Compartilhar, 0, Existente, 0, 0);
        if (bateria.IsInvalid) return null;
        byte[] etiqueta = new byte[4];
        // Encaixe vazio: o Windows não dá etiqueta.
        if (!DeviceIoControl(bateria, PedirEtiqueta, new byte[4], 4, etiqueta, etiqueta.Length, out int veio, 0) || veio < 4 || BitConverter.ToUInt32(etiqueta) == 0) return null;
        byte[] r = new byte[TamanhoDaResposta];
        if (Perguntar(bateria, etiqueta, Informacao, r) < r.Length) return null;
        uint sabe = BitConverter.ToUInt32(r, 0);
        if ((sabe & DoSistema) == 0 || (sabe & NoBreak) != 0) return null;
        byte[] grau = new byte[4];
        double? temperatura = Perguntar(bateria, etiqueta, Calor, grau) == 4 ? (BitConverter.ToUInt32(grau) / 10.0) - 273.15 : null;
        string quimica = Encoding.ASCII.GetString(r, 8, 4).Trim('\0', ' ');
        uint ciclos = BitConverter.ToUInt32(r, 32);
        return new BateriaLida(Capacidade(r, 12), Capacidade(r, 16), (sabe & EscalaPropria) != 0, ciclos == 0 ? null : ciclos, quimica.Length > 0 ? quimica : null, temperatura is > -40 and < 120 ? Math.Round(temperatura.Value, 1) : null);
    }

    private static uint? Capacidade(byte[] de, int onde) => BitConverter.ToUInt32(de, onde) is var lida and not 0 and not Desconhecida ? lida : null;

    /// <summary>BATTERY_QUERY_INFORMATION: a etiqueta, o que se quer saber e um consumo que aqui não importa.</summary>
    private static int Perguntar(SafeFileHandle bateria, byte[] etiqueta, uint oQue, byte[] resposta)
    {
        byte[] pergunta = new byte[12];
        etiqueta.CopyTo(pergunta, 0);
        BitConverter.TryWriteBytes(pergunta.AsSpan(4), oQue);
        return DeviceIoControl(bateria, PedirInformacao, pergunta, pergunta.Length, resposta, resposta.Length, out int veio, 0) ? veio : 0;
    }

    private static string[] Interfaces()
    {
        Guid tipo = Baterias;
        if (CM_Get_Device_Interface_List_SizeW(out uint tamanho, ref tipo, null, Presentes) != 0 || tamanho < 2) return [];
        var texto = new char[tamanho];
        return CM_Get_Device_Interface_ListW(ref tipo, null, texto, tamanho, Presentes) == 0 ? new string(texto).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    }

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_Interface_List_SizeW(out uint size, ref Guid kind, string? device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_Interface_ListW(ref Guid kind, string? device, [Out] char[] list, uint size, uint flags);
    [DllImport("kernel32.dll", ExactSpelling = true, CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string nome, uint acesso, uint compartilhar, nint seguranca, uint criar, uint opcoes, nint modelo);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
    private static extern bool DeviceIoControl(SafeFileHandle onde, uint pedido, byte[] entra, int entram, byte[] sai, int saem, out int veio, nint depois);
}
