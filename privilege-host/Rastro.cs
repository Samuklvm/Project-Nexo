using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Nexo.PrivilegeHost;

/*
 * Uma sessão de eventos do Windows (ETW) lida ao vivo, só na memória: não existe arquivo em momento nenhum. Só lê; nada
 * é aberto nem mudado em outro programa. O Windows guarda a sessão mesmo se o processo que a criou cair, então ela tem
 * sempre o mesmo nome e quem começa encerra a que sobrou.
 *
 * As estruturas do Windows são grandes e só alguns campos interessam: aqui eles são lidos pela posição, no Windows de
 * 64 bits (o Nexo só existe em x64).
 */
internal sealed class Rastro : IDisposable
{
    internal const uint PLACAS = 0x20 | 0x40, PAGINAS = 0x2000, DISCOS = 0x100, LINHAS = 0x2; // DPC | INTERRUPT, HARD_FAULTS, DISK_IO, THREAD
    private const int Propriedades = 120, MaxNome = 1024, ArquivoDeRastro = 448, MaxDados = 4096;
    private const uint AO_VIVO = 0x100, DO_NUCLEO = 0x02000000;
    private const uint CONSULTAR = 0, PARAR = 1, MUDAR = 2, ENTREGAR = 3;

    /// <summary>Um evento: a fonte (o começo do GUID), o descritor, a hora em QPC, o núcleo, quem emitiu e os dados.</summary>
    internal delegate void Recebe(uint fonte, int id, int versao, int codigo, long quando, int nucleo, uint pid, uint linha, ReadOnlySpan<byte> dados);
    private delegate void AoReceber(IntPtr registro);

    private readonly string _nome;
    private readonly bool _doNucleo;
    private readonly Recebe _recebe;
    private readonly AoReceber _callback; // o Windows guarda o endereço: não pode ser recolhido enquanto a sessão existir
    private readonly byte[] _dados = new byte[MaxDados];
    private readonly ulong _sessao, _leitura;
    private readonly Thread _linha;

    /// <summary>nucleo != 0: os eventos do núcleo do Windows, com estas chaves. 0: uma sessão para as fontes de Ligar.</summary>
    public Rastro(string nome, uint nucleo, Recebe recebe)
    {
        (_nome, _doNucleo, _recebe, _callback) = (nome, nucleo != 0, recebe, Entregar);
        Encerrar(nome);
        IntPtr p = Preparar(nucleo);
        try { Conferir(StartTraceW(out _sessao, nome, p)); }
        finally { Marshal.FreeHGlobal(p); }
        try { _leitura = Abrir(); }
        catch { Encerrar(nome); throw; }
        _linha = new Thread(() => ProcessTrace([_leitura], 1, IntPtr.Zero, IntPtr.Zero)) { IsBackground = true, Name = nome };
        _linha.Start();
    }

    private IntPtr Preparar(uint nucleo)
    {
        const int TamanhoTotal = Propriedades + 2 * MaxNome;
        const uint WNODE_FLAG_TRACED_GUID = 0x20000;
        int vagas = Math.Max(32, 4 * Environment.ProcessorCount);
        IntPtr p = Zerada(TamanhoTotal);
        foreach ((int onde, uint valor) in new[]
        {
            (0, (uint)TamanhoTotal), (40, 1u /* relógio QPC */), (44, WNODE_FLAG_TRACED_GUID), (48, 64u /* KB cada */), (52, (uint)vagas), (56, (uint)vagas * 2),
            (64, AO_VIVO | (_doNucleo ? DO_NUCLEO : 0)), (68, 1u /* entrega a cada segundo */), (72, nucleo), (116, (uint)Propriedades)
        }) Marshal.WriteInt32(p, onde, (int)valor);
        return p;
    }

    private ulong Abrir()
    {
        const uint HORA_CRUA = 0x1000, POR_REGISTRO = 0x10000000;
        IntPtr p = Zerada(ArquivoDeRastro), nome = Marshal.StringToHGlobalUni(_nome);
        try
        {
            Marshal.WriteIntPtr(p, 8, nome);
            Marshal.WriteInt32(p, 28, (int)(AO_VIVO | HORA_CRUA | POR_REGISTRO));
            Marshal.WriteIntPtr(p, 424, Marshal.GetFunctionPointerForDelegate(_callback));
            ulong leitura = OpenTraceW(p);
            return leitura == ulong.MaxValue ? throw new Win32Exception() : leitura;
        }
        finally { Marshal.FreeHGlobal(nome); Marshal.FreeHGlobal(p); }
    }

    private void Entregar(IntPtr r)
    {
        try
        {
            int tamanho = (ushort)Marshal.ReadInt16(r, 86);
            if (tamanho > MaxDados) tamanho = MaxDados;
            if (tamanho > 0) Marshal.Copy(Marshal.ReadIntPtr(r, 96), _dados, 0, tamanho);
            _recebe((uint)Marshal.ReadInt32(r, 24), (ushort)Marshal.ReadInt16(r, 40), Marshal.ReadByte(r, 42), Marshal.ReadByte(r, 45), Marshal.ReadInt64(r, 16),
                (ushort)Marshal.ReadInt16(r, 80), (uint)Marshal.ReadInt32(r, 12), (uint)Marshal.ReadInt32(r, 8), _dados.AsSpan(0, tamanho));
        }
        catch (Exception) { /* um evento num formato que não conhecemos: os outros seguem. Daqui, um erro derrubaria o serviço */ }
    }

    /// <summary>Passa a receber desta fonte só os eventos com estes números (até 64). Fonte que este Windows não tem é ignorada por ele.</summary>
    public void Ligar(Guid fonte, ulong chave, byte nivel, params ushort[] ids)
    {
        const int Filtro = 16, Parametros = 48;
        const uint PELO_NUMERO = 0x80000200;
        IntPtr p = Zerada(Parametros + Filtro + 4 + 2 * ids.Length);
        try
        {
            IntPtr filtro = p + Parametros, lista = filtro + Filtro;
            Marshal.WriteInt32(p, 0, 2);
            Marshal.WriteIntPtr(p, 32, filtro);
            Marshal.WriteInt32(p, 40, 1);
            Marshal.WriteIntPtr(filtro, 0, lista);
            Marshal.WriteInt32(filtro, 8, 4 + 2 * ids.Length);
            Marshal.WriteInt32(filtro, 12, unchecked((int)PELO_NUMERO));
            Marshal.WriteByte(lista, 0, 1);
            Marshal.WriteInt16(lista, 2, (short)ids.Length);
            for (int i = 0; i < ids.Length; i++) Marshal.WriteInt16(lista, 4 + 2 * i, (short)ids[i]);
            Conferir(EnableTraceEx2(_sessao, in fonte, 1, nivel, chave, 0, 0, p));
        }
        finally { Marshal.FreeHGlobal(p); }
    }

    /// <summary>Pede à fonte o retrato de agora (o que já estava aberto antes de a sessão começar).</summary>
    public void Retrato(Guid fonte, ulong chave) => _ = EnableTraceEx2(_sessao, in fonte, 2, 4, chave, 0, 0, IntPtr.Zero);

    /// <summary>Entrega já o que está na memória do Windows, sem esperar o segundo fechar.</summary>
    public void Apressar() => _ = Controlar(_nome, ENTREGAR, 0);
    /// <summary>Troca as chaves do núcleo com a sessão aberta.</summary>
    public bool Trocar(uint nucleo) => _doNucleo && Controlar(_nome, MUDAR, nucleo).Codigo == 0;
    /// <summary>Quantos eventos o Windows jogou fora por falta de espaço.</summary>
    public long Perdidos => Controlar(_nome, CONSULTAR, 0).Perdidos;

    public static void Encerrar(string nome) => _ = Controlar(nome, PARAR, 0);

    private static (uint Codigo, uint Perdidos) Controlar(string nome, uint ordem, uint nucleo)
    {
        const int TamanhoTotal = Propriedades + 4 * MaxNome;
        IntPtr p = Zerada(TamanhoTotal);
        try
        {
            Marshal.WriteInt32(p, 0, TamanhoTotal);
            Marshal.WriteInt32(p, 72, (int)nucleo);
            Marshal.WriteInt32(p, 112, Propriedades + 2 * MaxNome);
            Marshal.WriteInt32(p, 116, Propriedades);
            uint codigo = ControlTraceW(0, nome, p, ordem);
            return (codigo, (uint)Marshal.ReadInt32(p, 88));
        }
        finally { Marshal.FreeHGlobal(p); }
    }

    public void Dispose()
    {
        Encerrar(_nome); // o fim da sessão é o que termina a leitura
        _ = CloseTrace(_leitura);
        _linha.Join(2000);
        GC.KeepAlive(_callback);
    }

    private static IntPtr Zerada(int tamanho)
    {
        IntPtr p = Marshal.AllocHGlobal(tamanho);
        Marshal.Copy(new byte[tamanho], 0, p, tamanho);
        return p;
    }

    private static void Conferir(uint codigo) { if (codigo != 0) throw new Win32Exception((int)codigo); }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] private static extern uint StartTraceW(out ulong session, string name, IntPtr properties);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] private static extern uint ControlTraceW(ulong session, string name, IntPtr properties, uint control);
    [DllImport("advapi32.dll")] private static extern uint EnableTraceEx2(ulong session, in Guid provider, uint control, byte level, ulong any, ulong all, uint timeout, IntPtr parameters);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern ulong OpenTraceW(IntPtr logfile);
    [DllImport("advapi32.dll")] private static extern uint ProcessTrace([In] ulong[] handles, uint count, IntPtr start, IntPtr end);
    [DllImport("advapi32.dll")] private static extern uint CloseTrace(ulong handle);
}

/// <summary>De quem é um endereço da memória do núcleo: o driver carregado logo abaixo dele.</summary>
internal static class DriversCarregados
{
    private static readonly TimeSpan Rever = TimeSpan.FromSeconds(30);
    private const ulong MaiorDriver = 512UL << 20;
    private static ulong[] _bases = [];
    private static long _lidoEm;

    public static string? Em(ulong endereco)
    {
        // Um driver carregado depois da última leitura aparece como um endereço sem dono, ou longe demais do dono.
        if (Achar(endereco) is { } nome) return nome;
        if (_bases.Length > 0 && Stopwatch.GetElapsedTime(_lidoEm) < Rever) return null;
        _lidoEm = Stopwatch.GetTimestamp();
        _bases = Listar();
        return Achar(endereco);
    }

    private static string? Achar(ulong endereco)
    {
        int i = Array.BinarySearch(_bases, endereco);
        if (i < 0) i = ~i - 1;
        if (i < 0 || endereco - _bases[i] > MaiorDriver) return null;
        char[] nome = new char[260];
        uint letras = K32GetDeviceDriverBaseNameW((UIntPtr)_bases[i], nome, (uint)nome.Length);
        return letras is 0 or > 80 ? null : new string(nome, 0, (int)letras);
    }

    private static ulong[] Listar()
    {
        var lista = new UIntPtr[2048];
        if (!K32EnumDeviceDrivers(lista, (uint)(lista.Length * UIntPtr.Size), out uint bytes)) return [];
        // Sem o privilégio de depuração, o Windows 11 devolve só zeros.
        ulong[] bases = [.. lista.Take((int)Math.Min(bytes / UIntPtr.Size, lista.Length)).Select(b => b.ToUInt64()).Where(b => b != 0)];
        Array.Sort(bases);
        return bases;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool K32EnumDeviceDrivers([Out] UIntPtr[] bases, uint bytes, out uint needed);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint K32GetDeviceDriverBaseNameW(UIntPtr imageBase, [Out] char[] name, uint size);
}
