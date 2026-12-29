/*
 * Diagnóstico de rede: "a internet está boa, mas os sites demoram para abrir".
 *
 * O que mede (só leitura, alguns segundos):
 *  - DNS: quanto o servidor de DNS que o PC usa demora para responder (nomes conhecidos e um nome novo, que não está
 *    em cache nenhum), comparado com o DNS da Cloudflare (1.1.1.1) e do Google (8.8.8.8);
 *  - o caminho completo do sistema (getaddrinfo: cache, arquivo hosts, DNS);
 *  - conexão direta (TCP) por IPv4 e, se o PC tem endereço IPv6 público, por IPv6: IPv6 "meio quebrado" faz cada site
 *    tentar primeiro o caminho que não funciona;
 *  - proxy: o configurado responde? Quanto demora a procura automática de proxy (WPAD)?
 *  - pacotes que somem no caminho: se um pacote inteiro chega à Cloudflare e ao Google (electron/net/mtu-qos.cjs);
 *  - o caminho de um site de verdade (DNS, conexão, criptografia e primeira resposta);
 *  - a velocidade em que o cabo ou o Wi-Fi conectou (cabo bom em porta de 100 Mbps é um clássico).
 *
 * Nada aqui muda o PC: as correções ficam em main.cjs/elevate.cjs, com confirmação e registro no Diário.
 */
const { t, tp, fmtDate, fmtNumber } = require('../src/i18n.js');
const { PUBLIC, maisRapido, naoMexer } = require('./net/auto-dns.cjs');
const { createDoh } = require('./net/doh.cjs');
const { createMtu, criarEnvio } = require('./net/mtu-qos.cjs');
const { checagem } = require('./net/rpm.cjs');

const NAMES = ['www.google.com', 'www.youtube.com', 'www.wikipedia.org', 'www.microsoft.com', 'www.cloudflare.com', 'www.amazon.com'];
const DOH_DESDE = 19645; // a compilação do Windows que tem DNS criptografado
const ENVIO = 'https://speed.cloudflare.com/__up';
const HTTP_PROBES = ['https://www.google.com/generate_204', 'https://cp.cloudflare.com/generate_204'];

const median = (list) => { const v = list.filter(Number.isFinite).sort((a, b) => a - b); if (!v.length) { return null; } const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const round = (value) => (Number.isFinite(value) ? Math.round(value) : null);

/**
 * Windows: adaptador da rota padrão, DNS (de DHCP ou fixo), proxy do usuário e a preferência de IPv6. "empresa": domínio,
 * conta da empresa (Entra), rede de domínio ou regra de DNS do administrador; ali o Nexo não troca o DNS.
 */
const WINDOWS_INFO = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
$idx = if ($route) { [int]$route.ifIndex } else { 0 }
$a = if ($idx) { Get-NetAdapter -InterfaceIndex $idx } else { $null }
$v4 = @(); $v6 = @(); $static4 = @(); $static6 = @()
if ($idx) {
  $v4 = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4).ServerAddresses)
  $v6 = @((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv6).ServerAddresses)
  if ($a) {
    $g = $a.InterfaceGuid
    $s4 = (Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$g" -Name NameServer).NameServer
    $s6 = (Get-ItemProperty -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters\Interfaces\$g" -Name NameServer).NameServer
    if ($s4) { $static4 = @($s4 -split '[ ,]+' | Where-Object { $_ }) }
    if ($s6) { $static6 = @($s6 -split '[ ,]+' | Where-Object { $_ }) }
  }
}
$is = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
$p = Get-ItemProperty -LiteralPath $is
$conn = (Get-ItemProperty -LiteralPath "$is\Connections" -Name DefaultConnectionSettings).DefaultConnectionSettings
$auto = $null; if ($conn -and $conn.Length -gt 8) { $auto = [bool]($conn[8] -band 8) }
$politica = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient'
$regra = Get-ItemProperty -LiteralPath $politica
$empresa = [bool](Get-CimInstance Win32_ComputerSystem).PartOfDomain -or
  @(Get-ChildItem -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\CloudDomainJoin\JoinInfo').Count -gt 0 -or
  ($idx -and "$((Get-NetConnectionProfile -InterfaceIndex $idx).NetworkCategory)" -eq 'DomainAuthenticated') -or
  [bool]$regra.NameServer -or $null -ne $regra.DoHPolicy -or @(Get-ChildItem -LiteralPath "$politica\DnsPolicyConfig").Count -gt 0
$mtu = if ($idx) { (Get-NetIPInterface -InterfaceIndex $idx -AddressFamily IPv4).NlMtu } else { $null }
$dc = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters' -Name DisabledComponents).DisabledComponents
[pscustomobject]@{
  ifIndex = $idx; mtu = if ($mtu) { [int]$mtu } else { $null }; gateway = if ($route) { [string]$route.NextHop } else { '' }
  empresa = $empresa; virtual = [bool]($a -and -not $a.HardwareInterface)
  adapter = if ($a) { [pscustomobject]@{ name = [string]$a.Name; description = [string]$a.InterfaceDescription; linkSpeed = [string]$a.LinkSpeed; media = [string]$a.PhysicalMediaType; bps = [long]$a.ReceiveLinkSpeed } } else { $null }
  dnsV4 = @($v4 | ForEach-Object { [string]$_ }); dnsV6 = @($v6 | ForEach-Object { [string]$_ })
  staticV4 = @($static4); staticV6 = @($static6)
  proxyEnable = [int]$p.ProxyEnable; proxyServer = [string]$p.ProxyServer; autoConfigUrl = [string]$p.AutoConfigURL; autoDetect = $auto
  disabledComponents = if ($null -ne $dc) { [int]$dc } else { $null }
} | ConvertTo-Json -Compress -Depth 4`;

function createNetDoctor({ dns, net, https, os, fs, platform = process.platform, runPowerShell, resolveProxy, carga, reserva, sondarTamanho, randomBytes = require('node:crypto').randomBytes, now = () => performance.now() }) {
  const doh = createDoh({ https, randomBytes, now });
  const mtus = sondarTamanho ? createMtu({ sondar: sondarTamanho, enviar: criarEnvio({ https, url: ENVIO, now }) }) : null;
  const timed = async (work, timeoutMs) => {
    const start = now();
    let timer;
    try {
      await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); })]);
      return { ms: round(now() - start), ok: true };
    } catch (error) { return { ms: round(now() - start), ok: false, error: String(error?.code || error?.message || error).slice(0, 40) }; }
    finally { clearTimeout(timer); }
  };

  /** Um servidor de DNS: os nomes conhecidos (um de cada vez) e dois nomes novos (sem cache em lugar nenhum). */
  async function dnsServer(server) {
    const resolver = new dns.promises.Resolver({ timeout: 2500, tries: 1 });
    resolver.setServers([server]);
    const known = [];
    for (const name of NAMES) known.push(await timed(() => resolver.resolve4(name), 3000));
    const fresh = [];
    for (let i = 0; i < 2; i += 1) {
      const name = `nexo-${randomBytes(6).toString('hex')}.wikipedia.org`;
      // Nome inexistente: a resposta "não existe" também mede a ida até o DNS da internet.
      fresh.push(await timed(() => resolver.resolve4(name).catch((error) => { if (error?.code === 'ENOTFOUND' || error?.code === 'ENODATA') { return null; } throw error; }), 3000));
    }
    const okKnown = known.filter((r) => r.ok);
    return { server, medianMs: round(median(okKnown.map((r) => r.ms))), worstMs: okKnown.length ? Math.max(...okKnown.map((r) => r.ms)) : null, failures: known.length - okKnown.length, tries: known.length,
      freshMs: round(median(fresh.filter((r) => r.ok).map((r) => r.ms))), freshFailures: fresh.filter((r) => !r.ok).length };
  }

  const tcp = (host, port, timeoutMs = 2500) => timed(() => new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    socket.once('connect', () => { socket.destroy(); resolve(); });
    socket.once('error', (error) => { socket.destroy(); reject(error); });
    socket.setTimeout(timeoutMs, () => { socket.destroy(); reject(new Error('timeout')); });
  }), timeoutMs + 200);

  async function tcpMedian(host, port) {
    const runs = [];
    for (let i = 0; i < 3; i += 1) runs.push(await tcp(host, port));
    const ok = runs.filter((r) => r.ok);
    return { host, ok: ok.length > 0, ms: round(median(ok.map((r) => r.ms))), failures: runs.length - ok.length };
  }

  /** Um site de verdade, com as fases: DNS, conexão, criptografia (TLS) e primeira resposta. */
  function httpProbe(url) {
    return new Promise((resolve) => {
      const start = now();
      const out = { url, ok: false };
      const finish = (extra = {}) => { if (out.done) { return; } out.done = true; delete out.done; resolve({ ...out, ...extra, totalMs: round(now() - start) }); };
      let request;
      try {
        request = https.get(url, { agent: false, timeout: 8000, headers: { 'user-agent': 'NexoDeviceCare-diagnostico' } }, (response) => {
          out.firstByteMs = round(now() - start);
          out.status = response.statusCode;
          out.ok = response.statusCode < 500;
          response.resume();
          response.on('end', () => finish());
        });
      } catch (error) { finish({ error: String(error?.code || error?.message).slice(0, 40) }); return; }
      request.on('socket', (socket) => {
        socket.on('lookup', () => { out.dnsMs = round(now() - start); });
        socket.on('connect', () => { out.connectMs = round(now() - start); out.family = socket.remoteFamily || null; });
        socket.on('secureConnect', () => { out.tlsMs = round(now() - start); });
      });
      request.on('timeout', () => { request.destroy(new Error('timeout')); });
      request.on('error', (error) => finish({ error: String(error?.code || error?.message).slice(0, 40) }));
    });
  }

  /** Informação do sistema (Windows pelo PowerShell; Linux pelos arquivos do sistema). */
  async function systemInfo() {
    if (platform === 'win32') {
      try { const result = await runPowerShell(WINDOWS_INFO, 30000); return JSON.parse(String(result.stdout || '').trim() || '{}'); } catch { return {}; }
    }
    const info = { dnsV4: [], dnsV6: [], staticV4: [], staticV6: [], adapter: null };
    try {
      const resolv = await fs.readFile('/etc/resolv.conf', 'utf8');
      for (const line of resolv.split('\n')) { const m = /^\s*nameserver\s+(\S+)/.exec(line); if (m) (net.isIPv6(m[1]) ? info.dnsV6 : info.dnsV4).push(m[1]); }
    } catch { /* sem resolv.conf */ }
    try {
      const route = await fs.readFile('/proc/net/route', 'utf8');
      const dev = route.split('\n').slice(1).map((line) => line.trim().split(/\s+/)).find((cols) => cols[1] === '00000000')?.[0];
      if (dev) {
        const speed = Number(String(await fs.readFile(`/sys/class/net/${dev}/speed`, 'utf8').catch(() => '')).trim());
        info.mtu = Number(String(await fs.readFile(`/sys/class/net/${dev}/mtu`, 'utf8').catch(() => '')).trim()) || null;
        const wireless = await fs.stat(`/sys/class/net/${dev}/wireless`).then(() => true).catch(() => false);
        info.adapter = { name: dev, description: dev, linkSpeed: speed > 0 ? `${speed >= 1000 ? speed / 1000 : speed} ${speed >= 1000 ? 'Gbps' : 'Mbps'}` : '', media: wireless ? 'Native 802.11' : '802.3', bps: speed > 0 ? speed * 1e6 : 0 };
      }
    } catch { /* sem rota */ }
    const proxy = process.env.https_proxy || process.env.HTTPS_PROXY || '';
    info.proxyEnable = proxy ? 1 : 0;
    // Só o host:porta do proxy (sem esquema nem caminho), sem regex que volta atrás em textos longos.
    const bare = proxy.replace(/^https?:\/\//, '');
    info.proxyServer = bare.includes('/') ? bare.slice(0, bare.indexOf('/')) : bare;
    return info;
  }

  const hasPublicIpv6 = () => Object.values(os.networkInterfaces()).flat().some((item) => item && !item.internal && (item.family === 'IPv6' || item.family === 6) && !/^(fe80|fc|fd|::1)/i.test(item.address));

  async function measure() {
    const info = await systemInfo();
    const systemServers = [...new Set([...(info.dnsV4 || []), ...(dns.getServers?.() || [])].filter((ip) => net.isIPv4(ip)))].slice(0, 2);
    const results = { info, platform };
    results.dnsSystem = [];
    for (const server of systemServers) results.dnsSystem.push(await dnsServer(server));
    results.dnsPublic = { cloudflare: await dnsServer(PUBLIC.cloudflare.v4[0]), google: await dnsServer(PUBLIC.google.v4[0]) };
    // O Windows que sabe usar DNS criptografado escolhe pelo que vai usar.
    if (platform === 'win32' && Number(os.release?.().split('.')[2]) >= DOH_DESDE) results.dnsDoh = { cloudflare: await doh(PUBLIC.cloudflare.doh, NAMES.slice(0, 3)), google: await doh(PUBLIC.google.doh, NAMES.slice(0, 3)) };
    results.reserva = reserva?.() || null;
    results.lookup = await timed(() => dns.promises.lookup('www.wikipedia.org'), 6000);
    results.ipv4 = await tcpMedian(PUBLIC.cloudflare.v4[0], 443);
    results.hasIpv6 = hasPublicIpv6();
    results.ipv6 = results.hasIpv6 ? await tcpMedian(PUBLIC.cloudflare.v6[0], 443) : null;
    if (info.proxyEnable && info.proxyServer) {
      const target = String(info.proxyServer).split(';').map((part) => part.replace(/^\w+=/, '')).find(Boolean) || '';
      const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(target);
      results.proxy = m ? { server: target, ...(await tcp(m[1], Number(m[2]))) } : { server: target, ok: false, error: 'formato' };
    }
    if (resolveProxy) {
      const start = now();
      let answer = null;
      try { answer = await Promise.race([resolveProxy('https://www.google.com/'), new Promise((resolve) => { setTimeout(() => resolve('TIMEOUT'), 12000); })]); } catch { answer = null; }
      results.proxyLookup = { ms: round(now() - start), result: String(answer || '').slice(0, 80) };
    }
    results.mtu = mtus && results.ipv4.ok ? await mtus.medir(info.mtu, [PUBLIC.cloudflare.v4[0], PUBLIC.google.v4[0]]).catch(() => null) : null;
    results.http = [];
    for (const url of HTTP_PROBES) results.http.push(await httpProbe(url));
    results.carga = carga?.() || null; // o último teste da internet cheia (só roda quando a pessoa pede)
    return results;
  }

  return { measure, systemInfo, analyze, PUBLIC };
}

const NAO_MEXER_MTU = new Set(['empresa', 'vpn']);
const NAO_MEXER = { empresa: 'system.rede.dnsEmpresa', vpn: 'system.rede.dnsVpn', proprio: 'system.rede.dnsProprio' };

/** A frase do topo do diagnóstico. */
function resumo(problems, warnings) {
  if (problems && warnings) return t('system.rede.resumoProblemasAvisos', { problemas: tp('system.rede.problemas', problems), avisos: tp('system.rede.avisos', warnings) });
  if (problems) return tp('system.rede.achamos', problems);
  return warnings ? tp('system.rede.nadaGrave', warnings) : t('system.rede.tudoCerto');
}

/**
 * Transforma as medidas em verificações (ok, aviso, problema) e correções sugeridas. Puro, para testar sem rede.
 * Cada correção tem um id fixo que o processo principal sabe executar.
 */
function analyze(m) {
  const checks = [];
  const fixes = new Map();
  const add = (check) => checks.push(check);
  const ms = (value) => (Number.isFinite(value) ? `${value} ms` : t('system.rede.semResposta'));
  const win = m.platform === 'win32';

  // DNS: o do PC contra o melhor público.
  const sys = (m.dnsSystem || []).filter(Boolean);
  const sysBest = sys.slice().sort((a, b) => (a.medianMs ?? 1e9) - (b.medianMs ?? 1e9))[0] || null;
  const pubs = Object.entries(m.dnsPublic || {}).map(([id, r]) => ({ id, ...r }));
  const pubBest = pubs.find((p) => p.id === maisRapido({ comum: m.dnsPublic })?.id) || null;
  const escolha = maisRapido({ doh: m.dnsDoh, comum: m.dnsPublic })?.id;
  const intocavel = NAO_MEXER[naoMexer(m.info)];
  const sysMs = sysBest?.medianMs;
  const sysFails = sys.length ? Math.min(...sys.map((r) => r.failures)) : 0;
  const sysFresh = sysBest?.freshMs;
  const pubFresh = pubBest?.freshMs;
  if (!sys.length) {
    add({ id: 'dns', level: 'aviso', title: t('system.rede.dnsPc'), detail: t('system.rede.naoDeuDescobrirQualDns') });
  } else {
    const slow = (sysFails >= 2) || (Number.isFinite(sysMs) && sysMs > 150) || (Number.isFinite(sysFresh) && sysFresh > 450) || (!Number.isFinite(sysMs));
    const publicHelps = pubBest && Number.isFinite(pubBest.medianMs) && (!Number.isFinite(sysMs) || (pubBest.medianMs * 2 < sysMs && sysMs - pubBest.medianMs > 60) || sysFails >= 2 || (Number.isFinite(sysFresh) && Number.isFinite(pubFresh) && sysFresh > 450 && pubFresh * 2 < sysFresh));
    const dono = PUBLIC[pubBest?.id]?.label;
    const medido = { servidor: sysBest.server, tempo: ms(sysMs), novo: ms(sysFresh), falhas: sysFails, tentativas: sysBest.tries };
    const detail = [t(sysFails ? 'system.rede.dnsMedidoFalhas' : 'system.rede.dnsMedido', medido),
      pubBest && t('system.rede.dnsPublico', { dono, tempo: ms(pubBest.medianMs), novo: ms(pubFresh) })].filter(Boolean).join(' ');
    if (slow && publicHelps && intocavel) {
      add({ id: 'dns', level: 'aviso', title: t('system.rede.dnsSuaRedeEstaLento'), detail: `${detail} ${t(intocavel)}` });
    } else if (slow && publicHelps) {
      add({ id: 'dns', level: 'problema', title: t('system.rede.dnsSuaRedeEstaLento'), detail: `${detail} ${t('system.rede.dnsLentoDetalhe')}`, fix: 'dns-publico' });
      fixes.set('dns-publico', { id: 'dns-publico', provider: escolha, label: t('system.rede.usarDns', { dono: PUBLIC[escolha].label }), windowsOnly: true, admin: true, reversible: true });
    } else if (slow) {
      add({ id: 'dns', level: 'aviso', title: t('system.rede.dnsLentoMasRedeToda'), detail: `${detail} ${t('system.rede.redeLentaDetalhe')}` });
    } else {
      add({ id: 'dns', level: 'ok', title: t('system.rede.dnsRespondendoBem'), detail });
    }
  }

  if (m.reserva) {
    add({ id: 'dns-reserva', level: 'aviso', title: t('system.rede.dnsReservaTitulo'), detail: t('system.rede.dnsReservaDetalhe', { hora: fmtDate(m.reserva.at, { hour: '2-digit', minute: '2-digit' }) }), fix: 'dns-rede' });
    fixes.set('dns-rede', { id: 'dns-rede', label: t('system.rede.dnsRedeVoltar'), windowsOnly: true, admin: false, reversible: false });
  }

  // Caminho completo do sistema (cache, hosts, DNS).
  if (m.lookup) {
    if (!m.lookup.ok) add({ id: 'lookup', level: 'problema', title: t('system.rede.windowsNaoConseguiuResolverSite'), detail: m.lookup.error ? t('system.rede.consultaFalhouErro', { erro: m.lookup.error, tempo: ms(m.lookup.ms) }) : t('system.rede.consultaFalhou', { tempo: ms(m.lookup.ms) }), fix: 'limpar-dns' });
    else if (m.lookup.ms > 800) add({ id: 'lookup', level: 'aviso', title: t('system.rede.consultaNomesSistemaEstaLenta'), detail: t('system.rede.levouAcharWwwWikipediaOrg', { ms: ms(m.lookup.ms) }), fix: 'limpar-dns' });
    else add({ id: 'lookup', level: 'ok', title: t('system.rede.consultaNomesSistema'), detail: t('system.rede.acharSiteConhecido', { ms: ms(m.lookup.ms) }) });
  }

  // IPv4 e IPv6.
  if (m.ipv4) {
    if (!m.ipv4.ok) add({ id: 'ipv4', level: 'problema', title: t('system.rede.semConexaoDiretaPelaInternet'), detail: t('system.rede.naoDeuConectar11') });
    else add({ id: 'ipv4', level: m.ipv4.ms > 120 ? 'aviso' : 'ok', title: t('system.rede.conexaoPelaInternetIpv4'), detail: t(m.ipv4.ms > 120 ? 'system.rede.ipv4Alto' : 'system.rede.ipv4Tempo', { tempo: ms(m.ipv4.ms) }) });
  }
  if (m.hasIpv6 && m.ipv6) {
    if (!m.ipv6.ok && m.ipv4?.ok) {
      add({ id: 'ipv6', level: 'problema', title: t('system.rede.ipv6ConfiguradoMasSemFuncionar'), detail: t('system.rede.pcTemEnderecoIpv6Operadora'), fix: 'preferir-ipv4' });
      fixes.set('preferir-ipv4', { id: 'preferir-ipv4', label: t('system.rede.preferirIpv4'), windowsOnly: true, admin: true, reversible: true, restart: true });
    } else if (m.ipv6.ok) add({ id: 'ipv6', level: 'ok', title: t('system.rede.ipv6Funcionando'), detail: t('system.rede.ipv6Tempo', { tempo: ms(m.ipv6.ms) }) });
  } else if (m.hasIpv6 === false) add({ id: 'ipv6', level: 'ok', title: 'IPv6', detail: t('system.rede.estePcNaoTemIpv6') });

  // Proxy.
  const info = m.info || {};
  if (m.proxy) {
    if (!m.proxy.ok) {
      add({ id: 'proxy', level: 'problema', title: t('system.rede.proxyConfiguradoNaoResponde'), detail: t('system.rede.windowsMandaInternetPeloProxy', { server: m.proxy.server }), fix: 'desligar-proxy' });
      fixes.set('desligar-proxy', { id: 'desligar-proxy', label: t('system.rede.desligarProxy'), windowsOnly: true, admin: false, reversible: true });
    } else add({ id: 'proxy', level: 'aviso', title: t('system.rede.internetPassaProxy'), detail: t('system.rede.proxyRespondeuVoceNaoSabe', { server: m.proxy.server, ms: ms(m.proxy.ms) }), fix: 'abrir-proxy' });
  }
  if (m.proxyLookup) {
    const auto = info.autoDetect === true || Boolean(info.autoConfigUrl);
    if (m.proxyLookup.ms > 1500 && auto) {
      add({ id: 'wpad', level: 'problema', title: t('system.rede.procuraAutomaticaProxyDemora'), detail: t('system.rede.proxyDemora', { segundos: fmtNumber(m.proxyLookup.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }), fix: info.autoDetect === true && !info.autoConfigUrl ? 'desligar-autodetect' : 'abrir-proxy' });
      if (info.autoDetect === true && !info.autoConfigUrl) fixes.set('desligar-autodetect', { id: 'desligar-autodetect', label: t('system.rede.desligarDeteccaoAutomaticaProxy'), windowsOnly: true, admin: false, reversible: true });
    } else add({ id: 'wpad', level: 'ok', title: t('system.rede.configuracaoProxy'), detail: t(/DIRECT/i.test(m.proxyLookup.result) ? 'system.rede.semProxy' : 'system.rede.comProxy', { proxy: m.proxyLookup.result, tempo: ms(m.proxyLookup.ms) }) });
  }
  if ([...checks].some((c) => c.fix === 'abrir-proxy')) fixes.set('abrir-proxy', { id: 'abrir-proxy', label: t('system.rede.abrirConfiguracoesProxy'), windowsOnly: true, admin: false, reversible: false });

  // Site de verdade.
  const okProbes = (m.http || []).filter((p) => p.ok);
  if ((m.http || []).length) {
    if (!okProbes.length) add({ id: 'http', level: 'problema', title: t('system.rede.sitesTesteNaoAbriram'), detail: t('system.rede.sitesDetalhe', { erros: (m.http || []).map((p) => p.error || p.status).filter(Boolean).join(', ') || ms(null) }) });
    else {
      const best = okProbes.slice().sort((a, b) => a.totalMs - b.totalMs)[0];
      const tls = Number.isFinite(best.tlsMs) && Number.isFinite(best.connectMs) ? best.tlsMs - best.connectMs : null;
      const level = best.firstByteMs > 1500 ? 'problema' : best.firstByteMs > 700 ? 'aviso' : 'ok';
      const conexao = Number.isFinite(best.connectMs) && Number.isFinite(best.dnsMs) ? best.connectMs - best.dnsMs : best.connectMs;
      const etapas = { site: new URL(best.url).hostname, nome: ms(best.dnsMs), conexao: ms(conexao), criptografia: ms(tls), primeira: ms(best.firstByteMs) };
      const slowTls = Number.isFinite(tls) && tls > 600 && Number.isFinite(m.ipv4?.ms) && m.ipv4.ms < 150;
      add({ id: 'http', level: slowTls && level === 'ok' ? 'aviso' : level, title: level === 'ok' ? t('system.rede.abrindoSiteVerdade') : t('system.rede.siteVerdadeDemorou'), detail: `${t('system.rede.siteEtapas', etapas)}${slowTls ? ` ${t('system.rede.criptografiaLenta')}` : ''}` });
    }
  }

  // Pacotes que somem no caminho (electron/net/mtu-qos.cjs).
  if (m.mtu?.estado === 'buraco') {
    const mexe = win && !NAO_MEXER_MTU.has(naoMexer(info)) && Number(info.ifIndex) > 0;
    add({ id: 'mtu', level: 'problema', title: t('system.rede.pacotesSomem'), detail: `${t('system.rede.pacotesSomemDetalhe', { mtu: m.mtu.mtu, cabe: m.mtu.cabe })}${mexe ? '' : ` ${t('system.rede.pacotesSomemRoteador', { cabe: m.mtu.cabe })}`}`, ...(mexe && { fix: 'mtu-certo' }) });
    if (mexe) fixes.set('mtu-certo', { id: 'mtu-certo', mtu: m.mtu.cabe, label: t('system.rede.usarPacoteMenor', { cabe: m.mtu.cabe }), windowsOnly: true, admin: true, reversible: true });
  } else if (['certo', 'avisa', 'so-ping'].includes(m.mtu?.estado)) add({ id: 'mtu', level: 'ok', title: t('system.rede.pacotesPassam'), detail: t(m.mtu.estado === 'certo' ? 'system.rede.pacotesPassamInteiros' : 'system.rede.pacotesPassamAjustados', { mtu: m.mtu.mtu }) });

  // Velocidade do link.
  const adapter = info.adapter;
  if (adapter) {
    const wired = /802\.3/.test(String(adapter.media)) && !/802\.11|wireless|wi-?fi/i.test(`${adapter.media} ${adapter.description}`);
    const mbps = Number(adapter.bps) ? Number(adapter.bps) / 1e6 : null;
    if (wired && Number.isFinite(mbps) && mbps > 0 && mbps <= 100) add({ id: 'link', level: 'aviso', title: t('system.rede.caboLento', { velocidade: adapter.linkSpeed || `${mbps} Mbps` }), detail: t('system.rede.caboBomNumaPortaGigabit', { description: adapter.description }) });
    else add({ id: 'link', level: 'ok', title: wired ? t('system.rede.caboRede') : 'Wi-Fi', detail: adapter.linkSpeed ? t('system.rede.conectadoA', { placa: adapter.description, velocidade: adapter.linkSpeed }) : `${adapter.description}.` });
  }

  const cheia = checagem(m.carga, { t, fmtNumber });
  if (cheia) add(cheia);

  // Sempre à mão: limpar o cache de DNS; e, só no Windows, o reparo profundo como último recurso.
  fixes.set('limpar-dns', { id: 'limpar-dns', label: t('system.rede.limparCacheDns'), windowsOnly: false, admin: false, reversible: false });
  if (win) fixes.set('reparo-profundo', { id: 'reparo-profundo', label: t('system.rede.reparoProfundoRede'), windowsOnly: true, admin: true, reversible: false, restart: true, lastResort: true });

  const problems = checks.filter((c) => c.level === 'problema').length;
  const warnings = checks.filter((c) => c.level === 'aviso').length;
  const usable = [...fixes.values()].filter((fix) => win || !fix.windowsOnly);
  return { checks, fixes: usable, problems, warnings, summary: resumo(problems, warnings) };
}

module.exports = { createNetDoctor, analyze, PUBLIC, NAMES, WINDOWS_INFO };
