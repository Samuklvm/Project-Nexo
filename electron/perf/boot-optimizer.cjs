/*
 * Início do Windows por evidência (0.11.19, item 62): o que abre com o PC, quanto o próprio Windows disse que cada
 * programa atrasou (Diagnostics-Performance, eventos 100 a 103) e se a pessoa usou aquilo nos últimos 14 dias.
 *
 * O uso vem do UserAssist: o Explorer soma, por programa, o tempo com a janela na frente. É só da pessoa, não pede
 * administrador e não precisa de nada vigiando: o Nexo guarda o total uma vez por dia e compara. Um programa só aparece
 * como parado depois de 14 dias de comparação, com o PC em uso em pelo menos 5 deles. Na dúvida sobre de quem é o tempo,
 * ele conta como uso (o pior caso é deixar de sugerir, nunca sugerir algo que a pessoa usa).
 *
 *   SCRIPT(desde) · interpretar(cru) → { conta, uso, sessao, serialize, disco, eventos }
 *   nomesDe(arquivo, dentro) · anotar(estado, { itens, leitura, agora }) → estado novo
 *   valeu(eventos, em) → { antes, depois, ajudou } ou null (tirar programas do início deixou o PC mais rápido para ligar?)
 *   eDoItem(arquivo, item) · parados(estado, { itens, leitura, agora }) → Map(chave → dias) · atrasos(eventos) → Map(exe → ms) · inicios(eventos)
 */
'use strict';

const DIA = 86400000;
const DIAS_PARADO = 14;
const DIAS_EM_USO = 5;             // dias com o PC em uso dentro dos 14: uma viagem não faz tudo parecer abandonado
const ENTRE_ANOTACOES = 20 * 3600000;
const USO_MIN_MS = 20000;          // uma janela que abre sozinha no login e some não é uso
const DIA_EM_USO_MS = 5 * 60000;
const EVENTOS = [100, 101, 102, 103];
const LOG = 'Microsoft-Windows-Diagnostics-Performance/Operational';
const CAMPOS = ['Name', 'FriendlyName', 'TotalTime', 'DegradationTime', 'BootTime', 'MainPathBootTime', 'BootPostBootTime'];

/** Tudo numa leitura só. O registro de desempenho só abre para administradores: sem isso, "eventos" volta nulo. */
const SCRIPT = (desde) => String.raw`[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ErrorActionPreference = 'SilentlyContinue'
$o = @{ conta = $true; uso = @(); explorer = 0; processos = @(); serialize = $null; disco = $null; eventos = $null }
$ua = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist'
if ((Get-ItemProperty -LiteralPath "$ua\Settings").NoLog -eq 1 -or (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced').Start_TrackProgs -eq 0) { $o.conta = $false }
$k = Get-Item -LiteralPath "$ua\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}\Count"
if ($k) { $o.uso = @(foreach ($n in $k.GetValueNames()) { $b = $k.GetValue($n); if ($b -is [byte[]] -and $b.Length -ge 68) { $f = [BitConverter]::ToInt64($b, 60); $q = 0; if ($f -gt 0) { $q = [DateTimeOffset]::FromFileTime($f).ToUnixTimeMilliseconds() }; [pscustomobject]@{ n = $n; v = [BitConverter]::ToUInt32($b, 4); ms = [BitConverter]::ToUInt32($b, 12); q = $q } } }) }
$s = (Get-Process -Id $PID).SessionId
$todos = @(Get-Process | Where-Object { $_.SessionId -eq $s -and $_.Path -and $_.StartTime })
$ex = $todos | Where-Object { $_.ProcessName -eq 'explorer' } | Sort-Object StartTime | Select-Object -First 1
if ($ex) { $o.explorer = ([DateTimeOffset]$ex.StartTime).ToUnixTimeMilliseconds() }
$o.processos = @($todos | ForEach-Object { [pscustomobject]@{ p = [string]$_.Path; t = ([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds() } })
$o.serialize = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Serialize').WaitForIdleState
$o.disco = [string](Get-Partition -DriveLetter $env:SystemDrive[0] | Get-Disk).BusType
try {
  $de = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.floor(desde)}).LocalDateTime
  $o.eventos = @(Get-WinEvent -FilterHashtable @{ LogName = '${LOG}'; Id = ${EVENTOS.join(', ')}; StartTime = $de } -MaxEvents 200 -ErrorAction Stop | ForEach-Object {
    $d = @{}; foreach ($x in ([xml]$_.ToXml()).Event.EventData.Data) { if ('${CAMPOS.join("', '")}' -contains $x.Name) { $d[$x.Name] = [string]$x.'#text' } }
    [pscustomobject]@{ id = $_.Id; at = ([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); d = $d }
  })
} catch { if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { $o.eventos = @() } }
[Console]::Out.Write((ConvertTo-Json -InputObject $o -Compress -Depth 5))`;

const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const numero = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
/** ROT13, só nas letras: é assim que o Explorer guarda os nomes. */
const rot13 = (s) => s.replace(/[a-z]/gi, (c) => { const base = c <= 'Z' ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base); });

/** Os eventos do Windows, venham do PowerShell ou do serviço de ajustes: { id, at, nome, ms, atraso } ou { id: 100, ... }. */
function lerEventos(crus) {
  if (!Array.isArray(crus) && !(crus && typeof crus === 'object')) return null;
  return lista(crus).filter((e) => EVENTOS.includes(Number(e?.id)) && numero(e.at) && e.d && typeof e.d === 'object').slice(0, 200).map(({ id, at, d }) => (Number(id) === 100
    ? { id: 100, at: Number(at), total: numero(d.BootTime), ateAreaMs: numero(d.MainPathBootTime), depoisMs: numero(d.BootPostBootTime) }
    : { id: Number(id), at: Number(at), nome: String(d.Name || '').slice(0, 120), amigavel: String(d.FriendlyName || '').slice(0, 80), ms: numero(d.TotalTime), atraso: numero(d.DegradationTime) }));
}

const semExe = (nome) => nome.replace(/\.(exe|lnk)$/, '');
/** Nomes que servem a muitos programas: sozinhos não dizem de quem é a janela. */
const VAGOS = new Set(['update', 'updater', 'launcher', 'setup', 'app', 'com', 'bin', 'client', 'desktop', 'start', 'helper', 'tray', 'squirrel', 'windows']);
/**
 * Por que nomes um programa é conhecido: a pasta do produto, o executável e, nos apps da Loja, a família do pacote.
 * O UserAssist às vezes guarda o caminho e às vezes o AppUserModelID ("com.squirrel.Discord.Discord").
 */
function nomesDe(arquivo, dentro = '') {
  const limpo = String(arquivo || '').toLowerCase().replaceAll('/', '\\');
  const partes = limpo.split('\\').filter(Boolean);
  const nomes = new Set();
  const por = (nome) => { if (nome && nome.length > 2 && !VAGOS.has(nome)) nomes.add(nome); };
  if (dentro) por(semExe(dentro.toLowerCase()));
  if (partes.length < 2) { limpo.split(/[!._\s-]+/).forEach((p) => por(semExe(p))); return nomes; }
  por(semExe(partes.at(-1)));
  const loja = partes.indexOf('windowsapps');
  if (loja >= 0 && partes[loja + 1]) { por(partes[loja + 1].split('_')[0]); return nomes; }
  // Tira a unidade ou a pasta conhecida ({GUID}) e as pastas que guardam programas: sobra a do produto.
  let i = 1;
  if (partes[i] === 'users') i += 2;
  while (['appdata', 'local', 'roaming', 'locallow', 'programs', 'program files', 'program files (x86)'].includes(partes[i])) i += 1;
  if (i < partes.length - 1) por(partes[i]);
  return nomes;
}
/** App da Loja no início: "Família_abc\Tarefa". No UserAssist: "Família_abc!App". Aqui, só o nome da família. */
const nomesDoItem = (item) => (item.source === 'packaged' ? new Set([String(item.name).split('\\')[0].split('_')[0].toLowerCase()]) : nomesDe(item.arquivo, item.dentro));
const nomesDoUso = (nome) => {
  const [familia, app] = nome.toLowerCase().split('!');
  const nomes = nomesDe(nome);
  if (app !== undefined) nomes.add(familia.split('_')[0]);
  return nomes;
};
/** O processo é o próprio programa do item (e não outro do mesmo fabricante)? Para medir quando ele abriu. */
const eDoItem = (arquivo, item) => (item.source === 'packaged' ? arquivo.includes(`\\windowsapps\\${[...nomesDoItem(item)][0]}_`)
  : [item.exe, item.dentro].some((exe) => exe && arquivo.endsWith(`\\${exe.toLowerCase()}`)));
const chaveDe = (item) => `${item.source}:${item.name}`;

function interpretar(cru) {
  const uso = lista(cru?.uso).filter((u) => typeof u?.n === 'string' && u.n && !u.n.startsWith('HRZR_')) // UEME_*: contas do próprio Explorer
    .slice(0, 3000).map((u) => ({ nomes: nomesDoUso(rot13(u.n)), vezes: numero(u.v), ms: numero(u.ms), ultimo: numero(u.q) }));
  return {
    conta: cru?.conta !== false && uso.length > 0, uso,
    sessao: numero(cru?.explorer) ? { inicio: numero(cru.explorer), processos: lista(cru.processos).filter((p) => typeof p?.p === 'string' && numero(p.t)).slice(0, 600).map((p) => ({ arquivo: p.p.toLowerCase(), t: numero(p.t) })) } : null,
    serialize: Number.isInteger(cru?.serialize) ? cru.serialize : null,
    disco: String(cru?.disco || '').slice(0, 20), eventos: lerEventos(cru?.eventos)
  };
}

/** Tudo o que o Explorer contou para os programas com um destes nomes. */
function somar(uso, nomes) {
  const meus = uso.filter((u) => [...nomes].some((nome) => u.nomes.has(nome)));
  return { ms: meus.reduce((s, u) => s + u.ms, 0), vezes: meus.reduce((s, u) => s + u.vezes, 0), ultimo: Math.max(0, ...meus.map((u) => u.ultimo)) };
}
/** Houve uso entre duas leituras? Um total que diminuiu foi zerado pelo Windows: não dá para saber, conta como uso. */
const usou = (antes, agora) => agora.vezes !== antes.vezes || agora.ms < antes.ms || agora.ms - antes.ms >= USO_MIN_MS;

const vazio = () => ({ em: 0, total: 0, dias: [], itens: {} });
/** Uma vez por dia: guarda os totais. Um programa novo no início começa a contar de hoje. */
function anotar(estado, { itens, leitura, agora }) {
  const e = { ...vazio(), ...estado };
  if (!leitura.conta) return vazio(); // o Windows parou de contar: os dias de antes não provam mais nada
  const fecha = agora - e.em >= ENTRE_ANOTACOES;
  const novos = {};
  for (const item of itens) {
    const chave = chaveDe(item);
    const { ms, vezes } = somar(leitura.uso, nomesDoItem(item));
    const antes = e.itens[chave];
    if (!antes) novos[chave] = { desde: agora, usoEm: 0, ms, vezes };
    else if (fecha) novos[chave] = { ...antes, ms, vezes, usoEm: usou(antes, { ms, vezes }) ? agora : antes.usoEm };
    else novos[chave] = antes;
  }
  if (!fecha) return { ...e, itens: novos };
  const total = leitura.uso.reduce((s, u) => s + u.ms, 0);
  const emUso = e.em && Math.abs(total - e.total) >= DIA_EM_USO_MS;
  return { em: agora, total, dias: [...e.dias, ...(emUso ? [agora] : [])].filter((d) => agora - d <= DIAS_PARADO * DIA), itens: novos };
}

/** Há quantos dias cada programa do início está parado (só os que passaram dos 14, com prova). */
function parados(estado, { itens, leitura, agora }) {
  const achados = new Map();
  if (!leitura.conta || !estado || (estado.dias || []).filter((d) => agora - d <= DIAS_PARADO * DIA).length < DIAS_EM_USO) return achados;
  for (const item of itens) {
    const visto = estado.itens[chaveDe(item)];
    const nomes = nomesDoItem(item);
    if (!visto || !nomes.size) continue;
    const { ms, vezes, ultimo } = somar(leitura.uso, nomes);
    if (usou(visto, { ms, vezes })) continue; // usado hoje
    const dias = Math.floor((agora - Math.max(visto.desde, visto.usoEm, ultimo)) / DIA);
    if (dias >= DIAS_PARADO) achados.set(chaveDe(item), { dias, conhecido: ms > 0 || vezes > 0 });
  }
  return achados;
}
/** Quantos dias de comparação já existem (o mais antigo dos itens de hoje). */
const observados = (estado, agora) => Math.min(DIAS_PARADO, Math.floor((agora - Math.min(agora, ...Object.values(estado?.itens || {}).map((i) => i.desde))) / DIA));

const mediana = (v) => { const o = [...v].sort((a, b) => a - b); const m = o.length >> 1; return o.length ? (o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2) : null; };
/** Quanto o Windows diz que cada programa segurou o início (evento 101), por nome do executável. */
function atrasos(eventos) {
  const por = new Map();
  for (const e of eventos || []) if (e.id === 101 && e.nome && e.ms) { const nome = e.nome.toLowerCase().split('\\').at(-1); por.set(nome, [...(por.get(nome) || []), e.ms]); }
  return new Map([...por].map(([nome, ms]) => [nome, mediana(ms)]));
}
/** Os inícios medidos pelo Windows (evento 100), do mais novo para o mais antigo, e drivers e serviços que atrasaram. */
const inicios = (eventos) => (eventos || []).filter((e) => e.id === 100 && e.total).sort((a, b) => b.at - a.at);
const outrosAtrasos = (eventos) => (eventos || []).filter((e) => (e.id === 102 || e.id === 103) && e.ms).sort((a, b) => b.at - a.at)
  .filter((e, i, todos) => todos.findIndex((x) => x.nome === e.nome) === i).slice(0, 5);

const CADA_LADO = 10;
const INICIOS_MIN = 3;
const GANHO_MIN_MS = 1000;
/** Os inícios de antes contra os de depois. Só ajudou se a diferença passar do quanto os inícios variam sozinhos. */
function valeu(eventos, em) {
  const todos = inicios(eventos);
  const [antes, depois] = [todos.filter((e) => e.at < em), todos.filter((e) => e.at > em)].map((lado) => lado.slice(0, CADA_LADO).map((e) => e.total));
  if (Math.min(antes.length, depois.length) < INICIOS_MIN) return null;
  const [meioAntes, meioDepois] = [mediana(antes), mediana(depois)];
  const varia = (lado, meio) => mediana(lado.map((ms) => Math.abs(ms - meio)));
  const ruido = 2 * Math.max(varia(antes, meioAntes), varia(depois, meioDepois));
  return { antes: meioAntes, depois: meioDepois, ajudou: meioAntes - meioDepois >= Math.max(GANHO_MIN_MS, ruido) };
}

module.exports = { CAMPOS, DIAS_PARADO, LOG, SCRIPT, anotar, atrasos, chaveDe, eDoItem, inicios, interpretar, lerEventos, mediana, nomesDe, nomesDoItem, observados, outrosAtrasos, parados, rot13, valeu };
