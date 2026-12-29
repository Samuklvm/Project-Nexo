using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;

namespace Nexo.SensorHost;

/*
 * Cabe neste caminho? Um ping por tamanho, proibido de ser dividido, todos ao mesmo tempo (v0.11.21, A11). Só mede, com as
 * permissões da pessoa; quem procura o tamanho certo é o app (electron/net/mtu-qos.cjs).
 *   ok      chegou e voltou
 *   grande  alguém avisou que não cabe (este PC ou um roteador no caminho)
 *   sumiu   ninguém respondeu
 */
internal static class PacoteInteiro
{
    private const int Cabecalhos = 28, Espera = 1000, MaisQueIsso = 32; // IP (20) + ICMP (8)

    public static string[] Sondar(string destino, string[] tamanhos)
    {
        if (!IPAddress.TryParse(destino, out IPAddress? ip) || tamanhos.Length > MaisQueIsso) return [];
        return Task.WhenAll(tamanhos.Select(texto => Um(ip, int.TryParse(texto, NumberStyles.None, CultureInfo.InvariantCulture, out int n) ? n : 0))).GetAwaiter().GetResult();
    }

    private static async Task<string> Um(IPAddress ip, int tamanho)
    {
        if (tamanho is < 576 or > 9216) return "sumiu";
        using Ping ping = new();
        try
        {
            PingReply volta = await ping.SendPingAsync(ip, Espera, new byte[tamanho - Cabecalhos], new PingOptions(128, true));
            return volta.Status switch { IPStatus.Success => "ok", IPStatus.PacketTooBig => "grande", _ => "sumiu" };
        }
        catch (PingException) { return "sumiu"; }
    }
}
