using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * Esvazia a memória de espera do Windows (v0.11.20, item 65): arquivos já lidos que ele guarda caso alguém peça de novo.
 * O próprio Windows solta essa memória quando falta, então aqui só se mexe com as duas coisas juntas: quase nada livre e
 * muita coisa em espera. Quem garante que o jogo não está na frente é o app (electron/perf/jogo-aberto.cjs); a conta e o
 * intervalo entre duas limpezas são conferidos de novo aqui.
 *
 * Antes de soltar, o que foi mudado e ainda não chegou ao disco é gravado. Nenhum programa perde nada: a memória em uso não
 * é tocada, e um arquivo pedido de novo volta do disco.
 */
internal static class MemoriaDeEspera
{
    private const int ListaDeMemoria = 80, GravarMudadas = 3, SoltarEspera = 4; // SystemMemoryListInformation e os comandos dele
    private const int Campos = 22, Zeradas = 0, Livres = 1, PorPrioridade = 5, Prioridades = 8;
    private static readonly TimeSpan Intervalo = TimeSpan.FromMinutes(5);
    private static readonly Lock Trava = new();
    private static DateTime _ultima = DateTime.MinValue;

    /// <summary>→ { ok, limpou, motivo, antes, depois }: antes e depois têm total, livre e espera, em bytes.</summary>
    public static JsonObject Limpar()
    {
        lock (Trava)
        {
            if (!Nativo.LigarPrivilegio("SeProfileSingleProcessPrivilege") || Ler() is not { } antes) return new JsonObject { ["ok"] = false, ["limpou"] = false };
            string? motivo = !ContaDeMemoria.Precisa(antes.Total, antes.Livre, antes.Espera) ? "folga" : DateTime.UtcNow - _ultima < Intervalo ? "cedo" : null;
            var saida = new JsonObject { ["ok"] = true, ["limpou"] = false, ["motivo"] = motivo, ["antes"] = Json(antes) };
            if (motivo is not null) return saida;
            _ = Mandar(GravarMudadas);
            if (Mandar(SoltarEspera) != 0) { saida["ok"] = false; return saida; }
            _ultima = DateTime.UtcNow;
            saida["limpou"] = true;
            if (Ler() is { } depois) saida["depois"] = Json(depois);
            return saida;
        }
    }

    private static JsonObject Json((long Total, long Livre, long Espera) m) => new() { ["total"] = m.Total, ["livre"] = m.Livre, ["espera"] = m.Espera };

    private static (long Total, long Livre, long Espera)? Ler()
    {
        long[] lista = new long[Campos];
        if (NtQuerySystemInformation(ListaDeMemoria, lista, Campos * sizeof(long), out _) != 0) return null;
        long pagina = Environment.SystemPageSize;
        return (GC.GetGCMemoryInfo().TotalAvailableMemoryBytes, (lista[Zeradas] + lista[Livres]) * pagina, lista.AsSpan(PorPrioridade, Prioridades).ToArray().Sum() * pagina);
    }

    private static int Mandar(int comando) => NtSetSystemInformation(ListaDeMemoria, in comando, sizeof(int));

    [DllImport("ntdll.dll", ExactSpelling = true)] private static extern int NtQuerySystemInformation(int infoClass, [Out] long[] buffer, int size, out int needed);
    [DllImport("ntdll.dll", ExactSpelling = true)] private static extern int NtSetSystemInformation(int infoClass, in int command, int size);
}
