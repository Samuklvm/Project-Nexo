// Fatia 17.6 (itens 43 a 47): detector multi-sinal, anti-cheats passivos, GPU híbrida, telas/VRR, árvore de processos,
// contexto de apps, PCI IDs, a análise juntando tudo, a ferramenta da IA e o aviso do Vanguard.
const test = require('node:test');
const assert = require('node:assert');
const Tree = require('../electron/detect/process-tree.cjs');
const Apps = require('../electron/detect/apps-context.cjs');
const AC = require('../electron/detect/anticheat.cjs');
const Gpu = require('../electron/detect/gpu-hybrid.cjs');
const Mon = require('../electron/detect/monitor-vrr.cjs');
const Pci = require('../electron/detect/pci-ids.cjs');
const Multi = require('../electron/detect/games-multi.cjs');
const { analisar, createDetector } = require('../electron/detect/index.cjs');
const { lerJsonWindows, scriptWindows } = require('../electron/detect/coletor.cjs');
const { createDeteccaoTools } = require('../electron/ia-tools/deteccao.cjs');
const Banner = require('../src/views/library/vanguard.js');

const PROCS = [
  { pid: 4, ppid: 0, nome: 'System' },
  { pid: 100, ppid: 4, nome: 'explorer.exe', inicio: 10 },
  { pid: 200, ppid: 100, nome: 'steam.exe', caminho: 'C:\\Program Files (x86)\\Steam\\steam.exe', inicio: 20 },
  { pid: 300, ppid: 200, nome: 'eldenring.exe', caminho: 'D:\\SteamLibrary\\steamapps\\common\\ELDEN RING\\Game\\eldenring.exe', inicio: 30 },
  { pid: 310, ppid: 300, nome: 'start_protected_game.exe', inicio: 31 },
  { pid: 400, ppid: 100, nome: 'chrome.exe', caminho: 'C:\\Program Files\\Google\\Chrome\\chrome.exe', inicio: 40 },
  { pid: 500, ppid: 100, nome: 'obs64.exe', inicio: 50 },
  { pid: 600, ppid: 100, nome: 'Zoom.exe', inicio: 60 },
  { pid: 610, ppid: 600, nome: 'CptHost.exe', inicio: 61 },
  { pid: 700, ppid: 999, nome: 'orfao.exe', inicio: 70 },
  { pid: 800, ppid: 900, nome: 'filho-velho.exe', inicio: 5 },
  { pid: 900, ppid: 100, nome: 'pid-reusado.exe', inicio: 90 },
  { pid: 950, ppid: 100, nome: 'link.exe', inicio: 95 }
];

test('árvore: pai e filhos, órfão vira raiz, PID reaproveitado não conta como pai, ciclo não trava', () => {
  const a = Tree.montarArvore(PROCS);
  assert.deepStrictEqual(a.ancestrais(310).map((p) => p.nome), ['eldenring.exe', 'steam.exe', 'explorer.exe', 'System']);
  assert.strictEqual(a.pai(4), null, 'System (PID 4) é raiz');
  assert.deepStrictEqual(a.descendentes(200).map((p) => p.pid), [300, 310]);
  assert.ok(a.raizes.some((p) => p.pid === 700));
  assert.strictEqual(a.pai(800), null, 'pai mais novo que o filho = outro programa com o mesmo PID');
  const ciclo = Tree.montarArvore([{ pid: 10, ppid: 11 }, { pid: 11, ppid: 10 }]);
  assert.ok(ciclo.ancestrais(10).length <= 2);
  assert.deepStrictEqual(Tree.lerStatLinux('1234 (Web Content (x)) S 1200 1234 1234 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 98765 0 0'), { pid: 1234, ppid: 1200, nome: 'Web Content (x)', inicio: 98765 });
});

test('jogo multi-sinal: biblioteca + pasta + launcher; navegador com GPU alta nunca é jogo', () => {
  const a = Tree.montarArvore(PROCS);
  const biblioteca = { matchPath: (c) => (/elden ring/i.test(c) ? { name: 'ELDEN RING' } : null), matchName: () => null };
  const gpu3d = new Map([[300, 85], [400, 70]]);
  const jogos = Multi.detectarJogos([...a.porPid.values()], { arvore: a, biblioteca, gpu3d });
  assert.strictEqual(jogos.length, 1);
  assert.strictEqual(jogos[0].titulo, 'ELDEN RING');
  assert.deepStrictEqual(jogos[0].motivos, ['biblioteca', 'pasta', 'launcher', 'gpu3d']);
  assert.strictEqual(Multi.pontuar(a.porPid.get(400), { arvore: a, gpu3d }).jogo, false);
  const semBiblioteca = Multi.pontuar(a.porPid.get(300), { arvore: a, gpu3d: new Map([[300, 50]]) });
  assert.ok(semBiblioteca.jogo, 'pasta + launcher + GPU já bastam para um jogo fora da biblioteca');
  assert.strictEqual(Multi.pesoGpu(3), 0);
  const cont = Multi.lerContadoresGpu([{ caminho: '\\\\pc\\gpu engine(pid_300_luid_0x0_0x1_phys_0_eng_0_engtype_3d)\\utilization percentage', valor: 40 }, { caminho: 'pid_300_x_engtype_3D', valor: 70 }, { caminho: 'pid_9_engtype_copy', valor: 99 }]);
  assert.strictEqual(cont.get(300), 100);
  assert.strictEqual(cont.has(9), false);
});

test('anti-cheats passivos: serviço, driver e processo; parado conta como instalado e não ativo', () => {
  const r = AC.avaliar({
    servicos: [{ nome: 'vgc', estado: 'Stopped' }, { nome: 'EasyAntiCheat_EOS', estado: 'Running' }],
    drivers: [{ nome: 'vgk', estado: 'Running' }, { nome: 'BEDaisy', estado: 'Stopped' }, { nome: 'atvi-randgrid_sr', estado: 'Running' }],
    processos: [{ nome: 'FACEIT.exe' }]
  });
  const porId = Object.fromEntries(r.map((x) => [x.id, x]));
  assert.deepStrictEqual(Object.keys(porId).sort((a, b) => a.localeCompare(b)), ['battleye', 'eac', 'faceit', 'ricochet', 'vanguard']);
  assert.strictEqual(porId.vanguard.ativo, true, 'o driver vgk carregado basta');
  assert.deepStrictEqual([porId.battleye.instalado, porId.battleye.ativo], [true, false]);
  assert.deepStrictEqual(AC.avaliar({}), []);
  const fonte = require('fs').readFileSync(require.resolve('../electron/detect/anticheat.cjs'), 'utf8') + require('fs').readFileSync(require.resolve('../electron/detect/coletor.cjs'), 'utf8');
  const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(codigo, /OpenProcess|ReadProcessMemory|Stop-Service|Set-Service|sc\.exe/i, 'só olhar, nunca mexer (Fronteira 2)');
});

test('GPU híbrida: integrada x dedicada, preferência do DirectX e alerta de jogo na iGPU', () => {
  const gpus = Gpu.classificarWindows([
    { Name: 'Intel(R) UHD Graphics 770', PNPDeviceID: 'PCI\\VEN_8086&DEV_4680&SUBSYS_7D251462&REV_0C\\3&11583659&0&10', AdapterRAM: 134217728, CurrentRefreshRate: 0 },
    { Name: 'NVIDIA GeForce RTX 4070 Laptop GPU', PNPDeviceID: 'PCI\\VEN_10DE&DEV_2820&SUBSYS_13A41043&REV_A1\\4&2', AdapterRAM: 4293918720, CurrentRefreshRate: 165 },
    { Name: 'Microsoft Remote Display Adapter', PNPDeviceID: 'SWD\\REMOTEDISPLAYENUM' }
  ]);
  assert.deepStrictEqual(gpus.map((g) => g.tipo), ['integrada', 'dedicada']);
  assert.strictEqual(gpus[1].fabricantePlaca === undefined, true);
  assert.strictEqual(Gpu.tipoDaGpu('Intel(R) Arc(TM) A770 Graphics', '8086'), 'dedicada');
  assert.strictEqual(Gpu.tipoDaGpu('AMD Radeon(TM) Graphics', '1002'), 'integrada');
  const prefs = Gpu.lerPreferencias({ 'D:\\Jogos\\x.exe': 'GpuPreference=1;', 'C:\\y.exe': 'SwapEffectUpgradeEnable=1;GpuPreference=2;', DirectXUserGlobalSettings: 'VRROptimizeEnable=1;' });
  assert.deepStrictEqual(prefs, { 'd:\\jogos\\x.exe': 'economia', 'c:\\y.exe': 'alto-desempenho' });
  assert.deepStrictEqual(Gpu.gpuDoJogo('D:\\Jogos\\x.exe', prefs, gpus), { hibrido: true, preferencia: 'economia', tipo: 'integrada', alerta: true });
  assert.strictEqual(Gpu.gpuDoJogo('C:\\z.exe', prefs, gpus).tipo, null, 'sem preferência, o Windows decide: não sei');
  assert.deepStrictEqual(Gpu.energia({ baterias: [] }), { bateria: false, tomada: true, carga: null });
  assert.deepStrictEqual(Gpu.energia({ baterias: [{ BatteryStatus: 1, EstimatedChargeRemaining: 40 }] }), { bateria: true, tomada: false, carga: 40 });
});

test('telas: xrandr com Hz atual, máximo e VRR; alerta de 60 Hz numa tela de 144; DirectX global', () => {
  const xr = ['Screen 0: minimum 8 x 8', 'DP-1 connected primary 2560x1440+0+0 (normal) 597mm x 336mm', '\tvrr_capable: 1', '\tVRR_ENABLED: 0', '   2560x1440     59.95*+ 143.97   119.99', 'HDMI-1 disconnected (normal)', '   1920x1080     60.00'].join('\n');
  const telas = Mon.lerXrandr(xr);
  assert.deepStrictEqual(telas.map((t) => [t.saida, t.hz, t.hzMax, t.vrrCapaz, t.vrrLigado]), [['DP-1', 59.95, 143.97, true, false]]);
  const r = Mon.resumir({ xrandr: telas });
  assert.deepStrictEqual(r.alertas.map((a) => a.codigo), ['hz-abaixo-do-maximo', 'vrr-desligado']);
  assert.deepStrictEqual(Mon.lerGlobalDx('SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;'), { vrrOtimizado: false, janelaOtimizada: true, autoHdr: null });
  assert.strictEqual(Mon.resumir({ gpus: [{ nome: 'RTX', ativa: true, hz: 165 }] }).telas[0].hdr, null, 'HDR desconhecido fica null');
});

test('apps em curso: reunião do Zoom (alta), OBS (média), link.exe sem pai de build não conta', () => {
  const a = Tree.montarArvore(PROCS);
  const r = Apps.contexto([...a.porPid.values()], a);
  assert.deepStrictEqual(r.chamada.map((c) => [c.app, c.certeza]), [['Zoom', 'alta']]);
  assert.deepStrictEqual(r.gravacao.map((c) => c.app), ['OBS Studio']);
  assert.deepStrictEqual(r.compilacao, []);
  assert.strictEqual(r.ocupado, true);
  const build = Tree.montarArvore([{ pid: 1, ppid: 0, nome: 'msbuild.exe' }, { pid: 2, ppid: 1, nome: 'link.exe' }]);
  assert.deepStrictEqual(Apps.contexto([...build.porPid.values()], build).compilacao.map((c) => c.app), ['MSVC']);
});

test('PCI IDs: VEN/DEV/SUBSYS/REV do Windows e do sysfs, chipset pela ponte LPC e BIOS', () => {
  assert.deepStrictEqual(Pci.lerPnp('PCI\\VEN_10DE&DEV_2684&SUBSYS_16F110DE&REV_A1\\4&1'), { ven: '10DE', dev: '2684', subsys: '16F110DE', rev: 'A1', subVen: '10DE', subDev: '16F1', fabricante: 'NVIDIA', fabricantePlaca: 'NVIDIA' });
  assert.strictEqual(Pci.lerPnp('USB\\VID_046D&PID_C52B'), null);
  const s = Pci.lerSysfs({ vendor: '0x1022', device: '0x790e', subsystem_vendor: '0x1849', subsystem_device: '0x790e', revision: '0x51', class: '0x060100' });
  assert.deepStrictEqual([s.fabricante, s.fabricantePlaca, s.classe, s.rev], ['AMD', 'ASRock', '060100', '51']);
  assert.deepStrictEqual(Pci.chipset([{ ids: s }]), { fabricante: 'AMD', ven: '1022', dev: '790E', nome: null });
  assert.strictEqual(Pci.chipset([{ id: 'PCI\\VEN_8086&DEV_7A06&SUBSYS_7D251462', nome: 'Intel(R) LPC Controller/eSPI Controller - 7A06' }]).dev, '7A06');
  assert.deepStrictEqual(Pci.bios({ fabricante: 'American Megatrends Inc.', versao: '1.A0', data: '20240315000000.000000+000' }).data, '2024-03-15');
  assert.strictEqual(Pci.bios({ data: '03/15/2024' }).data, '2024-03-15');
});

test('análise completa de uma coleta do Windows e cache curto do detector', async () => {
  const bruto = JSON.stringify({
    processos: PROCS.map((p) => ({ ...p, nome: p.nome })), servicos: { nome: 'vgc', estado: 'Running' }, drivers: [],
    gpus: [{ Name: 'NVIDIA GeForce RTX 3060', PNPDeviceID: 'PCI\\VEN_10DE&DEV_2504&SUBSYS_88AE1043&REV_A1\\4', CurrentRefreshRate: 144 }],
    prefs: { DirectXUserGlobalSettings: 'VRROptimizeEnable=1;AutoHDREnable=1;' }, baterias: [], bios: { fabricante: 'AMI', versao: 'F5', data: '20230101' },
    pontes: [{ nome: 'AMD SMBus', id: 'PCI\\VEN_1022&DEV_790B' }, { nome: 'AMD LPC Bridge', id: 'PCI\\VEN_1022&DEV_790E' }], gpu3d: []
  });
  const c = lerJsonWindows(bruto);
  assert.strictEqual(c.servicos.length, 1, 'objeto único do ConvertTo-Json vira lista');
  const d = analisar({ plataforma: 'win32', ...c }, { library: { matchPath: (p) => (/elden/i.test(p) ? { name: 'ELDEN RING' } : null), matchName: () => null } });
  assert.strictEqual(d.jogos[0].titulo, 'ELDEN RING');
  assert.deepStrictEqual(d.antiCheats.map((a) => a.id), ['vanguard', 'eac']);
  assert.deepStrictEqual([d.hibrido, d.monitores.autoHdr, d.monitores.vrrOtimizado, d.hardware.chipset.dev], [false, true, true, '790E']);
  assert.strictEqual(lerJsonWindows('não é json').processos.length, 0);
  assert.match(scriptWindows(true), /if \(\$true\)/);
  assert.match(scriptWindows(false), /if \(\$false\)/);

  let chamadas = 0;
  let agora = 1000;
  const det = createDetector({ platform: 'win32', runPowerShell: async () => { chamadas += 1; return { stdout: bruto }; }, now: () => agora });
  await Promise.all([det.contexto(), det.contexto()]);
  await det.contexto();
  assert.strictEqual(chamadas, 1, 'pedidos juntos dividem a mesma leitura e 5 s de cache');
  agora += 6000;
  await det.contexto();
  assert.strictEqual(chamadas, 2);
  const semRisco = await det.corrigirVanguard(async () => { throw new Error('não devia elevar'); });
  assert.deepStrictEqual(semRisco, { ok: true, mudou: false, reinicio: false });
});

test('ferramenta pc_contexto (leitura) e aviso do Vanguard na tela Jogos', async () => {
  const [tool] = createDeteccaoTools({ detector: { contexto: async () => ({ jogos: [{ nome: 'x', titulo: 'VALORANT', pontos: 0.9, motivos: ['biblioteca'], gpu: { tipo: 'dedicada' } }], antiCheats: [{ nome: 'Riot Vanguard', ativo: true, kernel: true }], apps: { resumo: null }, energia: { bateria: false } }), vanguard: async () => ({ presente: true, devOverride: 1, risco: true }) } });
  assert.strictEqual(tool.classe, 'leitura');
  const r = await tool.run({});
  assert.match(r.resumo, /VALORANT/);
  assert.deepStrictEqual(r.dados.vanguard, { devOverride: 1, precisaCorrigir: true });
  assert.strictEqual((await createDeteccaoTools({})[0].run({})).ok, false);

  const t = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;
  assert.strictEqual(Banner.render(null, t), '');
  assert.strictEqual(Banner.render({ risco: false }, t), '');
  const html = Banner.render({ risco: true, devOverride: '<b>1</b>' }, t);
  assert.match(html, /library\.vanguard\.title/);
  assert.match(html, /data-vanguard="fix"/);
  assert.doesNotMatch(html, /<b>1<\/b>/, 'tudo escapado');
  assert.match(Banner.render({ risco: true, recusado: true }, t), /library\.vanguard\.declined/);
  assert.match(Banner.render({ feito: true, reinicio: true }, t), /library\.vanguard\.doneRestart/);
});
