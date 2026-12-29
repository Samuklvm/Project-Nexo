using System.ComponentModel;
using System.Runtime.InteropServices;
using System.ServiceProcess;

namespace Nexo.SensorHost;

/// <summary>
/// Os microfones ligados e qual é o padrão, para o fone Bluetooth não cair para o som de telefone: com o microfone dele
/// aberto, o Windows troca o som estéreo pelo modo de chamada. A troca do padrão é a mesma da tela de Som, sem administrador.
/// </summary>
internal static class Microfones
{
    private const int Tocar = 0, Gravar = 1, Ligados = 1;
    private const ushort TextoLongo = 31, NumeroCurto = 19, Identidade = 72; // VT_LPWSTR, VT_UI4 e VT_CLSID
    private static readonly int[] Papeis = [0, 1, 2]; // jogos e sistema, música, chamadas
    private static readonly Guid Enumerador = new("BCDE0395-E52F-467C-8E3D-C4579291692E"), Padroes = new("870af99c-171d-4f9e-af0d-e63df40c2bc9");
    private static Chave _nome = new(new("a45c254e-df1c-4efd-8020-67d146a850e0"), 14), _barramento = new(new("a45c254e-df1c-4efd-8020-67d146a850e0"), 24);
    private static Chave _aparelho = new(new("8c7ed206-3f8a-4827-b3ab-ae9e1faefc6c"), 2), _forma = new(new("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), 0);

    /// <summary>→ { microfones, padrao, som }; null se o Windows não respondeu (sem o serviço de som, por exemplo).</summary>
    public static object? Ler()
    {
        try
        {
            IEnumerador enumerador = Abrir();
            enumerador.Listar(Gravar, Ligados, out IAparelhos aparelhos);
            aparelhos.Contar(out uint total);
            var microfones = new List<Microfone>();
            for (uint i = 0; i < total; i++) { aparelhos.Pegar(i, out IAparelho aparelho); microfones.Add(Ficha(aparelho)); }
            return new { Microfones = microfones, Padrao = Papeis.Select(papel => Padrao(enumerador, Gravar, papel)?.Id), Som = Padrao(enumerador, Tocar, 0) };
        }
        catch (Exception erro) when (erro is COMException or InvalidCastException or UnauthorizedAccessException or FileNotFoundException) { return null; }
    }

    /// <summary>Um microfone da lista vira o padrão nos três papéis. Outro nome qualquer não é aceito.</summary>
    public static bool Usar(string id)
    {
        try
        {
            IEnumerador enumerador = Abrir();
            enumerador.Listar(Gravar, Ligados, out IAparelhos aparelhos);
            aparelhos.Contar(out uint total);
            for (uint i = 0; i < total; i++)
            {
                aparelhos.Pegar(i, out IAparelho aparelho);
                aparelho.Id(out string qual);
                if (qual != id) continue;
                var padroes = (IPadroes)Activator.CreateInstance(Type.GetTypeFromCLSID(Padroes, throwOnError: true)!)!;
                foreach (int papel in Papeis) padroes.Por(id, papel);
                return true;
            }
        }
        catch (Exception erro) when (erro is COMException or InvalidCastException or UnauthorizedAccessException or FileNotFoundException) { /* o Windows não deixou */ }
        return false;
    }

    /// <summary>Os dois serviços do som do Windows: sem eles, nada toca.</summary>
    public static IEnumerable<object> Servicos()
    {
        foreach (string nome in new[] { "AudioEndpointBuilder", "Audiosrv" })
        {
            using var servico = new ServiceController(nome);
            object? ficha = null;
            try { ficha = new { Nome = nome, Rodando = servico.Status == ServiceControllerStatus.Running, Desativado = servico.StartType == ServiceStartMode.Disabled }; }
            catch (Exception erro) when (erro is InvalidOperationException or Win32Exception) { /* este Windows não tem o serviço */ }
            if (ficha is not null) yield return ficha;
        }
    }

    private static IEnumerador Abrir() => (IEnumerador)Activator.CreateInstance(Type.GetTypeFromCLSID(Enumerador, throwOnError: true)!)!;

    private static Microfone? Padrao(IEnumerador enumerador, int lado, int papel) => enumerador.Padrao(lado, papel, out IAparelho? aparelho) == 0 && aparelho is not null ? Ficha(aparelho) : null;

    private static Microfone Ficha(IAparelho aparelho)
    {
        aparelho.Id(out string id);
        aparelho.Propriedades(0, out IPropriedades propriedades);
        return new Microfone(id, Valor(propriedades, ref _nome) as string, Valor(propriedades, ref _barramento) as string, Valor(propriedades, ref _aparelho) as string, Valor(propriedades, ref _forma) as int?);
    }

    private static object? Valor(IPropriedades propriedades, ref Chave chave)
    {
        if (propriedades.Pegar(ref chave, out Variante valor) != 0) return null;
        try
        {
            return valor.Tipo switch
            {
                TextoLongo => Marshal.PtrToStringUni(valor.Dado),
                NumeroCurto => (int)valor.Dado,
                Identidade => Marshal.PtrToStructure<Guid>(valor.Dado).ToString(),
                _ => null
            };
        }
        finally { _ = PropVariantClear(ref valor); }
    }

    private sealed record Microfone(string Id, string? Nome, string? Barramento, string? Aparelho, int? Forma);

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct Chave(Guid grupo, int numero) { public Guid Grupo = grupo; public int Numero = numero; }

    [StructLayout(LayoutKind.Sequential)]
    private struct Variante { public ushort Tipo, Vago1, Vago2, Vago3; public nint Dado, Resto; }

    [DllImport("ole32.dll", ExactSpelling = true)] private static extern int PropVariantClear(ref Variante valor);

    // A ordem dos métodos é a do Windows; os que só guardam lugar não são chamados.
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEnumerador
    {
        void Listar(int lado, int estados, out IAparelhos aparelhos);
        [PreserveSig] int Padrao(int lado, int papel, out IAparelho? aparelho);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelhos { void Contar(out uint total); void Pegar(uint i, out IAparelho aparelho); }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelho { void Lugar1(); void Propriedades(int acesso, out IPropriedades propriedades); void Id([MarshalAs(UnmanagedType.LPWStr)] out string id); }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropriedades { void Lugar1(); void Lugar2(); [PreserveSig] int Pegar(ref Chave chave, out Variante valor); }

    /// <summary>A mesma peça que a tela de Som usa para trocar o padrão (IPolicyConfig). Sem documentação oficial, igual desde o Windows 7.</summary>
    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPadroes
    {
        void Lugar1(); void Lugar2(); void Lugar3(); void Lugar4(); void Lugar5(); void Lugar6(); void Lugar7(); void Lugar8(); void Lugar9(); void Lugar10();
        void Por([MarshalAs(UnmanagedType.LPWStr)] string id, int papel);
    }
}
