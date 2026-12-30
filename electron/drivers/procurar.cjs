/*
 * "Procurar de novo" (v0.11.21, item 73): pede ao Windows que olhe outra vez todas as peças ligadas, como o "Verificar se há
 * alterações de hardware" do Gerenciador de Dispositivos. Peça com erro ou sem driver às vezes volta só com isso.
 *
 *   createProcurar({ elevate, jogo }) → { procurar() → { ok, motivo?: 'jogo' | 'recusou' | 'falhou' } }
 */
'use strict';

const PRAZO_MS = 120000;

/** O Windows responde antes de terminar de ligar as peças que achou: a espera deixa a leitura seguinte ver o resultado. */
const procurarBody = () => String.raw`
$r = @{ ok = $false; code = $null }
try {
  $p = Start-Process -FilePath "$env:SystemRoot\System32\pnputil.exe" -ArgumentList '/scan-devices' -Wait -PassThru -WindowStyle Hidden
  $r.code = $p.ExitCode
  $r.ok = $p.ExitCode -eq 0
  if ($r.ok) { Start-Sleep -Seconds 4 }
} catch { }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`;

function createProcurar({ elevate, jogo }) {
  return {
    async procurar() {
      if (jogo()) return { ok: false, motivo: 'jogo' }; // uma peça que volta pode tirar o jogo da tela cheia
      const { declined, result } = await elevate('driver-scan', {}, { timeout: PRAZO_MS });
      if (declined) return { ok: false, motivo: 'recusou' };
      return result?.ok === true ? { ok: true } : { ok: false, motivo: 'falhou' };
    }
  };
}

module.exports = { createProcurar, procurarBody };
