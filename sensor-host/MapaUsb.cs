using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/** Um aparelho USB. Pai é o Id do hub onde ele está ligado, ou null se está direto numa porta do PC. */
internal sealed record AparelhoUsb(int Id, int? Pai, int Controlador, int Porta, string? Nome, bool Hub, string[] Classes, int Hz);

/*
 * O mapa das portas USB (v0.11.20, item 8), com as permissões da pessoa: quem está em qual controlador, atrás de qual hub,
 * e quantas vezes por segundo o PC pergunta por ele. "--usb-map" imprime uma vez e sai. Só leitura: nada é enviado a um
 * aparelho, a pergunta é ao hub. O número de série de cada um fica aqui, não sai na resposta.
 */
internal static class MapaUsb
{
    private const uint Presentes = 0, PerguntarPortas = 0x220408, PerguntarPorta = 0x220448;
    private const uint Escrever = 0x40000000, CompartilhaTudo = 3, Existente = 3;
    private const int MaxPortas = 64, Fundo = 6, MaxFilhos = 256;

    private static readonly Guid Hubs = new("f18a0e88-c30c-11d0-8815-00a0c906bed8");
    private static readonly Guid Comuns = new("a45c254e-df1c-4efd-8020-67d146a850e0");
    private static readonly Chave Endereco = new(Comuns, 30), Classe = new(Comuns, 9), Descricao = new(Comuns, 2);
    private static readonly Chave NomeDeFabrica = new(new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), 4);
    private static readonly Chave Instancia = new(new Guid("78c34fc8-104a-4aca-9ea4-524d52996e57"), 256);

    public static object Ler()
    {
        // Os hubs que o Windows conhece, pelo nó de cada um na árvore de aparelhos.
        var caminhos = new Dictionary<uint, string>();
        foreach (string caminho in Interfaces())
            if (DaInterface(caminho) is { } instancia && CM_Locate_DevNodeW(out uint no, instancia, 0) == 0) caminhos[no] = caminho;

        var controladores = new List<uint>();
        var aparelhos = new List<AparelhoUsb>();
        foreach (uint raiz in caminhos.Keys)
        {
            // O hub raiz é o próprio controlador: quem está ligado nele está direto numa porta do PC.
            if (CM_Get_Parent(out uint pai, raiz, 0) != 0 || caminhos.ContainsKey(pai)) continue;
            if (!controladores.Contains(pai)) controladores.Add(pai);
            Descer(raiz, null, controladores.IndexOf(pai), caminhos, aparelhos, 0);
        }
        return new { Controladores = controladores.Count, Aparelhos = aparelhos };
    }

    private static void Descer(uint hub, int? pai, int controlador, Dictionary<uint, string> hubs, List<AparelhoUsb> aparelhos, int fundo)
    {
        if (fundo > Fundo || !hubs.TryGetValue(hub, out string? caminho)) return;
        using SafeFileHandle aberto = CreateFileW(caminho, Escrever, CompartilhaTudo, 0, Existente, 0, 0);
        int portas = aberto.IsInvalid ? 0 : Portas(aberto);
        foreach (uint filho in Filhos(hub))
        {
            int porta = Numero(filho, Endereco);
            PortaUsb lida = porta >= 1 && porta <= portas ? Perguntar(aberto, porta) : default;
            bool ehHub = lida.Hub || hubs.ContainsKey(filho);
            var classes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (!ehHub) Classes(filho, classes, 0);
            var aparelho = new AparelhoUsb(aparelhos.Count + 1, pai, controlador, porta, Texto(filho, NomeDeFabrica) ?? Texto(filho, Descricao), ehHub, [.. classes], lida.VezesPorSegundo);
            aparelhos.Add(aparelho);
            if (ehHub) Descer(filho, aparelho.Id, controlador, hubs, aparelhos, fundo + 1);
        }
    }

    /// <summary>Um aparelho pode ser várias coisas (fone com botões, teclado com volume): a classe de cada parte dele.</summary>
    private static void Classes(uint no, HashSet<string> classes, int fundo)
    {
        if (Texto(no, Classe) is { } classe) classes.Add(classe);
        if (fundo < Fundo) foreach (uint filho in Filhos(no)) Classes(filho, classes, fundo + 1);
    }

    private static List<uint> Filhos(uint no)
    {
        var filhos = new List<uint>();
        if (CM_Get_Child(out uint filho, no, 0) != 0) return filhos;
        do filhos.Add(filho); while (filhos.Count < MaxFilhos && CM_Get_Sibling(out filho, filho, 0) == 0);
        return filhos;
    }

    private static int Portas(SafeFileHandle hub)
    {
        var resposta = new byte[76]; // USB_NODE_INFORMATION: o tipo (4 bytes) e o descritor do hub, com as portas no 3º byte
        return DeviceIoControl(hub, PerguntarPortas, resposta, resposta.Length, resposta, resposta.Length, out _, 0) ? Math.Min(MaxPortas, (int)resposta[6]) : 0;
    }

    private static PortaUsb Perguntar(SafeFileHandle hub, int porta)
    {
        var resposta = new byte[PortaUsb.Tamanho];
        resposta[0] = (byte)porta;
        return DeviceIoControl(hub, PerguntarPorta, resposta, resposta.Length, resposta, resposta.Length, out int veio, 0) ? PortaUsb.Ler(resposta.AsSpan(0, Math.Min(veio, resposta.Length))) : default;
    }

    private static string[] Interfaces()
    {
        Guid hubs = Hubs;
        if (CM_Get_Device_Interface_List_SizeW(out uint tamanho, ref hubs, null, Presentes) != 0 || tamanho < 2) return [];
        var texto = new char[tamanho];
        return CM_Get_Device_Interface_ListW(ref hubs, null, texto, tamanho, Presentes) == 0 ? new string(texto).Split('\0', StringSplitOptions.RemoveEmptyEntries) : [];
    }

    private static string? DaInterface(string caminho)
    {
        var bytes = new byte[1024];
        uint tamanho = (uint)bytes.Length;
        return CM_Get_Device_Interface_PropertyW(caminho, in Instancia, out _, bytes, ref tamanho, 0) == 0 ? EmTexto(bytes, tamanho) : null;
    }

    private static string? Texto(uint no, in Chave chave)
    {
        var bytes = new byte[1024];
        uint tamanho = (uint)bytes.Length;
        return CM_Get_DevNode_PropertyW(no, in chave, out _, bytes, ref tamanho, 0) == 0 ? EmTexto(bytes, tamanho) : null;
    }

    private static int Numero(uint no, in Chave chave)
    {
        var bytes = new byte[4];
        uint tamanho = 4;
        return CM_Get_DevNode_PropertyW(no, in chave, out _, bytes, ref tamanho, 0) == 0 ? BitConverter.ToInt32(bytes) : 0;
    }

    private static string? EmTexto(byte[] bytes, uint tamanho)
    {
        string texto = Encoding.Unicode.GetString(bytes, 0, (int)Math.Min(tamanho, bytes.Length)).TrimEnd('\0').Trim();
        return texto.Length == 0 ? null : texto;
    }

    [StructLayout(LayoutKind.Sequential)]
    private readonly struct Chave(Guid grupo, uint numero) { public readonly Guid Grupo = grupo; public readonly uint Numero = numero; }

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_Interface_List_SizeW(out uint size, ref Guid kind, string? device, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_Interface_ListW(ref Guid kind, string? device, [Out] char[] list, uint size, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Get_Device_Interface_PropertyW(string path, in Chave key, out uint type, [Out] byte[] value, ref uint size, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_DevNode_PropertyW(uint node, in Chave key, out uint type, [Out] byte[] value, ref uint size, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Parent(out uint parent, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Child(out uint child, uint node, uint flags);
    [DllImport("cfgmgr32.dll", ExactSpelling = true)] private static extern int CM_Get_Sibling(out uint next, uint node, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] private static extern SafeFileHandle CreateFileW(string path, uint access, uint share, nint security, uint disposition, uint flags, nint template);
    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)] private static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[] input, int inputSize, [Out] byte[] output, int outputSize, out int returned, nint overlapped);
}
