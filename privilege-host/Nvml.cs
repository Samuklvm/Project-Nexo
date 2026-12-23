using System.Runtime.InteropServices;
using System.Text;

namespace Nexo.PrivilegeHost;

/// <summary>A biblioteca do driver da NVIDIA (nvml.dll, só a de System32). Ela não vem com o Nexo: sem placa NVIDIA, não existe.</summary>
internal sealed class Nvml : IVentoinhas, IDisposable
{
    private const string Dll = "nvml.dll";
    private const uint Automatico = 0, Manual = 1, DaPlaca = 0; // NVML_FAN_POLICY_*, NVML_TEMPERATURE_GPU
    /// <summary>Antes dele o driver aceita o giro e nem sempre o devolve.</summary>
    private static readonly Version MenorDriver = new(555, 85);
    private readonly List<nint> _placas = [];
    private readonly List<uint> _ventoinhas = [];

    /// <summary>null e o motivo (sem-nvidia, driver-antigo) quando não dá.</summary>
    public static Nvml? Abrir(out string? motivo)
    {
        motivo = "sem-nvidia";
        try { if (nvmlInit_v2() != 0) return null; }
        catch (Exception erro) when (erro is DllNotFoundException or EntryPointNotFoundException or BadImageFormatException) { return null; }
        var aberta = new Nvml();
        try
        {
            byte[] texto = new byte[80];
            bool lida = nvmlSystemGetDriverVersion(texto, (uint)texto.Length) == 0 && Version.TryParse(Encoding.ASCII.GetString(texto).TrimEnd('\0'), out Version? versao) && versao >= MenorDriver;
            if (!lida) motivo = "driver-antigo";
            else if (aberta.Listar()) { motivo = null; return aberta; }
        }
        catch (EntryPointNotFoundException) { motivo = "driver-antigo"; }
        aberta.Dispose();
        return null;
    }

    private bool Listar()
    {
        if (nvmlDeviceGetCount_v2(out uint total) != 0) return false;
        for (uint i = 0; i < total; i++)
        {
            if (nvmlDeviceGetHandleByIndex_v2(i, out nint placa) != 0) continue;
            _placas.Add(placa);
            // Num notebook quem manda nas ventoinhas é a placa-mãe, e o driver responde zero.
            _ventoinhas.Add(nvmlDeviceGetNumFans(placa, out uint n) == 0 ? n : 0);
        }
        return _placas.Count > 0;
    }

    public IReadOnlyList<Ventoinha> Todas() => [.. _ventoinhas.SelectMany((n, placa) => Enumerable.Range(0, (int)n).Select(i => new Ventoinha((uint)placa, (uint)i)))];
    public int? Calor(uint placa) => nvmlDeviceGetTemperature(_placas[(int)placa], DaPlaca, out uint graus) == 0 && graus is > 0 and < 130 ? (int)graus : null;
    public (int Min, int Max)? Faixa(uint placa) => nvmlDeviceGetMinMaxFanSpeed(_placas[(int)placa], out uint min, out uint max) == 0 && min <= max && max is > 0 and <= 100 ? ((int)min, (int)max) : null;
    public bool Por(Ventoinha v, int porcento) => nvmlDeviceSetFanSpeed_v2(_placas[(int)v.Placa], v.Numero, (uint)Math.Clamp(porcento, CuidadoDasVentoinhas.Minimo, 100)) == 0;

    public (bool Manual, int Alvo)? Ler(Ventoinha v)
    {
        nint placa = _placas[(int)v.Placa];
        return nvmlDeviceGetFanControlPolicy_v2(placa, v.Numero, out uint modo) == 0 && nvmlDeviceGetTargetFanSpeed(placa, v.Numero, out uint alvo) == 0 ? (modo == Manual, (int)alvo) : null;
    }

    /// <summary>Os dois pedidos, porque há relato de driver em que o segundo sozinho deixa a ventoinha parada no último giro.</summary>
    public bool Devolver(Ventoinha v)
    {
        nint placa = _placas[(int)v.Placa];
        _ = nvmlDeviceSetFanControlPolicy(placa, v.Numero, Automatico);
        _ = nvmlDeviceSetDefaultFanSpeed_v2(placa, v.Numero);
        return nvmlDeviceGetFanControlPolicy_v2(placa, v.Numero, out uint modo) == 0 && modo == Automatico;
    }

    public void Dispose() => _ = nvmlShutdown();

    private const DllImportSearchPath SoSystem32 = DllImportSearchPath.System32;
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlInit_v2();
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlShutdown();
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlSystemGetDriverVersion([Out] byte[] version, uint length);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetCount_v2(out uint count);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetHandleByIndex_v2(uint index, out nint device);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetNumFans(nint device, out uint fans);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetTemperature(nint device, uint sensor, out uint degrees);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetMinMaxFanSpeed(nint device, out uint min, out uint max);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetTargetFanSpeed(nint device, uint fan, out uint speed);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceGetFanControlPolicy_v2(nint device, uint fan, out uint policy);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceSetFanControlPolicy(nint device, uint fan, uint policy);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceSetFanSpeed_v2(nint device, uint fan, uint speed);
    [DllImport(Dll, ExactSpelling = true), DefaultDllImportSearchPaths(SoSystem32)] private static extern int nvmlDeviceSetDefaultFanSpeed_v2(nint device, uint fan);
}
