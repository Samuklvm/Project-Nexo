/* v0.11.18, item 59: o serviço que faz os ajustes de administrador (privilege-host/) e o cliente dele (electron/broker/). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { createBroker, comBroker, lerPublica } = require('../electron/broker/broker-client.cjs');
const Conversa = require('../electron/broker/conversa.cjs');
const { doRaioX } = require('../electron/broker/verbos.cjs');
const { TWEAKS } = require('../electron/system-scan.cjs');
const { parseKernelDump } = require('../electron/imunidade.cjs');
const { despejoFalso } = require('./helpers/despejo-falso.cjs');
const { precisaLimpar } = require('../electron/perf/memoria-de-espera.cjs');
const { conferirPortaUsb, conferirTravadas } = require('./helpers/eventos-windows.cjs');
const { conferirInterrupcoes } = require('./helpers/interrupcoes-servico.cjs');
const { servicoFalso } = require('./helpers/servico-falso.cjs');

const RAIZ = path.join(__dirname, '..');
const DE_SISTEMA = TWEAKS.find((tweak) => tweak.entries.every((entry) => entry.hive === 'HKLM'));
const MUDANCA = { id: DE_SISTEMA.id, values: DE_SISTEMA.options[0].values };
let conta = 0;
const caminhoNovo = () => { conta += 1; const nome = `nexo-broker-${process.pid}-${conta}`; return process.platform === 'win32' ? `\\\\.\\pipe\\${nome}` : path.join(os.tmpdir(), `${nome}.sock`); };

async function preparar(t, opcoes) {
  const caminho = caminhoNovo();
  const servico = await servicoFalso({ caminho, ...opcoes });
  t.after(servico.fechar);
  return { servico, caminho, broker: createBroker({ net, platform: 'win32', pipe: caminho, run: servico.run }) };
}

test('catalogo.json está em dia com o catálogo do Raio-X e só tem HKLM', () => {
  const { ARQUIVO, montar } = require('../scripts/privilege-catalog.cjs');
  // No Windows, o git entrega o arquivo com \r\n.
  assert.equal(fs.readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n'), montar(), 'rode node scripts/privilege-catalog.cjs');
  const { valores } = JSON.parse(montar());
  assert.ok(valores.length >= 70);
  const esperado = new Set(TWEAKS.flatMap((tweak) => tweak.entries).filter((e) => e.hive === 'HKLM').map((e) => `${e.key}|${e.name}`));
  for (const v of valores) assert.ok(esperado.has(`${v.key}|${v.name}`) || v.name === 'DisabledComponents', `${v.key}|${v.name}`);
});

test('cliente: aperto de mão, pedido assinado e resposta', async (t) => {
  const { servico, broker } = await preparar(t, { atender: () => ({ ok: true, steps: 1, failed: [] }) });
  const r = await broker.pedir('registry-set', { changes: [] });
  assert.deepEqual(r, { host: '1.0.0', ok: true, steps: 1, failed: [] });
  assert.deepEqual(servico.pedidos, [{ verb: 'registry-set', args: { changes: [] } }]);
});

test('cliente: outro programa no lugar do serviço não recebe pedido nenhum', async (t) => {
  const { servico, caminho } = await preparar(t, { atender: () => ({ ok: true }) });
  const instalado = await servicoFalso({ caminho: caminhoNovo(), atender: () => ({}) });
  t.after(instalado.fechar);
  const broker = createBroker({ net, platform: 'win32', pipe: caminho, run: instalado.run });
  await assert.rejects(broker.pedir('net-flush'), (erro) => /não é o serviço/.test(erro.message) && erro.enviado === false);
  assert.equal(servico.pedidos.length, 0);
});

test('cliente: resposta alterada no caminho é recusada', async (t) => {
  const { broker } = await preparar(t, { atender: () => ({ ok: false }), estragar: (linha) => linha.replace('\\"ok\\":false', '\\"ok\\":true ') });
  await assert.rejects(broker.pedir('net-flush'), (erro) => /alterada/.test(erro.message) && erro.enviado === true);
});

test('cliente: o pipe some por um instante e o pedido espera ele voltar', async (t) => {
  const chaves = await servicoFalso({ caminho: caminhoNovo(), atender: () => ({ verbs: ['status'] }) });
  t.after(chaves.fechar);
  let ausencias = 0;
  const caminho = caminhoNovo();
  const broker = createBroker({ platform: 'win32', pipe: caminho, run: chaves.run, net: { connect: () => { ausencias += 1; return net.connect(ausencias < 3 ? caminho : chaves.caminho); } } });
  assert.equal((await broker.status()).ligado, true);
  assert.equal(ausencias, 3);
});

test('cliente: sem serviço instalado ou fora do Windows, status diz que não está ligado', async () => {
  assert.equal(lerPublica('nada'), null);
  const sem = createBroker({ net, platform: 'win32', run: async () => ({ code: 1, stdout: '' }) });
  assert.equal((await sem.status()).ligado, false);
  const linux = createBroker({ net, platform: 'linux', run: async () => { throw new Error('não era para chamar'); } });
  assert.equal((await linux.status()).ligado, false);
});

test('comBroker: tarefa conhecida vai pelo serviço no formato do elevate; desconhecida segue pelo UAC', async (t) => {
  const { servico, broker } = await preparar(t, { atender: () => ({ ok: true, steps: 1, failed: [] }) });
  const uac = [];
  const elevar = comBroker({ broker, elevate: async (task) => { uac.push(task); return { declined: true }; } });
  const r = await elevar('registry-tweaks', { changes: [MUDANCA] });
  assert.deepEqual(r, { declined: false, code: 0, result: { ok: true, note: '', steps: 1, failed: [] }, via: 'servico' });
  assert.deepEqual(servico.pedidos[0].args.changes, doRaioX({ changes: [MUDANCA] }));
  assert.deepEqual(await elevar('driver-install', {}), { declined: true });
  assert.deepEqual(uac, ['driver-install']);
  await assert.rejects(elevar('registry-tweaks', { changes: [{ id: 'inventado', values: [1] }] }), /fora do catálogo/);
});

test('comBroker: recusado ou ausente cai no UAC; sem resposta não repete', async (t) => {
  const uac = [];
  const elevate = async (task) => { uac.push(task); return { declined: false, code: 0, result: { ok: true } }; };
  const recusa = await preparar(t, { atender: () => { throw new Error('valor fora do catálogo'); } });
  await comBroker({ broker: recusa.broker, elevate })('net-flush');
  await comBroker({ broker: createBroker({ net, platform: 'win32', run: async () => ({ code: 1 }) }), elevate })('net-flush');
  assert.equal(uac.length, 2);
  const some = await preparar(t, { atender: () => null });
  const r = await comBroker({ broker: some.broker, elevate })('net-flush');
  assert.equal(uac.length, 2);
  assert.equal(r.result.ok, false);
});

test('serviço: só a manutenção abre programa, e o pipe tem as travas do roteiro', () => {
  const pasta = path.join(RAIZ, 'privilege-host');
  const ABRE = 'Manutencao.cs'; // o único arquivo que abre programa: três, de System32, com argumentos fixos
  const ler = (nome) => fs.readFileSync(path.join(pasta, nome), 'utf8');
  const nomes = fs.readdirSync(pasta).filter((nome) => nome.endsWith('.cs'));
  const fontes = nomes.filter((nome) => nome !== ABRE).map(ler).join('\n');
  assert.doesNotMatch(fontes, /Process\.Start|ProcessStartInfo|CreateProcess|ShellExecute|powershell|cmd\.exe/i);
  const manutencao = ler(ABRE);
  assert.equal(manutencao.match(/Process\.Start\(/g).length, 1);
  assert.match(manutencao, /Process\.Start\(new ProcessStartInfo\(Path\.Combine\(Environment\.SystemDirectory, programa\), argumentos\)/);
  assert.match(manutencao, /UseShellExecute = false/);
  assert.deepEqual([...manutencao.matchAll(/ Abrir\(([^,]+),/g)].map((m) => m[1]), ['$"{ferramenta}.exe"', '"powercfg.exe"', 'string programa']);
  assert.match(manutencao, /switch \{ "sfc" => "sfc", "defrag" => "defrag", _ => throw/);
  assert.match(fontes, /"job-start" => Permissao\.Vale\(pessoa\) \? Manutencao\.Comecar\(args\) : throw/);
  assert.doesNotMatch(ler('Permissao.cs'), /CreateSubKey|SetValue/, 'o serviço nunca dá a permissão, só confere e tira');
  assert.match(fontes, /FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_REJECT_REMOTE_CLIENTS, 1,/);
  assert.match(fontes, /D:P\(D;;GA;;;NU\)/);
  assert.match(fontes, /S:\(ML;;NW;;;ME\)/);
  assert.match(fontes, /if \(!ContaAdministradora\(dono\)\) throw/, 'conta comum continua precisando da senha de um administrador');
  assert.doesNotMatch(fontes, /;;;(?:WD|AU|IU|BU)\)/, 'o pipe não abre para grupos amplos');
});

/** Os passos do otimizador: o serviço aceita o que o app valida e recusa o resto. */
async function conferirOtimizador(s) {
  const guid = '{0ABCDEF0-1111-2222-3333-444455556666}';
  const feito = async (...changes) => (await s.pedir('optimizer-set', { changes: changes.map((c, i) => ({ id: `c${i}`, ...c })) })).result?.feito;
  const item = { kind: 'startup', source: 'machine-run', name: 'Meu App (1)', value: '0300000000AA' };
  const jogo = { kind: 'priority', exe: 'jogo.exe', value: 3 };
  const placa = { kind: 'nic', guid, keyword: '*EEE', value: '0' };
  const APROVADOS = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved';
  assert.deepEqual(await feito(item, { ...item, value: null }, jogo, { ...jogo, value: null }, placa, { kind: 'pagefile', auto: true }, { kind: 'compressao', ligada: false }), [
    `c0 ${APROVADOS}\\Run|Meu App (1)|0300000000AA`, `ItemDoInicio { Id = c1, Chave = ${APROVADOS}\\Run, Nome = Meu App (1), Dado =  }`,
    'Prioridade { Id = c2, Exe = jogo.exe, Classe = 3 }', 'Prioridade { Id = c3, Exe = jogo.exe, Classe =  }',
    `OpcaoDaPlaca { Id = c4, Placa = ${guid.toLowerCase()}, Palavra = *EEE, Valor = 0 }`, 'Paginacao { Id = c5, Automatica = True }', 'Compressao { Id = c6, Ligada = False }'
  ]);
  const ruins = [
    { ...item, source: 'user-run' }, { ...item, source: 'packaged' }, { ...item, name: 'a\\b' }, { ...item, name: 'a\n' }, { ...item, value: '030' }, { ...item, value: 3 },
    { ...jogo, exe: 'Explorer.EXE' }, { ...jogo, exe: 'nexo device care.exe' }, { ...jogo, exe: '..\\jogo.exe' }, { ...jogo, exe: 'jogo.exe\n' }, { ...jogo, exe: 'lsa\u212ass.exe' }, { ...jogo, value: 0 }, { ...jogo, value: 7 }, { ...jogo, value: '3' },
    { ...placa, guid: "x' OR 1=1" }, { ...placa, keyword: 'NetworkAddress' }, { ...placa, value: '12345' }, { ...placa, value: 0 }, { kind: 'pagefile' }, { kind: 'pagefile', auto: 'true' }, { kind: 'compressao', ligada: 1 }, { kind: 'qos', exe: 'jogo.exe', on: true }, { ...jogo, id: 'x' }
  ];
  for (const ruim of ruins) assert.equal(await feito(jogo, ruim), undefined, JSON.stringify(ruim));
  assert.equal(await feito(jogo, { ...jogo, id: 'c0' }), undefined, 'identificador repetido');
  assert.equal(await feito(), undefined, 'pedido vazio');
}

/** A memória de espera: o serviço faz a mesma conta do app. As ventoinhas: a curva só esfria, e qualquer dúvida devolve. */
async function conferirPlacaEMemoria(pedir) {
  const GB = 1024 ** 3;
  for (const m of [[16, 0.3, 6], [16, 2, 9], [16, 0.3, 2], [64, 2, 40], [64, 1.4, 40], [8, 0.41, 5]].map(([total, livre, espera]) => ({ total: total * GB, livre: Math.round(livre * GB), espera: espera * GB }))) {
    assert.equal((await pedir('memory-standby', m)).result.feito, precisaLimpar(m), JSON.stringify(m));
  }
  const placa = async (passos, extra = {}) => (await pedir('gpu-fans', { ventoinhas: 2, alvo: 30, ...extra, passos: passos.map((p) => (typeof p === 'number' ? { calor: p } : p)) })).result.feito;
  const giros = (r) => r.map((p) => p.giro);
  const NOSSA = [true, true]; const DELA = [false, false];
  assert.deepEqual(giros(await placa([35, 55, 65, 74, 78, 90])), [35, 49, 65, 88, 100, 100], 'sobe na hora');
  assert.deepEqual(giros(await placa([80, 77, 73, 60, 60, 60])), [100, 100, 97, 94, 91, 88], 'desce devagar, e só com 4 °C de respiro');
  assert.deepEqual(giros(await placa([60, 60, 45], { alvo: 80 })), [80, 80, 77], 'nunca menos do que a placa já pedia nesse calor');
  let r = await placa([60, {}, 60]);
  assert.deepEqual([r[0].manual, r[1], r[2]], [NOSSA, { motivo: 'sem-leitura', giro: null, manual: DELA }, { motivo: 'sem-leitura', giro: null, manual: DELA }], 'sem temperatura, a placa volta a mandar');
  r = await placa([60, { calor: 60, outro: 40 }]);
  assert.deepEqual(r[1], { motivo: 'outro-programa', giro: null, manual: DELA });
  r = await placa([60, { calor: 62, recusa: true }]);
  assert.deepEqual(r[1], { motivo: 'negado', giro: null, manual: DELA });
  assert.deepEqual(await placa([60], { manual: true }), [{ motivo: 'outro-programa', giro: null, manual: NOSSA }], 'giro escolhido pela pessoa não é tocado');
  assert.deepEqual(await placa([60], { ventoinhas: 0 }), [{ motivo: 'sem-ventoinha', giro: null, manual: [] }]);
  r = await placa([60, { calor: 60, fim: true, presa: true }, { calor: 60, presa: true }, 60]);
  assert.deepEqual(r.slice(1), [{ motivo: 'parado', giro: 100, manual: NOSSA }, { motivo: 'parado', giro: 100, manual: NOSSA }, { motivo: 'parado', giro: null, manual: DELA }], 'o driver não devolveu: 100% até devolver');
}

/* O C# de verdade contra o cliente de verdade. Precisa do .NET 10 (NEXO_DOTNET=1): roda no CI do serviço. */
test('serviço em C#: aperto de mão, catálogo, contador e HMAC', { skip: process.env.NEXO_DOTNET ? false : 'sem NEXO_DOTNET=1' }, async (t) => {
  const projeto = path.join(RAIZ, 'privilege-host', 'testes', 'Testes.csproj');
  assert.equal(spawnSync('dotnet', ['build', projeto, '-v', 'q', '-nologo'], { stdio: 'inherit' }).status, 0);
  const abrir = async () => {
    const filho = spawn('dotnet', [path.join(path.dirname(projeto), 'bin', 'Debug', 'net10.0', 'Testes.dll')], { stdio: ['pipe', 'pipe', 'inherit'] });
    t.after(() => filho.kill()); // uma falha no meio não deixa o teste esperando
    const linhas = require('node:readline').createInterface({ input: filho.stdout })[Symbol.asyncIterator]();
    const ler = async () => (await linhas.next()).value;
    const conversa = Conversa.abrir(await ler());
    filho.stdin.write(`${conversa.ola}\n`);
    conversa.receber(await ler());
    return { conversa, ler, cru: (linha) => filho.stdin.write(`${linha}\n`), fim: () => filho.stdin.end(),
      pedir: async (verb, args) => { filho.stdin.write(`${conversa.pedir(JSON.stringify({ verb, args }))}\n`); return JSON.parse(conversa.ler(await ler())); } };
  };
  const s = await abrir();
  const [{ key, name }] = doRaioX({ changes: [MUDANCA] })[0].values;
  const gravar = (value, outra = {}) => s.pedir('registry-set', { changes: [{ id: 'x', values: [{ key, name, value, ...outra }] }] });
  assert.deepEqual((await gravar(4294967295)).result.feito, [`${key}|${name}|-1`]);
  assert.deepEqual((await gravar(null)).result.feito, [`${key}|${name}|apagar`]);
  for (const ruim of [-1, 1.5, 4294967296, 'texto', true]) assert.equal((await gravar(ruim)).ok, false, String(ruim));
  assert.match((await gravar(1, { key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' })).error, /fora do catálogo/);
  assert.match((await gravar(1, { name: 'ImagePath' })).error, /fora do catálogo/);
  assert.match((await s.pedir('cmd', {})).error, /desconhecido/);
  assert.equal((await s.pedir('net-dns', { ifIndex: 7, servers: ['1.1.1.1', '2606:4700:4700::1111', '1.0.0.1'] })).result.feito, '(7, 1.1.1.1,1.0.0.1, 2606:4700:4700::1111)');
  for (const ruim of [{ ifIndex: 0, reset: true }, { ifIndex: 7, servers: [] }, { ifIndex: 7, servers: ['1.1.1.1; calc'] }]) assert.equal((await s.pedir('net-dns', ruim)).ok, false);
  assert.equal((await s.pedir('restore-point', { description: "Nexo' & calc\n - antes" })).result.feito, 'Nexo    calc  - antes');
  await conferirPortaUsb(s.pedir);
  // O despejo de tela azul lido em C# dá o mesmo que a leitura em JavaScript, inteiro, cortado ou com a lista quebrada.
  const { buf, T } = despejoFalso();
  const quebrado = Buffer.from(buf);
  quebrado.writeUInt32LE(5000, T + 0x34);
  const longe = Buffer.from(buf);
  longe.writeUInt32LE(0xfffffff0, T + 0x30);
  const semHora = Buffer.from(buf);
  semHora.write('PAGEPAGE', 0xfa8, 'latin1');
  for (const dmp of [buf, quebrado, longe, semHora, buf.subarray(0, 0x2100), buf.subarray(0, 0x3010), Buffer.alloc(0x2000)]) {
    const js = parseKernelDump(dmp);
    const { feito } = (await s.pedir('crash-dumps', { dmp: dmp.toString('base64') })).result;
    assert.deepEqual(feito, js ? { bugcheck: js.bugcheck, params: js.params, quando: js.quando, modulos: js.modulos } : 'nada');
  }
  // Quem segura o PC acordado: só o nome sai, em qualquer idioma do Windows, e a seção que não impede de dormir fica fora.
  const pedidos = async (...linhas) => (await s.pedir('power-requests', { texto: linhas.join('\r\n') })).result.feito;
  assert.deepEqual(await pedidos('EXIBIÇÃO:', '[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\Mozilla Firefox\\firefox.exe', 'video-playing', '', 'SISTEMA:',
    '[DRIVER] Realtek High Definition Audio (HDAUDIO\\FUNC_01&VEN_10EC)', 'Um fluxo de áudio está em uso.', '[DRIVER] Legacy Kernel Caller',
    '[SERVICE] \\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe (UsoSvc)', '', 'MODO AUSENTE:', 'Nenhum.', '', 'EXECUÇÃO:',
    '[PROCESS] \\Device\\HarddiskVolume3\\Program Files\\Mozilla Firefox\\firefox.exe', '', 'PERFBOOST:', '[PROCESS] C:\\x\\outro.exe', ''),
  ['firefox', 'Realtek High Definition Audio', 'UsoSvc']);
  assert.deepEqual(await pedidos('DISPLAY:', 'None.', '', 'SYSTEM:', 'None.', ''), []);
  // Quem atrasou o início: do evento do Windows saem só os campos conhecidos.
  const xml = `<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>101</EventID><TimeCreated SystemTime='2026-12-20T10:00:00.5000000Z'/><Computer>PC</Computer></System>
    <EventData><Data Name='Name'>Discord.exe</Data><Data Name='TotalTime'>8200</Data><Data Name='Path'>C:\\Users\\ana</Data></EventData></Event>`;
  assert.deepEqual((await s.pedir('boot-events', { xml })).result.feito, { id: 101, at: Date.UTC(2026, 11, 20, 10, 0, 0, 500), d: { Name: 'Discord.exe', TotalTime: '8200' } });
  await conferirOtimizador(s);
  await conferirInterrupcoes(s.pedir);
  await conferirTravadas(s.pedir);
  await conferirPlacaEMemoria(s.pedir);
  s.fim();
  // Uma linha repetida (replay) e uma alterada fecham a conversa.
  const r = await abrir();
  const linha = r.conversa.pedir(JSON.stringify({ verb: 'restore-point', args: {} }));
  r.cru(linha);
  await r.ler();
  r.cru(linha);
  assert.match(await r.ler(), /^RECUSADO mensagem repetida/);
  const a = await abrir();
  a.cru(a.conversa.pedir(JSON.stringify({ verb: 'net-dns', args: {} })).replace('net-dns', 'net-foo'));
  assert.match(await a.ler(), /^RECUSADO mensagem alterada/);
});

test('só o Nexo instalado, no Windows e sem a porta de depuração, usa o serviço', () => {
  const { podeUsar } = require('../electron/broker/broker-client.cjs');
  const app = (isPackaged, ...abertos) => ({ isPackaged, commandLine: { hasSwitch: (chave) => abertos.includes(chave) } });
  assert.equal(podeUsar({ app: app(true), platform: 'win32' }), true);
  assert.equal(podeUsar({ app: app(false), platform: 'win32' }), false);
  assert.equal(podeUsar({ app: app(true), platform: 'linux' }), false);
  assert.equal(podeUsar({ app: app(true, 'remote-debugging-port'), platform: 'win32' }), false);
  assert.equal(podeUsar({ app: app(true, 'remote-debugging-pipe'), platform: 'win32' }), false);
});

test('instalador: o serviço vai junto, fica fora da pasta do app e sai na desinstalação', () => {
  const ler = (...partes) => fs.readFileSync(path.join(__dirname, '..', ...partes), 'utf8').replace(/\r\n/g, '\n');
  const pkg = JSON.parse(ler('package.json'));
  assert.ok(pkg.build.win.extraResources.some((item) => item.from === 'installer/servico.ps1' && item.to === 'servico.ps1'));
  assert.ok(pkg.build.win.extraResources.some((item) => item.from === 'privilege-host/publish' && item.to === 'privilege-host'));
  for (const script of ['dist', 'release']) assert.match(pkg.scripts[script], /build:broker && npm run build:shm && electron-builder/);
  const nsh = ler('installer', 'installer.nsh');
  const macro = (nome) => nsh.slice(nsh.indexOf(`!macro ${nome}\n`), nsh.indexOf('!macroend', nsh.indexOf(`!macro ${nome}\n`)));
  assert.match(macro('customInstall'), /servico\.ps1" -Action install -Source "\$INSTDIR\\resources\\privilege-host" -App "\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}"/);
  const saida = macro('customUnInstall');
  assert.ok(saida.indexOf('ReadEnvStr $R0 "NEXO_KEEP"') < saida.indexOf('servico.ps1" -Action remove'), 'uma atualização não tira o serviço');
  const ps = ler('installer', 'servico.ps1');
  assert.ok(ps.startsWith('\ufeff'), 'sem o BOM, o Windows PowerShell estraga os acentos da descrição');
  assert.match(ps, /exit 2/);
  // Tirar um serviço não pode apagar o que o outro guardou no Registro.
  const { sensorServiceBody } = require('../electron/elevate.cjs');
  for (const texto of [ps, sensorServiceBody({ action: 'uninstall' }), ler('sensor-host', 'Program.cs')]) assert.doesNotMatch(texto, /(Remove-Item -LiteralPath 'HKLM:\\SOFTWARE\\NexoDeviceCare' -Recurse|DeleteSubKeyTree\(@"SOFTWARE\\NexoDeviceCare")/);
});
