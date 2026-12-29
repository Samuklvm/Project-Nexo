using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/// <summary>O que decide se o modo de energia pode subir. Modo: null se este Windows não disse.</summary>
internal sealed record Energia(bool Tomada, bool Economia, bool Equilibrado, Guid? Modo);

/*
 * O modo de energia do Windows (o controle "Melhor desempenho" das Configurações) enquanto o jogo está aberto (0.11.20,
 * item 62). O modo de antes é anotado no Registro da pessoa ANTES da troca: se o Nexo cair no meio, o próximo coletor
 * devolve. Quem trocar de modo durante o jogo manda: aqui só se desfaz o que o Nexo fez.
 */
internal static class ModoDeEnergia
{
    private const string Nome = "ModoDeEnergia";
    private static readonly Guid Economia = new("550e8400-e29b-41d4-a716-446655440000"); // GUID_ENERGY_SAVER_STATUS, Windows 11 24H2
    private static readonly Guid SemGrupo = new("fea3413e-7e05-4911-9a71-700331f1c294"), TipoDoPlano = new("245d8541-3943-4422-b025-13a784f679b7");
    private const uint PlanoEquilibrado = 2;
    private delegate uint LerModo(out Guid modo);
    private delegate uint TrocarModo(in Guid modo);
    private delegate uint Aviso(nint contexto, uint tipo, nint dado);

    // No Windows 11, o par documentado, que só vale na tomada. Antes dele, o que o próprio controle da barra usa.
    private static readonly (LerModo Ler, TrocarModo Trocar)? Funcoes =
        Par("PowerGetUserConfiguredACPowerMode", "PowerSetUserConfiguredACPowerMode") ?? Par("PowerGetActualOverlayScheme", "PowerSetActiveOverlayScheme");

    public static Energia Agora()
    {
        bool lido = GetSystemPowerStatus(out Estado estado);
        return new Energia(lido && estado.Tomada == 1, !lido || estado.Economia == 1 || EconomiaDoWindows11(), Equilibrado(), Ler());
    }

    public static bool Trocar(Guid novo)
    {
        if (Ler() is not { } antes || Funcoes is null) return false;
        if (antes == novo) return false;
        Anotado.Gravar(Nome, $"{antes}|{novo}");
        if (Por(novo)) return true;
        Anotado.Gravar(Nome, "");
        return false;
    }

    /// <summary>Só troca, sem anotar nada: quem pediu guarda o modo de antes (electron/perf/silencio.cjs).</summary>
    public static bool Por(Guid novo) => Funcoes is { } funcoes && funcoes.Trocar(novo) == 0 && Ler() == novo;

    /// <summary>Volta ao modo de antes, se ainda vale o que o Nexo pôs. Sem anotação, não faz nada.</summary>
    public static bool Devolver()
    {
        string[] partes = Anotado.Ler(Nome).Split('|');
        if (partes.Length != 2 || !Guid.TryParse(partes[0], out Guid antes) || !Guid.TryParse(partes[1], out Guid novo)) return false;
        bool nosso = Ler() == novo;
        if (nosso && Funcoes?.Trocar(antes) != 0) return false; // fica anotado: o próximo coletor tenta de novo
        Anotado.Gravar(Nome, "");
        return nosso;
    }

    private static Guid? Ler() => Funcoes is { } funcoes && funcoes.Ler(out Guid modo) == 0 ? modo : null;

    private static (LerModo, TrocarModo)? Par(string ler, string trocar) =>
        NativeLibrary.TryLoad("powrprof.dll", typeof(ModoDeEnergia).Assembly, DllImportSearchPath.System32, out nint dll) && NativeLibrary.TryGetExport(dll, ler, out nint a) && NativeLibrary.TryGetExport(dll, trocar, out nint b)
            ? (Marshal.GetDelegateForFunctionPointer<LerModo>(a), Marshal.GetDelegateForFunctionPointer<TrocarModo>(b)) : null;

    /// <summary>O modo de energia só existe no plano Equilibrado e nas cópias dele.</summary>
    private static bool Equilibrado()
    {
        if (PowerGetActiveScheme(0, out nint onde) != 0) return false;
        try { return PowerReadACValueIndex(0, onde, SemGrupo, TipoDoPlano, out uint tipo) == 0 && tipo == PlanoEquilibrado; }
        finally { _ = LocalFree(onde); }
    }

    /// <summary>A "Economia de energia" do Windows 11 24H2 também liga na tomada. O Windows conta o valor de agora assim que alguém passa a ouvir.</summary>
    private static bool EconomiaDoWindows11()
    {
        using var chegou = new ManualResetEventSlim();
        int valor = 0;
        Aviso aviso = (_, _, dado) =>
        {
            const int Tamanho = 16, Valor = 20; // POWERBROADCAST_SETTING: identificador, tamanho e o valor
            if (dado != 0 && Marshal.ReadInt32(dado, Tamanho) >= 4) Volatile.Write(ref valor, Marshal.ReadInt32(dado, Valor));
            chegou.Set();
            return 0;
        };
        var ouvinte = new Ouvinte { Funcao = Marshal.GetFunctionPointerForDelegate(aviso) };
        const uint PorFuncao = 2;
        if (PowerSettingRegisterNotification(Economia, PorFuncao, ref ouvinte, out nint registro) != 0) return false;
        _ = chegou.Wait(200);
        _ = PowerSettingUnregisterNotification(registro); // espera um aviso em andamento acabar
        GC.KeepAlive(aviso);
        return Volatile.Read(ref valor) != 0;
    }

    [StructLayout(LayoutKind.Sequential)] private struct Estado { public byte Tomada, Bateria, Carga, Economia; public int Resta, Cheia; }
    [StructLayout(LayoutKind.Sequential)] private struct Ouvinte { public nint Funcao, Contexto; }

    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern bool GetSystemPowerStatus(out Estado state);
    [DllImport("kernel32.dll", ExactSpelling = true)] private static extern nint LocalFree(nint memory);
    [DllImport("powrprof.dll", ExactSpelling = true)] private static extern uint PowerGetActiveScheme(nint root, out nint scheme);
    [DllImport("powrprof.dll", ExactSpelling = true)] private static extern uint PowerReadACValueIndex(nint root, nint scheme, in Guid group, in Guid setting, out uint value);
    [DllImport("powrprof.dll", ExactSpelling = true)] private static extern uint PowerSettingRegisterNotification(in Guid setting, uint flags, ref Ouvinte recipient, out nint handle);
    [DllImport("powrprof.dll", ExactSpelling = true)] private static extern uint PowerSettingUnregisterNotification(nint handle);
}
