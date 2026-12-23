using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/// <summary>Quais programas estão tocando som ou usando o microfone agora (as sessões de áudio do Windows, as mesmas do misturador de volume).</summary>
internal static class SomAberto
{
    private const int TocarEGravar = 2, Ligados = 1, EmUso = 1, NoProcesso = 1;
    private static readonly Guid Enumerador = new("BCDE0395-E52F-467C-8E3D-C4579291692E");

    /// <summary>Os números dos programas, ou null se o Windows não respondeu: "não sei" não é silêncio.</summary>
    public static HashSet<int>? Donos()
    {
        var donos = new HashSet<int>();
        try
        {
            var enumerador = (IEnumerador)Activator.CreateInstance(Type.GetTypeFromCLSID(Enumerador, throwOnError: true)!)!;
            enumerador.EnumAudioEndpoints(TocarEGravar, Ligados, out IAparelhos aparelhos);
            aparelhos.GetCount(out uint total);
            for (uint i = 0; i < total; i++)
            {
                aparelhos.Item(i, out IAparelho aparelho);
                Juntar(aparelho, donos);
            }
            return donos;
        }
        catch (Exception erro) when (erro is COMException or InvalidCastException or UnauthorizedAccessException or FileNotFoundException) { return null; }
    }

    private static void Juntar(IAparelho aparelho, HashSet<int> donos)
    {
        Guid quero = typeof(ISessoes).GUID;
        aparelho.Activate(ref quero, NoProcesso, 0, out object gerente);
        ((ISessoes)gerente).GetSessionEnumerator(out ILista lista);
        lista.GetCount(out int total);
        for (int i = 0; i < total; i++)
        {
            lista.GetSession(i, out object sessao);
            var controle = (ISessao)sessao;
            controle.GetState(out int estado);
            // Uma sessão que vários programas dividem devolve um número junto com um aviso: por isso o retorno não vira erro.
            if (estado == EmUso && controle.GetProcessId(out uint pid) >= 0 && pid != 0) donos.Add((int)pid);
        }
    }

    // A ordem dos métodos é a do Windows; os que só guardam lugar não são chamados.
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEnumerador { void EnumAudioEndpoints(int fluxo, int estados, out IAparelhos aparelhos); }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelhos { void GetCount(out uint total); void Item(uint i, out IAparelho aparelho); }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelho { void Activate(ref Guid quero, int contexto, nint nada, [MarshalAs(UnmanagedType.IUnknown)] out object gerente); }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessoes { void Lugar1(); void Lugar2(); void GetSessionEnumerator(out ILista lista); }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ILista { void GetCount(out int total); void GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object sessao); }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessao
    {
        void GetState(out int estado);
        void Lugar1(); void Lugar2(); void Lugar3(); void Lugar4(); void Lugar5(); void Lugar6(); void Lugar7(); void Lugar8();
        void Lugar9(); void Lugar10();
        [PreserveSig] int GetProcessId(out uint pid);
    }
}
