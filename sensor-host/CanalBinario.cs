using System.Buffers.Binary;
using System.Text.RegularExpressions;

namespace Nexo.SensorHost;

/*
 * O canal leve dos sensores (0.11.20, item 31). De uma leitura para a outra só os números mudam; os nomes, as unidades e os
 * caminhos são sempre os mesmos. A primeira resposta é o JSON de sempre, com um "mapa": a impressão digital de tudo que
 * não é número. Quem pede com o mapa atual recebe só os números. Entrou ou saiu um sensor, mudou um aviso: o mapa é outro
 * e a resposta volta a ser o JSON.
 *
 *   pedido    uma linha com "mapa":123 em algum lugar; sem isso (ou 0), a resposta é sempre JSON
 *   resposta  JSON e uma quebra de linha, ou o quadro: byte 1 (nenhum JSON começa assim), byte 1 (versão), uint16 quantos
 *             sensores, uint32 mapa, float64 hora em ms, e para cada sensor três float32: valor, mínimo e máximo
 *             (NaN = sem leitura). Tudo little-endian. Quem lê: electron/sensor-canal.cjs.
 */
internal static partial class CanalBinario
{
    private const byte Marca = 1;
    private const byte Versao = 1;
    private const int Cabecalho = 16;
    private const int PorSensor = 12;

    [GeneratedRegex("\"mapa\":([0-9]{1,10})(?![0-9])", RegexOptions.CultureInvariant)]
    private static partial Regex PedidoComMapa();

    /// <summary>O mapa que quem pede já tem; 0 = nenhum.</summary>
    public static uint MapaPedido(string linha)
    {
        Match achado = PedidoComMapa().Match(linha);
        return achado.Success && uint.TryParse(achado.Groups[1].ValueSpan, out uint mapa) ? mapa : 0;
    }

    /// <summary>FNV-1a de 32 bits de tudo que não é número nem hora. Nunca 0; 0 também quando não cabe num quadro.</summary>
    public static uint Mapa(SensorSnapshot leitura)
    {
        if (leitura.SensorCount > ushort.MaxValue) return 0;
        uint h = 2166136261;
        void Junta(string? texto)
        {
            foreach (char c in texto ?? "") h = (h ^ c) * 16777619;
            h = (h ^ 0xFFFF) * 16777619; // o fim de um texto: "a","bc" não é "ab","c"
        }
        Junta(leitura.Status);
        Junta(leitura.Source);
        Junta(leitura.Elevated ? "1" : "0");
        foreach (HardwareEntry peca in leitura.Devices)
        {
            Junta(peca.Path);
            Junta(peca.Type);
            foreach (SensorEntry sensor in peca.Sensors)
            {
                Junta(sensor.Name);
                Junta(sensor.Type);
                Junta(sensor.Advanced ? "1" : "0");
            }
        }
        foreach (SensorIssue aviso in leitura.Issues)
        {
            Junta(aviso.Device);
            Junta(aviso.Message);
        }
        return h == 0 ? 1 : h;
    }

    public static byte[] Quadro(SensorSnapshot leitura)
    {
        var quadro = new byte[Cabecalho + leitura.SensorCount * PorSensor];
        quadro[0] = Marca;
        quadro[1] = Versao;
        BinaryPrimitives.WriteUInt16LittleEndian(quadro.AsSpan(2), (ushort)leitura.SensorCount);
        BinaryPrimitives.WriteUInt32LittleEndian(quadro.AsSpan(4), leitura.Mapa);
        BinaryPrimitives.WriteDoubleLittleEndian(quadro.AsSpan(8), leitura.CollectedAt.ToUnixTimeMilliseconds());
        int em = Cabecalho;
        foreach (SensorEntry sensor in leitura.Devices.SelectMany(peca => peca.Sensors))
        {
            BinaryPrimitives.WriteSingleLittleEndian(quadro.AsSpan(em), sensor.Value ?? float.NaN);
            BinaryPrimitives.WriteSingleLittleEndian(quadro.AsSpan(em + 4), sensor.Min ?? float.NaN);
            BinaryPrimitives.WriteSingleLittleEndian(quadro.AsSpan(em + 8), sensor.Max ?? float.NaN);
            em += PorSensor;
        }
        return quadro;
    }
}
