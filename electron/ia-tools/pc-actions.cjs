/*
 * Modo Jarvis no PC (0.11.17, item 24): ferramentas da IA para abrir, focar e fechar apps, abrir sites e pastas, ver
 * processos e mexer em volume, plano de energia e brilho. A saúde e o desempenho do PC vêm primeiro: o executor não
 * deixa mudança rodar no meio de um teste do Cortex, e aqui:
 *  - programas do sistema só pelo caminho completo (system-path.cjs), argumentos em lista (nunca uma linha de shell);
 *  - fechar é sempre o pedido educado (WM_CLOSE pelo taskkill sem /F; no Linux o wmctrl -c): o app pergunta se quer
 *    salvar. Nada força o fechamento (Fronteira 3), e processos do sistema, anticheats e o próprio Nexo não fecham;
 *  - sites só https sem usuário, senha nem porta; pastas só as conhecidas do usuário.
 *
 * deps: { platform, run(file, args, { timeout }) -> { code, stdout }, openExternal(url), openPath(dir), folders: { id: path },
 *         exists(file), topProcesses() -> [{ name, cpu, memMb }], env }
 */
'use strict';

const path = require('path');
const { systemTool } = require('../system-path.cjs');
const { t, fmtList } = require('../../src/i18n.js');

const APP_RE = '^[\\p{L}\\p{N} ._+-]{1,60}$';
const PROC_RE = '^[\\p{L}\\p{N} ._+-]{1,60}$';
// Nunca fecham (sistema, anticheat, o próprio Nexo): a lista confere o nome sem ".exe" e sem caixa.
const PROTECTED = new Set(['system', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'dwm', 'explorer', 'fontdrvhost', 'audiodg',
  'easyanticheat', 'easyanticheat_eos', 'beservice', 'vgc', 'vgtray', 'faceit', 'faceitclient', 'gameguard', 'xigncode', 'nprotect', 'ricochet',
  'msmpeng', 'securityhealthservice', 'nexo', 'nexo device care', 'electron', 'systemd', 'init', 'xorg', 'xwayland', 'gnome-shell', 'kwin_x11', 'kwin_wayland', 'plasmashell', 'pipewire', 'pulseaudio', 'dbus-daemon']);
const PLANS = { equilibrado: '381b4222-f694-41f0-9685-ff5bb260df2e', desempenho: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', economia: 'a1841308-3541-4fab-bc81-f71556f20b4a' };
const LINUX_PROFILES = { equilibrado: 'balanced', desempenho: 'performance', economia: 'power-saver' };
/** O plano pelo id daqui; um plano da pessoa (guid:…) ou desconhecido vira "o anterior". */
const nomePlano = (id) => t(`system.ia.pc.plano.${Object.hasOwn(PLANS, id || '') ? id : 'anterior'}`);
const GUID_RE = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;
const BIN_DIRS = ['/usr/bin', '/usr/local/bin', '/bin'];

/** O comando do PowerShell com os valores como argumentos literais do bloco: $args[0], $args[1]… */
const psLiteral = (v) => `'${String(v).replace(/['\u2018\u2019\u201a\u201b]/g, (q) => q + q)}'`;
const psCommand = (script, args = []) => `& { ${script} }${args.map((a) => ` ${psLiteral(a)}`).join('')}`;
// Abrir app no Windows: primeiro como no Executar (exe, App Paths); senão, pelo nome no Menu Iniciar (Get-StartApps,
// que também acha os apps da Microsoft Store, como o Spotify) e abre pelo shell:AppsFolder. O nome mais curto que
// contém o pedido ganha ("Epic Games Launcher" acha "Epic Games Launcher", "spotify" acha "Spotify").
const OPEN_APP_SCRIPT = [
  '$q = [string]$args[0]',
  'try { Start-Process -FilePath $q -ErrorAction Stop; Write-Output $q; exit 0 } catch { }',
  "$app = Get-StartApps | Where-Object { $_.Name -like ('*' + $q + '*') } | Sort-Object { $_.Name.Length } | Select-Object -First 1",
  "if (-not $app) { $p = $q -split ' '; $app = Get-StartApps | Where-Object { $n = $_.Name; ($p | Where-Object { $n -like ('*' + $_ + '*') }).Count -eq $p.Count } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }",
  "if ($app) { Start-Process -FilePath ('shell:AppsFolder\\' + $app.AppID); Write-Output $app.Name; exit 0 }",
  'exit 2'
].join('\n');

const baseName = (name) => String(name || '').trim().toLowerCase().replace(/\.exe$/, '');
const isProtected = (name) => PROTECTED.has(baseName(name));

function createPcTools(deps = {}) {
  const platform = deps.platform || process.platform;
  const win = platform === 'win32';
  const env = deps.env || process.env;
  const exists = typeof deps.exists === 'function' ? deps.exists : () => false;
  const run = async (file, args, timeout = 8000) => {
    if (typeof deps.run !== 'function') throw new Error(t('system.ia.pc.semExecucao'));
    return deps.run(file, args, { timeout });
  };
  /** Ferramenta do Linux pelo caminho fixo (nunca pelo PATH); sem ela, null. */
  const linuxBin = (name) => BIN_DIRS.map((d) => path.posix.join(d, name)).find((f) => exists(f)) || null;
  // Com -Command, o PowerShell junta tudo o que vem depois ao texto do comando e o $args fica vazio (na 0.11.17 o
  // "abre o Spotify" chamava Start-Process sem nome). Os valores entram como argumentos de um bloco & { }, em aspas
  // simples literais (aspa dobrada, inclusive as tipográficas, que o PowerShell também lê como aspa).
  const ps = (script, args = []) => run(systemTool('powershell', { platform, env }), ['-NoProfile', '-NonInteractive', '-Command', psCommand(script, args)]);

  async function volumeWin(acao, passos) {
    const key = { subir: 175, descer: 174, mudo: 173 }[acao];
    const n = acao === 'mudo' ? 1 : passos;
    await ps('$w = New-Object -ComObject WScript.Shell; for ($i = 0; $i -lt [int]$args[1]; $i++) { $w.SendKeys([char][int]$args[0]) }', [String(key), String(n)]);
  }
  async function volumeLinux(acao, passos) {
    const wpctl = linuxBin('wpctl');
    if (wpctl) {
      if (acao === 'mudo') return run(wpctl, ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
      return run(wpctl, ['set-volume', '@DEFAULT_AUDIO_SINK@', `${passos * 2}%${acao === 'subir' ? '+' : '-'}`]);
    }
    const pactl = linuxBin('pactl');
    if (!pactl) throw new Error(t('system.ia.pc.faltaPrograma', { nome: 'wpctl' }));
    if (acao === 'mudo') return run(pactl, ['set-sink-mute', '@DEFAULT_SINK@', 'toggle']);
    return run(pactl, ['set-sink-volume', '@DEFAULT_SINK@', `${acao === 'subir' ? '+' : '-'}${passos * 2}%`]);
  }

  async function currentPlan() {
    if (win) {
      const out = await run(systemTool('powercfg', { platform, env }), ['/getactivescheme']);
      const guid = (GUID_RE.exec(String(out?.stdout || '')) || [])[1];
      return Object.keys(PLANS).find((k) => PLANS[k] === String(guid || '').toLowerCase()) || (guid ? `guid:${guid.toLowerCase()}` : null);
    }
    const bin = linuxBin('powerprofilesctl');
    if (!bin) return null;
    const cur = String((await run(bin, ['get']))?.stdout || '').trim();
    return Object.keys(LINUX_PROFILES).find((k) => LINUX_PROFILES[k] === cur) || null;
  }
  async function setPlan(plano) {
    if (win) {
      const guid = plano.startsWith('guid:') ? plano.slice(5) : PLANS[plano];
      const out = await run(systemTool('powercfg', { platform, env }), ['/setactive', guid]);
      if (out && out.code) throw new Error(t('system.ia.pc.planoRecusado'));
      return;
    }
    const bin = linuxBin('powerprofilesctl');
    if (!bin) throw new Error(t('system.ia.pc.faltaPrograma', { nome: 'powerprofilesctl' }));
    const out = await run(bin, ['set', LINUX_PROFILES[plano]]);
    if (out && out.code) throw new Error(t('system.ia.pc.planoRecusado'));
  }
  async function brightness() {
    if (win) {
      const out = await ps('(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness');
      const v = Number.parseInt(String(out?.stdout || '').trim(), 10);
      return Number.isFinite(v) ? v : null;
    }
    const bin = linuxBin('brightnessctl');
    if (!bin) return null;
    const cur = Number.parseInt(String((await run(bin, ['get']))?.stdout || ''), 10);
    const max = Number.parseInt(String((await run(bin, ['max']))?.stdout || ''), 10);
    return cur >= 0 && max > 0 ? Math.round((cur / max) * 100) : null;
  }
  async function setBrightness(nivel) {
    if (win) {
      const out = await ps('$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1; Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte][int]$args[0] } | Out-Null', [String(nivel)]);
      if (out && out.code) throw new Error(t('system.ia.pc.semBrilho'));
      return;
    }
    const bin = linuxBin('brightnessctl');
    if (!bin) throw new Error(t('system.ia.pc.faltaPrograma', { nome: 'brightnessctl' }));
    await run(bin, ['set', `${nivel}%`]);
  }

  const volume = {
    name: 'pc_volume', classe: 'reversivel',
    description: 'Sobe, desce (passos de 2%) ou alterna o mudo do som do PC.',
    params: { properties: { acao: { type: 'string', enum: ['subir', 'descer', 'mudo'] }, passos: { type: 'integer', minimum: 1, maximum: 25 } }, required: ['acao'] },
    async run({ acao, passos = 5 }) {
      if (win) await volumeWin(acao, passos); else await volumeLinux(acao, passos);
      const inverso = acao === 'mudo' ? { acao: 'mudo' } : { acao: acao === 'subir' ? 'descer' : 'subir', passos };
      return { ok: true, resumo: t(`system.ia.pc.volume.${acao}`, { n: passos * 2 }), undo: inverso };
    },
    async undo(args) { return this.run(args); }
  };

  return [
    {
      name: 'pc_abrir_site', classe: 'reversivel',
      description: 'Abre um site https no navegador padrão.',
      params: { properties: { url: { type: 'string', maxLength: 500, pattern: '^https://' } }, required: ['url'] },
      async run({ url }) {
        let u;
        try { u = new URL(url); } catch { return { ok: false, resumo: t('system.ia.pc.enderecoInvalido') }; }
        if (u.protocol !== 'https:' || u.username || u.password || u.port) return { ok: false, resumo: t('system.ia.pc.soHttps') };
        await deps.openExternal(u.href);
        return { ok: true, resumo: t('system.ia.pc.abri', { nome: u.hostname }) };
      }
    },
    {
      name: 'pc_abrir_pasta', classe: 'leitura',
      description: 'Abre uma pasta conhecida do usuário no gerenciador de arquivos.',
      params: { properties: { pasta: { type: 'string', enum: ['downloads', 'documentos', 'area-de-trabalho', 'imagens', 'musicas', 'videos'] } }, required: ['pasta'] },
      async run({ pasta }) {
        const dir = deps.folders && deps.folders[pasta];
        if (!dir) return { ok: false, resumo: t('system.ia.pc.semPasta') };
        const err = await deps.openPath(dir);
        return err ? { ok: false, resumo: t('system.ia.pc.pastaNaoAbriu', { motivo: String(err).slice(0, 120) }) } : { ok: true, resumo: t('system.ia.pc.abriPasta', { pasta: t(`system.ia.pc.pasta.${pasta}`) }) };
      }
    },
    {
      name: 'pc_abrir_app', classe: 'reversivel',
      description: 'Abre um programa pelo nome (como no Executar do Windows ou o .desktop no Linux).',
      params: { properties: { app: { type: 'string', maxLength: 60, pattern: APP_RE } }, required: ['app'] },
      async run({ app }) {
        if (win) {
          const out = await ps(OPEN_APP_SCRIPT, [app]);
          if (!out || out.code) return { ok: false, resumo: t('system.ia.pc.semAppMenu', { app }) };
          const nome = String(out.stdout || '').trim().split(/\r?\n/).pop() || app;
          return { ok: true, resumo: t('system.ia.pc.abri', { nome: nome.slice(0, 80) }) };
        }
        const bin = linuxBin('gtk-launch');
        if (!bin) return { ok: false, resumo: t('system.ia.pc.faltaPrograma', { nome: 'gtk-launch' }) };
        const out = await run(bin, [app]);
        return out && out.code ? { ok: false, resumo: t('system.ia.pc.semApp', { app }) } : { ok: true, resumo: t('system.ia.pc.abri', { nome: app }) };
      }
    },
    {
      name: 'pc_focar_app', classe: 'leitura',
      description: 'Traz para a frente a janela de um programa já aberto.',
      params: { properties: { app: { type: 'string', maxLength: 60, pattern: APP_RE } }, required: ['app'] },
      async run({ app }) {
        if (win) {
          const out = await ps('if (-not (New-Object -ComObject WScript.Shell).AppActivate($args[0])) { exit 3 }', [app]);
          return out && out.code ? { ok: false, resumo: t('system.ia.pc.semJanela', { app }) } : { ok: true, resumo: t('system.ia.pc.trouxe', { app }) };
        }
        const bin = linuxBin('wmctrl');
        if (!bin) return { ok: false, resumo: t('system.ia.pc.faltaPrograma', { nome: 'wmctrl' }) };
        const out = await run(bin, ['-a', app]);
        return out && out.code ? { ok: false, resumo: t('system.ia.pc.semJanela', { app }) } : { ok: true, resumo: t('system.ia.pc.trouxe', { app }) };
      }
    },
    {
      name: 'pc_fechar_app', classe: 'destrutiva',
      description: 'Pede para um programa fechar (o pedido educado: ele pergunta se quer salvar). Nunca força.',
      params: { properties: { processo: { type: 'string', maxLength: 60, pattern: PROC_RE } }, required: ['processo'] },
      async run({ processo }) {
        if (isProtected(processo)) return { ok: false, resumo: t('system.ia.pc.protegido', { app: processo }) };
        if (win) {
          const exe = /\.exe$/i.test(processo) ? processo : `${processo}.exe`;
          const out = await run(systemTool('taskkill', { platform, env }), ['/IM', exe]);
          return out && out.code ? { ok: false, resumo: t('system.ia.pc.naoFechou', { app: processo }) } : { ok: true, resumo: t('system.ia.pc.pediFechar', { app: processo }) };
        }
        const bin = linuxBin('wmctrl');
        if (!bin) return { ok: false, resumo: t('system.ia.pc.semWmctrlFechar') };
        const out = await run(bin, ['-c', processo]);
        return out && out.code ? { ok: false, resumo: t('system.ia.pc.semJanela', { app: processo }) } : { ok: true, resumo: t('system.ia.pc.pediFechar', { app: processo }) };
      }
    },
    {
      name: 'pc_processos', classe: 'leitura',
      description: 'Lista os programas que mais usam processador e memória agora.',
      params: { properties: {} },
      async run() {
        if (typeof deps.topProcesses !== 'function') return { ok: false, resumo: t('system.ia.pc.semProcessos') };
        const list = (await deps.topProcesses() || []).slice(0, 8).map((p) => ({ nome: String(p.name || '').slice(0, 60), cpu: p.cpu ?? null, memMb: p.memMb ?? p.memoryMb ?? null }));
        return { ok: true, resumo: list.length ? t('system.ia.pc.pesados', { nomes: fmtList(list.slice(0, 3).map((p) => p.nome)) }) : t('system.ia.pc.nadaPesado'), dados: { processos: list } };
      }
    },
    volume,
    {
      name: 'pc_energia', classe: 'reversivel',
      description: 'Troca o plano de energia: equilibrado, desempenho ou economia.',
      params: { properties: { plano: { type: 'string', enum: Object.keys(PLANS) } }, required: ['plano'] },
      undoParams: { properties: { plano: { type: 'string', pattern: '^(?:equilibrado|desempenho|economia|guid:[0-9a-f-]{36})$' } }, required: ['plano'] },
      async run({ plano }) {
        const antes = await currentPlan().catch(() => null);
        if (antes === plano) return { ok: true, resumo: t('system.ia.pc.planoJaEra', { plano: nomePlano(plano) }) };
        await setPlan(plano);
        return { ok: true, resumo: t('system.ia.pc.planoMudou', { antes: nomePlano(antes), depois: nomePlano(plano) }), undo: antes ? { plano: antes } : null };
      },
      async undo({ plano }) { await setPlan(plano); return { ok: true, resumo: t('system.ia.pc.planoVoltou', { plano: nomePlano(plano) }) }; }
    },
    {
      name: 'pc_brilho', classe: 'reversivel',
      description: 'Ajusta o brilho da tela (notebooks e monitores que aceitam), de 0 a 100.',
      params: { properties: { nivel: { type: 'integer', minimum: 0, maximum: 100 } }, required: ['nivel'] },
      async run({ nivel }) {
        const antes = await brightness().catch(() => null);
        await setBrightness(nivel);
        return { ok: true, resumo: antes === null ? t('system.ia.pc.brilho', { nivel }) : t('system.ia.pc.brilhoMudou', { antes, nivel }), undo: antes === null ? null : { nivel: antes }, medido: { valor: nivel, unidade: '%' } };
      },
      async undo(args) { return this.run(args); }
    }
  ];
}

module.exports = { psCommand, OPEN_APP_SCRIPT, PLANS, PROTECTED, createPcTools, isProtected };
