/*
 * Autodescoberta multi-launcher (A10, v0.11.17): lê, só para leitura, o que Riot, Battle.net e Lutris guardam no PC.
 * Steam, Epic, Xbox, GOG, Ubisoft e Heroic já vêm de electron/games.cjs; este módulo cobre o que lá faltava.
 *  - Riot: C:\ProgramData\Riot Games\Metadata\<produto>\<produto>.product_settings.yaml. Só conta o produto que tem
 *    `product_install_full_path` (sem ele, o YAML é resto de desinstalação).
 *  - Battle.net: C:\ProgramData\Battle.net\Agent\product.db (protobuf sem esquema público). Leitura defensiva: só
 *    textos com prefixo de tamanho que parecem um caminho de unidade, pareados com o código do produto logo antes.
 *  - Lutris: pga.db (SQLite) aberto em modo somente leitura, nativo ou Flatpak.
 * Guarda do Vanguard: com o vgk/vgc presente, `DevOverrideEnable` em Image File Execution Options precisa ser 0
 * (artigo de suporte da Riot). A correção só roda com o clique da pessoa, pela lista fechada do elevate.cjs.
 */
const RIOT_NOMES = Object.freeze({ valorant: 'VALORANT', league_of_legends: 'League of Legends', bacon: 'Legends of Runeterra', lion: '2XKO' });
const BNET_NOMES = Object.freeze({
  wow: 'World of Warcraft', wow_classic: 'World of Warcraft Classic', wow_classic_era: 'World of Warcraft Classic Era',
  pro: 'Overwatch 2', fenris: 'Diablo IV', osi: 'Diablo II: Resurrected', d3: 'Diablo III', hs_beta: 'Hearthstone',
  hero: 'Heroes of the Storm', s2: 'StarCraft II', s1: 'StarCraft: Remastered', w3: 'Warcraft III: Reforged',
  anbs: 'Diablo Immortal', odin: 'Call of Duty: Modern Warfare', auks: 'Call of Duty', fore: 'Call of Duty: Vanguard',
  lazr: 'Call of Duty: Modern Warfare II', zeus: 'Call of Duty: Black Ops Cold War', rtro: 'Blizzard Arcade Collection',
  wlby: 'Crash Bandicoot 4', viper: 'Call of Duty: Black Ops 4', gryphon: 'Warcraft Rumble'
});
const BNET_IGNORAR = new Set(['agent', 'bna', 'battle.net']);
const IFEO = String.raw`HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options`;
const CAMINHO_UNIDADE = /^[A-Za-z]:[\\/][^\0-\x1f"*?<>|]{1,240}$/;
const CODIGO = /^[a-z][a-z0-9_]{1,23}$/;

const slugDe = (value) => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
function paraWindows(value) {
  const caminho = String(value).replace(/\//g, '\\');
  let fim = caminho.length;
  while (fim > 0 && caminho[fim - 1] === '\\') fim -= 1;
  return caminho.slice(0, fim);
}
const ultimoTrecho = (value) => paraWindows(value).split('\\').filter(Boolean).pop() || '';

/** Lê o `product_install_full_path` de um product_settings.yaml (aspas opcionais). Sem ele, null. */
function lerYamlRiot(texto) {
  const linha = String(texto || '').split(/\r?\n/).find((item) => /^\s*product_install_full_path\s*:/.test(item));
  if (!linha) return null;
  const valor = linha.slice(linha.indexOf(':') + 1).trim().replace(/^["']|["']$/g, '').trim();
  return CAMINHO_UNIDADE.test(valor) ? paraWindows(valor) : null;
}

/** De "valorant.live" para { produto: 'valorant', canal: 'live' }; o cliente da Riot não é jogo. */
function produtoRiot(pasta) {
  const [produto, canal = 'live'] = String(pasta || '').toLowerCase().split('.');
  if (!produto || produto === 'riot_client') return null;
  return { produto, canal };
}

/** Varint do protobuf (até 5 bytes, o bastante para tamanhos de texto). */
function lerVarint(buffer, inicio) {
  let valor = 0;
  for (let i = 0; i < 5 && inicio + i < buffer.length; i++) {
    const byte = buffer[inicio + i];
    valor += (byte & 0x7f) * 2 ** (7 * i);
    if (byte < 0x80) return { valor, fim: inicio + i + 1 };
  }
  return null;
}

/** Todos os textos de campo "length-delimited" do protobuf, na ordem em que aparecem (sem esquema). */
function textosProtobuf(buffer) {
  const achados = [];
  for (let i = 0; i < buffer.length - 2; i++) {
    if ((buffer[i] & 7) !== 2 || buffer[i] < 0x0a) continue;
    const tamanho = lerVarint(buffer, i + 1);
    if (!tamanho || tamanho.valor < 2 || tamanho.valor > 260 || tamanho.fim + tamanho.valor > buffer.length) continue;
    const texto = buffer.subarray(tamanho.fim, tamanho.fim + tamanho.valor).toString('utf8');
    if (/^[\x20-\x7e\u00a0-\uffff]+$/.test(texto) && !texto.includes('\uFFFD')) achados.push({ texto, pos: i });
  }
  return achados;
}

/** product.db do Battle.net: cada caminho de unidade vira um jogo, com o código de produto mais próximo antes dele. */
function lerProductDb(buffer) {
  if (!buffer?.length) return [];
  const textos = textosProtobuf(buffer);
  const jogos = new Map();
  let codigo = null;
  for (const { texto } of textos) {
    if (CODIGO.test(texto)) { codigo = texto; continue; }
    if (!CAMINHO_UNIDADE.test(texto) || /battle\.net/i.test(texto)) continue;
    if (codigo && BNET_IGNORAR.has(codigo)) continue;
    const pasta = paraWindows(texto);
    const chave = pasta.toLowerCase();
    if (!jogos.has(chave)) jogos.set(chave, { codigo, pasta, nome: BNET_NOMES[codigo] || ultimoTrecho(pasta) });
  }
  return [...jogos.values()];
}

/** Linhas da tabela `games` do Lutris que estão instaladas (colunas lidas com tolerância a versões antigas). */
function jogosLutris(linhas) {
  const out = [];
  for (const linha of linhas || []) {
    if (!linha?.name || !(Number(linha.installed) === 1)) continue;
    out.push({
      id: `lutris-${slugDe(linha.slug || linha.name)}`, source: 'lutris', name: String(linha.name).slice(0, 120),
      installDir: linha.directory ? String(linha.directory) : null, exe: null, installed: true, via: 'Lutris',
      runner: linha.runner ? String(linha.runner) : null, lastPlayed: Number(linha.lastplayed) > 0 ? Number(linha.lastplayed) * 1000 : null
    });
  }
  return out;
}

/** Estado do Vanguard: presente quando o serviço vgk ou vgc existe; risco quando DevOverrideEnable não é 0. */
function avaliarVanguard(dados) {
  const presente = Boolean(dados?.vgk || dados?.vgc);
  const valor = Number.isInteger(dados?.devOverride) ? dados.devOverride : null;
  const risco = presente && valor !== null && valor !== 0;
  return { presente, devOverride: valor, risco, acao: risco ? 'vanguard-dev-override' : null };
}

/** Leitura sem elevação: só consulta serviço e registro. */
const VANGUARD_SCRIPT = String.raw`
$r = @{ vgk = $false; vgc = $false; devOverride = $null }
$r.vgk = [bool](Get-Service -Name 'vgk' -ErrorAction SilentlyContinue)
$r.vgc = [bool](Get-Service -Name 'vgc' -ErrorAction SilentlyContinue)
try { $r.devOverride = [int](Get-ItemProperty -LiteralPath '${IFEO}' -Name 'DevOverrideEnable' -ErrorAction Stop).DevOverrideEnable } catch {}
$r | ConvertTo-Json -Compress`;

/** Corpo elevado (lista fechada do elevate.cjs): zera o valor só se ele existir e for diferente de 0. Sem reiniciar. */
function vanguardFixBody() {
  return String.raw`
$r = @{ ok = $false; antes = $null; reinicio = $false; note = '' }
try {
  $atual = $null
  try { $atual = [int](Get-ItemProperty -LiteralPath '${IFEO}' -Name 'DevOverrideEnable' -ErrorAction Stop).DevOverrideEnable } catch {}
  $r.antes = $atual
  if ($null -ne $atual -and $atual -ne 0) { Set-ItemProperty -LiteralPath '${IFEO}' -Name 'DevOverrideEnable' -Value 0 -Type DWord -ErrorAction Stop; $r.reinicio = $true }
  $r.ok = $true
} catch { $r.note = $_.Exception.Message }
$r | ConvertTo-Json -Compress | Set-Content -LiteralPath $NexoOut -Encoding UTF8`;
}

/**
 * createLaunchers({ fs, path, env, platform, runPowerShell, openDb }) -> { scan, riot, battlenet, lutris, vanguard }
 * `openDb(file)` devolve { all(sql) , close() } em modo somente leitura (padrão: node:sqlite readOnly).
 */
function createLaunchers({ fs, path, env = process.env, platform = process.platform, runPowerShell = null, openDb = null }) {
  const listar = (dir) => fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const abrir = openDb || ((file) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    return { all: (sql) => db.prepare(sql).all(), close: () => db.close() };
  });

  async function riot() {
    const raiz = path.join(env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'Metadata');
    const out = [];
    for (const entrada of await listar(raiz)) {
      if (!entrada.isDirectory()) continue;
      const produto = produtoRiot(entrada.name);
      if (!produto) continue;
      const yaml = await fs.readFile(path.join(raiz, entrada.name, `${entrada.name}.product_settings.yaml`), 'utf8').catch(() => '');
      const pasta = lerYamlRiot(yaml);
      if (!pasta) continue;
      const nome = RIOT_NOMES[produto.produto] || ultimoTrecho(path.dirname(pasta)) || produto.produto;
      out.push({ id: `riot-${slugDe(nome)}`, source: 'riot', name: nome, installDir: pasta, exe: null, installed: true, riotProduct: produto.produto, patchline: produto.canal });
    }
    return out;
  }

  async function battlenet() {
    const arquivo = path.join(env.ProgramData || 'C:\\ProgramData', 'Battle.net', 'Agent', 'product.db');
    const bytes = await fs.readFile(arquivo).catch(() => null);
    return lerProductDb(bytes).map((item) => ({ id: `battlenet-${slugDe(item.nome)}`, source: 'battlenet', name: item.nome, installDir: item.pasta, exe: null, installed: true, bnetCode: item.codigo }));
  }

  async function lutris() {
    const home = env.HOME || '';
    for (const arquivo of [`${home}/.local/share/lutris/pga.db`, `${home}/.var/app/net.lutris.Lutris/data/lutris/pga.db`]) {
      if (!(await fs.stat(arquivo).then(() => true).catch(() => false))) continue;
      let db = null;
      try { db = abrir(arquivo); return jogosLutris(db.all('SELECT * FROM games')); } catch { /* banco travado ou versão estranha: próximo */ } finally { try { db?.close(); } catch { /* já fechado */ } }
    }
    return [];
  }

  async function vanguard() {
    if (platform !== 'win32' || !runPowerShell) return avaliarVanguard(null);
    try { return avaliarVanguard(JSON.parse((await runPowerShell(VANGUARD_SCRIPT, 15000)).stdout || '{}')); } catch { return avaliarVanguard(null); }
  }

  async function scan() {
    if (platform === 'linux') return lutris();
    if (platform !== 'win32') return [];
    const listas = await Promise.all([riot().catch(() => []), battlenet().catch(() => [])]);
    return listas.flat();
  }

  return { scan, riot, battlenet, lutris, vanguard };
}

module.exports = { createLaunchers, lerYamlRiot, produtoRiot, lerProductDb, textosProtobuf, jogosLutris, avaliarVanguard, vanguardFixBody, VANGUARD_SCRIPT, RIOT_NOMES, BNET_NOMES };
