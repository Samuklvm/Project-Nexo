using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace Nexo.SensorHost;

/*
 * O Windows Update avisa (0.11.19, item 61): assinatura (EvtSubscribe) do registro "System", só dos eventos 19 (instalou),
 * 43 (começou a instalar) e 44 (começou a baixar) do WindowsUpdateClient, e só dos que acontecerem daqui para a frente.
 * Ler esse registro não pede administrador. Nada é consultado de tempos em tempos: o Windows chama quando grava.
 */
internal sealed partial class AtualizacoesDoWindows : IDisposable
{
    private const string Consulta = "*[System[Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and (EventID=19 or EventID=43 or EventID=44)]]";
    private const uint SoDaquiParaFrente = 1, AvisoEntregue = 1, ComoXml = 1;
    private const int MaxLetras = 32 * 1024;

    private readonly EvtCallback _aviso; // guardado: o Windows só tem o endereço dele
    private readonly nint _assinatura;

    public bool Ouvindo => _assinatura != 0;

    public AtualizacoesDoWindows(Action<object> escrever)
    {
        _aviso = (acao, _, evento) =>
        {
            // Uma exceção aqui derrubaria o processo inteiro: quem chama é o Windows.
            try { if (acao == AvisoEntregue && Ler(evento) is { } linha) escrever(linha); }
            catch (Exception) { /* a próxima conferência do Nexo lê o registro direto */ }
            return 0;
        };
        _assinatura = EvtSubscribe(0, 0, "System", Consulta, 0, 0, _aviso, SoDaquiParaFrente);
    }

    private static object? Ler(nint evento)
    {
        var texto = new char[MaxLetras];
        if (!EvtRender(0, evento, ComoXml, MaxLetras * sizeof(char), texto, out uint usados, out _)) return null;
        string xml = new(texto, 0, Math.Max(0, (int)(usados / sizeof(char)) - 1));
        if (!int.TryParse(Id().Match(xml).Groups[1].Value, out int id)) return null;
        string titulo = System.Net.WebUtility.HtmlDecode(Titulo().Match(xml).Groups[1].Value);
        return new { K = "atual", Id = id, At = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Titulo = titulo.Length > 300 ? titulo[..300] : titulo };
    }

    public void Dispose()
    {
        if (_assinatura != 0) _ = EvtClose(_assinatura); // espera um aviso em andamento terminar
        GC.KeepAlive(_aviso);
    }

    [GeneratedRegex(@"<EventID[^>]*>(\d{1,5})</EventID>")] private static partial Regex Id();
    [GeneratedRegex("""<Data Name=['"]updateTitle['"]>([^<]*)</Data>""")] private static partial Regex Titulo();

    private delegate uint EvtCallback(uint acao, nint contexto, nint evento);

    [DllImport("wevtapi.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    private static extern nint EvtSubscribe(nint session, nint signal, string channel, string query, nint bookmark, nint context, EvtCallback callback, uint flags);
    [DllImport("wevtapi.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EvtRender(nint context, nint fragment, uint flags, int size, [Out] char[] buffer, out uint used, out uint properties);
    [DllImport("wevtapi.dll", ExactSpelling = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EvtClose(nint handle);
}
