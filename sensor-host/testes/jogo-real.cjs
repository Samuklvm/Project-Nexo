/*
 * O PC arrumado para um jogo, num Windows de verdade (.github/workflows/sensor-host.yml): núcleos preferidos, programa de
 * fundo no modo de eficiência e modo de energia, conferidos por fora; e a volta de tudo no fim, na saída normal do coletor
 * e depois de uma queda dele.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { createWinEvents } = require('../../electron/win-events-s1.cjs');
const { MELHOR_DESEMPENHO, porqueNao } = require('../../electron/perf/power-overlay.cjs');
const { escolherNucleos } = require('../../electron/perf/topology-scheduler.cjs');
const { systemTool } = require('../../electron/system-path.cjs');

const exe = path.join(__dirname, '..', 'publish', 'Nexo.SensorHost.exe');
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Quantos núcleos um programa prefere, e se ele está no modo de eficiência (o que o Windows diz, não o coletor). */
const OLHAR = String.raw`
Add-Type -Namespace N -Name K -MemberDefinition '
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint a, bool h, int p);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessDefaultCpuSets(IntPtr h, uint[] ids, uint n, out uint needed);
[DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessInformation(IntPtr h, int c, uint[] d, int s);'
$h = [N.K]::OpenProcess(0x1000, $false, PID)
$n = [uint32]0; $ids = New-Object 'uint32[]' 256
$a = [N.K]::GetProcessDefaultCpuSets($h, $ids, 256, [ref]$n)
$d = [uint32[]](1, 0, 0)
$b = [N.K]::GetProcessInformation($h, 4, $d, 12)
[Console]::WriteLine((@{ nucleos = [int]$n; lido = $a; modoLido = $b; controle = [int]$d[1]; leve = [int]$d[2] } | ConvertTo-Json -Compress))`;
const olhar = (pid) => JSON.parse(execFileSync(systemTool('powershell.exe'), ['-NoProfile', '-Command', OLHAR.replace('PID', String(pid))], { encoding: 'utf8' }));

function conversa() {
  const eventos = createWinEvents({ exe });
  const lidas = [];
  const o = eventos.abrir({ jogo: true, aoLer: (l) => lidas.push(l) });
  return {
    pid: o.pid, fechar: o.fechar,
    async pedir(fato, resto = '') {
      const de = lidas.length;
      o.pedir(`${fato} ${resto}`.trim());
      for (let i = 0; i < 200; i += 1) {
        const achada = lidas.slice(de).find((l) => l.fato === fato || l.fato === 'erro');
        if (achada) return achada;
        await espera(25);
      }
      throw new Error(`sem resposta: ${fato}`);
    }
  };
}

/** Uma janela pequena, ou uma que cobre a tela; fecha quando a entrada fecha. */
const JANELA = (cobre) => String.raw`
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{ Text = 'Nexo teste'; Width = 400; Height = 300 }
if (${cobre ? 1 : 0}) { $f.FormBorderStyle = 'None'; $f.WindowState = 'Maximized'; $f.TopMost = $true; $f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds }
$f.Show(); $f.Activate()
[Windows.Forms.Application]::DoEvents()
[Console]::WriteLine('aberta')
$linha = [Console]::In.ReadLineAsync()
while (-not $linha.IsCompleted) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 20 }`;
async function abrirJanela(programa, cobre) {
  const janela = spawn(programa, ['-NoProfile', '-Sta', '-Command', JANELA(cobre)], { stdio: ['pipe', 'pipe', 'inherit'] });
  await new Promise((resolve) => { janela.stdout.once('data', resolve); });
  await espera(300);
  return { async fechar() { const saiu = new Promise((resolve) => { janela.once('exit', resolve); }); janela.stdin.end(); await saiu; await espera(300); } };
}

/**
 * As páginas de um programa: leves só enquanto nenhuma janela dele está à vista. A "página" é uma cópia do node com o
 * argumento que os navegadores usam, e a janela é de uma cópia do PowerShell com o mesmo nome de programa.
 */
async function paginasEscondidas(c, pasta) {
  const pagina = path.join(pasta, 'NexoNavegador.exe');
  fs.copyFileSync(process.execPath, pagina);
  fs.mkdirSync(path.join(pasta, 'janela'));
  const comJanela = path.join(pasta, 'janela', 'NexoNavegador.exe');
  fs.copyFileSync(systemTool('powershell.exe'), comJanela);
  const parte = (tipo) => spawn(pagina, ['-e', 'setInterval(() => {}, 1000)', '--', `--type=${tipo}`], { stdio: 'ignore' });
  const [renderizador, som] = [parte('renderer'), parte('utility')];
  const leves = async () => (await c.pedir('abas', 'NexoNavegador;NaoExiste')).total;
  try {
    await espera(500);
    const comecou = performance.now();
    assert.equal(await leves(), 1, 'só a página, nunca a parte do som');
    console.log(`páginas conferidas em ${Math.round(performance.now() - comecou)} ms`);
    assert.equal(olhar(som.pid).controle, 0);
    const lida = olhar(renderizador.pid);
    if (lida.modoLido) assert.deepEqual([lida.controle, lida.leve], [1, 1]);

    const janela = await abrirJanela(comJanela, false);
    const apareceu = performance.now();
    while (olhar(renderizador.pid).controle && performance.now() - apareceu < 25000) await espera(100);
    console.log(`a janela apareceu e a página voltou em ${Math.round(performance.now() - apareceu)} ms`);
    assert.equal(olhar(renderizador.pid).controle, 0, 'com a janela à vista, a página volta sozinha');
    assert.equal(await leves(), 0);

    const porCima = await abrirJanela(systemTool('powershell.exe'), true);
    assert.equal(await leves(), 1, 'atrás de um programa em tela cheia, ninguém está vendo');
    await porCima.fechar();
    assert.equal(await leves(), 0);
    await janela.fechar();
    assert.equal(await leves(), 1, 'a janela fechou');
  } finally { renderizador.kill(); som.kill(); }
}

async function principal() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-jogo-'));
  const copia = path.join(pasta, 'NexoTesteDeFundo.exe');
  fs.copyFileSync(process.execPath, copia);
  const dormir = ['-e', 'setInterval(() => {}, 1000)'];
  const jogo = spawn(process.execPath, dormir, { stdio: 'ignore' });
  const fundo = spawn(copia, dormir, { stdio: 'ignore' });
  let c = conversa();
  try {
    await espera(1000); // o coletor desfaz, ao abrir, o que uma queda deixou
    const comecou = Date.now();
    const pc = await c.pedir('ler');
    console.log(`lido em ${Date.now() - comecou} ms:`, JSON.stringify({ ...pc, nucleos: pc.nucleos.slice(0, 2) }), escolherNucleos(pc), porqueNao(pc.energia));
    assert.equal(pc.nucleos.length, os.cpus().length);
    assert.equal(new Set(pc.nucleos.map((n) => n.id)).size, pc.nucleos.length);
    assert.ok(pc.caches.length >= 1 && pc.caches.every((x) => x.bytes > MB), JSON.stringify(pc.caches));
    for (const n of pc.nucleos) assert.ok(pc.caches.some((x) => x.grupo === n.grupo && x.logico === n.cache), `o cache do núcleo ${n.logico} aparece na lista`);
    assert.equal(pc.antiCheat, false);

    // Núcleos: o jogo prefere a metade, e o Windows confirma.
    const metade = pc.nucleos.slice(0, Math.max(1, pc.nucleos.length / 2)).map((n) => n.id);
    assert.equal((await c.pedir('nucleos', `${jogo.pid} ${metade.join(',')}`)).erro, 0);
    assert.equal(olhar(jogo.pid).nucleos, metade.length);
    const sumido = await c.pedir('nucleos', `999996 ${metade[0]}`);
    assert.notEqual(sumido.erro, 0, 'um programa que não existe');
    const csrss = Number(/"csrss\.exe","(\d+)"/i.exec(execFileSync(systemTool('tasklist.exe'), ['/fi', 'imagename eq csrss.exe', '/fo', 'csv', '/nh'], { encoding: 'utf8' }))[1]);
    console.log('um programa protegido do Windows:', JSON.stringify(await c.pedir('nucleos', `${csrss} ${metade[0]}`)));

    assert.equal(olhar(jogo.pid).nucleos, 0, 'outro programa no lugar: o anterior volta');
    assert.equal((await c.pedir('nucleos', `${jogo.pid} ${metade.join(',')}`)).erro, 0);

    // Fundo: só o programa da lista, e a leitura de fora confirma.
    assert.equal((await c.pedir('fundo', 'NexoTesteDeFundo;NaoExiste')).total, 1);
    const leve = olhar(fundo.pid);
    console.log('de fundo:', JSON.stringify(leve));
    if (leve.modoLido) assert.deepEqual([leve.controle, leve.leve], [1, 1]);
    assert.equal(olhar(jogo.pid).leve, 0);

    const { modo: antes } = pc.energia;
    const subiu = await c.pedir('energia', MELHOR_DESEMPENHO);
    const agora = (await c.pedir('ler')).energia.modo;
    console.log('energia:', antes, JSON.stringify(subiu), agora);
    if (antes && antes !== MELHOR_DESEMPENHO) { assert.equal(subiu.ok, true); assert.equal(agora, MELHOR_DESEMPENHO); }

    await paginasEscondidas(c, pasta);

    // Uma peça do próprio Nexo, pelo número; sem números, volta.
    assert.equal((await c.pedir('nexo', String(jogo.pid))).total, 1);
    if (leve.modoLido) assert.equal(olhar(jogo.pid).leve, 1);
    assert.equal((await c.pedir('nexo')).total, 0);
    assert.equal(olhar(jogo.pid).controle, 0);

    // O fim devolve tudo.
    console.log('fim:', JSON.stringify(await c.pedir('fim')));
    assert.equal(olhar(jogo.pid).nucleos, 0);
    assert.equal(olhar(fundo.pid).controle, 0);
    assert.equal((await c.pedir('ler')).energia.modo, antes);

    // O coletor encerrado à força no meio: o próximo desfaz o que ficou.
    await c.pedir('fundo', 'NexoTesteDeFundo');
    await c.pedir('energia', MELHOR_DESEMPENHO);
    process.kill(c.pid());
    await espera(1000);
    if (leve.modoLido) assert.equal(olhar(fundo.pid).leve, 1, 'ficou para trás');
    c = conversa();
    await espera(1500);
    assert.equal((await c.pedir('ler')).energia.modo, antes);
    assert.equal(olhar(fundo.pid).controle, 0);

    // O app fechou o outro lado: o coletor desfaz antes de sair.
    const solto = spawn(exe, ['--session'], { stdio: ['pipe', 'ignore', 'ignore'] });
    const saiu = new Promise((resolve) => { solto.on('exit', resolve); });
    solto.stdin.write(`jogo fundo NexoTesteDeFundo\njogo energia ${MELHOR_DESEMPENHO}\n`);
    await espera(1500);
    if (leve.modoLido) assert.equal(olhar(fundo.pid).leve, 1);
    solto.stdin.end();
    await saiu;
    assert.equal((await c.pedir('ler')).energia.modo, antes);
    assert.equal(olhar(fundo.pid).controle, 0);
  } finally { c.fechar(); jogo.kill(); fundo.kill(); }
  await espera(500);
  fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log('ok');
}
const MB = 1024 * 1024;

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
