/*
 * Processo principal · a costura do Cortex: memória, ritmo, laboratório do Cortex, manutenção, descobertas e os
 * canais da tela. A lógica do Cortex mora em src/cortex/ (aqui só se liga).
 */
const { app, powerMonitor, net } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const NexoLab = require('../../src/lab.js');
const DeepLab = require('../deep-lab.cjs');
const { foregroundIsGame, FOREGROUND_SCRIPT } = require('../probe.cjs');
const { createCortex } = require('../../src/cortex/cortex.cjs');
const { createMemory: createCortexMemory } = require('../../src/cortex/memory.cjs');
const { createRhythm } = require('../../src/cortex/rhythm.js');
const { bindGameMemory, createBusy, createGameInForeground } = require('../cortex-host.cjs');
const { criarHospedeiro } = require('../cortex-remoto/hospedeiro.cjs');
const SalasRules = require('../../src/cortex/salas.cjs');
const { createStopDefrag, parseDefragList } = require('../health-stop.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(nx) {
  const {
    IS_LINUX, cortexIsGame, crumb, deepAnalysis, errorLog, fpsRunner, getCachedDrives, getHardwareSensors,
    getSystemSnapshot, healthState, labState, labSystem, linux, noteInterruption, probe, probeMatch, rebootTest,
    registerIpcHandler, runCode, runPowerShellCode, sendToWindow, systemScan
  } = nx;
  // Até a memória abrir (depois do app.whenReady), os canais respondem com um Cortex desligado.
  nx.cortex = createCortex({ memory: { ok: false, motivo: 'abrindo', get error() { return t('cortexMotor.cortexAindaEstaAbrindo'); } } });
  nx.cortexMemory = null;
  const cortexLab = { signal: null };
  /** O Nexo já roda como administrador (o Windows não pergunta nada ao gravar em HKLM). Lido uma vez por abertura. */
  nx.nexoAdminCache = null;
  async function nexoIsAdmin() {
    if (nx.nexoAdminCache !== null) return nx.nexoAdminCache;
    if (IS_LINUX) { nx.nexoAdminCache = typeof process.getuid === 'function' && process.getuid() === 0; return nx.nexoAdminCache; }
    if (process.platform !== 'win32') return false;
    const { code, stdout } = await runPowerShellCode('[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)', 15000);
    nx.nexoAdminCache = code === 0 && /true/i.test(stdout);
    return nx.nexoAdminCache;
  }
  /** Dá para mexer sem janela de permissão: o app já é administrador, ou a pessoa liberou o "Testar sozinho". */
  const semPerguntar = async () => (await nexoIsAdmin()) || nx.modoSozinho.liberado();
  /** O laboratório com os braços do registro (Windows): HKLM só quando dá sem perguntar, ou com a pessoa presente. */
  const deepLabSystem = (present = false) => (process.platform === 'win32' ? DeepLab.createDeepLabSystem({ base: labSystem, scan: systemScan, canElevateSilently: semPerguntar, present, fs, path, dir: path.join(app.getPath('userData'), 'lab') }) : labSystem);
  /** Recuperação do laboratório na abertura: o registro do laboratório profundo e o plano de energia. */
  const labRecover = () => deepLabSystem().recover();
  /** O lab como braço do Cortex: mesma trava do laboratório da pessoa (a saída do app espera a restauração). */
  /**
   * O que impede o teste do laboratório do Cortex agora (0.11.16, item 48): outro lab, benchmark, análise profunda, teste
   * com reinício ou otimização. `rebooting` vem lido antes (rebootTest.active() é assíncrono: a promessa em si sempre
   * seria verdadeira); o resto é conferido e marcado no mesmo passo síncrono, então nada começa no meio.
   */
  function cortexLabBlocker(rebooting, presente) {
    if (labState.running) return nx.tr('cortex.ocupado.laboratorio');
    if (nx.activeBench) return nx.tr('cortex.ocupado.teste');
    if (deepAnalysis.isRunning()) return nx.tr('cortex.ocupado.analise');
    if (rebooting === true) return nx.tr('cortex.ocupado.reinicio');
    if (nx.optState.running) return nx.tr('cortex.ocupado.otimizacao');
    if (!presente && nx.silencio.agora()) return nx.tr('cortex.ocupado.silencio'); // o teste faz barulho
    return null;
  }
  async function cortexLabRun(options) {
    const rebooting = await rebootTest.active().catch(() => false);
    const blocker = cortexLabBlocker(rebooting, options?.presente === true);
    // Bloqueio passageiro (motivo 'ocupado'): o Cortex não conta como teste feito e tenta de novo depois.
    if (blocker) throw Object.assign(new Error(blocker), { semCusto: true, motivo: 'ocupado' });
    labState.running = true;
    labState.signal = { cancelled: false };
    cortexLab.signal = labState.signal;
    try {
      await nx.silencio.folga();
      // O Cortex nunca cria ponto de restauração aqui (o UAC abriria com o PC desacompanhado): acima do risco baixo ele
      // traz o ponto criado no "Pode testar"; no risco baixo segue sem ponto.
      const { restorePoint, presente, ...rest } = options || {};
      const system = { ...deepLabSystem(presente === true), createRestorePoint: async () => restorePoint || { ok: false, created: false, note: nx.tr('cortex.ocupado.semPontoSozinho') } };
      const result = await NexoLab.run(system, { ...rest, signal: labState.signal });
      if (result.status === 'aborted') noteInterruption('laboratorio', result.reason, { guarda: result.guard || 'erro', origem: 'cortex' });
      if (result.restoreFailed) noteInterruption('laboratorio', t('cortexMotor.naoConseguiVoltarPlanoEnergia'), { etapa: 'restaurar', origem: 'cortex' });
      return result;
    } finally { labState.running = false; labState.signal = null; cortexLab.signal = null; }
  }
  const cortexBusy = createBusy({ labRunning: () => labState.running, optRunning: () => nx.optState.running, benchActive: () => Boolean(nx.activeBench), benchOwner: () => nx.activeBench?.owner || null, deepRunning: () => deepAnalysis.isRunning(), rebootActive: async () => await rebootTest.active(),
    probeRunning: () => probe.isRunning(), fpsRunning: () => fpsRunner.isRunning(), healthRunning: () => healthState.running });
  const cortexHealthRun = { child: null, cancelled: false, own: null };
  /** O fstrim do sistema (o caminho muda entre distribuições: /usr/sbin, ou /sbin sem o /usr mesclado). */
  const fstrimPath = () => ['/usr/sbin/fstrim', '/sbin/fstrim'].find((file) => { try { return require('fs').existsSync(file); } catch { return false; } }) || null;
  /*
   * O trabalho do Windows (ou do fstrim) ainda está acontecendo? Mede a CPU que ele usou em 5 s, não só se o processo
   * existe (o TiWorker também é do Windows Update e o defragsvc pode ficar ligado parado). SFC: sfc, TiWorker e
   * TrustedInstaller; unidade: defrag e o processo do serviço defragsvc. Leitura que falha lança ("não sei"): quem chama
   * decide (a espera do Cortex solta depois de 3 falhas seguidas).
   * O defragsvc pode morar num svchost dividido com outros serviços: aí a CPU daquele svchost não conta (é dos outros
   * também; n2-3), só o defrag.exe ou um processo só do defragsvc. O que isso deixa passar (o serviço ainda trabalhando
   * dentro do svchost dividido) é limitado pelo teto de 30 min da espera do Cortex.
   */
  async function healthWorkRunning(skill) {
    if (IS_LINUX) {
      const { code } = await runCode('pgrep', ['-f', '(^|/)fstrim |/nexo-helper[.]py'], 5000);
      if (code === 0) return true;
      if (code === 1) return false;
      throw new Error('não consegui ler o trabalho do Windows');
    }
    if (process.platform !== 'win32') return false;
    if (!(await nexoIsAdmin())) { // sem administrador, o Windows não mostra a CPU desses processos: quem lê é o serviço
      const usada = await nx.manutencao.cpuUsada(skill);
      if (usada === null) throw new Error(t('cortexMotor.naoConseguiLerTrabalhoWindows'));
      return usada > 0.5;
    }
    const names = skill === 'sfc' ? "'sfc','TiWorker','TrustedInstaller'" : "'defrag'";
    const service = skill === 'sfc' ? '' : "$id = (Get-CimInstance Win32_Service -Filter \"Name='defragsvc'\" -ErrorAction SilentlyContinue).ProcessId; if ($id) { $n = @(Get-CimInstance Win32_Service -Filter \"ProcessId=$id\" -ErrorAction SilentlyContinue).Count; $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($p) { $r += [pscustomobject]@{ id = [int]$p.Id; name = [string]$p.ProcessName; cpu = [double]$p.CPU; shared = ($n -gt 1) } } };";
    const script = `function NexoAmostra { $r = @(); foreach ($p in @(Get-Process -Name ${names} -ErrorAction SilentlyContinue)) { $r += [pscustomobject]@{ id = [int]$p.Id; name = [string]$p.ProcessName; cpu = [double]$p.CPU; shared = $false } }; ${service} ,$r }; $a = NexoAmostra; Start-Sleep -Seconds 5; $b = NexoAmostra; [pscustomobject]@{ a = @($a); b = @($b) } | ConvertTo-Json -Compress -Depth 4`;
    const { code, stdout } = await runPowerShellCode(script, 30000);
    let used = null;
    try { used = SalasRules.workCpuUsed(JSON.parse(String(stdout).trim())); } catch { used = null; }
    if (code !== 0 || !Number.isFinite(used)) throw new Error(t('cortexMotor.naoConseguiLerTrabalhoWindows'));
    return used > 0.5; // mais de meio segundo de CPU em 5 s: ainda trabalhando
  }
  const stopDefrag = createStopDefrag({
    personRunning: () => healthState.running,
    listDefrag: async () => {
      const script = "@(Get-Process -Name defrag,dfrgui -ErrorAction SilentlyContinue | ForEach-Object { $s = $_.StartTime; [pscustomobject]@{ pid = [int]$_.Id; name = [string]$_.ProcessName; start = $(if ($s) { [int64]([DateTimeOffset]$s).ToUnixTimeMilliseconds() } else { 0 }) } }) | ConvertTo-Json -Compress"; // início ilegível (0) nunca passa por ser o do Cortex
      const { code, stdout } = await runPowerShellCode(script, 15000);
      if (code !== 0) throw new Error(t('cortexMotor.naoConseguiListarDefrag'));
      return parseDefragList(stdout);
    },
    stop: () => runCode('sc.exe', ['stop', 'defragsvc'], 15000)
  });
  /** Com o app como administrador: a ferramenta do sistema abre daqui mesmo. */
  const healthRunHere = (skill, target) => new Promise((resolve) => {
    let file; let args;
    if (skill === 'sfc' && process.platform === 'win32') { file = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'sfc.exe'); args = ['/scannow']; }
    else if (skill === 'otimizar-unidade' && process.platform === 'win32' && /^[A-Z]$/i.test(String(target || ''))) { file = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'defrag.exe'); args = [`${String(target).toUpperCase()}:`, '/O', '/U', '/V']; }
    else if (skill === 'otimizar-unidade' && IS_LINUX && fstrimPath() && /^\/[\w\-./ @+]*$/.test(String(target || '')) && !String(target).includes('..')) { file = fstrimPath(); args = ['-v', String(target)]; }
    else { resolve({ ok: false, resumo: nx.tr('cortex.ocupado.semHabilidade') }); return; }
    cortexHealthRun.cancelled = false;
    const chunks = [];
    let child;
    try { child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (error) { resolve({ ok: false, resumo: String(error?.message || error).slice(0, 300) }); return; }
    cortexHealthRun.child = child;
    // O que o Cortex começou (pid e hora): o "parar" do serviço só mira este defrag (n2-2).
    cortexHealthRun.own = Number.isInteger(child.pid) ? { pid: child.pid, startedAt: Date.now() } : null;
    child.stdout.on('data', (b) => { if (chunks.length < 400) chunks.push(b); });
    child.stderr.on('data', (b) => { if (chunks.length < 400) chunks.push(b); });
    child.once('error', (error) => { cortexHealthRun.child = null; resolve({ ok: false, resumo: String(error?.message || error).slice(0, 300) }); });
    child.once('close', (code) => {
      cortexHealthRun.child = null;
      if (cortexHealthRun.cancelled) { resolve({ ok: false, cortada: true }); return; }
      resolve({ ok: code === 0, code: typeof code === 'number' ? code : null, resumo: SalasRules.toolText(Buffer.concat(chunks)) });
    });
  });
  const cortexHealth = {
    platform: process.platform,
    // HD fica de fora no Linux (o fstrim só serve para SSD); USB nunca.
    drives: async () => (await getCachedDrives().catch(() => [])).filter((d) => d && d.driveLetter && d.bus !== 'USB' && !(IS_LINUX && d.media === 'HDD')).map((d) => ({ letter: String(d.driveLetter), media: d.media || null })),
    windowsLast: async () => {
      if (IS_LINUX) { // o fstrim.timer do sistema conta como a otimização feita (todas as montagens)
        const enabled = (await runCode('systemctl', ['is-enabled', 'fstrim.timer'], 5000)).code === 0;
        if (!enabled) return {};
        const at = SalasRules.systemdLast((await runCode('systemctl', ['show', 'fstrim.timer', '-p', 'LastTriggerUSec', '--value'], 5000)).stdout.trim());
        if (!at) return {};
        return Object.fromEntries((await getCachedDrives().catch(() => [])).filter((d) => d && d.driveLetter).map((d) => [String(d.driveLetter), at]));
      }
      if (process.platform !== 'win32') return {};
      const script = "$e = Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Microsoft-Windows-Defrag'; Id=258} -MaxEvents 60 -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ t = [int64]([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); m = [string]$_.Message } }; @($e) | ConvertTo-Json -Compress";
      const { code, stdout } = await runPowerShellCode(script, 30000);
      if (code !== 0 || !stdout.trim()) return {};
      try { const parsed = JSON.parse(stdout); return SalasRules.defragLast(Array.isArray(parsed) ? parsed : [parsed]); } catch { return {}; }
    },
    // No Linux quem diz é o ajudante do pacote .deb (o polkit deixa quem administra o PC rodar o TRIM sem senha).
    canElevateSilently: async (skill) => (await semPerguntar()) || (IS_LINUX && skill === 'otimizar-unidade' && nx.manutencao.podeSozinho()),
    run: async (skill, target) => ((await nexoIsAdmin()) ? healthRunHere(skill, target) : nx.manutencao.rodar(skill, target)),
    // Matar o cliente não cancela o serviço: no defrag, pede ao defragsvc para parar (o Nexo está elevado neste caminho);
    // no SFC, nunca mata o TrustedInstaller no meio de um reparo.
    // O "parar" só mira o que o próprio Cortex começou (n-2), conferido logo antes de disparar (n2-2): sem um processo
    // dele, com a pessoa rodando pela sala, ou com outro defrag rodando (pid/início diferentes), nada.
    cancel: async (skill) => {
      const started = cortexHealthRun.child;
      const own = cortexHealthRun.own;
      cortexHealthRun.cancelled = true;
      if (await nx.manutencao.parar()) return; // o serviço para o que ele mesmo abriu
      try { started?.kill(); } catch { /* já saiu */ }
      if (skill !== 'sfc' && process.platform === 'win32' && started) await stopDefrag(own).catch(() => {});
    },
    // Depois do corte, na primeira janela profunda (o Cortex chama; nunca com a pessoa de volta): o trabalho parou mesmo?
    // Uma leitura (5 s de CPU); "não sei" não diz que parou.
    verifyStopped: async (skill) => !(await healthWorkRunning(skill).catch(() => true)),
    stillRunning: async (skill) => healthWorkRunning(skill)
  };
  /** O Linux mede CPU, quadros, latência, timer, memória e disco; rede fica restrita ao Windows, que detecta o roteador. */
  const cortexBench = (mode) => labSystem.bench(mode);
  /** Uma consulta do primeiro plano, com o mesmo detector das sessões; erro lança (o Cortex registra e conta como "não sei"). */
  async function cortexQueryForeground() {
    if (IS_LINUX) return foregroundIsGame({ fg: await linux.foreground() }, probeMatch, cortexIsGame.learn);
    if (process.platform !== 'win32') return null;
    if (nx.winEvents.disponivel()) return foregroundIsGame(await nx.winEvents.primeiroPlano(), probeMatch, cortexIsGame.learn);
    const { code, stdout } = await runPowerShellCode(FOREGROUND_SCRIPT, 15000);
    if (code !== 0) throw new Error(`a consulta do primeiro plano falhou (código ${code})`);
    const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    return foregroundIsGame(line ? JSON.parse(line) : null, probeMatch, cortexIsGame.learn);
  }
  const cortexGameInForeground = createGameInForeground({ lastProbe: () => nx.lastProbeSample, query: cortexQueryForeground });
  let cortexDescobertaRunner = null;
  function cortexDescoberta() {
    if (!cortexDescobertaRunner) {
      cortexDescobertaRunner = require('../descoberta.cjs').createDescoberta({
        fetch: (url, init) => net.fetch(url, init), ia: nx.ia,
        versao: app.getVersion(),
        context: async () => {
          const [snap, retrato] = await Promise.all([getSystemSnapshot, () => nx.detector.contexto()].map((ler) => Promise.resolve().then(ler).catch(() => null)));
          return { os: snap?.operatingSystem, cpu: snap?.cpuModel, gpus: (retrato?.gpus || []).map((g) => g.nome) };
        },
        log: (etapa, e) => { try { errorLog.record({ source: 'principal', level: 'aviso', message: `Descobertas: ${String((e && e.message) || e).slice(0, 300)}`, context: { etapa } }); } catch { /* registro indisponível */ } }
      });
    }
    return cortexDescobertaRunner;
  }
  /** As reflexões do Cortex saem no idioma da interface (17.2); a memória guarda só o que é neutro (passos, números). */
  const comIdioma = (messages) => (Array.isArray(messages) ? messages.map((m, i) => (i === 0 && m?.role === 'system' && nx.i18nMain ? { ...m, content: `${m.content}\nIdioma da interface: ${nx.i18nMain.name}. Escreva nesse idioma.` } : m)) : messages);
  const registrarMemoria = (etapa, msg, level = 'aviso') => { try { errorLog.record({ source: 'principal', level, message: `Memória: ${String(msg).slice(0, 300)}`, context: { etapa, vigia: 'memoria' } }); } catch { /* registro indisponível */ } };
  // Configuração mudou: além da tela, os modos vão pelo barramento até o state.db (voltam depois de reiniciar).
  const emitir = (channel, payload) => {
    sendToWindow(channel, payload);
    if (payload?.settings) nx.publicarModos(payload.settings);
    if (payload?.rhythm) nx.menteViva[payload.rhythm === 'profundo' ? 'saiu' : 'voltou'](); // PC parado = a pessoa saiu
  };
  /** IA na nuvem conectada: o modo recomendado do Cortex vira "Testar sozinho" (a escolha da pessoa continua valendo). */
  const iaConectada = () => { try { return nx.ia.connectedNow(); } catch { return false; } };
  const folgaDaIa = () => { try { return nx.ia.folga(); } catch { return null; } }; // quanto da cota grátis sobra para o Cortex
  // A carga da placa de vídeo da verificação é desenhada na janela (oculta na bandeja também serve): sem ela, não roda.
  const janelaPronta = () => Boolean(nx.mainWindow && !nx.mainWindow.isDestroyed());
  /** Quem edita, renderiza ou está numa chamada usa o PC mesmo sem tocar no mouse. */
  const ociosoSeg = () => (nx.porTipo?.naFrente() ? 0 : powerMonitor?.getSystemIdleTime?.());
  const naBateria = () => Boolean(powerMonitor?.isOnBatteryPower?.());
  // 0.11.18 (item 70): o driver de vídeo trocado há pouco vira pista do motor (o mesmo peek da Caixa-Preta).
  // 0.11.20: e os avisos dela viram a pergunta que o Cortex deixa pronta.
  const espiarImunidade = () => {
    try { const im = nx.imunidade?.peek?.(); const resumo = nx.resumoImunidade?.(); return im ? { driverMudouEm: im.driverMudouEm ?? null, aberturasDesde: im.aberturasDesde ?? null, avisos: resumo?.avisos || [], ssd: resumo?.ssd || [] } : null; } catch { return null; }
  };
  // 0.11.20: com um formato combinado (esquema), a IA pensa solta primeiro e só depois o texto dela é passado para o formato.
  const pensar = (extra) => async (messages, { trace = null, esquema = null, inteiro = false } = {}) => (await nx.menteViva.raciocinar(trace, (vivo) => {
    const opcoes = { freeOnly: true, ...extra, ...vivo };
    return esquema ? nx.ia.duasEtapas(comIdioma(messages), { ...opcoes, esquema, inteiro }) : nx.ia.ask(comIdioma(messages), opcoes);
  })).text;
  /** O que o Cortex pede ao app e espera a resposta: vale igual com ele aqui ou no processo auxiliar. */
  const pedidos = {
    labRun: cortexLabRun, labCancel: () => { if (cortexLab.signal) cortexLab.signal.cancelled = true; },
    bench: cortexBench, ...(typeof labSystem.quiet === 'function' ? { quiet: () => labSystem.quiet() } : {}),
    gameInForeground: cortexGameInForeground, busy: cortexBusy,
    sample: () => labSystem.sample(), restorePoint: () => labSystem.createRestorePoint(),
    // A análise profunda como instrumento do Cortex (ritmo profundo, no máximo 1 por dia sozinho; a pessoa voltando corta).
    deepRun: async () => { const result = await deepAnalysis.run({ origem: 'cortex' }); crumb('analise', result?.cancelled ? 'profunda-cortex-cancelada' : 'profunda-cortex', result?.findings ? String(result.findings.length) : ''); return result; },
    deepCancel: () => deepAnalysis.cancel(),
    // Calor no meio da verificação: os mesmos sensores que ela lê (Tj máx. quando o sensor diz), sem o sample() a cada 5 s.
    deepHeat: async () => ({ ...require('../../src/cortex/skills.cjs').heatOf(await getHardwareSensors()), cpuModel: os.cpus()[0]?.model || null, baseMHz: os.cpus()[0]?.speed || null }),
    // 0.11.20: quem mexe em quem nos minutos guardados. Só num worker do processo auxiliar; sem ele, o Cortex passa sem a conta.
    causal: (dados) => nx.utility.chamar('causal.pcmci', dados, { soLa: true, timeoutMs: 11 * 60000 }).catch((e) => { if (e?.message === 'ESEMAUXILIAR') return null; throw e; }),
    // Descobertas na internet (0.11.14): busca aberta com o nome do sistema e do processador, a IA lê e o Cortex só
    // agenda o que o Laboratório já sabe testar. Nada da internet roda direto (src/cortex/descoberta.js).
    discover: (options) => cortexDescoberta().run(options),
    // Fase 3 (0.11.16): o pacote do que o Cortex sabe e o pensamento em repouso só com IA grátis.
    pacote: async () => require('../../src/ia/conversa.js').packText(await nx.conversaContext({ semSintese: true })), // ele não relê a própria síntese
    pensar: pensar({ maxTokens: 500, origem: 'cortex' }),
    // 0.11.19: a mesma pergunta a várias IAs grátis de uma vez, e o desempate da IA paga (só se a pessoa ligou).
    pensarEmGrupo: (messages, { trace = null, n, evitar } = {}) => nx.menteViva.raciocinar(trace, ({ signal }) => nx.ia.enxame(comIdioma(messages), { signal, n, evitar, maxTokens: 500 })),
    desempatar: (messages, { trace = null } = {}) => nx.menteViva.raciocinar(trace, ({ signal }) => nx.ia.desempatar(comIdioma(messages), { signal })),
    cancelarPensar: () => { nx.menteViva.cancelar(); }
  };
  // 0.11.17 (item 29): métodos novos de teste, só dados declarativos validados (nada de código vindo da IA).
  const pensarCodigo = pensar({ maxTokens: 700, intencao: 'codigo' });

  /** O Cortex no processo principal: a flag desligada, ou o processo auxiliar fora do ar. */
  function abrirAqui() {
    const opened = createCortexMemory({ dir: path.join(app.getPath('userData'), 'cortex'), log: registrarMemoria });
    nx.cortexMemory = opened.ok ? opened.memory : null;
    nx.cortex = createCortex({
      ...pedidos, memory: opened, rhythm: createRhythm(), now: Date.now, platform: process.platform, isGame: cortexIsGame,
      idleSec: ociosoSeg, onBattery: naBateria, iaConnected: iaConectada, iaFolga: folgaDaIa, deepReady: janelaPronta,
      imunidade: espiarImunidade, rotulo: nx.conversaLabel,
      // Saúde: otimizar unidade e SFC como habilidades (sozinho só com elevação silenciosa; senão, um cartão).
      health: cortexHealth,
      compositor: require('../forge/test-composer.cjs').createTestComposer({ pensar: pensarCodigo }),
      emit: emitir, viver: nx.viver, log: (entry) => errorLog.record(entry)
    });
    return () => nx.cortex.start({ snapshot: getSystemSnapshot, version: app.getVersion() });
  }

  /** O retrato que o Cortex lê sem esperar quando mora no processo auxiliar (a cada 2 s). */
  let jogosMandados = '';
  function ambiente(completo) {
    const biblioteca = nx.library.execNames();
    const vistos = cortexIsGame.nomes();
    const jogos = JSON.stringify([biblioteca, vistos]);
    const mudou = completo || jogos !== jogosMandados;
    jogosMandados = jogos;
    return {
      idioma: nx.i18nMain?.locale, ociosoSeg: ociosoSeg() ?? 0, bateria: naBateria(), ia: iaConectada(), folga: folgaDaIa(), janela: janelaPronta(),
      imunidade: espiarImunidade(),
      ...(mudou ? { biblioteca, vistos } : {})
    };
  }
  /** O Cortex no processo auxiliar (0.11.18, itens 1 e 17), que vira o único a escrever no memoria.db. null: abra aqui. */
  async function abrirLa() {
    if (!nx.flags?.valor('app.utilityWorker')) return null;
    const { platform, ...saude } = cortexHealth;
    nx.cortexRemoto = criarHospedeiro({
      host: nx.utility, ambiente, saude, deps: { ...pedidos, pensarCodigo, snapshot: getSystemSnapshot },
      config: { dir: path.join(app.getPath('userData'), 'cortex'), plataforma: platform, versao: app.getVersion() },
      aoEmitir: emitir, aoViver: nx.viver, aoRegistrar: (entry) => errorLog.record(entry),
      aoDesistir: () => { nx.cortexRemoto = null; ligarCortex(abrirAqui()).catch((error) => registrarMemoria('reabrir', error?.message || error, 'erro')); }
    });
    const la = await nx.cortexRemoto.abrir();
    if (!la) { nx.cortexRemoto = null; return null; }
    nx.cortex = la.cortex;
    nx.cortexMemory = la.memoria;
    return la.comecar;
  }
  async function ligarCortex(comecar) {
    if (nx.cortexMemory) { try { await bindGameMemory(cortexIsGame, nx.cortexMemory); } catch { /* sem os jogos vistos, só aprende de novo */ } }
    await comecar();
  }
  async function startCortex() {
    await ligarCortex((await abrirLa()) || abrirAqui());
    await nx.retomarModos();
    startTestLibrary();
  }
  /** Ao sair do app. → promessa quando é preciso esperar o processo auxiliar fechar o banco; null quando já fechou. */
  function fecharCortex() {
    const remoto = nx.cortexRemoto;
    nx.cortexRemoto = null;
    nx.cortex.stop();
    const memory = nx.cortexMemory;
    nx.cortexMemory = null;
    if (remoto) return remoto.fechar();
    try { memory?.close(); } catch { /* a memória grava o que faltar na próxima abertura */ }
    return null;
  }
  /**
   * 0.11.17 (itens 30 e 31): a Biblioteca Global de Métodos de Teste, 5 min depois de abrir e a cada 24 h. Baixar e
   * conferir é sempre; publicar e votar, só com a telemetria ligada (electron/forge/test-library.cjs).
   */
  function startTestLibrary() {
    const { createTestLibraryClient, hwClass } = require('../forge/test-library.cjs');
    const composer = require('../forge/test-composer.cjs').createTestComposer({});
    const hw = () => hwClass({ platform: process.platform, cpuModel: os.cpus()[0]?.model, cores: os.cpus().length });
    const run = async () => {
      try {
        const cloud = typeof nx.withCloud === 'function' ? await nx.withCloud() : null;
        if (!cloud?.configured || typeof cloud.testLibrary !== 'function' || nx.cortex?.ativo === false || typeof nx.cortex?.metodos !== 'function') return;
        const telemetria = Boolean((await cloud.status())?.telemetry);
        await createTestLibraryClient({ lista: async () => nx.cdn?.ler('biblioteca.json'), cloud, cortex: nx.cortex, composer, hw, telemetria: () => telemetria }).rodar();
      } catch (e) { errorLog.record({ source: 'principal', level: 'aviso', message: 'A biblioteca de métodos de teste falhou', context: { erro: String(e?.message || e).slice(0, 200) } }); }
    };
    const first = setTimeout(run, 5 * 60 * 1000);
    first.unref?.();
    const daily = setInterval(run, 24 * 3600 * 1000);
    daily.unref?.();
  }
  /**
   * A pessoa vai começar o lab, um benchmark, a análise profunda, a otimização ou um teste com reinício: corta o teste
   * do Cortex (vira "interrompido", não prova) e espera ele largar o PC — o lab do Cortex volta ao original antes.
   */
  async function yieldCortex() {
    await nx.silencio.folga(); // o teste começa no modo de energia de sempre
    if (!(await nx.cortex.cancelActive())) return;
    for (let i = 0; i < 120 && (nx.cortex.rhythm().testando || cortexLab.signal); i += 1) await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  const cortexInv = (inv) => { const n = Number(inv); if (!Number.isInteger(n) || n <= 0) throw new Error(nx.tr('cortex.ocupado.investigacaoInvalida')); return n; };
  registerIpcHandler('cortex:minute', async (_event, minute) => { nx.cortex.observeMinute(minute); nx.pulso?.minuto(minute); try { nx.medidas?.observar(minute); } catch { /* envio.db ocupado: a próxima gravação leva */ } return { ok: true }; });
  registerIpcHandler('cortex:event', async (_event, event) => { nx.cortex.observeEvent(event); return { ok: true }; });
  registerIpcHandler('cortex:session', async (_event, session) => { nx.cortex.observeSession(session); return { ok: true }; });
  // Sala Sessões: a lista vem da memória eterna em páginas; o relatório junta o resumo eterno e a câmera; a migração é única.
  registerIpcHandler('cortex:sessions-page', async (_event, options) => nx.cortex.sessionsPage({ before: options?.before && typeof options.before === 'object' ? { at: Number(options.before.at), id: Number(options.before.id) } : null, limit: Number(options?.limit) || 12 }));
  registerIpcHandler('cortex:session-get', async (_event, id) => nx.cortex.sessionGet(String(id || '').slice(0, 80)));
  // Sala Laboratório: a memória do lab (evidência, bloqueios e rodadas) mora na memória eterna; recomeçar não apaga nada.
  registerIpcHandler('cortex:lab-memory', async () => nx.cortex.labMemory());
  registerIpcHandler('cortex:migrate-lab', async (_event, local) => nx.cortex.migrateLab(local && typeof local === 'object' ? local : null));
  registerIpcHandler('cortex:lab-restart', async () => ({ ok: await nx.cortex.labRestart() }));
  registerIpcHandler('cortex:health', async () => nx.cortex.healthView());
  Object.assign(nx, { cortexGameInForeground, cortexInv, fecharCortex, labRecover, startCortex, yieldCortex });
};
