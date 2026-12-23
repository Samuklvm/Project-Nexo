using System.Diagnostics;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * O pulso do PC (v0.11.20, item 52): cem vezes por segundo, uma thread de prioridade alta pede para acordar numa hora
 * marcada e anota quanto atrasou. Se o jogo travou e o pulso também, o PC inteiro parou (driver, firmware, energia); se o
 * pulso seguiu normal, a pausa foi só do jogo. Não olha programa nenhum: é só um relógio.
 *
 * As batidas ficam em memória compartilhada (electron/windows/pulso-100hz.cjs lê), com o seqlock de ShmRing.cs:
 *   0  u32  marca "NXP1"      8  u32  sequência        16  f64  quantas batidas já houve
 *   4  u32  versão           12  u32  quantas vagas    64  vagas × { f64 hora, f64 atraso }, em ms
 * A hora é a do contador do processador, a mesma do PresentMon e do ETW: nunca anda para trás nem muda com o relógio.
 */
internal sealed class Pulso : IDisposable
{
    public const int Vagas = 2048, Size = 64 + (Vagas * 16);
    private const uint Magic = 0x3150584E, Format = 1; // "NXP1"
    private const int PassoMs = 10, TempoCritico = 15;
    private const uint AltaResolucao = 0x2, AcessoTotal = 0x1F0003;

    private readonly MemoryMappedFile _file;
    private readonly MemoryMappedViewAccessor _view;
    private readonly nint _timer;
    private readonly Thread _thread;
    private volatile bool _parar;

    /// <summary>O nome vem do app, sorteado a cada abertura. Lança IOException se este Windows não tem o relógio preciso.</summary>
    public Pulso(string name)
    {
        _timer = CreateWaitableTimerExW(0, null, AltaResolucao, AcessoTotal);
        if (_timer == 0) throw new IOException("sem relógio de alta resolução");
        try
        {
            _file = MemoryMappedFile.CreateNew(name, Size);
            _view = _file.CreateViewAccessor(0, Size);
        }
        catch { _ = CloseHandle(_timer); _file?.Dispose(); throw; }
        _view.Write(0, Magic);
        _view.Write(4, Format);
        _view.Write(12, (uint)Vagas);
        _thread = new Thread(Bater) { IsBackground = true };
        _thread.Start();
    }

    /// <summary>Nada aqui cria objeto: o coletor de lixo não pode ser a causa de um atraso.</summary>
    private void Bater()
    {
        _ = SetThreadPriority(GetCurrentThread(), TempoCritico);
        double porMs = Stopwatch.Frequency / 1000.0;
        double alvo = Stopwatch.GetTimestamp() / porMs;
        uint sequencia = 0;
        long batidas = 0;
        while (!_parar)
        {
            double antes = Stopwatch.GetTimestamp() / porMs;
            alvo = Math.Max(alvo, antes - PassoMs) + PassoMs; // depois de uma pausa longa, não corre atrás das batidas perdidas
            long falta = -Math.Max(1, (long)((alvo - antes) * 10000)); // negativo: a partir de agora, em 100 ns
            if (!SetWaitableTimer(_timer, in falta, 0, 0, 0, false)) return;
            _ = WaitForSingleObject(_timer, 1000);
            double agora = Stopwatch.GetTimestamp() / porMs;
            int onde = 64 + ((int)(batidas % Vagas) * 16);
            _view.Write(8, ++sequencia); // ímpar: escrevendo
            Thread.MemoryBarrier();
            _view.Write(onde, agora);
            _view.Write(onde + 8, Math.Max(0, agora - alvo));
            _view.Write(16, (double)++batidas);
            Thread.MemoryBarrier();
            _view.Write(8, ++sequencia);
        }
    }

    public void Dispose()
    {
        _parar = true;
        _thread.Join();
        _view.Dispose();
        _file.Dispose();
        _ = CloseHandle(_timer);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)] private static extern nint CreateWaitableTimerExW(nint security, string? name, uint flags, uint access);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool SetWaitableTimer(nint timer, in long due, int period, nint routine, nint argument, bool resume);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern uint WaitForSingleObject(nint handle, uint ms);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint GetCurrentThread();
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool SetThreadPriority(nint thread, int priority);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool CloseHandle(nint handle);
}
