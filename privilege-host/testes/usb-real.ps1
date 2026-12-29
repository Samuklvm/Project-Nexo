# O reinício de um aparelho só (UsbReset.cs), num Windows de verdade. A máquina do CI não tem USB: o código é o mesmo do
# serviço, compilado aqui e usado num aparelho que ninguém usa nela, o mouse da máquina virtual.
$ErrorActionPreference = 'Stop'
$usos = Join-Path ([IO.Path]::GetTempPath()) 'UsosDoTeste.cs'
'global using System; global using System.Collections.Generic; global using System.Linq; global using System.Threading;' | Set-Content $usos
Add-Type -Path $usos, 'sensor-host/UsbTravado.cs', 'privilege-host/UsbReset.cs' -CompilerOptions '/nullable:enable' -IgnoreWarnings
$interno = [Reflection.BindingFlags]'Static, NonPublic, Public'
$reset = [AppDomain]::CurrentDomain.GetAssemblies() | ForEach-Object { $_.GetType('Nexo.PrivilegeHost.UsbReset') } | Where-Object { $_ }
$um = $reset.GetMethod('Um', $interno)

# O diário do Windows não anota todo reinício: um olho parado no aparelho vê a hora em que ele deixa de estar ligado.
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
using System.Threading;
public static class Olho
{
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)] private static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll")] private static extern int CM_Get_DevNode_Status(out uint status, out uint problem, uint node, uint flags);
    private static volatile bool aberto;
    private static Thread fio;
    public static int Olhadas, Parado;
    public static void Abrir(string id)
    {
        Olhadas = 0; Parado = 0; aberto = true;
        fio = new Thread(() =>
        {
            while (aberto)
            {
                Olhadas++;
                if (CM_Locate_DevNodeW(out uint no, id, 0) != 0 || CM_Get_DevNode_Status(out uint estado, out _, no, 0) != 0 || (estado & 8) == 0) Parado++; // DN_STARTED
            }
        }) { IsBackground = true };
        fio.Start();
    }
    public static void Fechar() { aberto = false; fio.Join(); }
}
'@

$alvos = @(Get-PnpDevice -PresentOnly -Status OK | Where-Object { $_.Class -in 'Mouse', 'Keyboard', 'HIDClass', 'Monitor' })
if (-not $alvos.Count) { 'sem um aparelho para testar'; Get-PnpDevice -PresentOnly | Format-Table Class, FriendlyName; exit 0 }
$reiniciados = 0
foreach ($alvo in $alvos) {
  [Olho]::Abrir([string]$alvo.InstanceId)
  Start-Sleep -Milliseconds 200
  $aceito = $um.Invoke($null, @([string]$alvo.InstanceId))
  Start-Sleep -Seconds 3
  [Olho]::Fechar()
  $depois = Get-PnpDevice -InstanceId $alvo.InstanceId
  "$($alvo.Class) $($alvo.FriendlyName): aceito=$aceito parado=$([Olho]::Parado) de $([Olho]::Olhadas) depois=$($depois.Status) $($depois.Problem)"
  if ($depois.Status -ne 'OK') { throw "O aparelho não voltou: $($depois.Status)" }
  if ($aceito -and [Olho]::Parado -gt 0) { $reiniciados++ }
}
if (-not $reiniciados) { throw 'Nenhum aparelho parou e voltou.' }
if ($um.Invoke($null, @('USB\NAO_EXISTE\0'))) { throw 'Um aparelho que não existe não pode dar certo.' }
$todos = $reset.GetMethod('Todos', $interno).Invoke($null, @()).ToJsonString()
"todos: $todos"
if ($todos -ne '{"ok":true,"tentados":0,"voltaram":0}') { throw 'Sem USB travado, nada deveria ser tentado.' }
