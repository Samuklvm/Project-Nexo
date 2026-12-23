using System.Buffers.Binary;

namespace Nexo.SensorHost;

/*
 * O que um hub USB responde sobre uma porta (USB_NODE_CONNECTION_INFORMATION_EX, usbioctl.h, sem espaços entre os campos).
 * Só bytes aqui, para poder conferir fora do Windows (privilege-host/testes); quem pergunta é MapaUsb.cs.
 *   0  u32 porta      23  u8  velocidade (0 baixa, 1 cheia, 2 alta, 3 super)    27  u32 quantos canais abertos
 *   4  descritor      24  u8  é um hub                                          31  u32 estado (1 = ligado e funcionando)
 *  35  canais × { descritor de 7 bytes: 2 endereço, 3 tipo, 6 intervalo;  u32 }
 */
internal readonly record struct PortaUsb(bool Ligada, bool Hub, int VezesPorSegundo)
{
    public const int MaxCanais = 32, Tamanho = 35 + (MaxCanais * TamanhoDoCanal);
    private const int TamanhoDoCanal = 11, Alta = 2, Interrupcao = 3, Entrada = 0x80;

    public static PortaUsb Ler(ReadOnlySpan<byte> d)
    {
        if (d.Length < 35 || BinaryPrimitives.ReadUInt32LittleEndian(d[31..]) != 1) return default;
        long canais = Math.Min(BinaryPrimitives.ReadUInt32LittleEndian(d[27..]), (d.Length - 35) / TamanhoDoCanal);
        int vezes = 0;
        for (int i = 0; i < canais; i++)
        {
            ReadOnlySpan<byte> canal = d.Slice(35 + (i * TamanhoDoCanal), TamanhoDoCanal);
            if ((canal[2] & Entrada) != 0 && (canal[3] & 3) == Interrupcao) vezes = Math.Max(vezes, Ritmo(d[23], canal[6]));
        }
        return new PortaUsb(true, d[24] != 0, vezes);
    }

    /// <summary>Quantas vezes por segundo o PC pergunta ao aparelho. Na velocidade alta, o intervalo é uma potência de 2 de 125 µs.</summary>
    private static int Ritmo(byte velocidade, byte intervalo)
    {
        if (intervalo == 0) return 0;
        return velocidade >= Alta ? 8000 >> Math.Min(intervalo - 1, 15) : 1000 / intervalo;
    }
}
