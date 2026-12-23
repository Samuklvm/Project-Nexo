using System.Text.Json.Nodes;
using System.Xml.Linq;

namespace Nexo.PrivilegeHost;

/* O que sai de um evento de início do Windows (InicioDoWindows.cs): só estes campos, nunca o caminho nem o usuário. */
internal static class EventoDeInicio
{
    private static readonly HashSet<string> Campos = ["Name", "FriendlyName", "TotalTime", "DegradationTime", "BootTime", "MainPathBootTime", "BootPostBootTime"];

    /// <summary>Um evento em XML vira { id, at, d }, com a hora em milissegundos.</summary>
    internal static JsonObject Ler(string xml)
    {
        XElement evento = XElement.Parse(xml);
        XNamespace ns = evento.Name.Namespace;
        XElement sistema = evento.Element(ns + "System")!;
        var dados = new JsonObject();
        foreach (XElement dado in evento.Element(ns + "EventData")?.Elements(ns + "Data") ?? [])
        {
            if ((string?)dado.Attribute("Name") is { } nome && Campos.Contains(nome)) dados[nome] = dado.Value;
        }
        return new JsonObject
        {
            ["id"] = (int)sistema.Element(ns + "EventID")!,
            ["at"] = ((DateTimeOffset)sistema.Element(ns + "TimeCreated")!.Attribute("SystemTime")!).ToUnixTimeMilliseconds(),
            ["d"] = dados
        };
    }
}
