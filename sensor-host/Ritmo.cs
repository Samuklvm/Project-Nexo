namespace Nexo.SensorHost;

/*
 * A sonda se segura sozinha (0.11.20, item 40): se olhar o PC custa mais que 0,5% do processador, ela olha menos vezes.
 * A mesma regra e os mesmos números de src/ritmo-da-sonda.js.
 */
internal sealed class Ritmo
{
    private const double Teto = 0.5, Folga = 0.2, Peso = 0.3;
    private static readonly int[] Passos = [4, 6, 10];
    private double _media;
    private int _passo;

    /// <summary>Quanto esta leitura custou, em % do processador inteiro; devolve quanto esperar até a próxima.</summary>
    public TimeSpan Anotar(double custo)
    {
        if (double.IsFinite(custo) && custo >= 0)
        {
            _media += Peso * (custo - _media);
            if (_media > Teto && _passo < Passos.Length - 1) { _passo++; _media = Teto / 2; }
            else if (_media < Folga && _passo > 0) { _passo--; _media = Teto / 2; }
        }
        return TimeSpan.FromSeconds(Passos[_passo]);
    }
}
