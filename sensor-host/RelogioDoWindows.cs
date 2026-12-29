using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * O relógio do Windows valendo para o PC inteiro ou só para quem pediu (v0.11.21, item 17). Um programa pede o relógio de
 * 1 ms e outro, que não pediu nada, cochila "1 ms": se ele acorda logo, o pedido de um vale para todos. "--timer" mede uma
 * vez e sai; o pedido acaba junto com o programa.
 */
internal static class RelogioDoWindows
{
    internal const string SemPedir = "sem-pedir";
    private const int Vezes = 40, PrazoMs = 5000;

    public static object Medir()
    {
        _ = timeBeginPeriod(1);
        try { return new { Pediu = Cochilo(), NaoPediu = Outro() }; }
        finally { _ = timeEndPeriod(1); }
    }

    /// <summary>Quanto dura, em ms, um cochilo de 1 ms: o valor do meio de várias vezes.</summary>
    public static double Cochilo()
    {
        var duracoes = new double[Vezes];
        for (int i = 0; i < Vezes; i++)
        {
            long antes = Stopwatch.GetTimestamp();
            Thread.Sleep(1);
            duracoes[i] = Stopwatch.GetElapsedTime(antes).TotalMilliseconds;
        }
        Array.Sort(duracoes);
        return Math.Round(duracoes[Vezes / 2], 2);
    }

    private static double? Outro()
    {
        using Process? outro = Process.Start(new ProcessStartInfo(Environment.ProcessPath!, ["--timer", SemPedir]) { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
        if (outro is null) return null;
        string dito = outro.StandardOutput.ReadToEnd();
        if (!outro.WaitForExit(PrazoMs)) outro.Kill();
        return double.TryParse(dito, System.Globalization.CultureInfo.InvariantCulture, out double ms) ? ms : null;
    }

    [DllImport("winmm.dll", ExactSpelling = true)] private static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll", ExactSpelling = true)] private static extern uint timeEndPeriod(uint ms);
}
