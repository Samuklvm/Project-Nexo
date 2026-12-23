using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

namespace Nexo.SensorHost;

/// <summary>Quantas leituras por segundo e quanto cada uma demorou (µs), com tantas ao mesmo tempo.</summary>
internal sealed record PontoDaFila(int Fila, int Bloco, double PorSegundo, double Meio, double Pior);

/*
 * Quanto o SSD aguenta de pedidos juntos (0.11.20, item 66). Um SSD bom responde a 32 leituras ao mesmo tempo quase tão depressa
 * quanto a uma, e é com isso que os jogos novos contam. Aqui cada leitura é feita por uma tarefa própria e passa por fora da
 * memória do Windows (senão mediria a memória RAM).
 *
 * O arquivo é do Nexo, com conteúdo sorteado, e o próprio Windows o apaga quando este programa acaba, mesmo se for encerrado no meio.
 */
internal static class FilaDoSsd
{
    private const FileOptions SemMemoria = (FileOptions)0x20000000; // FILE_FLAG_NO_BUFFERING
    private const FileShare Todos = FileShare.ReadWrite | FileShare.Delete;
    private const int Mb = 1 << 20, Pequeno = 4096, DeJogo = 65536, Alinhamento = 4096;
    private const int AquecerMs = 150, MedirMs = 500, GravarNoMaximoMs = 15000, MinimoMb = 64;
    private static readonly (int Fila, int Bloco)[] Pontos = [(1, Pequeno), (2, Pequeno), (4, Pequeno), (8, Pequeno), (16, Pequeno), (32, Pequeno), (32, DeJogo)];

    /// <summary>null quando o disco não deixou gravar, ou é tão lento que nem o arquivo ficou pronto.</summary>
    public static List<PontoDaFila>? Medir(string pasta, int mb)
    {
        try
        {
            string caminho = Path.Combine(pasta, $"nexo-fila-{Guid.NewGuid():N}.tmp");
            using SafeFileHandle dono = File.OpenHandle(caminho, FileMode.CreateNew, FileAccess.ReadWrite, Todos, FileOptions.DeleteOnClose);
            long tamanho = Gravar(dono, mb);
            return tamanho < MinimoMb * (long)Mb ? null : [.. Pontos.Select(p => Medir(caminho, tamanho, p.Fila, p.Bloco))];
        }
        catch (Exception erro) when (erro is IOException or UnauthorizedAccessException) { return null; }
    }

    private static long Gravar(SafeFileHandle arquivo, int mb)
    {
        byte[] pedaco = RandomNumberGenerator.GetBytes(4 * Mb);
        var relogio = Stopwatch.StartNew();
        long feito = 0;
        while (feito < mb * (long)Mb && relogio.ElapsedMilliseconds < GravarNoMaximoMs)
        {
            BitConverter.TryWriteBytes(pedaco, feito); // cada pedaço diferente do anterior
            RandomAccess.Write(arquivo, pedaco, feito);
            feito += pedaco.Length;
        }
        RandomAccess.FlushToDisk(arquivo);
        return feito;
    }

    private static PontoDaFila Medir(string caminho, long tamanho, int fila, int bloco)
    {
        long aquecido = Stopwatch.GetTimestamp() + AquecerMs * Stopwatch.Frequency / 1000, fim = aquecido + MedirMs * Stopwatch.Frequency / 1000;
        var cada = new List<long>[fila];
        Exception? falha = null;
        Thread[] tarefas = [.. Enumerable.Range(0, fila).Select(i => new Thread(() =>
        {
            try { cada[i] = Ler(caminho, tamanho, bloco, aquecido, fim); }
            catch (Exception erro) when (erro is IOException or UnauthorizedAccessException) { cada[i] = []; falha = erro; }
        }, 256 * 1024))];
        foreach (Thread t in tarefas) t.Start();
        foreach (Thread t in tarefas) t.Join();
        if (falha is not null) throw new IOException("leitura", falha);
        long[] tempos = [.. cada.SelectMany(x => x).Order()];
        double Micros(double parte) => tempos.Length == 0 ? 0 : tempos[(int)(parte * (tempos.Length - 1))] * 1e6 / Stopwatch.Frequency;
        return new PontoDaFila(fila, bloco, tempos.Length * 1000.0 / MedirMs, Micros(0.5), Micros(0.99));
    }

    /// <summary>Uma leitura atrás da outra, em pontos sorteados, até a hora de parar. Só contam as que começam depois de aquecer e acabam no prazo.</summary>
    private static List<long> Ler(string caminho, long tamanho, int bloco, long aquecido, long fim)
    {
        using SafeFileHandle arquivo = File.OpenHandle(caminho, FileMode.Open, FileAccess.Read, Todos, SemMemoria);
        // Sem a memória do Windows, o disco grava direto no destino, que precisa começar num múltiplo do setor.
        byte[] espaco = GC.AllocateUninitializedArray<byte>(bloco + Alinhamento, pinned: true);
        int sobra = (int)(Marshal.UnsafeAddrOfPinnedArrayElement(espaco, 0) % Alinhamento);
        Memory<byte> destino = espaco.AsMemory(sobra == 0 ? 0 : Alinhamento - sobra, bloco);
        var tempos = new List<long>(1 << 14);
        while (true)
        {
            long inicio = Stopwatch.GetTimestamp();
            if (inicio >= fim) return tempos;
            _ = RandomAccess.Read(arquivo, destino.Span, Random.Shared.NextInt64(tamanho / bloco) * bloco);
            long acabou = Stopwatch.GetTimestamp();
            if (inicio >= aquecido && acabou <= fim) tempos.Add(acabou - inicio);
        }
    }
}
