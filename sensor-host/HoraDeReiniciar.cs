using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/** Um programa com janela aberta. Marca: o título diz que há algo sem salvar. Volta: o Windows sabe abri-lo de novo. */
internal sealed record Programa(int Pid, string Nome, bool Marca, bool Protegida, bool Volta);

/*
 * Modo "--reboot-check" (0.11.19, item 59): o que se perderia se o PC reiniciasse agora. Só lê, na sessão da pessoa e
 * sem administrador, e sai. Um JSON no stdout: { estado, som, microfone, janelas }; o que não deu para ler vem null
 * (nunca uma lista vazia, que quereria dizer "ninguém").
 *
 * O título das janelas não sai daqui: ele pode ter nome de documento ou de conversa. Sai só se ele tem a marca de
 * "não salvo" que os editores usam ("*lista.txt - Bloco de Notas", "● main.js - VS Code").
 */
internal static class HoraDeReiniciar
{
    private const uint LimitedInformation = 0x1000;
    private const int SystemExecutionState = 16, SessaoAtiva = 1, Saida = 0, Entrada = 1, AparelhosAtivos = 1, ContextoTodos = 23;
    private const int DonoDaJanela = 4, EstiloEstendido = -20, JanelaDeFerramenta = 0x80, Oculta = 14;
    private const int MaisDados = 234, MaxProgramas = 60;
    /** Os navegadores reabrem as abas, e um "*" no título deles é da página. */
    private static readonly HashSet<string> Navegadores = new(StringComparer.OrdinalIgnoreCase) { "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc" };

    public static object Ler() => new
    {
        Estado = Tentar<uint?>(() => CallNtPowerInformation(SystemExecutionState, 0, 0, out uint flags, sizeof(uint)) == 0 ? flags : null),
        Som = Tentar(() => Sessoes(Saida)),
        Microfone = Tentar(() => Sessoes(Entrada)),
        Janelas = Tentar(Janelas)
    };

    private static T? Tentar<T>(Func<T?> ler)
    {
        try { return ler(); }
        catch (Exception) { return default; } // uma leitura que falha não derruba as outras: vira null
    }

    // ---- Som e microfone (Core Audio) ----

    /// <summary>Os programas tocando som (ou ouvindo o microfone) neste instante, em qualquer aparelho ligado.</summary>
    private static List<Programa> Sessoes(int fluxo)
    {
        var achados = new Dictionary<int, Programa>();
        var aparelhos = (IAparelhos)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), true)!)!;
        aparelhos.Listar(fluxo, AparelhosAtivos, out IListaDeAparelhos lista);
        lista.Contar(out uint total);
        for (uint i = 0; i < total; i++)
        {
            lista.Pegar(i, out IAparelho aparelho);
            Guid iid = typeof(IGerenteDeSessoes).GUID;
            aparelho.Ativar(ref iid, ContextoTodos, 0, out object gerente);
            ((IGerenteDeSessoes)gerente).Listar(out IListaDeSessoes sessoes);
            sessoes.Contar(out int quantas);
            for (int j = 0; j < quantas; j++)
            {
                sessoes.Pegar(j, out object sessao);
                var controle = (ISessao)sessao;
                controle.Estado(out int estado);
                if (estado != SessaoAtiva || controle.SomDoSistema() == 0) continue; // 0 (S_OK): os sons do próprio Windows
                controle.Processo(out uint pid);
                string? nome = Nome(pid, out _);
                if (nome is not null) achados[(int)pid] = new Programa((int)pid, nome, false, false, false);
            }
        }
        return [.. achados.Values];
    }

    // ---- Janelas (EnumWindows) e quem volta sozinho (Restart Manager) ----

    private static List<Programa>? Janelas()
    {
        var marcas = new Dictionary<uint, bool>();
        EnumWindowsProc visitar = (janela, dado) =>
        {
            if (!DePrograma(janela)) return true;
            _ = GetWindowThreadProcessId(janela, out uint pid);
            if (pid != 0) marcas[pid] = marcas.GetValueOrDefault(pid) || Marcado(Titulo(janela));
            return true;
        };
        if (!EnumWindows(visitar, 0)) return null;
        GC.KeepAlive(visitar);
        var programas = new List<Programa>();
        var unicos = new List<ProcessoUnico>();
        foreach ((uint pid, bool marca) in marcas.Take(MaxProgramas))
        {
            string? nome = Nome(pid, out ProcessoUnico unico);
            if (nome is not null && nome.Equals("explorer", StringComparison.OrdinalIgnoreCase)) continue;
            if (nome is not null) unicos.Add(unico);
            programas.Add(new Programa((int)pid, nome ?? "", marca && !Navegadores.Contains(nome ?? ""), nome is null, false));
        }
        HashSet<int> voltam = Voltam(unicos);
        return [.. programas.Select(programa => programa with { Volta = voltam.Contains(programa.Pid) })];
    }

    /// <summary>Uma janela que a pessoa vê na barra de tarefas: visível, com título, sem dona e não escondida pelo Windows.</summary>
    private static bool DePrograma(nint janela)
    {
        if (!IsWindowVisible(janela) || GetWindow(janela, DonoDaJanela) != 0 || GetWindowTextLengthW(janela) == 0) return false;
        if ((GetWindowLongW(janela, EstiloEstendido) & JanelaDeFerramenta) != 0) return false;
        return DwmGetWindowAttribute(janela, Oculta, out int oculta, sizeof(int)) != 0 || oculta == 0;
    }

    private static string Titulo(nint janela)
    {
        var texto = new char[512];
        return new string(texto, 0, GetWindowTextW(janela, texto, texto.Length)).Trim();
    }

    internal static bool Marcado(string titulo) =>
        titulo.StartsWith('*') || titulo.StartsWith('●') || titulo.EndsWith('*') || titulo.Contains("* - ", StringComparison.Ordinal);

    /// <summary>O nome do programa (sem .exe) e a identidade dele para o Restart Manager; null quando o Windows não deixa ler.</summary>
    private static string? Nome(uint pid, out ProcessoUnico unico)
    {
        unico = default;
        nint processo = OpenProcess(LimitedInformation, false, pid);
        if (processo == 0) return null;
        try
        {
            var caminho = new char[1024];
            uint tamanho = (uint)caminho.Length;
            if (!QueryFullProcessImageNameW(processo, 0, caminho, ref tamanho) || !GetProcessTimes(processo, out long inicio, out _, out _, out _)) return null;
            unico = new ProcessoUnico { Pid = pid, Inicio = inicio };
            return Processos.SemExtensao(Path.GetFileName(new string(caminho, 0, (int)tamanho)));
        }
        finally { _ = CloseHandle(processo); }
    }

    /// <summary>Quem se registrou no Windows para voltar depois do reinício. Só pergunta: nada é fechado por aqui.</summary>
    private static HashSet<int> Voltam(List<ProcessoUnico> processos)
    {
        if (processos.Count == 0 || RmStartSession(out uint sessao, 0, new char[33]) != 0) return [];
        try
        {
            if (RmRegisterResources(sessao, 0, null, (uint)processos.Count, [.. processos], 0, null) != 0) return [];
            uint cabem = 0;
            int codigo = RmGetList(sessao, out uint precisa, ref cabem, null, out _);
            if (codigo != MaisDados) return [];
            var lista = new InformacaoDoProcesso[precisa];
            cabem = precisa;
            if (RmGetList(sessao, out _, ref cabem, lista, out _) != 0) return [];
            return [.. lista.Take((int)cabem).Where(item => item.Volta != 0).Select(item => (int)item.Processo.Pid)];
        }
        finally { _ = RmEndSession(sessao); }
    }

    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct ProcessoUnico { public uint Pid; public long Inicio; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)]
    private struct InformacaoDoProcesso
    {
        public ProcessoUnico Processo;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string Nome;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Servico;
        public int Tipo;
        public uint Estado, Sessao;
        public int Volta;
    }

    private delegate bool EnumWindowsProc(nint janela, nint dado);
    [DllImport("powrprof.dll", ExactSpelling = true)] private static extern int CallNtPowerInformation(int level, nint input, uint inputSize, out uint output, uint outputSize);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool EnumWindows(EnumWindowsProc callback, nint dado);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint GetWindow(nint window, uint command);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int GetWindowLongW(nint window, int index);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int GetWindowTextLengthW(nint window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int GetWindowTextW(nint window, [Out] char[] text, int max);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern uint GetWindowThreadProcessId(nint window, out uint pid);
    [DllImport("dwmapi.dll", ExactSpelling = true)] private static extern int DwmGetWindowAttribute(nint window, int attribute, out int value, int size);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool GetProcessTimes(nint process, out long creation, out long exit, out long kernel, out long user);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern bool QueryFullProcessImageNameW(nint process, uint flags, [Out] char[] path, ref uint length);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern int RmStartSession(out uint session, int flags, [Out] char[] key);
    [DllImport("rstrtmgr.dll", ExactSpelling = true)] private static extern int RmEndSession(uint session);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int RmRegisterResources(uint session, uint files, string[]? fileNames, uint applications, [In] ProcessoUnico[]? processes, uint services, string[]? serviceNames);
    [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int RmGetList(uint session, out uint needed, ref uint count, [In, Out] InformacaoDoProcesso[]? list, out uint reasons);

    // As interfaces do Core Audio, na ordem exata das tabelas do Windows (mmdeviceapi.h e audiopolicy.h).
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelhos { void Listar(int fluxo, int estados, out IListaDeAparelhos lista); }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IListaDeAparelhos { void Contar(out uint total); void Pegar(uint indice, out IAparelho aparelho); }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAparelho { void Ativar(ref Guid iid, int contexto, nint parametros, [MarshalAs(UnmanagedType.IUnknown)] out object ativado); }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGerenteDeSessoes { void Pular1(); void Pular2(); void Listar(out IListaDeSessoes sessoes); }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IListaDeSessoes { void Contar(out int total); void Pegar(int indice, [MarshalAs(UnmanagedType.IUnknown)] out object sessao); }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessao
    {
        void Estado(out int estado);
        void Pular1(); void Pular2(); void Pular3(); void Pular4(); void Pular5(); void Pular6(); void Pular7(); void Pular8(); void Pular9(); void Pular10();
        void Processo(out uint pid);
        [PreserveSig] int SomDoSistema();
    }
}
