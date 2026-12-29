namespace Nexo.SensorHost;

/*
 * Em quais núcleos as interrupções da placa de vídeo podem cair (v0.11.21, item 16): os rápidos, menos o primeiro, que já
 * recebe quase todo o resto do Windows. Compartilhado: o coletor diz se este PC serve, e o serviço de ajustes faz a mesma
 * conta por ele mesmo. Este arquivo não toca no Windows.
 */
internal static class NucleosDaPlaca
{
    internal const int MinFisicos = 6, MaxLogicos = 64;

    /// <summary>Os 8 bytes que o Windows guarda, um bit por núcleo. null: neste processador não compensa ou não é seguro escolher.</summary>
    public static byte[]? Escolher(IReadOnlyList<Nucleo> nucleos)
    {
        // Mais de um grupo (servidores, Threadripper): a máscara só vale dentro de um deles.
        if (nucleos.Count is 0 or > MaxLogicos || nucleos.Any(n => n.Grupo != 0 || n.Logico >= MaxLogicos)) return null;
        if (nucleos.Select(n => n.Fisico).Distinct().Count() < MinFisicos) return null;
        int rapido = nucleos.Max(n => n.Classe), primeiro = nucleos.MinBy(n => n.Logico).Fisico;
        Nucleo[] servem = [.. nucleos.Where(n => n.Classe == rapido && n.Fisico != primeiro)];
        if (servem.Select(n => n.Fisico).Distinct().Count() < 2) return null;
        ulong mascara = servem.Aggregate(0UL, (soma, n) => soma | (1UL << n.Logico));
        var bytes = new byte[8];
        System.Buffers.Binary.BinaryPrimitives.WriteUInt64LittleEndian(bytes, mascara);
        return bytes;
    }
}
