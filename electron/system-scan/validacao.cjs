/*
 * Validação, leitura e o script elevado: parte de electron/system-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const { DWORD_MAX, GROUPS, GUID, HIVES, MAX_CHANGES, SAFE_KEY, SAFE_NAME, SAFE_STRING } = require('./base.cjs');
const { TWEAKS } = require('./ajustes.cjs');
const { doRaioX } = require('../snapshots/registro.cjs');

/** O que o Nexo encontra, explica e se recusa a mudar (deixa o PC menos seguro por um ganho pequeno ou nenhum). */
const REFUSED = [
  { id: 'antivirus', label: 'Desligar o antivírus do Windows', reason: 'Ganho de desempenho pequeno e o PC fica aberto a qualquer arquivo malicioso. Se um jogo específico sofre, uma exclusão de pasta no próprio antivírus resolve melhor.' },
  { id: 'vbs', label: 'Desligar a integridade de memória e a segurança baseada em virtualização', reason: 'Pode render alguns quadros em processadores antigos, mas tira a proteção contra drivers maliciosos. O Nexo só mostra o estado (abaixo) e onde mudar, se você decidir por conta própria.' },
  { id: 'mitigations', label: 'Desligar as proteções do processador contra Spectre e Meltdown', reason: 'Expõe senhas e dados da memória a sites e programas maliciosos.' },
  { id: 'uac', label: 'Desligar o Controle de Conta de Usuário (UAC)', reason: 'Qualquer programa passaria a mexer no sistema sem pedir permissão. Não muda o desempenho.' },
  { id: 'updates', label: 'Desligar as atualizações do Windows', reason: 'Correções de segurança param de chegar. Para não ser interrompido em jogo, o Modo de Jogo e o horário ativo já seguram as atualizações.' },
  { id: 'myths', label: '"Limpar a RAM" à força de tempos em tempos', reason: 'Mito: memória livre é memória desperdiçada. Esvaziar a RAM obriga o Windows a ler tudo do disco de novo. (LargeSystemCache, DisablePagingExecutive e o Prefetch estão na lista, marcados como "quase mito", para quem quiser testar.)' },
  { id: 'core-services', label: 'Desligar serviços essenciais (Windows Update, Segurança do Windows, Instalador, Áudio, DNS, DHCP, Firewall)', reason: 'Quebram o Windows, a internet ou a proteção do PC. O Nexo só oferece serviços que dá para desligar sem perder o sistema, e diz o que cada um faz.' },
  { id: 'remote', label: 'Ligar o Registro Remoto ou a Área de Trabalho Remota', reason: 'Abrem o PC para outros computadores da rede. Não mudam o desempenho.' }
];

const byId = new Map(TWEAKS.map((tweak) => [tweak.id, tweak]));
const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;
const psPath = (entry) => `${entry.hive === 'HKCU' ? 'HKCU:' : 'HKLM:'}\\${entry.key}`;

/** Valida um valor para gravar: DWORD inteiro, texto curto e simples, ou null (apagar o valor). */
function validValue(entry, value) {
  if (entry.kind === 'power') return Number.isInteger(value) && value >= 0 && value <= DWORD_MAX;
  if (value === null) return true;
  if (entry.type === 'dword') return Number.isInteger(value) && value >= 0 && value <= DWORD_MAX;
  return typeof value === 'string' && SAFE_STRING.test(value);
}

/**
 * Confere um pedido vindo da interface. `revert: true` aceita o valor anterior guardado no Diário (qualquer valor
 * válido para o tipo, ou null); sem ele, só as opções do catálogo.
 */
function validateChange(change) {
  const tweak = byId.get(change?.id);
  if (!tweak) throw new Error('Ajuste fora do catálogo do Raio-X.');
  const values = change.values;
  if (!Array.isArray(values) || values.length !== tweak.entries.length) throw new Error(`${tweak.label}: valores inválidos.`);
  if (change.revert === true) {
    if (!tweak.entries.every((entry, index) => validValue(entry, values[index]))) throw new Error(`${tweak.label}: valor anterior inválido.`);
  } else if (!tweak.options.some((option) => option.values.every((value, index) => value === values[index]))) {
    throw new Error(`${tweak.label}: essa opção não faz parte do catálogo.`);
  }
  for (const entry of tweak.entries) {
    if (!SAFE_KEY.test(entry.key) || !SAFE_NAME.test(entry.name) || !HIVES[entry.hive]) throw new Error('Catálogo inválido.');
    if (entry.kind === 'power' && (!GUID.test(entry.sub) || !GUID.test(entry.setting))) throw new Error('Catálogo inválido.');
  }
  return tweak;
}

/** Script de leitura (sem permissão especial): todos os valores do catálogo + estado de segurança, em JSON. */
function readScript() {
  const lines = [];
  TWEAKS.forEach((tweak) => tweak.entries.forEach((entry, index) => {
    if (entry.kind === 'power') return;
    lines.push(`$out[${psQuote(`${tweak.id}#${index}`)}] = Read-Value ${psQuote(psPath(entry))} ${psQuote(entry.name)}`);
  }));
  return String.raw`
$ErrorActionPreference = 'SilentlyContinue'
function Read-Value($path, $name) {
  try {
    $item = Get-ItemProperty -LiteralPath $path -Name $name -ErrorAction Stop; $value = $item.$name
    # DWORD vem como Int32 com sinal (0x80000002 = negativo): devolve os mesmos bits sem sinal.
    if ($value -is [int]) { return [long][BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$value), 0) }
    if ($value -is [long] -or $value -is [uint32]) { return [long]$value }
    return [string]$value
  } catch { return $null }
}
$out = @{}
${lines.join('\n')}
$vbs = $null
try { $g = Get-CimInstance -Namespace 'root\Microsoft\Windows\DeviceGuard' -ClassName Win32_DeviceGuard -ErrorAction Stop; $vbs = [int]$g.VirtualizationBasedSecurityStatus } catch {}
$out['__vbs'] = $vbs
[Console]::Out.Write(($out | ConvertTo-Json -Compress))`;
}

/**
 * Corpo do script elevado (HKLM). Só entradas do catálogo, valores já validados.
 * Compacto (funções curtas + tabela de caminhos) para caber até centenas de valores numa única elevação, e cada
 * passo isolado: se o Windows recusar um valor, os outros seguem e o ajuste recusado volta na lista "failed".
 */
const PATH_PREFIXES = [['$A', 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\'], ['$B', 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\'], ['$C', 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\'], ['$E', 'HKLM:\\SOFTWARE\\Microsoft\\']];
// ~10,5 mil caracteres viram ~28 mil em -EncodedCommand (UTF-16 + base64); a linha de comando do Windows aceita 32 767.
const ELEVATED_LIMIT = 10500;
const ELEVATED_PRELUDE = [
  // DWORD acima de 0x7FFFFFFF precisa ir como Int32 com os mesmos bits (o New-ItemProperty só aceita Int32).
  'function U($v) { [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]$v), 0) }',
  'function S($p, $n, $t, $v) { if (-not (Test-Path -LiteralPath $p)) { New-Item -Path $p -Force | Out-Null }; New-ItemProperty -LiteralPath $p -Name $n -PropertyType $t -Value $v -Force | Out-Null }',
  'function D($p, $n) { if (Test-Path -LiteralPath $p) { Remove-ItemProperty -LiteralPath $p -Name $n -ErrorAction SilentlyContinue } }'
];
function elevatedBody(changes) {
  const paths = [];
  const pathIndex = (entry) => {
    const path = psPath(entry);
    let index = paths.indexOf(path);
    if (index < 0) { paths.push(path); index = paths.length - 1; }
    return index;
  };
  const steps = [];
  for (const change of changes) {
    const tweak = validateChange(change);
    const parts = [];
    tweak.entries.forEach((entry, index) => {
      if (entry.hive !== 'HKLM') return;
      const value = change.values[index];
      const where = `$P[${pathIndex(entry)}]`;
      if (value === null) parts.push(`D ${where} ${psQuote(entry.name)}`);
      else parts.push(`S ${where} ${psQuote(entry.name)} ${entry.type === 'dword' ? `DWord (U ${value})` : `String ${psQuote(value)}`}`);
    });
    if (parts.length) steps.push(`try { ${parts.join('; ')}; $r.steps++ } catch { $r.failed += ${psQuote(tweak.id)} }`);
  }
  if (!steps.length) return { prelude: [], steps: [] };
  // Prefixos comuns encurtam a tabela (o script inteiro vai na linha de comando, que tem limite de tamanho).
  const short = (path) => {
    for (const [variable, prefix] of PATH_PREFIXES) if (path.startsWith(prefix)) return `(${variable} + ${psQuote(path.slice(prefix.length))})`;
    return psQuote(path);
  };
  return { prelude: [...ELEVATED_PRELUDE, ...PATH_PREFIXES.map(([variable, prefix]) => `${variable} = ${psQuote(prefix)}`), `$P = @(${paths.map(short).join(', ')})`], steps };
}

/** Tamanho aproximado do corpo elevado (para dividir em mais de uma elevação só se passar do limite seguro). */
function elevatedSize(changes) {
  const { prelude, steps } = elevatedBody(changes);
  return [...prelude, ...steps].join('\n').length + 400;
}
/** Agrupa as mudanças de HKLM em blocos que cabem na linha de comando (normalmente um bloco só = um UAC). */
function elevationChunks(changes, limit = ELEVATED_LIMIT) {
  const chunks = [];
  let current = [];
  for (const change of changes) {
    if (current.length && elevatedSize([...current, change]) > limit) { chunks.push(current); current = []; }
    current.push(change);
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/** Tamanho do catálogo inteiro (para mostrar na interface e nos testes). */
function catalogStats() {
  return { settings: TWEAKS.length, options: TWEAKS.reduce((total, tweak) => total + tweak.options.length, 0) };
}

/** Interpreta a leitura: valor atual de cada entrada, a opção que bate (ou "personalizado") e o status. */
function interpret(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const items = TWEAKS.map((tweak) => {
    const values = tweak.entries.map((entry, index) => {
      const value = data[`${tweak.id}#${index}`];
      if (value === null || value === undefined || value === '') return null;
      if (entry.type === 'dword') { const number = Number(value); return Number.isFinite(number) ? number : null; }
      return String(value);
    });
    // Valor ausente = o que o Windows usa por padrão (def), para reconhecer a opção certa.
    const effective = values.map((value, index) => (value === null ? tweak.entries[index].def : value));
    // Plano de energia: só os índices que este PC aceita (vêm do powercfg /qh).
    let options = tweak.options;
    tweak.entries.forEach((entry, index) => {
      if (entry.kind !== 'power') return;
      const accepted = data[`__indexes:${tweak.id}#${index}`];
      const range = data[`__range:${tweak.id}#${index}`];
      if (Array.isArray(accepted) && accepted.length) options = options.filter((option) => accepted.includes(option.values[index]));
      else if (Array.isArray(range) && range.length === 2) options = options.filter((option) => option.values[index] >= range[0] && option.values[index] <= range[1]);
    });
    const needsValue = tweak.requiresExisting || tweak.entries.some((entry) => entry.kind === 'power');
    const available = (!needsValue || values.every((value) => value !== null)) && options.length >= 2;
    const match = options.find((option) => option.values.every((value, index) => value === values[index]))
      || options.find((option) => option.values.every((value, index) => (value === null ? effective[index] === null : value === effective[index])));
    return { id: tweak.id, group: tweak.group, label: tweak.label, what: tweak.what, risk: tweak.risk, evidence: tweak.evidence, reboot: tweak.reboot, available,
      admin: tweak.entries.some((entry) => entry.hive === 'HKLM'), values, current: !available ? 'Não existe neste PC' : match ? match.label : 'Personalizado', currentKind: match?.kind || 'personalizado',
      options: options.map((option) => ({ values: option.values, label: option.label, kind: option.kind })) };
  });
  const vbs = Number.isInteger(data.__vbs) ? data.__vbs : null;
  const usable = items.filter((item) => item.available);
  return { items, groups: GROUPS, stats: { settings: usable.length, options: usable.reduce((total, item) => total + item.options.length, 0), catalog: catalogStats() },
    vbs: vbs === 2 ? 'ativa' : vbs === 1 ? 'ligada, sem rodar' : vbs === 0 ? 'desligada' : 'desconhecido', refused: REFUSED };
}

/** Junta a leitura do plano de energia ativo (powercfg /qh scheme_current) às chaves "<id>#<i>" da leitura do registro. */
function mergePower(parsed, dump) {
  const out = { ...parsed };
  for (const tweak of TWEAKS) {
    tweak.entries.forEach((entry, index) => {
      if (entry.kind !== 'power') return;
      const found = dump?.[`${entry.sub}/${entry.setting}`];
      out[`${tweak.id}#${index}`] = found && Number.isInteger(found.ac) ? found.ac : null;
      if (found?.indexes?.length) out[`__indexes:${tweak.id}#${index}`] = found.indexes;
      else if (found && Number.isInteger(found.min) && Number.isInteger(found.max)) out[`__range:${tweak.id}#${index}`] = [found.min, found.max];
    });
  }
  return out;
}

/** `copiar`: a cópia rápida de antes de mudar (electron/snapshots/); sem ela, tudo segue igual. */
function createSystemScan({ runPowerShell, run, elevate, copiar = async () => null, platform = process.platform }) {
  let vistos = new Map(); // id → valores da última leitura (a cópia usa se não conseguir ler na hora)
  async function readPower() {
    try {
      const { parseQueryAll } = require('../lab-system.cjs');
      const result = await run('powercfg', ['/qh', 'scheme_current']);
      return result.code === 0 ? parseQueryAll(result.stdout) : {};
    } catch { return {}; }
  }
  async function scan() {
    if (platform !== 'win32') return { supported: false, items: [], refused: REFUSED, vbs: 'desconhecido', groups: GROUPS, stats: { settings: 0, options: 0, catalog: catalogStats() } };
    const [result, power] = await Promise.all([runPowerShell(readScript(), 30000), readPower()]);
    let parsed = {};
    try { parsed = JSON.parse(String(result.stdout || '{}').trim() || '{}'); } catch { parsed = {}; }
    const lido = interpret(mergePower(parsed, power));
    if (result.code === 0) vistos = new Map(lido.items.map((item) => [item.id, item.values]));
    return { supported: true, scannedAt: Date.now(), ...lido };
  }

  /**
   * Aplica (ou reverte) mudanças. HKCU direto pelo reg.exe; plano de energia pelo powercfg; HKLM juntas numa única
   * elevação. Um valor recusado não derruba os outros: volta em "failed" (o Diário só guarda o que foi gravado).
   */
  async function apply(changes, { deferElevation = false } = {}) {
    if (platform !== 'win32') throw new Error('O Raio-X funciona no Windows.');
    const list = (Array.isArray(changes) ? changes : []).slice(0, MAX_CHANGES);
    if (!list.length) throw new Error('Nada para aplicar.');
    const tweaks = list.map(validateChange);
    // O otimizador (deferElevation) já guardou a cópia dele, com o lote inteiro.
    if (!deferElevation) {
      const partes = list.map((change) => doRaioX(change.id, undefined, vistos.get(change.id)));
      await copiar({ origem: 'raio-x', valores: partes.flatMap((p) => p.valores), energia: partes.flatMap((p) => p.energia) });
    }
    const failed = new Set();
    let powerChanged = false;
    for (const [i, tweak] of tweaks.entries()) {
      for (const [index, entry] of tweak.entries.entries()) {
        const value = list[i].values[index];
        if (entry.hive === 'HKCU') {
          const key = `HKCU\\${entry.key}`;
          const args = value === null ? ['delete', key, '/v', entry.name, '/f'] : ['add', key, '/v', entry.name, '/t', entry.type === 'dword' ? 'REG_DWORD' : 'REG_SZ', '/d', String(value), '/f'];
          const outcome = await run('reg', args);
          if (outcome.code !== 0 && value !== null) failed.add(tweak.id);
        } else if (entry.kind === 'power') {
          const outcome = await run('powercfg', ['/setacvalueindex', 'scheme_current', entry.sub, entry.setting, String(value)]);
          if (outcome.code !== 0) failed.add(tweak.id); else powerChanged = true;
        }
      }
    }
    if (powerChanged) await run('powercfg', ['/setactive', 'scheme_current']);
    const elevatedIds = tweaks.filter((tweak) => tweak.entries.some((entry) => entry.hive === 'HKLM')).map((tweak) => tweak.id);
    /* O otimizador junta a parte de HKLM no lote dele (uma permissão do Windows para tudo): aqui só HKCU e plano. */
    if (deferElevation) return { ok: failed.size === 0, failed: [...failed], deferred: list.filter((change) => elevatedIds.includes(change.id)) };
    let declined = false;
    for (const chunk of elevationChunks(list.filter((change) => elevatedIds.includes(change.id)))) {
      const ids = chunk.map((change) => change.id);
      if (declined) { ids.forEach((id) => failed.add(id)); continue; }
      const elevated = await elevate('registry-tweaks', { changes: chunk });
      if (elevated?.declined) { declined = true; ids.forEach((id) => failed.add(id)); }
      else if (!elevated?.result || !elevated.result.ok) ids.forEach((id) => failed.add(id));
      else for (const id of Array.isArray(elevated.result.failed) ? elevated.result.failed : [elevated.result.failed].filter(Boolean)) failed.add(String(id));
    }
    if (failed.size === tweaks.length) throw new Error(declined ? 'Você recusou a permissão do Windows; os ajustes do sistema não foram aplicados.' : 'O Windows não aceitou nenhum dos ajustes.');
    return { ok: failed.size === 0, failed: [...failed], declined, after: await scan() };
  }

  return { scan, apply };
}

module.exports = {
  ELEVATED_LIMIT, ELEVATED_PRELUDE, REFUSED, catalogStats, createSystemScan, elevatedBody, elevatedSize,
  elevationChunks, interpret, mergePower, readScript, validateChange
};
