using System.Security.Principal;
using System.Text.Json;
using LibreHardwareMonitor.Hardware;

namespace Nexo.SensorHost;

/** Abre o LibreHardwareMonitor uma vez e devolve leituras (com um pequeno cache), em JSON ou só os números. */
internal sealed class SensorReader : IDisposable
{
    private readonly string _source;
    private readonly object _gate = new();
    private Computer? _computer;
    private SensorSnapshot? _leitura;
    private byte[]? _json;
    private DateTime _lidaEm = DateTime.MinValue;

    public SensorReader(string source) => _source = source;

    /// <summary>
    /// Uma leitura de todos os sensores (reaproveitada por até 0,9 s; um erro vira uma leitura com status "error"). Quem já
    /// tem o mapa destes sensores recebe só os números; os outros, o JSON inteiro numa linha.
    /// </summary>
    public byte[] Read(uint mapaDeQuemPede)
    {
        lock (_gate)
        {
            if (_leitura is null || DateTime.UtcNow - _lidaEm >= TimeSpan.FromMilliseconds(900))
            {
                try
                {
                    _computer ??= Open();
                    _leitura = CreateSnapshot(_computer);
                }
                catch (Exception error)
                {
                    _leitura = new SensorSnapshot("error", _source, RunningElevated(), DateTimeOffset.UtcNow, [], 0, [new SensorIssue("Coletor", CleanError(error.Message))]);
                }
                _leitura = _leitura with { Mapa = CanalBinario.Mapa(_leitura) };
                _json = null;
                _lidaEm = DateTime.UtcNow;
            }
            if (mapaDeQuemPede != 0 && mapaDeQuemPede == _leitura.Mapa) return CanalBinario.Quadro(_leitura);
            return _json ??= [.. JsonSerializer.SerializeToUtf8Bytes(_leitura, Program.JsonOptions), (byte)'\n'];
        }
    }

    private static Computer Open()
    {
        var computer = new Computer
        {
            IsCpuEnabled = true, IsGpuEnabled = true, IsMemoryEnabled = true, IsMotherboardEnabled = true,
            IsStorageEnabled = true, IsNetworkEnabled = true, IsBatteryEnabled = true, IsPsuEnabled = true,
            IsPowerMonitorEnabled = true, IsControllerEnabled = true
        };
        try { computer.Open(); return computer; }
        catch { computer.Close(); throw; }
    }

    /// <summary>Se o coletor roda como administrador ou sistema (sem isso, parte dos sensores fica sem acesso).</summary>
    private static bool RunningElevated()
    {
        using WindowsIdentity identity = WindowsIdentity.GetCurrent();
        return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator) || identity.IsSystem;
    }

    private SensorSnapshot CreateSnapshot(Computer computer)
    {
        var devices = new List<HardwareEntry>();
        var issues = new List<SensorIssue>();
        foreach (IHardware hardware in computer.Hardware) ReadHardware(hardware, [], devices, issues);
        return new SensorSnapshot("ready", _source, RunningElevated(), DateTimeOffset.UtcNow, devices, devices.Sum(device => device.Sensors.Count), issues);
    }

    /// <summary>Lê um componente e os subcomponentes dele; uma falha num componente vira um aviso e não para os outros.</summary>
    private static void ReadHardware(IHardware hardware, IReadOnlyList<string> parentPath, ICollection<HardwareEntry> devices, ICollection<SensorIssue> issues)
    {
        string safeName = CleanName(hardware.Name);
        string[] path = [.. parentPath, safeName];
        try
        {
            hardware.Update();
            var sensors = hardware.Sensors.Select(sensor => new SensorEntry(CleanName(sensor.Name), sensor.SensorType.ToString(),
                Finite(sensor.Value), Finite(sensor.Min), Finite(sensor.Max), UnitFor(sensor.SensorType), sensor.IsDefaultHidden)).ToList();
            devices.Add(new HardwareEntry(safeName, hardware.HardwareType.ToString(), string.Join(" › ", path), sensors));
        }
        catch (Exception error) { issues.Add(new SensorIssue(safeName, CleanError(error.Message))); }
        foreach (IHardware child in hardware.SubHardware) ReadHardware(child, path, devices, issues);
    }

    private static float? Finite(float? value) => value is { } number && float.IsFinite(number) ? number : null;

    private static string UnitFor(SensorType type) => type switch
    {
        SensorType.Temperature => "°C", SensorType.Voltage => "V", SensorType.Current => "A", SensorType.Power => "W",
        SensorType.Clock => "MHz", SensorType.Frequency => "Hz",
        SensorType.Load or SensorType.Control or SensorType.Level or SensorType.Humidity => "%",
        SensorType.Fan => "RPM", SensorType.Flow => "L/h", SensorType.Data => "GB", SensorType.SmallData => "MB", SensorType.Throughput => "B/s",
        SensorType.TimeSpan => "s", SensorType.Timing => "ns", SensorType.Energy => "mWh", SensorType.Noise => "dBA",
        SensorType.Conductivity => "µS/cm", _ => ""
    };

    private static string CleanName(string? value)
    {
        string cleaned = (value ?? "Hardware").Replace('\r', ' ').Replace('\n', ' ').Trim();
        return cleaned.Length > 120 ? cleaned[..120] : cleaned;
    }

    private static string CleanError(string? value)
    {
        string cleaned = (value ?? "Falha ao ler sensor").Replace('\r', ' ').Replace('\n', ' ').Trim();
        return cleaned.Length > 180 ? cleaned[..180] : cleaned;
    }

    public void Dispose() { lock (_gate) { _computer?.Close(); _computer = null; } }
}

/// <summary>Mapa: a impressão digital de tudo que não é número (CanalBinario.cs).</summary>
internal sealed record SensorSnapshot(string Status, string Source, bool Elevated, DateTimeOffset CollectedAt,
    IReadOnlyList<HardwareEntry> Devices, int SensorCount, IReadOnlyList<SensorIssue> Issues, uint Mapa = 0);
internal sealed record HardwareEntry(string Name, string Type, string Path, IReadOnlyList<SensorEntry> Sensors);
internal sealed record SensorEntry(string Name, string Type, float? Value, float? Min, float? Max, string Unit, bool Advanced);
internal sealed record SensorIssue(string Device, string Message);
