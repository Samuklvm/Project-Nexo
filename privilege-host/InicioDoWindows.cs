using System.Diagnostics.Eventing.Reader;
using System.Text.Json.Nodes;

namespace Nexo.PrivilegeHost;

/*
 * Quanto o Windows disse que o início demorou nos últimos 30 dias, e quem atrasou: eventos 100 a 103 do registro de
 * desempenho, que só administradores leem. Só leitura; o que sai de cada evento está em EventoDeInicio.cs.
 */
internal static class InicioDoWindows
{
    private const string Registro = "Microsoft-Windows-Diagnostics-Performance/Operational";
    private const string Consulta = "*[System[(EventID >= 100 and EventID <= 103) and TimeCreated[timediff(@SystemTime) <= 2592000000]]]";
    private const int Maximo = 200;

    public static JsonObject Eventos()
    {
        var saida = new JsonArray();
        try
        {
            using var leitor = new EventLogReader(new EventLogQuery(Registro, PathType.LogName, Consulta) { ReverseDirection = true });
            while (saida.Count < Maximo && leitor.ReadEvent() is { } evento)
            {
                using (evento) saida.Add(EventoDeInicio.Ler(evento.ToXml()));
            }
        }
        catch (EventLogNotFoundException) { return new JsonObject { ["ok"] = false }; } // um Windows sem esse registro
        return new JsonObject { ["ok"] = true, ["eventos"] = saida };
    }
}
