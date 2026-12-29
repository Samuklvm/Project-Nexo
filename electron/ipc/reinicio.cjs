/*
 * Processo principal · rede e reinício: o doutor da rede, a varredura do sistema e o teste com reinício (que retoma
 * depois do boot, só com a pessoa presente).
 */
const { app, powerMonitor } = require('electron');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createSystemScan, validateChange: validateScanChange, TWEAKS: SCAN_TWEAKS } = require('../system-scan.cjs');
const BootGuard = require('../boot-guard.cjs');
const ActiveHours = require('../system/active-hours.cjs');
const Reinicio = require('../../src/cortex/reinicio.cjs');
const { createRebootTest } = require('../reboot-test.cjs');
const nodeNet = require('net');
const NetDoctor = require('../net-doctor.cjs');
const { sondarPeloColetor, sondarPeloPing } = require('../net/mtu-qos.cjs');
const { linuxTool } = require('../system-path.cjs');
const Externos = require('../external-whitelist.cjs');
const { daRede } = require('../snapshots/registro.cjs');
const { t } = require('../../src/i18n.js');

const RELOGIO = 'timerglobal';

module.exports = function instalar(nx) {
  const {
    elevate, getCpuUsage, labBench, labState, noteInterruption, registerIpcHandler, runCode, runPowerShellCode,
    sendToWindow, showWindow
  } = nx;
  const netDoctor = NetDoctor.createNetDoctor({
    dns: require('dns'), net: nodeNet, https: require('https'), os, fs, platform: process.platform, runPowerShell: runPowerShellCode, carga: () => nx.redeCarga?.ultima(), reserva: () => nx.dns?.emUso(),
    sondarTamanho: process.platform === 'win32' ? sondarPeloColetor(async (args) => (await runCode(nx.coletor, args, 15000)).stdout) : sondarPeloPing(runCode, linuxTool),
    resolveProxy: (url) => { try { return require('electron').session.defaultSession.resolveProxy(url); } catch { return Promise.resolve(null); } }
  });
  let netBusy = false;
  let ultimoMtu = null; // o que o último diagnóstico mediu: a correção só usa esse número
  registerIpcHandler('net:diagnose', async () => {
    if (netBusy) throw new Error(t('system.rede.diagnosticoRedeJaEstaRodando'));
    netBusy = true;
    try {
      const measured = await netDoctor.measure();
      const result = NetDoctor.analyze(measured);
      const info = measured.info || {};
      ultimoMtu = measured.mtu?.estado === 'buraco' ? { ifIndex: Number(info.ifIndex), mtu: measured.mtu.cabe } : null;
      return { ...result, at: Date.now(), platform: process.platform,
        context: { ifIndex: Number(info.ifIndex) || null, adapter: info.adapter?.name || null, dnsV4: (info.dnsV4 || []).slice(0, 4), staticDns: [...(info.staticV4 || []), ...(info.staticV6 || [])].slice(0, 6), disabledComponents: info.disabledComponents ?? null, proxyEnable: info.proxyEnable ?? null, proxyServer: info.proxyServer || null, autoDetect: info.autoDetect ?? null } };
    } finally { netBusy = false; }
  });
  const INTERNET_SETTINGS = String.raw`HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings`;
  /** Liga ou desliga o bit "Detectar configurações automaticamente" (byte 8, valor 8) do DefaultConnectionSettings. */
  const autoDetectScript = (on) => String.raw`
$k = '${INTERNET_SETTINGS}\Connections'
$b = (Get-ItemProperty -LiteralPath $k -Name DefaultConnectionSettings -ErrorAction Stop).DefaultConnectionSettings
if ($b.Length -le 8) { throw 'formato desconhecido' }
$b[8] = if (${on ? '$true' : '$false'}) { $b[8] -bor 8 } else { $b[8] -band (255 -bxor 8) }
$b[4] = [byte](($b[4] + 1) % 256)
Set-ItemProperty -LiteralPath $k -Name DefaultConnectionSettings -Value ([byte[]]$b) -ErrorAction Stop
'ok'`;
  registerIpcHandler('net:fix', async (_event, request) => {
    const id = String(request?.id || '');
    if (labState.running) throw new Error(t('system.rede.laboratorioEstaMedindoAgoraEspere'));
    const windowsOnly = ['dns-publico', 'dns-voltar', 'dns-rede', 'mtu-certo', 'mtu-voltar', 'preferir-ipv4', 'ipv4-voltar', 'desligar-proxy', 'proxy-voltar', 'desligar-autodetect', 'autodetect-voltar', 'abrir-proxy', 'reparo-profundo'];
    if (process.platform !== 'win32' && windowsOnly.includes(id)) throw new Error(t('system.rede.estaCorrecaoSoWindows'));
    const declined = (answer) => (answer.declined ? { declined: true } : null);
    if (process.platform === 'win32') await nx.copias.guardar({ origem: 'rede', valores: daRede(id) });
    if (id === 'limpar-dns') {
      if (process.platform === 'win32') {
        const plain = await runCode('ipconfig.exe', ['/flushdns'], 20000);
        if (plain.code === 0) return { ok: true };
        const answer = await elevate('net-flush', {});
        return declined(answer) || { ok: Boolean(answer.result?.ok), note: answer.result?.note || '' };
      }
      const flushed = await runCode('resolvectl', ['flush-caches'], 20000);
      return { ok: flushed.code === 0, note: flushed.code === 0 ? '' : t('system.rede.esteLinuxNaoTemCache') };
    }
    if (id === 'abrir-proxy') { await nx.abrirExterno('ms-settings:network-proxy', Externos.REGRAS.configuracoes); return { ok: true }; }
    if (id === 'dns-publico') return nx.dns.trocar(request?.provider);
    if (id === 'dns-voltar') return nx.dns.voltar(request?.before);
    if (id === 'dns-rede') return nx.dns.largarReserva();
    if (id === 'mtu-certo' || id === 'mtu-voltar') {
      const info = await netDoctor.systemInfo();
      const novo = id === 'mtu-certo' ? ultimoMtu : { ifIndex: Number(request?.before?.ifIndex), mtu: Number(request?.before?.mtu) };
      if (!novo || (id === 'mtu-certo' && Number(info.ifIndex) !== novo.ifIndex)) throw new Error(t('system.rede.redeMudouMedirDeNovo'));
      const before = { ifIndex: novo.ifIndex, mtu: info.mtu ?? null, adapter: info.adapter?.name || null };
      await nx.copias.guardar({ origem: 'rede', outros: [{ tipo: 'mtu', alvo: { ifIndex: before.ifIndex, adapter: before.adapter }, antes: { mtu: before.mtu } }] });
      const answer = await elevate('net-mtu', novo);
      if (answer.declined) return { declined: true };
      if (!answer.result?.ok) throw new Error(answer.result?.note || t('system.rede.windowsNaoAceitouMudanca'));
      return { ok: true, before, after: { mtu: novo.mtu } };
    }
    if (id === 'preferir-ipv4' || id === 'ipv4-voltar') {
      const info = await netDoctor.systemInfo();
      const current = Number.isInteger(info.disabledComponents) ? info.disabledComponents : null;
      const value = id === 'preferir-ipv4' ? ((current || 0) | 0x20) : (request?.before?.value === null || request?.before?.value === undefined ? null : Number(request.before.value));
      const answer = await elevate('net-ipv6', { value });
      if (answer.declined) return { declined: true };
      if (!answer.result?.ok) throw new Error(answer.result?.note || t('system.rede.windowsNaoAceitouMudanca'));
      return { ok: true, restart: true, before: { value: current }, after: { value } };
    }
    if (id === 'desligar-proxy' || id === 'proxy-voltar') {
      const on = id === 'proxy-voltar';
      const result = await runPowerShellCode(`Set-ItemProperty -LiteralPath '${INTERNET_SETTINGS}' -Name ProxyEnable -Value ${on ? 1 : 0} -ErrorAction Stop; 'ok'`, 15000);
      if (!/ok/.test(result.stdout)) throw new Error(t('system.rede.windowsNaoAceitouMudancaProxy'));
      return { ok: true, before: { proxyEnable: on ? 0 : 1 }, after: { proxyEnable: on ? 1 : 0 } };
    }
    if (id === 'desligar-autodetect' || id === 'autodetect-voltar') {
      const on = id === 'autodetect-voltar';
      const result = await runPowerShellCode(autoDetectScript(on), 15000);
      if (!/ok/.test(result.stdout)) throw new Error(t('system.rede.windowsNaoAceitouMudancaDeteccao'));
      return { ok: true, before: { autoDetect: !on }, after: { autoDetect: on } };
    }
    if (id === 'reparo-profundo') {
      const answer = await elevate('net-reset', {});
      if (answer.declined) return { declined: true };
      return { ok: Boolean(answer.result?.ok), restart: true, note: answer.result?.note || '' };
    }
    throw new Error(t('system.rede.correcaoDesconhecida'));
  });
  // ---- Raio-X do PC (registro e sistema) ----
  const systemScan = createSystemScan({ runPowerShell: runPowerShellCode, run: runCode, elevate: (task, args) => elevate(task, args), copiar: nx.copias.guardar, nativo: nx.energiaNativa,
    guardaDoPlano: { ler: () => nx.abrirEstado().load('raiox.planos')?.value, gravar: (v) => nx.abrirEstado().save('raiox.planos', v) }, perfilValendo: () => Boolean(nx.perfisJogo?.valendo()) });
  /** A leitura com a opção das horas ativas que serve a este PC (electron/system/active-hours.cjs). */
  const comHoras = async (scan) => {
    if (!scan?.supported) return scan;
    const baldes = await Promise.resolve().then(() => nx.cortex.horasLigado?.()).catch(() => null);
    return ActiveHours.recomendar(scan, ActiveHours.janela(baldes));
  };
  /** O relógio preciso está valendo para todos? Só um cochilo de 1 ms diz, e só depois de a pessoa ligar o ajuste. */
  const comRelogio = async (scan) => {
    const item = scan?.items?.find((entry) => entry.id === RELOGIO);
    if (item?.values[0] !== 1) return scan;
    try {
      const { naoPediu } = JSON.parse((await runCode(nx.coletor, ['--timer'], 15000)).stdout);
      if (naoPediu > 0) item.relogioMs = naoPediu;
    } catch { /* sem o coletor, o Raio-X segue sem esta linha */ }
    return scan;
  };
  const relogioNaBateria = (changes) => changes.some((c) => c.id === RELOGIO && !c.revert && (c.values || c.after)?.[0] === 1) && Boolean(powerMonitor?.isOnBatteryPower?.());
  registerIpcHandler('scan:run', async () => comRelogio(await comHoras(await systemScan.scan())));
  registerIpcHandler('scan:apply', async (_event, changes) => {
    if (labState.running) throw new Error(t('system.rede.laboratorioEstaMedindoAgoraEspere'));
    if (await rebootTest.active()) throw new Error(t('system.rede.haTesteReinicioAndamentoTermine'));
    const clean = (Array.isArray(changes) ? changes : []).slice(0, 160).map((change) => ({
      id: String(change?.id || '').slice(0, 48),
      values: Array.isArray(change?.values) ? change.values.slice(0, 8).map((value) => (value === null || typeof value === 'number' || typeof value === 'string' ? value : undefined)) : [],
      revert: change?.revert === true
    }));
    if (relogioNaBateria(clean)) throw new Error(t('system.reinicio.relogioNaBateria'));
    if (!systemScan.lidos().size) await systemScan.scan(); // pedido sem o Raio-X aberto: lê o valor de antes
    const antes = systemScan.lidos();
    const feito = await systemScan.apply(clean);
    nx.adiados.raioX(clean, antes, feito.failed);
    return { ...feito, after: await comHoras(feito.after) };
  });
  // ---- Teste com reinício (mede A/B atravessando reinícios; troca os valores pelo Raio-X) ----
  const rebootTest = createRebootTest({
    fs, path, dir: path.join(app.getPath('userData'), 'reboot-test'),
    run: runCode, runPowerShell: runPowerShellCode, apply: (changes) => systemScan.apply(changes), validate: validateScanChange,
    bench: labBench, cpuLoad: getCpuUsage, memory: () => ({ total: os.totalmem(), free: os.freemem() }), onBattery: async () => Boolean(powerMonitor?.isOnBatteryPower?.()),
    uptime: () => os.uptime(), exePath: process.execPath, isPackaged: app.isPackaged, emit: (channel, payload) => sendToWindow(channel, payload),
    reiniciar: nx.reinicioSeguro.contagem, boaHora: async () => (await nx.reinicioSeguro.conferir()).livre,
    onProblem: (kind, message) => noteInterruption('teste-com-reinicio', message, { motivo: kind })
  });
  const cleanRebootValue = (value) => (value === null || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 200) ? value : undefined);
  registerIpcHandler('reboot:status', async () => rebootTest.status());
  registerIpcHandler('reboot:start', async (_event, options) => {
    await nx.yieldCortex();
    if (labState.running) throw new Error(t('system.rede.laboratorioEstaMedindoAgoraEspere'));
    const changes = (Array.isArray(options?.changes) ? options.changes : []).slice(0, 160).map((change) => ({
      id: String(change?.id || '').slice(0, 48), label: String(change?.label || '').slice(0, 120), beforeLabel: String(change?.beforeLabel || '').slice(0, 80), afterLabel: String(change?.afterLabel || '').slice(0, 80),
      before: Array.isArray(change?.before) ? change.before.slice(0, 8).map(cleanRebootValue) : [], after: Array.isArray(change?.after) ? change.after.slice(0, 8).map(cleanRebootValue) : [],
      reboot: ['nao', 'sessao', 'reiniciar'].includes(change?.reboot) ? change.reboot : 'reiniciar', admin: change?.admin === true
    }));
    if (relogioNaBateria(changes)) throw new Error(t('system.reinicio.relogioNaBateria'));
    // Guarda pré-voo (0.11.15): BitLocker e Secure Boot lidos; nenhum ajuste do teste pode tocar no boot (BCD).
    const guard = await BootGuard.check({ runPowerShell: runPowerShellCode, changes, tweaks: SCAN_TWEAKS, bitlocker: nx.leituras.bitlocker });
    if (!guard.ok) throw new Error(guard.motivo);
    nx.pontoDeRetomada('reiniciar');
    return rebootTest.start({ changes, protocol: String(options?.protocol || 'completo'), goal: String(options?.goal || 'jogos'), auto: options?.auto === true });
  });
  /*
   * O teste com reinício que o Cortex prepara (modo extremo, Windows): serviços, rede ou placa de vídeo, um grupo por vez,
   * com a guarda pré-voo já conferida. Quem começa é a pessoa, na frente do PC (nunca reinicia sozinho).
   */
  registerIpcHandler('cortex:reboot-plan', async () => {
    if (process.platform !== 'win32') return { plan: null, guard: null, ativo: false };
    const prefs = nx.cortex.settings?.() || {};
    if (!prefs.extremo?.on) return { plan: null, guard: null, ativo: false };
    const status = await rebootTest.status().catch(() => null);
    if (status?.state?.status === 'running') return { plan: null, guard: null, ativo: true, rodando: true };
    const history = Array.isArray(status?.history) ? status.history : [];
    const lastChange = history[0]?.changes?.[0];
    const last = lastChange ? Reinicio.ORDER.find((group) => Reinicio.GROUPS[group].match({ id: lastChange.id, group: SCAN_TWEAKS.find((t) => t.id === lastChange.id)?.group })) || null : null;
    const scanned = await systemScan.scan().catch(() => null);
    const plan = Reinicio.pick(scanned?.items || [], { tested: Reinicio.testedIds(history, status?.state), maxRisk: prefs.maxRisk === 'alto' ? 'alto' : 'moderado', last });
    const guard = plan ? await BootGuard.check({ runPowerShell: runPowerShellCode, changes: plan.changes, tweaks: SCAN_TWEAKS, bitlocker: nx.leituras.bitlocker }) : null;
    return { plan, guard, ativo: true };
  });
  registerIpcHandler('reboot:continue', async () => rebootTest.tick({}));
  registerIpcHandler('reboot:restart', async (_event, options) => nx.reinicioSeguro.comClique(options, () => rebootTest.restart(15)));
  registerIpcHandler('reboot:abort-restart', async () => rebootTest.abortRestart());
  registerIpcHandler('reboot:cancel', async () => rebootTest.cancel());
  registerIpcHandler('reboot:ack', async (_event, id) => rebootTest.ack(String(id || '').slice(0, 40)));
  /** Ao abrir (inclusive pelo RunOnce depois de reiniciar): se há teste rodando, mostra a janela e continua. */
  async function resumeRebootTest(viaRunOnce, launchedAt) {
    if (process.platform !== 'win32') return;
    const current = await rebootTest.status().catch(() => null);
    if (current?.state?.status !== 'running') return;
    showWindow();
    sendToWindow('reboot:show', {});
    const result = await rebootTest.tick({ viaRunOnce, launchedAt }).catch(() => null);
    if (result) sendToWindow('reboot:status', result);
  }
  registerIpcHandler('lab:cancel', async () => { if (labState.signal) { labState.signal.cancelled = true; } return { ok: true }; });
  /** Um teste do Nexo está medindo ou mudando o PC agora: quem mexe no PC por causa de um jogo espera. */
  const medindo = () => Boolean(labState.running || nx.optState?.running || rebootTest.running());
  Object.assign(nx, { medindo, netDoctor, rebootTest, resumeRebootTest, systemScan });
};
