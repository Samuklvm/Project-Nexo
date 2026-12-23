namespace Nexo.SensorHost;

/// <summary>Um anti-cheat aberto agora, só pelo nome do processo. Com ele, o coletor não pergunta nada nem mexe no jogo.</summary>
internal static class AntiCheats
{
    // Os mesmos nomes de electron/detect/anticheat.cjs (tests/win-events.test.cjs confere).
    private static readonly HashSet<string> Nomes = new(StringComparer.OrdinalIgnoreCase)
    {
        "vgc", "vgtray", "easyanticheat", "easyanticheat_eos", "start_protected_game", "beservice", "beservice_x64", "faceit", "faceitclient", "faceitservice", "randgrid"
    };

    public static bool Aberto(IEnumerable<Processo> processos) => processos.Any(p => Nomes.Contains(p.Name));
}
