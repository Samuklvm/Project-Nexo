using System.Runtime.InteropServices;

namespace Nexo.SensorHost;

/*
 * De quem são as janelas que a pessoa pode estar vendo agora. Fica de fora a minimizada, a que está em outra área de
 * trabalho e a que está atrás de um programa em tela cheia no mesmo monitor. Na dúvida, a janela conta como à vista.
 */
internal static class JanelasAVista
{
    private const int Escondida = 14; // DWMWA_CLOAKED: outra área de trabalho ou app suspenso

    public static HashSet<int> Donos()
    {
        var donos = new HashSet<int>();
        nint frente = PrimeiroPlano.JanelaDaFrente();
        // A área de trabalho também cobre o monitor inteiro, mas fica atrás das janelas.
        bool cobre = frente != 0 && PrimeiroPlano.TelaCheia(frente) && Dono(frente) != Dono(GetShellWindow());
        nint monitor = cobre ? PrimeiroPlano.Monitor(frente) : 0;
        _ = EnumWindows((janela, _) =>
        {
            if (IsWindowVisible(janela) && !IsIconic(janela) && !Oculta(janela) && (janela == frente || !cobre || PrimeiroPlano.Monitor(janela) != monitor)) donos.Add(Dono(janela));
            return true;
        }, 0);
        return donos;
    }

    private static int Dono(nint janela)
    {
        if (janela == 0) return 0;
        _ = GetWindowThreadProcessId(janela, out uint pid);
        return (int)pid;
    }

    private static bool Oculta(nint janela) => DwmGetWindowAttribute(janela, Escondida, out int motivo, sizeof(int)) == 0 && motivo != 0;

    private delegate bool Cada(nint janela, nint nada);

    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool EnumWindows(Cada cada, nint nada);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool IsWindowVisible(nint janela);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern bool IsIconic(nint janela);
    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint GetShellWindow();
    [DllImport("user32.dll", ExactSpelling = true)] private static extern uint GetWindowThreadProcessId(nint janela, out uint pid);
    [DllImport("dwmapi.dll", ExactSpelling = true)] private static extern int DwmGetWindowAttribute(nint janela, int qual, out int valor, int tamanho);
}
