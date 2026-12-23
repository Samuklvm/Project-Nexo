namespace Nexo.PrivilegeHost;

/// <summary>Quando vale esvaziar a memória de espera (MemoriaDeEspera.cs). Fora de lá para o teste rodar em qualquer sistema.</summary>
internal static class ContaDeMemoria
{
    /// <summary>Menos de 5% livre (e nunca mais que 1,5 GB) com 30% ou mais em espera. A mesma conta de electron/perf/memoria-de-espera.cjs.</summary>
    public static bool Precisa(long total, long livre, long espera) => total > 0 && livre < Math.Min(total / 20, 1536L << 20) && espera >= total / 10 * 3;
}
