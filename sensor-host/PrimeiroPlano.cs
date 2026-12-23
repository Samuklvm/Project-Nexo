using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/** O programa em primeiro plano. O caminho só serve para o app reconhecer o jogo; o app não o repassa. */
internal sealed record Janela(int Pid, string Name, string? Path, bool Fullscreen);

/** Qual janela está em primeiro plano, de quem é e se cobre o monitor inteiro. */
internal static class PrimeiroPlano
{
    private const uint NearestMonitor = 2;

    public static Janela? Ler()
    {
        nint window = JanelaDaFrente();
        if (window == 0) return null;
        _ = GetWindowThreadProcessId(window, out uint pid);
        if (pid == 0) return null;
        string? path = CaminhoDoPrograma.Ler(pid);
        string name = path is not null ? Processos.SemExtensao(System.IO.Path.GetFileName(path)) : Nome((int)pid);
        return name.Length == 0 ? null : new Janela((int)pid, name, path, TelaCheia(window));
    }

    /// <summary>
    /// A janela da frente. Quando um programa para de responder, o Windows põe na frente uma cópia dela, que é do dwm: sem
    /// desfazer a troca, o jogo pareceria ter saído da frente bem na hora da travada.
    /// </summary>
    public static nint JanelaDaFrente()
    {
        nint window = GetForegroundWindow();
        nint real = window != 0 && DaCopia is not null ? DaCopia(window) : 0;
        return real != 0 ? real : window;
    }

    private delegate nint CopiaParaReal(nint copia);
    /// <summary>A função não está na documentação da Microsoft: se um Windows não a tiver, fica a janela que ele disser.</summary>
    private static readonly CopiaParaReal? DaCopia = NativeLibrary.TryLoad("user32.dll", out nint user32) && NativeLibrary.TryGetExport(user32, "HungWindowFromGhostWindow", out nint onde)
        ? Marshal.GetDelegateForFunctionPointer<CopiaParaReal>(onde) : null;

    private static string Nome(int pid) => Processos.Ler().FirstOrDefault(process => process.Pid == pid).Name ?? "";

    /// <summary>O monitor onde está a maior parte da janela.</summary>
    public static nint Monitor(nint window) => MonitorFromWindow(window, NearestMonitor);

    public static bool TelaCheia(nint window)
    {
        if (!GetWindowRect(window, out Rect rect)) return false;
        var monitor = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfoW(Monitor(window), ref monitor)) return false;
        Rect screen = monitor.Monitor;
        return rect.Left <= screen.Left && rect.Top <= screen.Top && rect.Right >= screen.Right && rect.Bottom >= screen.Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }

    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll", ExactSpelling = true)] private static extern uint GetWindowThreadProcessId(nint window, out uint pid);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool GetWindowRect(nint window, out Rect rect);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint MonitorFromWindow(nint window, uint flags);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool GetMonitorInfoW(nint monitor, ref MonitorInfo info);
}
