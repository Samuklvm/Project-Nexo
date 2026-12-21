using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Nexo.PrivilegeHost;

/*
 * O pipe \\.\pipe\NexoBroker: um cliente por vez, uma conversa por conexão. Só abrem o pipe o SYSTEM, administradores e
 * quem está com a sessão aberta neste PC (o SID de logon de cada um); pela rede e com permissão baixa, ninguém.
 */
internal sealed class Servico(Verbos verbos, ILogger<Servico> log) : BackgroundService
{
    internal const string Pipe = "NexoBroker";
    private const int MaxLinha = 256 * 1024;
    private static readonly TimeSpan PrazoDaConversa = TimeSpan.FromSeconds(10), ReverSessoes = TimeSpan.FromSeconds(5);

    protected override async Task ExecuteAsync(CancellationToken parar)
    {
        await Task.Yield();
        string aplicativo = Instalacao.Aplicativo();
        using ECDsa identidade = Instalacao.Identidade();
        while (!parar.IsCancellationRequested)
        {
            try { await UmCliente(aplicativo, identidade, parar); }
            catch (OperationCanceledException) when (parar.IsCancellationRequested) { return; }
            catch (Exception erro)
            {
                // Inclui "outro programa já tomou o nome do pipe": tenta de novo, sem dividir o nome com ele.
                log.LogWarning("pipe: {Erro}", erro.Message);
                await Task.Delay(1000, parar);
            }
        }
    }

    /// <summary>D: quem abre. S: rótulo médio, então um programa com permissão baixa (como uma aba de navegador) não escreve.</summary>
    internal static string Sddl(IEnumerable<string> logons) =>
        "D:P(D;;GA;;;NU)(A;;GA;;;SY)(A;;GRGW;;;BA)" + string.Concat(logons.Select(sid => $"(A;;GRGW;;;{sid})")) + "S:(ML;;NW;;;ME)";

    private async Task UmCliente(string aplicativo, ECDsa identidade, CancellationToken parar)
    {
        IReadOnlyList<string> logons = Nativo.LogonsAtivos();
        await using var pipe = new NamedPipeServerStream(PipeDirection.InOut, true, false, Nativo.CriarPipe(Pipe, Sddl(logons)));
        if (!await Esperar(pipe, logons, parar)) return; // alguém entrou ou saiu do Windows: refaz a lista de quem abre
        DateTime conectouEm = DateTime.UtcNow;
        using var prazo = CancellationTokenSource.CreateLinkedTokenSource(parar);
        prazo.CancelAfter(PrazoDaConversa);
        try { await Conversar(pipe, aplicativo, identidade, conectouEm, prazo); }
        catch (OperationCanceledException) when (!parar.IsCancellationRequested) { log.LogWarning("cliente calado: conexão fechada"); }
        catch (IOException) { /* o app fechou a conexão: fim normal */ }
        catch (Exception erro) { log.LogWarning("cliente recusado: {Erro}", erro.Message); }
    }

    private static async Task<bool> Esperar(NamedPipeServerStream pipe, IReadOnlyList<string> logons, CancellationToken parar)
    {
        using var desistir = CancellationTokenSource.CreateLinkedTokenSource(parar);
        Task conexao = pipe.WaitForConnectionAsync(desistir.Token);
        while (await Task.WhenAny(conexao, Task.Delay(ReverSessoes, parar)) != conexao)
        {
            parar.ThrowIfCancellationRequested();
            if (Nativo.LogonsAtivos().SequenceEqual(logons)) continue;
            desistir.Cancel();
            try { await conexao; return true; } // conectou bem na hora: atende
            catch (OperationCanceledException) { return false; }
        }
        await conexao;
        return true;
    }

    private async Task Conversar(NamedPipeServerStream pipe, string aplicativo, ECDsa identidade, DateTime conectouEm, CancellationTokenSource prazo)
    {
        var linhas = new Linhas(pipe, MaxLinha);
        string ola = await linhas.Ler(prazo.Token) ?? throw new FormatException("sem aperto de mão");
        using Cliente cliente = Cliente.Conferir(pipe, aplicativo, conectouEm);
        (Protocolo conversa, string resposta) = Protocolo.Aceitar(ola, identidade, Program.Versao);
        await linhas.Escrever(resposta, prazo.Token);
        while (await linhas.Ler(prazo.Token) is { } linha)
        {
            string corpo = conversa.Abrir(linha);
            if (!cliente.Vivo) throw new UnauthorizedAccessException("o processo do cliente já saiu");
            prazo.CancelAfter(Timeout.InfiniteTimeSpan); // o verbo leva o tempo que precisar; o relógio volta para a próxima linha
            JsonObject saida = await Task.Run(() => Executar(corpo), CancellationToken.None);
            prazo.CancelAfter(PrazoDaConversa);
            await linhas.Escrever(conversa.Fechar(saida.ToJsonString()), prazo.Token);
        }
    }

    private JsonObject Executar(string corpo)
    {
        try { return new JsonObject { ["ok"] = true, ["result"] = verbos.Executar(JsonNode.Parse(corpo)!.AsObject()) }; }
        catch (Exception erro)
        {
            log.LogWarning("pedido recusado: {Erro}", erro.Message);
            return new JsonObject { ["ok"] = false, ["error"] = erro.Message };
        }
    }
}

/// <summary>Linhas UTF-8 com teto de tamanho: um cliente não consegue encher a memória do serviço.</summary>
internal sealed class Linhas(Stream fluxo, int teto)
{
    private readonly MemoryStream _guardado = new();
    private readonly byte[] _pedaco = new byte[8192];

    public async Task<string?> Ler(CancellationToken token)
    {
        while (true)
        {
            byte[] tudo = _guardado.GetBuffer();
            int fim = Array.IndexOf(tudo, (byte)'\n', 0, (int)_guardado.Length);
            if (fim >= 0)
            {
                string linha = Encoding.UTF8.GetString(tudo, 0, fim);
                byte[] resto = tudo[(fim + 1)..(int)_guardado.Length];
                _guardado.SetLength(0);
                _guardado.Write(resto);
                return linha;
            }
            if (_guardado.Length > teto) throw new FormatException("mensagem grande demais");
            int lidos = await fluxo.ReadAsync(_pedaco, token);
            if (lidos == 0) return null;
            _guardado.Write(_pedaco, 0, lidos);
        }
    }

    public async Task Escrever(string linha, CancellationToken token)
    {
        await fluxo.WriteAsync(Encoding.UTF8.GetBytes(linha + "\n"), token);
        await fluxo.FlushAsync(token);
    }
}
