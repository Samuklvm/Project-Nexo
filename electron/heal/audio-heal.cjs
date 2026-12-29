/*
 * Consertos · o som que parou (0.11.21, A8). Sempre a pedido da pessoa.
 *  - Windows: os dois serviços do som (AudioEndpointBuilder e Audiosrv), reiniciados pelo serviço de ajustes ou com a permissão
 *    do Windows. Um serviço desativado de propósito continua desativado.
 *  - Linux: PipeWire e WirePlumber da pessoa, sem senha. A caixa de som e o microfone escolhidos voltam pelo nome do aparelho
 *    (node.name): o número muda a cada vez que o PipeWire abre.
 *
 * createSom({ platform, … }) → {
 *   ler()              → { servico: 'ok' | 'parado' | 'desativado' | null, microfone: avaliar(…) }
 *   reiniciar()        → { ok, motivo?: 'recusou' | 'desativado' | 'falhou' | 'sem-aparelho' }
 *   usarMicrofone(id)  → true quando ele virou o padrão
 * }
 */
'use strict';

const Fone = require('./bt-stereo-guard.cjs');

const UNIDADES = ['wireplumber', 'pipewire', 'pipewire-pulse'];
const ESPERA_MS = 500;
const TENTATIVAS = 20;
const PRAZO_MS = 120000;
const NOME = /^[\w.:\-+@ ]{1,200}$/;

const reiniciarSomBody = () => String.raw`
$r = @{ ok = $false; desativados = @() }
try {
  $servicos = 'AudioEndpointBuilder', 'Audiosrv' | ForEach-Object { Get-Service -Name $_ }
  $r.desativados = @($servicos | Where-Object { $_.StartType -eq 'Disabled' } | ForEach-Object { $_.Name })
  if ($r.desativados.Count -eq 0) {
    Stop-Service -Name 'Audiosrv' -Force -ErrorAction SilentlyContinue
    Restart-Service -Name 'AudioEndpointBuilder' -Force
    Start-Service -Name 'Audiosrv'
    $r.ok = (Get-Service -Name 'Audiosrv').Status -eq 'Running'
  }
} catch { }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`;

function createSomWindows({ coletor, elevate }) {
  const pedir = async (args) => { try { return JSON.parse(await coletor(['--mics', ...args])); } catch { return null; } };
  return {
    async ler() {
      const lido = await pedir([]);
      const servicos = lido?.servicos || [];
      const servico = !servicos.length ? null : servicos.some((s) => s.desativado) ? 'desativado' : servicos.every((s) => s.rodando) ? 'ok' : 'parado';
      return { servico, microfone: Fone.avaliar(Fone.doWindows(lido?.agora)) };
    },
    async reiniciar() {
      const answer = await elevate('audio-restart', {}, { timeout: PRAZO_MS });
      if (answer.declined) return { ok: false, motivo: 'recusou' };
      if (answer.result?.ok === true) return { ok: true };
      return { ok: false, motivo: answer.result?.desativados?.length ? 'desativado' : 'falhou' };
    },
    usarMicrofone: async (id) => (await pedir([id]))?.trocou === true
  };
}

function createSomLinux({ run, ferramenta, estadoDoWireplumber = async () => ({}), esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  async function objetos() {
    const pwDump = ferramenta('pw-dump');
    if (!pwDump) return null;
    try { return JSON.parse((await run(pwDump, [], 8000)).stdout); } catch { return null; }
  }
  const systemctl = (...args) => run(ferramenta('systemctl'), ['--user', ...args], 15000);
  async function escolher(lado, nome) {
    if (!NOME.test(nome)) return false;
    return (await run(ferramenta('pw-metadata'), ['0', `default.configured.audio.${lado}`, JSON.stringify({ name: nome }), 'Spa:String:JSON'], 5000)).code === 0;
  }

  /** Devolve o que a pessoa tinha escolhido, quando o aparelho voltar. Um que sumiu de vez (desligado) não segura o resto. */
  async function devolver(antes) {
    for (let vez = 0; vez < TENTATIVAS; vez += 1) {
      await esperar(ESPERA_MS);
      const agora = await objetos();
      const nomes = new Set((agora || []).map((o) => o?.info?.props?.['node.name']).filter(Boolean));
      const faltam = Object.entries(antes).filter(([, nome]) => nome && !nomes.has(nome));
      if (!nomes.size || (faltam.length && vez < TENTATIVAS - 1)) continue;
      const { escolhido } = Fone.padraoDo(agora);
      for (const [lado, nome] of Object.entries(antes)) if (nome && nomes.has(nome) && escolhido[lado] !== nome) await escolher(lado, nome);
      return !faltam.length;
    }
    return null; // o PipeWire não voltou
  }

  return {
    async ler() {
      if (!ferramenta('systemctl') || !ferramenta('pw-dump')) return { servico: null, microfone: Fone.avaliar(null) };
      const estado = async (unidade) => String((await systemctl('is-active', unidade)).stdout).trim();
      const [pipewire, wireplumber] = await Promise.all([estado('pipewire'), estado('wireplumber')]);
      // Sem o PipeWire como serviço da pessoa (PulseAudio, outra distribuição), o Nexo não opina.
      const conhecido = ['active', 'failed', 'activating'].includes(pipewire);
      const servico = !conhecido ? null : pipewire === 'active' && wireplumber !== 'failed' ? 'ok' : 'parado';
      return { servico, microfone: Fone.avaliar(Fone.doLinux(await objetos())) };
    },
    async reiniciar() {
      const lido = await objetos();
      const antes = lido ? Fone.padraoDo(lido).escolhido : await estadoDoWireplumber();
      await systemctl('reset-failed', ...UNIDADES);
      const { code } = await systemctl('restart', ...UNIDADES);
      if (code !== 0) return { ok: false, motivo: 'falhou' };
      const voltou = await devolver(antes);
      if (voltou === null) return { ok: false, motivo: 'falhou' };
      return voltou ? { ok: true } : { ok: false, motivo: 'sem-aparelho' };
    },
    usarMicrofone: (id) => escolher('source', String(id))
  };
}

/** O que o WirePlumber guardou no disco, para quando o PipeWire já caiu e não responde: { sink, source }. */
function lerEstadoDoWireplumber(texto) {
  const nome = (lado) => new RegExp(`^default\\.configured\\.audio\\.${lado}=(.+)$`, 'm').exec(texto)?.[1].trim() ?? null;
  return { sink: nome('sink'), source: nome('source') };
}

module.exports = { createSomLinux, createSomWindows, lerEstadoDoWireplumber, reiniciarSomBody };
