/*
 * Sondagem das lacunas L1 a L4 do roteiro (v0.11.20, item 33): o que a documentação pública não responde e só um PC de
 * verdade conta. Só lê, não muda nada, e diz "não medido" com o motivo em vez de preencher com estimativa.
 *
 *   node scripts/bench-lacunas.cjs [--json]                          o que este PC responde sozinho (L1, L3 e L4)
 *   type com.csv sem.csv | node scripts/bench-lacunas.cjs --csv      L2: capturas do PresentMon, com e sem Reflex (no Linux, cat)
 *
 *   L1  Windows: cada fonte de eventos que o Nexo liga existe aqui, com os eventos que ele espera? E a do desvio de interrupções?
 *   L2  A coluna do clique até a tela do PresentMon é estável o bastante para virar causa?
 *   L3  Linux: os campos dos quatro pontos de medição neste núcleo, o sched_ext, e quantos avisos o bpftrace perde
 *   L4  Que anti-cheats estão aqui, e rodando? O Nexo só olha serviços e processos: não testa nada contra eles.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { systemTool, linuxTool } = require('../electron/system-path.cjs');
const anticheat = require('../electron/detect/anticheat.cjs');
const { ROTEIRO } = require('../electron/linux/profundo.cjs');

/** As mesmas fontes e os mesmos eventos de privilege-host/VigiaDeTravadas.cs (o teste compara os dois). */
const FONTES = Object.freeze({
  '9e9bba3c-2e38-40cb-99f4-9e8281425164': [24, 172],
  'ae4bd3be-f36f-45b6-8d21-bdd6fb832853': [26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 41, 44, 48, 49, 142],
  '5d8087dd-3a9b-4f56-90df-49196cdc4f11': [63, 64],
  '802ec45a-1e99-4b83-9920-87c98277ba9d': [370],
  '0f67e49f-fe51-4e9f-b490-6f2948cc6027': [37],
  'c26c4f3c-3f66-4e99-8f8a-39405cfed220': [1, 17, 18, 19, 46, 47]
});
/** As que o roteiro cita sem GUID completo ou sem máscara: aqui saem do próprio Windows. */
const SEM_DOCUMENTO = Object.freeze(['Microsoft-Windows-Kernel-Interrupt-Steering', 'Microsoft-Windows-Kernel-Processor-Power', 'Microsoft-Windows-WHEA-Logger', 'Microsoft-Windows-DxgKrnl', 'Microsoft-Windows-Kernel-Disk', 'Microsoft-Windows-Kernel-Memory']);
const PONTOS = Object.freeze(['sched/sched_switch', 'irq/irq_handler_entry', 'block/block_rq_issue', 'oom/mark_victim']);
const RASTROS = '/sys/kernel/tracing/events';
const BPF_MS = 10000;
/** Abaixo disso a coluna do clique não serve de prova: poucos cliques, ou espalhados demais em volta do meio. */
const CLIQUE = Object.freeze({ minimo: 30, espalho: 0.5 });

const medido = (dados) => ({ medido: true, ...dados });
const naoMedido = (motivo) => ({ medido: false, motivo });
const correr = (exe, args, timeout = 120000) => new Promise((ok) => {
  execFile(exe, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (erro, saida, avisos) => ok({ erro, saida: String(saida), avisos: String(avisos) }));
});

/* ---------- Windows ---------- */

const PS_FONTES = `
$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$raiz = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WINEVT\\Publishers'
$nomes = @(${SEM_DOCUMENTO.map((n) => `'${n}'`).join(',')}); $guids = @(${Object.keys(FONTES).map((g) => `'{${g}}'`).join(',')})
$lista = foreach ($chave in Get-ChildItem $raiz) {
  $nome = [string]$chave.GetValue(''); if (($guids -notcontains $chave.PSChildName) -and ($nomes -notcontains $nome)) { continue }
  try { $f = [Diagnostics.Eventing.Reader.ProviderMetadata]::new($nome)
    @{ guid = $chave.PSChildName.Trim('{}').ToLower(); nome = $nome; eventos = @($f.Events | ForEach-Object { [int]($_.Id -band 0xffff) } | Sort-Object -Unique); chaves = @($f.Keywords | ForEach-Object { @{ nome = $_.Name; valor = '0x{0:x}' -f $_.Value } }) }
  } catch { @{ guid = $chave.PSChildName.Trim('{}').ToLower(); nome = $nome; eventos = @(); chaves = @(); fechada = $true } }
}
ConvertTo-Json -Compress -Depth 5 @{ fontes = @($lista) }`;
const PS_GUARDAS = `
$ErrorActionPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
ConvertTo-Json -Compress -Depth 4 @{
  servicos = @(Get-Service -Name @(${anticheat.NOMES_SERVICO.map((n) => `'${n}'`).join(',')}) | ForEach-Object { @{ nome = $_.Name; estado = [string]$_.Status } })
  drivers = @(Get-CimInstance Win32_SystemDriver -Filter "${anticheat.PADROES_DRIVER.map((p) => `Name LIKE '${p}'`).join(' OR ')}" | ForEach-Object { @{ nome = $_.Name; estado = $_.State } })
  processos = @(Get-Process | ForEach-Object { @{ nome = $_.ProcessName } }) }`;

async function perguntar(script) {
  const { erro, saida, avisos } = await correr(systemTool('powershell'), ['-NoProfile', '-NonInteractive', '-Command', script]);
  try { return JSON.parse(saida); } catch { throw new Error(erro?.message || avisos.trim() || 'resposta vazia'); }
}

/** As fontes do Windows contra o que o Nexo espera: o que falta, e o que o roteiro não tinha. */
function conferirFontes(fontes) {
  const por = new Map(fontes.map((f) => [f.guid, f]));
  const usadas = Object.entries(FONTES).map(([guid, ids]) => {
    const f = por.get(guid);
    return { guid, nome: f?.nome ?? null, existe: Boolean(f), faltam: f ? ids.filter((id) => !f.eventos.includes(id)) : ids };
  });
  const semDocumento = SEM_DOCUMENTO.map((nome) => fontes.find((f) => f.nome === nome) ?? { nome, guid: null, chaves: [] })
    .map((f) => ({ nome: f.nome, guid: f.guid, eventos: f.eventos?.length ?? 0, chaves: f.chaves }));
  return { usadas, semDocumento };
}
async function l1({ platform, perguntarWindows }) {
  if (platform !== 'win32') return naoMedido('só o Windows responde');
  return medido({ ...conferirFontes((await perguntarWindows(PS_FONTES)).fontes), falta: 'o custo durante um jogo: precisa de três jogos DX12/Vulkan, 30 minutos cada, com e sem o vigia ligado' });
}
async function l4({ platform, perguntarWindows }) {
  if (platform !== 'win32') return naoMedido('os anti-cheats da lista rodam no Windows');
  return medido({ achados: anticheat.avaliar(await perguntarWindows(PS_GUARDAS)), falta: 'abrir cada jogo com o Nexo ligado e ver se ele abre limpo: só com a pessoa presente, num PC com os jogos' });
}

/* ---------- a coluna do clique ---------- */

const quantil = (v, q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
/** Uma ou mais capturas coladas uma na outra (cada cabeçalho começa outra) → uma linha de resumo por captura. */
function lerCliques(texto) {
  const capturas = [];
  let coluna = -1;
  for (const linha of String(texto).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const campos = linha.split(',');
    if (campos.includes('ProcessID')) {
      coluna = campos.findIndex((c) => /^(ms)?clicktophotonlatency$/i.test(c));
      capturas.push({ quadros: 0, valores: [], temColuna: coluna >= 0 });
    } else if (capturas.length && campos.length > 1) {
      const atual = capturas.at(-1);
      const valor = coluna < 0 ? 0 : Number(campos[coluna]);
      atual.quadros += 1;
      if (valor > 0) atual.valores.push(valor);
    }
  }
  return capturas.map(({ quadros, valores, temColuna }) => {
    if (!valores.length) return { quadros, temColuna, cliques: 0, serve: false };
    valores.sort((a, b) => a - b);
    const meio = quantil(valores, 0.5);
    const espalho = (quantil(valores, 0.75) - quantil(valores, 0.25)) / meio;
    return { quadros, temColuna, cliques: valores.length, meioMs: meio, p95Ms: quantil(valores, 0.95), espalho: Math.round(espalho * 100) / 100, serve: valores.length >= CLIQUE.minimo && espalho <= CLIQUE.espalho };
  });
}
function l2({ csv }) {
  const capturas = csv ? lerCliques(csv) : [];
  return capturas.length ? medido({ capturas }) : naoMedido('precisa de capturas do PresentMon num jogo com Reflex, ligado e desligado (veja --csv no topo do arquivo)');
}

/* ---------- Linux ---------- */

/** O "format" de um ponto de medição → os campos dele, com o lugar e o tamanho neste núcleo. */
const lerFormato = (texto) => [...String(texto).matchAll(/^\tfield:([^;]+);\toffset:(\d+);\tsize:(\d+);/gm)]
  .map(([, tipo, lugar, tamanho]) => ({ campo: tipo.trim(), lugar: Number(lugar), tamanho: Number(tamanho) })).filter((c) => !/ common_\w+$/.test(c.campo));
/** O bpftrace diz "Lost N events" quando a fila dele com o Linux transborda. */
const perdidos = (avisos) => [...String(avisos).matchAll(/Lost (\d+) events/g)].reduce((n, m) => n + Number(m[1]), 0);

async function medirBpf({ exe, uid }) {
  const programa = exe('bpftrace');
  if (!programa) return naoMedido('o bpftrace não está instalado');
  if (uid !== 0) return naoMedido('precisa de administrador: rode com sudo');
  const { saida, avisos } = await correr(programa, ['-q', '-B', 'line', '-e', `${ROTEIRO}\ninterval:ms:${BPF_MS} { exit(); }`], BPF_MS + 30000);
  if (!/^v$/m.test(saida)) return naoMedido(avisos.trim().split('\n')[0] || 'o bpftrace não começou');
  return medido({ segundos: BPF_MS / 1000, demoras: saida.split('\n').filter((l) => /^[is]\|/.test(l)).length, perdidos: perdidos(avisos) });
}
async function l3({ platform, ler, exe, uid }) {
  if (platform !== 'linux') return naoMedido('só o Linux responde');
  const pontos = PONTOS.map((ponto) => ({ ponto, campos: lerFormato(ler(`${RASTROS}/${ponto}/format`)) }));
  return medido({
    nucleo: os.release(), schedExt: ler('/sys/kernel/sched_ext/state').trim() || 'este núcleo não tem',
    pontos: pontos.map((p) => (p.campos.length ? p : { ...p, motivo: 'não existe aqui, ou precisa de administrador para ler' })),
    bpf: await medirBpf({ exe, uid }), falta: 'as perdas com um jogo aberto no Proton e o disco sob carga'
  });
}

/* ---------- tudo junto ---------- */

const lerArquivo = (arquivo) => { try { return fs.readFileSync(arquivo, 'utf8'); } catch { return ''; } };
async function sondar({ platform = process.platform, perguntarWindows = perguntar, ler = lerArquivo, exe = linuxTool, uid = process.getuid?.() ?? null, csv = '' } = {}) {
  const pc = { platform, perguntarWindows, ler, exe, uid, csv };
  const saida = {};
  for (const [id, medir] of Object.entries({ L1: l1, L2: l2, L3: l3, L4: l4 })) {
    try { saida[id] = await medir(pc); } catch (erro) { saida[id] = naoMedido(erro.message); } // eslint-disable-line no-await-in-loop -- uma por vez, para uma não pesar na outra
  }
  return saida;
}

module.exports = { FONTES, SEM_DOCUMENTO, conferirFontes, lerCliques, lerFormato, perdidos, sondar };

if (require.main === module) {
  const csv = process.argv.includes('--csv') ? fs.readFileSync(0, 'utf8') : '';
  void sondar({ csv }).then((r) => {
    if (process.argv.includes('--json')) { console.log(JSON.stringify(r)); return; }
    for (const [id, dados] of Object.entries(r)) {
      console.log(`\n${id}  ${dados.medido ? 'medido' : `não medido: ${dados.motivo}`}`);
      if (dados.medido) console.dir(dados, { depth: null, maxArrayLength: null });
    }
  });
}
