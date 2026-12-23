using System.Runtime.InteropServices;
using System.Text.Json;

namespace Nexo.SensorHost;

/*
 * Modo "--session" (0.11.18, item 51): filho do app, na sessão da pessoa (nunca como serviço: a sessão 0 não tem janelas).
 *  - O Windows avisa quando a janela da frente muda (SetWinEventHook, fora do contexto: nada é injetado em outro
 *    programa). Cada troca sai na hora e de novo 3 s depois (a confirmação); parado, uma linha a cada 30 s.
 *  - "sonda 1" no stdin liga a leitura completa (programas, placa de vídeo, interrupções) a cada 4 s, ou menos vezes se ela pesar (Ritmo.cs); "sonda 0" desliga.
 *  - "anel <nome>" escreve o resumo (processador, placa, temperaturas) a cada 1 s na memória compartilhada com esse nome
 *    (ShmRing.cs); "anel 0" para. A resposta é {"k":"anel","nome":"…","ok":true}.
 *  - "pulso <nome>" liga o relógio de 100 batidas por segundo na memória com esse nome (Pulso.cs); "pulso 0" para.
 *    A resposta é {"k":"pulso","nome":"…","ok":true}.
 *  - "atual 1" assina os avisos do Windows Update (AtualizacoesDoWindows.cs); "atual 0" desliga. A resposta é
 *    {"k":"atual","ok":true} e, depois, uma linha por aviso.
 *  - "espera <pid>" pergunta por quem esse programa espera (WctProbe.cs). O mesmo sai sozinho, uma vez, quando a janela da
 *    frente para de responder. A resposta é {"k":"espera","pid":…,"quem":"…","ciclo":false,"motivo":null}.
 *  - "jogo <pedido>" arruma o PC para o jogo aberto e desfaz no fim (JogoAberto.cs). A resposta é {"k":"jogo","fato":"…"}.
 *  - "fg" repete a janela da frente (e a confirmação) para quem começou a ouvir agora.
 *  - Fechar o stdin encerra o processo: se o app cair, nada fica para trás.
 * Cada linha do stdout é um JSON: {"k":"fg",...}, {"k":"sonda",...}, {"k":"anel",...}, {"k":"pulso",...}, {"k":"atual",...}, {"k":"espera",...} ou {"k":"jogo",...}.
 */
internal sealed class SessaoAoVivo : IDisposable
{
    private const uint EventForeground = 0x0003, EventMinimizeEnd = 0x0017;
    private const uint OutOfContext = 0x0000, SkipOwnProcess = 0x0002;
    private const uint QuitMessage = 0x0012;
    private static readonly TimeSpan Ronda = TimeSpan.FromSeconds(3), Sonda = TimeSpan.FromSeconds(4), PassoDoAnel = TimeSpan.FromSeconds(1);
    private const int RondasAteRepetir = 10;

    private readonly object _gate = new();
    private readonly Timer _ronda, _sonda, _passo;
    private ShmRing? _anel;
    private Pulso? _pulso;
    private GpuPdhProbe? _contadores;
    private Amostrador? _amostrador;
    private AtualizacoesDoWindows? _atualizacoes;
    private readonly JogoAberto _jogo = new();
    private int _ultimo = -1, _rondas;
    private bool _confirmar, _parada;
    private int _perguntando;
    private (nint Janela, int Pid) _programa;

    private SessaoAoVivo()
    {
        lock (_gate) // a primeira ronda pode disparar antes de _ronda receber o valor: ela espera aqui
        {
            _sonda = new Timer(_ => Amostrar());
            _passo = new Timer(_ => Girar());
            _ronda = new Timer(_ => Verificar(ronda: true), null, TimeSpan.Zero, Ronda);
        }
    }

    public static int Run()
    {
        using var session = new SessaoAoVivo();
        session.CuidarDoJogo("fim"); // o que uma queda no meio de um jogo deixou para trás
        uint thread = GetCurrentThreadId();
        // Nesta thread, por causa da fila de mensagens: é por ela que o Windows entrega os avisos.
        WinEventProc callback = (_, _, _, _, _, _, _) => session.Verificar(ronda: false);
        nint[] hooks = [Ouvir(EventForeground, callback), Ouvir(EventMinimizeEnd, callback)];
        new Thread(() =>
        {
            while (Console.ReadLine() is { } line) session.Comando(line.Trim());
            _ = PostThreadMessageW(thread, QuitMessage, 0, 0);
        }) { IsBackground = true }.Start();
        while (GetMessageW(out Message message, 0, 0, 0) > 0) _ = DispatchMessageW(ref message);
        foreach (nint hook in hooks.Where(hook => hook != 0)) _ = UnhookWinEvent(hook);
        GC.KeepAlive(callback);
        return 0;
    }

    /// <summary>Uma leitura só do primeiro plano ("--foreground").</summary>
    public static int RunOnce()
    {
        Escrever(new { Fg = PrimeiroPlano.Ler() });
        return 0;
    }

    private static nint Ouvir(uint type, WinEventProc callback) => SetWinEventHook(type, type, 0, callback, 0, 0, OutOfContext | SkipOwnProcess);

    private void Comando(string line)
    {
        lock (_gate)
        {
            if (line == "sonda 1" && _amostrador is null)
            {
                _amostrador = new Amostrador();
                _sonda.Change(TimeSpan.FromSeconds(1), Sonda); // a primeira leitura já tem 1 s de diferença para medir
            }
            else if (line == "sonda 0") Desligar();
            else if (line == "anel 0") FecharAnel();
            else if (line.StartsWith("anel ", StringComparison.Ordinal)) Escrever(new { K = "anel", Nome = line[5..], Ok = AbrirAnel(line[5..]) });
            else if (line == "pulso 0") FecharPulso();
            else if (line.StartsWith("pulso ", StringComparison.Ordinal)) Escrever(new { K = "pulso", Nome = line[6..], Ok = AbrirPulso(line[6..]) });
            else if (line == "atual 1") { _atualizacoes ??= new AtualizacoesDoWindows(Escrever); Escrever(new { K = "atual", Ok = _atualizacoes.Ouvindo }); }
            else if (line == "atual 0") DesligarAtualizacoes();
            else if (line.StartsWith("espera ", StringComparison.Ordinal) && int.TryParse(line[7..], out int pid) && pid > 4) Perguntar(pid);
            else if (line.StartsWith("jogo ", StringComparison.Ordinal)) CuidarDoJogo(line[5..]);
            else if (line == "fg") { _ultimo = -1; Verificar(ronda: false); }
        }
    }

    /// <summary>Um pedido que o Windows recusar responde "erro": o app segue sem aquela parte.</summary>
    private void CuidarDoJogo(string pedido)
    {
        try
        {
            if (_jogo.Pedir(pedido) is { } resposta) Escrever(resposta);
        }
        catch (Exception erro) when (erro is IOException or UnauthorizedAccessException or System.Security.SecurityException) { Escrever(new { K = "jogo", Fato = "erro" }); }
    }

    /// <summary>Uma conferência que falha fica para a próxima ronda.</summary>
    private void RondaDoJogo(bool trocou)
    {
        try { _jogo.Ronda(trocou); }
        catch (Exception erro) when (erro is IOException or UnauthorizedAccessException or System.Security.SecurityException) { /* o Registro recusou a anotação */ }
    }

    private void Desligar()
    {
        _sonda.Change(Timeout.Infinite, Timeout.Infinite);
        _amostrador?.Dispose();
        _amostrador = null;
    }

    private void DesligarAtualizacoes()
    {
        _atualizacoes?.Dispose();
        _atualizacoes = null;
    }

    private bool AbrirAnel(string name)
    {
        FecharAnel();
        if (!ShmRing.ValidName(name)) return false;
        try
        {
            _anel = new ShmRing(name);
            _contadores = new GpuPdhProbe();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return false; }
        _passo.Change(PassoDoAnel, PassoDoAnel);
        return true;
    }

    private void FecharAnel()
    {
        _passo.Change(Timeout.Infinite, Timeout.Infinite);
        _anel?.Dispose();
        _contadores?.Dispose();
        _anel = null;
        _contadores = null;
    }

    private bool AbrirPulso(string name)
    {
        FecharPulso();
        if (!ShmRing.ValidName(name)) return false;
        try { _pulso = new Pulso(name); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return false; }
        return true;
    }

    private void FecharPulso()
    {
        _pulso?.Dispose();
        _pulso = null;
    }

    private void Girar()
    {
        lock (_gate)
        {
            if (_anel is not null && _contadores is not null) _anel.Write(_contadores, PrimeiroPlano.Ler());
        }
    }

    /// <summary>Troca de programa sai na hora; a confirmação e a repetição só saem na ronda (nunca antes de 3 s).</summary>
    private void Verificar(bool ronda)
    {
        lock (_gate)
        {
            Janela? window = PrimeiroPlano.Ler();
            int pid = window?.Pid ?? 0;
            VerSeParou(window);
            RondaDoJogo(trocou: !ronda);
            if (pid != _ultimo)
            {
                _ultimo = pid;
                _confirmar = true;
                _ronda.Change(Ronda, Ronda);
            }
            else if (ronda && (_confirmar || ++_rondas >= RondasAteRepetir)) _confirmar = false;
            else return;
            _rondas = 0;
            Escrever(new { K = "fg", Fg = window });
        }
    }

    /// <summary>A janela da frente parou de responder agora? Então pergunta, uma vez, por quem ela espera.</summary>
    private void VerSeParou(Janela? window)
    {
        _programa = window is null ? default : (PrimeiroPlano.JanelaDaFrente(), window.Pid);
        bool parada = _programa.Janela != 0 && IsHungAppWindow(_programa.Janela);
        if (parada && !_parada) Perguntar(_programa.Pid);
        _parada = parada;
    }

    /// <summary>Fora da trava e uma de cada vez: com o programa parado, a resposta pode demorar.</summary>
    private void Perguntar(int pid)
    {
        if (Interlocked.Exchange(ref _perguntando, 1) == 1) return;
        uint linha = _programa.Pid == pid ? GetWindowThreadProcessId(_programa.Janela, out _) : 0;
        _ = Task.Run(() =>
        {
            try
            {
                Espera e = WctProbe.Ler(pid, linha);
                Escrever(new { K = "espera", e.Pid, e.Quem, e.Ciclo, e.Motivo });
            }
            finally { Volatile.Write(ref _perguntando, 0); }
        });
    }

    private void Amostrar()
    {
        lock (_gate)
        {
            if (_amostrador is null) return;
            try
            {
                Escrever(_amostrador.Ler());
                _sonda.Change(_amostrador.Proxima, _amostrador.Proxima);
            }
            catch (Exception) { Escrever(new { K = "sonda", Error = "probe" }); }
        }
    }

    private static void Escrever(object line)
    {
        try { Console.Out.WriteLine(JsonSerializer.Serialize(line, Program.JsonOptions)); }
        catch (IOException) { Environment.Exit(0); /* o app fechou o outro lado */ }
    }

    public void Dispose()
    {
        lock (_gate) { CuidarDoJogo("fim"); Desligar(); DesligarAtualizacoes(); FecharAnel(); FecharPulso(); _ronda.Dispose(); _sonda.Dispose(); _passo.Dispose(); }
    }

    private delegate void WinEventProc(nint hook, uint type, nint window, int objectId, int childId, uint thread, uint time);

    [StructLayout(LayoutKind.Sequential)]
    private struct Message { public nint Window; public uint Id; public nint WParam, LParam; public uint Time; public int X, Y; }

    [DllImport("user32.dll", ExactSpelling = true)]
    private static extern nint SetWinEventHook(uint min, uint max, nint module, WinEventProc callback, uint process, uint thread, uint flags);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool UnhookWinEvent(nint hook);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern int GetMessageW(out Message message, nint window, uint min, uint max);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint DispatchMessageW(ref Message message);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool PostThreadMessageW(uint thread, uint message, nint wParam, nint lParam);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool IsHungAppWindow(nint window);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern uint GetWindowThreadProcessId(nint window, out uint pid);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern uint GetCurrentThreadId();
}
