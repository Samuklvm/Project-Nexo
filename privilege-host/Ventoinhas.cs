using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Nexo.PrivilegeHost;

/*
 * As ventoinhas da placa de vídeo com um jogo aberto (v0.11.20, item 64). O giro posto à mão fica valendo até alguém o
 * devolver ou o PC reiniciar, então a volta ao controle da placa tem quatro caminhos, e nenhum depende do app:
 *  1. o jogo fecha: o app pede para devolver;
 *  2. o app caiu ou travou: sem pedido por 30 s, o serviço devolve;
 *  3. o serviço para, por qualquer motivo que ainda o deixe rodar código: devolve antes de sair;
 *  4. o serviço foi morto na hora: o Windows o abre de novo em 5 s (installer/servico.ps1), ele vê a marca e devolve.
 * As regras do giro estão em CuidadoDasVentoinhas.cs.
 */
internal static class Ventoinhas
{
    private const string Marca = "Ventoinhas"; // quando este Windows ligou, em segundos: só vale na mesma vez
    private static readonly TimeSpan Ronda = TimeSpan.FromSeconds(2), Prazo = TimeSpan.FromSeconds(30);
    private static readonly Lock Trava = new();
    private static Ligado? _atual;

    private sealed class Ligado(Nvml placas) : IDisposable
    {
        public readonly CuidadoDasVentoinhas Cuidado = new(placas);
        public long PedidoEm = Stopwatch.GetTimestamp();
        public Timer? Relogio;
        public void Dispose() { Relogio?.Dispose(); placas.Dispose(); }
    }

    /// <summary>{ on } → { ok, motivo, calor, giro }. motivo: null cuidando; senão, por que não.</summary>
    public static JsonObject Pedir(JsonObject args)
    {
        lock (Trava)
        {
            if ((bool?)args["on"] != true) return new JsonObject { ["ok"] = Encerrar(), ["motivo"] = "parado" };
            if (_atual is null && !Comecar(out string? motivo)) return new JsonObject { ["ok"] = true, ["motivo"] = motivo };
            _atual!.PedidoEm = Stopwatch.GetTimestamp();
            CuidadoDasVentoinhas c = _atual.Cuidado;
            return new JsonObject { ["ok"] = true, ["motivo"] = c.Motivo, ["calor"] = c.Calor, ["giro"] = c.Giro };
        }
    }

    /// <summary>Devolve tudo. false: o driver não confirmou, e o relógio segue tentando.</summary>
    public static bool Encerrar()
    {
        lock (Trava)
        {
            if (_atual is null) return true;
            return Tentar(() => _atual.Cuidado.Desistir("parado")) && Fechar();
        }
    }

    /// <summary>O serviço está saindo: algumas tentativas, sem segurar o desligamento do PC. A marca fica se o driver não confirmar.</summary>
    public static void Sair() { for (int i = 0; i < 3 && !Encerrar(); i++) Thread.Sleep(200); }

    /// <summary>O serviço foi morto com o giro na mão. Se o PC reiniciou no meio, a placa já voltou sozinha e nada é tocado.</summary>
    public static void DevolverSobras()
    {
        lock (Trava)
        {
            using RegistryKey? chave = Chave();
            if (chave?.GetValue(Marca) is not int quando) return;
            if (Math.Abs(quando - LigadoEm()) > 30) { chave.DeleteValue(Marca, false); return; }
            using Nvml? placas = Nvml.Abrir(out _);
            if (placas is null || placas.Todas().All(v => placas.Devolver(v))) chave.DeleteValue(Marca, false);
        }
    }

    private static bool Comecar(out string? motivo)
    {
        if (Nvml.Abrir(out motivo) is not { } placas) return false;
        _atual = new Ligado(placas);
        Marcar(true); // antes do primeiro giro: se o serviço cair no meio, a volta já está combinada
        _atual.Cuidado.Comecar();
        if (!_atual.Cuidado.Segurando) Marcar(false);
        Ligado deste = _atual;
        deste.Relogio = new Timer(_ => Rodar(deste), null, Ronda, Ronda);
        return true;
    }

    private static void Rodar(Ligado deste)
    {
        lock (Trava)
        {
            if (_atual != deste) return;
            bool vencido = Stopwatch.GetElapsedTime(deste.PedidoEm) > Prazo;
            bool foi = Tentar(() => { if (vencido) deste.Cuidado.Desistir("parado"); else deste.Cuidado.Rodada(); return true; });
            if (!foi) _ = Tentar(() => deste.Cuidado.Desistir("sem-leitura"));
            if (deste.Cuidado.Segurando) return;
            Marcar(false);
            if (vencido || deste.Cuidado.Motivo == "parado") Fechar(); // com outro motivo, fica para dizer ao app enquanto o jogo durar
        }
    }

    private static bool Fechar() { _atual?.Dispose(); _atual = null; Marcar(false); return true; }

    private static bool Tentar(Func<bool> acao) { try { return acao(); } catch (Exception erro) when (erro is not OutOfMemoryException) { return false; } }

    private static RegistryKey? Chave()
    {
        using RegistryKey hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        return hklm.OpenSubKey(Instalacao.Raiz, true);
    }

    private static void Marcar(bool ligar)
    {
        using RegistryKey? chave = Chave();
        if (ligar) chave?.SetValue(Marca, LigadoEm(), RegistryValueKind.DWord);
        else chave?.DeleteValue(Marca, false);
    }

    private static int LigadoEm() => (int)(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - Environment.TickCount64 / 1000);
}
