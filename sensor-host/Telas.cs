using System.Runtime.InteropServices;
using System.Text;

namespace Nexo.SensorHost;

/// <summary>Uma tela ligada. HzMax: a maior taxa que ela aceita na resolução de agora. Hdr: null quando ela não tem.</summary>
internal sealed record Tela(string Id, string? Nome, bool Interna, int Largura, int Altura, int Hz, int HzMax, bool? Hdr);

/*
 * As telas e a taxa de cada uma (v0.11.21, A8), sem administrador. A troca vale na hora, mas só é gravada quando a pessoa
 * confirma: sem resposta em 15 s, ou se o Nexo fechar no meio, este processo devolve a taxa de antes. Assim uma tela que
 * ficou preta volta sozinha, e um reinício também traz a de antes. O HDR que a troca desligar é religado.
 */
internal static class Telas
{
    public const int SegundosParaConfirmar = 15;
    private const uint SoAtivas = 2, Interna = 0x80000000;             // QDC_ONLY_ACTIVE_PATHS e a saída do próprio notebook
    private const int NomeDaFonte = 1, NomeDaTela = 2, CorAntiga = 9, LigarCorAntiga = 10, CorNova = 15, LigarHdr = 16; // DISPLAYCONFIG_DEVICE_INFO_*
    private const int Agora = -1, Entrelacado = 2;
    private const uint SoTestar = 2, Gravar = 1, SemAplicar = 0x10000000; // CDS_TEST, CDS_UPDATEREGISTRY, CDS_NORESET
    private const int TentativasDoHdr = 6, EsperaDoHdr = 500;

    private sealed record Caminho(string Id, string Fonte, string? Nome, bool Interna, byte[] Fim);

    public static List<Tela> Ler() => [.. Caminhos().Select(Ficha).OfType<Tela>()];

    /// <summary>Troca e avisa pelo primeiro texto; espera a resposta na entrada ("ficar" grava). Devolve se a taxa nova ficou.</summary>
    public static bool Trocar(string id, int hz, Action<bool> avisar)
    {
        Caminho? tela = Caminhos().Find(caminho => caminho.Id == id);
        if (tela is null || ModoDe(tela.Fonte, Agora) is not { } antes || !Taxas(tela.Fonte, antes).Contains(hz)) { avisar(false); return false; }
        Modo novo = antes;
        novo.Hz = (uint)hz;
        bool? hdr = Hdr(tela.Fim);
        if (ChangeDisplaySettingsExW(tela.Fonte, ref novo, 0, SoTestar, 0) != 0 || ChangeDisplaySettingsExW(tela.Fonte, ref novo, 0, 0, 0) != 0) { avisar(false); return false; }
        ManterHdr(tela, hdr);
        avisar(true);
        Task<string?> resposta = Task.Run(Console.In.ReadLine); // a entrada fecha junto com o Nexo: conta como "não"
        bool ficar = resposta.Wait(TimeSpan.FromSeconds(SegundosParaConfirmar)) && resposta.Result == "ficar"
            && ChangeDisplaySettingsExW(tela.Fonte, ref novo, 0, Gravar | SemAplicar, 0) == 0;
        if (ficar) return true;
        _ = ChangeDisplaySettingsExW(tela.Fonte, ref antes, 0, 0, 0);
        ManterHdr(tela, hdr);
        return false;
    }

    private static Tela? Ficha(Caminho tela) => ModoDe(tela.Fonte, Agora) is not { } modo ? null
        : new Tela(tela.Id, tela.Nome, tela.Interna, (int)modo.Largura, (int)modo.Altura, (int)modo.Hz, Math.Max((int)modo.Hz, Taxas(tela.Fonte, modo).DefaultIfEmpty(0).Max()), Hdr(tela.Fim));

    /// <summary>As taxas que a tela aceita com a mesma resolução, cor e orientação. 0 e 1 querem dizer "a de fábrica".</summary>
    private static HashSet<int> Taxas(string fonte, Modo agora)
    {
        var taxas = new HashSet<int>();
        for (int i = 0; ModoDe(fonte, i) is { } modo; i++)
            if (modo.Largura == agora.Largura && modo.Altura == agora.Altura && modo.Cor == agora.Cor && modo.Hz > 1 && (modo.Sinais & Entrelacado) == 0) taxas.Add((int)modo.Hz);
        return taxas;
    }

    private static Modo? ModoDe(string fonte, int qual)
    {
        var modo = new Modo { Tamanho = (ushort)Marshal.SizeOf<Modo>() };
        return EnumDisplaySettingsExW(fonte, qual, ref modo, 0) ? modo : null;
    }

    private static List<Caminho> Caminhos()
    {
        const int UmCaminho = 72, UmModo = 64;
        if (GetDisplayConfigBufferSizes(SoAtivas, out uint caminhos, out uint modos) != 0) return [];
        byte[] lidos = new byte[caminhos * UmCaminho];
        if (caminhos == 0 || QueryDisplayConfig(SoAtivas, ref caminhos, lidos, ref modos, new byte[Math.Max(1, modos) * UmModo], 0) != 0) return [];
        var telas = new List<Caminho>();
        for (int i = 0; i < caminhos; i++)
        {
            // Cada ponta do caminho é a placa (8 bytes) e um número: a fonte no começo, a tela 20 bytes depois.
            ReadOnlySpan<byte> um = lidos.AsSpan(i * UmCaminho, UmCaminho);
            byte[] fonte = um[..12].ToArray(), fim = um.Slice(20, 12).ToArray();
            if (Perguntar(NomeDaFonte, fonte, 84) is not { } daFonte || Perguntar(NomeDaTela, fim, 420) is not { } daTela) continue;
            string id = Texto(daTela, 164, 128);
            if (id.Length > 0) telas.Add(new Caminho(id, Texto(daFonte, 20, 32), Texto(daTela, 36, 64) is { Length: > 0 } nome ? nome : null, BitConverter.ToUInt32(daTela, 24) == Interna, fim));
        }
        return telas;
    }

    private static string Texto(byte[] dados, int onde, int letras) => Encoding.Unicode.GetString(dados, onde, letras * 2).Split('\0')[0];

    /// <summary>true ou false: a tela tem HDR e ele está assim. O Windows 11 24H2 separa o HDR das cores amplas; antes era um estado só.</summary>
    private static bool? Hdr(byte[] fim)
    {
        if (Perguntar(CorNova, fim, 36) is { } nova) return (nova[20] & 0x10) == 0 ? null : (nova[20] & 0x20) != 0;
        return Perguntar(CorAntiga, fim, 32) is not { } antiga || (antiga[20] & 1) == 0 ? null : (antiga[20] & 2) != 0;
    }

    /// <summary>A troca de taxa pode levar o HDR junto, um instante depois: confere de novo até ele assentar.</summary>
    private static void ManterHdr(Caminho tela, bool? antes)
    {
        if (antes != true) return;
        for (int vez = 0; vez < TentativasDoHdr; vez++)
        {
            Thread.Sleep(EsperaDoHdr);
            if (Hdr(tela.Fim) != false) continue;
            byte[] pedido = Pacote(Perguntar(CorNova, tela.Fim, 36) is null ? LigarCorAntiga : LigarHdr, tela.Fim, 24);
            pedido[20] = 1;
            _ = DisplayConfigSetDeviceInfo(pedido);
        }
    }

    private static byte[]? Perguntar(int oque, byte[] ponta, int tamanho)
    {
        byte[] pacote = Pacote(oque, ponta, tamanho);
        return DisplayConfigGetDeviceInfo(pacote) == 0 ? pacote : null;
    }

    /// <summary>DISPLAYCONFIG_DEVICE_INFO_HEADER: o pedido, o tamanho e a ponta do caminho; a resposta vem a partir do byte 20.</summary>
    private static byte[] Pacote(int oque, byte[] ponta, int tamanho)
    {
        var pacote = new byte[tamanho];
        BitConverter.TryWriteBytes(pacote.AsSpan(0), oque);
        BitConverter.TryWriteBytes(pacote.AsSpan(4), tamanho);
        ponta.CopyTo(pacote, 8);
        return pacote;
    }

    /// <summary>DEVMODEW, só com os campos lidos aqui; o resto vai e volta como veio.</summary>
    [StructLayout(LayoutKind.Explicit, Size = 220)]
    private struct Modo
    {
        [FieldOffset(68)] public ushort Tamanho;
        [FieldOffset(168)] public uint Cor;
        [FieldOffset(172)] public uint Largura;
        [FieldOffset(176)] public uint Altura;
        [FieldOffset(180)] public uint Sinais;
        [FieldOffset(184)] public uint Hz;
    }

    [DllImport("user32.dll", ExactSpelling = true)] private static extern int GetDisplayConfigBufferSizes(uint quais, out uint caminhos, out uint modos);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int QueryDisplayConfig(uint quais, ref uint caminhos, [Out] byte[] lista, ref uint modos, [Out] byte[] listaDeModos, nint topologia);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int DisplayConfigGetDeviceInfo([In, Out] byte[] pacote);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int DisplayConfigSetDeviceInfo([In] byte[] pacote);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool EnumDisplaySettingsExW(string fonte, int qual, ref Modo modo, uint opcoes);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int ChangeDisplaySettingsExW(string fonte, ref Modo modo, nint janela, uint opcoes, nint extra);
}
