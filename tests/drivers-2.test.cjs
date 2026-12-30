/*
 * Página de Drivers: leitura (scripts e parsers), fontes oficiais (NVIDIA, .NET), regras dos cartões, fabricantes e
 * ícones oficiais (só do domínio do fabricante, só imagem de verdade, com cache).
 */
// Parte 2 de 4 de drivers.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { fs, path, Main, D, NOW, dev, sample, fixtureOem, AUDIO_ID, DELL_BOARD, full, oemSvc, dellNet, DELL_PKGS, oemData, cardsOf, HP_BOARD, http, hpNet, REF } = require('./drivers.comum.cjs');

test('drivers: placa NVIDIA já em dia oferece reinstalar (botão discreto), não "Baixar" chamativo', () => {
  const data = sample();
  data.latest.nvidia.modern = { ...data.latest.nvidia.modern, version: '566.14' };
  const gpu = D.build(data, NOW).groups.flatMap((g) => g.items).find((x) => /^video-NVIDIA/.test(x.id));
  assert.equal(gpu.state, 'ok');
  assert.equal(gpu.download.primary, false);
  assert.match(gpu.download.label, /^Reinstalar/);
  const upd = D.build(sample(), NOW).groups.flatMap((g) => g.items).find((x) => /^video-NVIDIA/.test(x.id));
  assert.equal(upd.download.primary, true);
  assert.equal(D.phaseText({ phase: 'error', error: 'file' }), 'Não consegui gravar o arquivo no disco.');
});

test('drivers: guarda os códigos de hardware de cada peça e o modelo exato do PC', () => {
  const row = { ...dev('Realtek Audio', 'MEDIA', 'Realtek', '6.0.9500.1', '2025-01-01', '10EC:0295'), hwids: ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295&SUBSYS_10280A6F&REV_1001', 'hdaudio\\func_01&ven_10ec&dev_0295', 'x'.repeat(201), 'PCI\\VEN<script>', 'A', 'B', 'C', 'D', 'E'], inf: 'oem42.inf' };
  const ms = { ...dev('Leitor de cartão SD', 'SDHOST', 'Microsoft', '10.0.22621.1', '2006-06-21', ''), hwids: ['PCI\\VEN_8086&DEV_51C1'] };
  const all = Main.parseAllDrivers(JSON.stringify({ devices: [row], others: [], genericDevices: [ms, { name: '', cls: 'X' }], generic: 87 }));
  assert.deepEqual(all.devices[0].hwids, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295&SUBSYS_10280A6F&REV_1001', 'HDAUDIO\\FUNC_01&VEN_10EC&DEV_0295', 'A', 'B'], 'até 6 códigos lidos, só os válidos');
  assert.equal(all.devices[0].inf, 'oem42.inf');
  assert.equal(all.genericDevices.length, 1);
  assert.deepEqual(all.genericDevices[0].hwids, ['PCI\\VEN_8086&DEV_51C1']);
  assert.equal(all.generic, 87, 'a contagem continua');
  const rt = Main.parseRuntimes(JSON.stringify({ board: { systemMaker: 'Dell Inc.', model: 'XPS 15 9530', sku: '0BEB', version: '\u0007Rev 1', bios: '1.12.0' }, missing: [{ name: 'Controlador', code: 28, cls: 'SYSTEM', ids: '8086:7AE8', hwids: ['PCI\\VEN_8086&DEV_7AE8&SUBSYS_0BEB1028'] }] }));
  assert.equal(rt.board.sku, '0BEB');
  assert.equal(rt.board.version, 'Rev 1');
  assert.equal(rt.board.bios, '1.12.0');
  assert.deepEqual(rt.missing[0].hwids, ['PCI\\VEN_8086&DEV_7AE8&SUBSYS_0BEB1028']);
});

test('oem: sem fabricante identificado não busca nada', async () => {
  const { svc, calls } = oemSvc({ board: { maker: 'Desconhecida', product: 'X', systemMaker: 'Montado', model: 'PC', mobile: false, sku: '', version: '', bios: '' }, fetchBytes: dellNet() });
  const r = await svc.scan();
  assert.equal(r.latest.oem, undefined);
  assert.equal(calls.net.length, 0);
});

test('oem: Dell completo (índice → catálogo), só pacotes que casam, BIOS à parte e cache de 6 h', async () => {
  const { svc, calls, tick } = oemSvc({ fetchBytes: dellNet() });
  const r = await full(svc);
  const oem = r.latest.oem;
  assert.equal(oem.oem, 'dell');
  assert.equal(oem.key, '0BEB');
  assert.equal(oem.error, undefined);
  assert.deepEqual(oem.packages.map((p) => p.id), ['dell-R1VKP'], 'só o pacote que casa com uma peça deste PC');
  assert.equal(oem.bios.version, '1.14.0');
  assert.ok(oem.at > 0);
  assert.ok(calls.ps.some((s) => s.includes("'Dell Inc.'") && s.includes("'Dell Technologies'")), 'confere a assinatura do .cab pelos nomes da Dell');
  const n = calls.net.length;
  tick(5 * 3600 * 1000);
  await svc.scan({ force: true });
  assert.equal(calls.net.length, n, 'segunda leitura dentro de 6 h não vai à rede');
  tick(2 * 3600 * 1000);
  await full(svc, { force: true });
  assert.ok(calls.net.length > n, 'depois de 6 h busca de novo');
});

test('oem: .cab assinado por outra empresa não é lido', async () => {
  const { svc } = oemSvc({ fetchBytes: dellNet(), org: 'Evil Corp' });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error.stage, 'signature');
  assert.equal(oem.error.source, 'dell');
  assert.deepEqual(oem.packages, []);
});

test('oem: lista remota inválida usa a local; "disabled" desliga a fonte', async () => {
  const url = 'https://raw.githubusercontent.com/Samuklvm/Project-Nexo/main/docs/drivers/fontes.json';
  const bad = oemSvc({ fetchBytes: dellNet({ [url]: () => Buffer.from('{"sources": 3}') }) });
  assert.deepEqual((await full(bad.svc)).latest.oem.packages.map((p) => p.id), ['dell-R1VKP']);
  const local = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'drivers', 'fontes.json'), 'utf8'));
  const off = oemSvc({ fetchBytes: dellNet({ [url]: () => Buffer.from(JSON.stringify({ ...local, disabled: ['dell'] })) }) });
  const oem = (await full(off.svc)).latest.oem;
  assert.equal(oem.disabled, true);
  assert.deepEqual(oem.packages, []);
  assert.equal(off.calls.net.filter((u) => /(^|\.)dell\.com$/i.test(new URL(u).hostname)).length, 0);
});

test('oem: erro de rede no índice vira erro com etapa e a leitura local continua inteira', async () => {
  const { svc } = oemSvc({ fetchBytes: dellNet({ 'https://downloads.dell.com/catalog/CatalogIndexPC.cab': () => { throw new Error('ECONNRESET'); } }) });
  const r = await full(svc);
  assert.deepEqual(r.latest.oem.error, { source: 'dell', stage: 'index', code: 'network' });
  assert.equal(r.devices.length, 1);
  assert.equal(r.runtimes.board.sku, '0BEB');
});

test('oem: script do .cab só aceita caminhos dentro da pasta de catálogos', () => {
  const s = Main.expandCabScript('C:\\Nexo\\driver-catalogs\\dell\\a.cab', 'C:\\Nexo\\driver-catalogs\\dell\\x', 'C:\\Nexo\\driver-catalogs');
  assert.match(s, /expand\.exe -F:\* 'C:\\Nexo\\driver-catalogs\\dell\\a\.cab' 'C:\\Nexo\\driver-catalogs\\dell\\x'/);
  assert.throws(() => Main.expandCabScript('C:\\Windows\\a.cab', 'C:\\Nexo\\driver-catalogs\\x', 'C:\\Nexo\\driver-catalogs'));
  assert.throws(() => Main.expandCabScript('C:\\Nexo\\driver-catalogs\\..\\a.cab', 'C:\\Nexo\\driver-catalogs\\x', 'C:\\Nexo\\driver-catalogs'));
});

test('oem: áudio Realtek casado vira cartão do pacote Dell no grupo Áudio, com Baixar', () => {
  const model = D.build(oemData(), NOW);
  const pkg = cardsOf(model).find((c) => c.id === 'oem-dell-R1VKP');
  assert.ok(pkg, 'tem o cartão do pacote');
  assert.equal(pkg.group, 'audio');
  assert.equal(pkg.kind, 'oem');
  assert.equal(pkg.state, 'update');
  assert.equal(pkg.brand, 'dell');
  assert.equal(pkg.installed.version, '6.0.9500.1');
  assert.equal(pkg.latest.version, '6.0.9600.1');
  assert.deepEqual(pkg.covers, ['Realtek Audio']);
  assert.equal(pkg.download.primary, true);
  assert.match(pkg.download.label, /^Baixar e instalar · Dell/);
  assert.equal(model.summary.update, 1);
  assert.equal(D.STATES.oem, 'Pacote do fabricante disponível');
});

test('oem: a peça coberta perde o botão do site e aponta para o pacote', () => {
  const model = D.build(oemData(), NOW);
  const audio = cardsOf(model).find((c) => c.id === 'audio-Realtek Audio');
  assert.equal(audio.coveredBy, 'oem-dell-R1VKP');
  assert.equal(audio.action, null);
});

test('oem: versão em outro formato vira "pacote do fabricante disponível" e não conta no topo; igual não vira cartão', () => {
  const odd = D.build(oemData({ installed: '6.0.1.9500.1' }), NOW);
  const pkg = cardsOf(odd).find((c) => c.id === 'oem-dell-R1VKP');
  assert.equal(pkg.state, 'oem');
  assert.equal(pkg.download.primary, false);
  assert.equal(odd.summary.update, 0);
  assert.equal(odd.summary.oem, 1);
  const same = D.build(oemData({ installed: '6.0.9600.1' }), NOW);
  assert.equal(cardsOf(same).some((c) => c.kind === 'oem'), false);
  assert.equal(cardsOf(same).find((c) => c.id === 'audio-Realtek Audio').coveredBy, undefined);
});

test('oem: vídeo continua com a NVIDIA mesmo com pacote da Dell; BIOS só no aviso', () => {
  const model = D.build(oemData(), NOW);
  assert.equal(cardsOf(model).some((c) => c.id === 'oem-dell-VID'), false);
  assert.equal(cardsOf(model).some((c) => c.id === 'oem-dell-BIOS1'), false);
  assert.equal(model.oem.label, 'Dell XPS 15 9530');
  assert.deepEqual(model.oem.bios, { version: '1.14.0', date: '2026-09-15', installed: '1.10.0', newer: true });
  assert.equal(model.oem.error, null);
});

test('oem: dispositivo sem driver que casa com um pacote vira atualização no grupo "Sem driver"', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const pkg = cardsOf(model).find((c) => c.id === 'oem-dell-7CHKN');
  assert.equal(pkg.group, 'semdriver');
  assert.equal(pkg.state, 'update');
  assert.equal(cardsOf(model).find((c) => c.id.startsWith('pnp-PCI Serial IO')).coveredBy, 'oem-dell-7CHKN');
});

test('oem: downloadFor devolve o plano com assinantes da Dell e das peças, md5 e tipo', () => {
  const model = D.build(oemData(), NOW);
  const plan = D.downloadFor(model, 'oem-dell-R1VKP');
  assert.equal(plan.url, DELL_PKGS.find((p) => p.id === 'dell-R1VKP').url);
  assert.deepEqual(plan.domains, ['downloads.dell.com', 'dl.dell.com']);
  assert.equal(plan.kind, 'exe');
  assert.equal(plan.source, 'dell');
  assert.ok(plan.signers.includes('Dell Inc.') && plan.signers.includes('Realtek Semiconductor Corp.'));
  assert.equal(plan.fileName, DELL_PKGS.find((p) => p.id === 'dell-R1VKP').fileName);
  assert.equal(D.downloadFor(model, 'oem-nada'), null);
});

test('oem: linha do topo nos três casos (conferida, fonte fora do ar, sem fabricante)', () => {
  const at = Date.parse('2026-11-12T14:32:00');
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: null }, at + 60000), /^Seu PC: Dell XPS 15 9530 · lista oficial da Dell conferida \(\d{2}:\d{2}\)$/);
  assert.equal(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: { source: 'dell', stage: 'index', code: 'network' } }, at), 'Seu PC: Dell XPS 15 9530 · fonte da Dell fora do ar agora; tentando de novo mais tarde');
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, error: { source: 'dell', stage: 'signature', code: 'unsigned' } }, at), /não passou na conferência da assinatura/);
  assert.match(D.oemLine({ oem: 'msi', label: 'MSI MAG B550 TOMAHAWK', at, support: 'https://www.msi.com/Motherboard/MAG-B550-TOMAHAWK/support' }, at), /^Seu PC: MSI MAG B550 TOMAHAWK · a MSI não tem lista pública/);
  assert.match(D.oemLine({ oem: 'dell', label: 'Dell XPS 15 9530', at, disabled: true }, at), /pausad/);
  assert.equal(D.oemLine(null, at), '');
});

test('oem: texto das peças atendidas (até 3 nomes e "e mais N")', () => {
  assert.equal(D.coversText(['A']), 'Atualiza: A');
  assert.equal(D.coversText(['A', 'B', 'C']), 'Atualiza: A, B e C');
  assert.equal(D.coversText(['A', 'B', 'C', 'D', 'E']), 'Atualiza: A, B, C e mais 2');
  assert.equal(D.coversText([]), '');
  assert.equal(D.phaseText({ phase: 'ready', signer: null }), '✓ Baixado e conferido');
});

test('oem: modelo sem lista do fabricante (404) não é "fonte fora do ar" nem vigia', async () => {
  const { svc } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({}) });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, true);
  assert.match(D.oemLine(oem, NOW), /não publica lista de drivers para este modelo/);
});

test('oem: HP tenta o release de baixo quando o do PC ainda não existe', async () => {
  const { svc, calls } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({ [REF('23h2')]: () => fixtureOem('hp-ref.xml') }) });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, undefined);
  assert.ok(calls.net.includes(REF('23h2')));
});

test('oem: falha de servidor (500) continua sendo "fonte fora do ar"', async () => {
  const { svc } = oemSvc({ board: HP_BOARD, org: 'HP Inc.', fetchBytes: hpNet({ [REF('23h2')]: http(500) }) });
  const oem = (await full(svc)).latest.oem;
  assert.deepEqual(oem.error, { source: 'hp', stage: 'index', code: 'network' });
});

test('oem: Dell sem o código deste PC no índice = sem lista, não erro', async () => {
  const { svc } = oemSvc({ board: { ...DELL_BOARD, sku: '0FFF' }, fetchBytes: dellNet() });
  const oem = (await full(svc)).latest.oem;
  assert.equal(oem.error, undefined);
  assert.equal(oem.noList, true);
});

test('oem: a leitura não espera a busca do fabricante; busca lenta demais vira erro de tempo', async () => {
  const { svc } = oemSvc({ fetchBytes: () => new Promise(() => {}), oemLimitMs: 40 });
  const first = await svc.scan();
  assert.equal(first.devices.length, 1, 'a página abre com a leitura local');
  assert.equal(first.latest.oem.pending, true);
  assert.match(D.oemLine(first.latest.oem, NOW), /lendo a lista oficial da Dell/);
  await svc.oemSettled();
  const after = (await svc.scan()).latest.oem;
  assert.equal(after.pending, undefined);
  assert.equal(after.error.code, 'timeout');
});

test('oem: catálogo .cab assinado pela Microsoft (ou por fabricante de peça) não vale como da Dell', async () => {
  for (const org of ['Microsoft Corporation', 'Realtek Semiconductor Corp.']) {
    const { svc } = oemSvc({ fetchBytes: dellNet(), org });
    const oem = (await full(svc)).latest.oem;
    assert.equal(oem.error?.stage, 'signature', org);
  }
});

test('oem: peça com driver básico da Microsoft ganha o pacote do fabricante (não compara versão entre fabricantes)', () => {
  const data = oemData({ extra: [] });
  data.devices[0] = { ...dev('Realtek Audio', 'MEDIA', 'Microsoft', '10.0.22621.1', '2022-05-06'), hwids: [AUDIO_ID] };
  const pkg = cardsOf(D.build(data, NOW)).find((c) => c.id === 'oem-dell-R1VKP');
  assert.ok(pkg, 'tem o cartão');
  assert.equal(pkg.state, 'update');
});

test('oem: aviso de BIOS ignora firmware (Thunderbolt, SSD)', async () => {
  const xml = fixtureOem('dell-catalog.xml').toString('utf8').replace('<ComponentType value="BIOS" />', '<ComponentType value="FRMW" />');
  const { svc } = oemSvc({ fetchBytes: dellNet({ 'https://downloads.dell.com/FOLDER12345678M/1/0BEB_Catalog.cab': () => Buffer.from(xml) }) });
  const r = await full(svc);
  assert.equal(r.latest.oem.bios, undefined);
});

/* ---- Pontos pequenos da revisão e "saber ou não saber" ---- */
test('topo: conta cada peça uma vez (a coberta pelo pacote não entra) e separa desatualizado de driver genérico', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const cards = cardsOf(model);
  assert.ok(cards.some((c) => c.coveredBy && c.state === 'missing'), 'há uma peça faltando coberta pelo pacote');
  assert.equal(model.summary.missing, cards.filter((c) => !c.coveredBy && ['missing', 'problem'].includes(c.state)).length);
  // O resumo do topo diz os mesmos números dos filtros.
  const { contas } = D.lista(model);
  const partes = [contas.atualizar ? `${contas.atualizar} atualizaç` : '', contas.atencao ? `${contas.atencao} pede` : ''].filter(Boolean);
  for (const parte of partes) assert.ok(D.headline(model).includes(parte), D.headline(model));
  assert.ok(partes.length > 0);
});

test('BIOS: compara também o jeito da HP e da Lenovo de numerar', () => {
  assert.equal(D.biosNewer('T70 Ver. 01.15.00', '01.18.00 Rev.A'), true);
  assert.equal(D.biosNewer('N2IET98W (1.76)', '1.78'), true);
  assert.equal(D.biosNewer('1.14.0', '1.14.0'), false);
  assert.equal(D.biosNewer('1.10.0', '1.14.0'), true);
  assert.equal(D.biosNewer('F.12', '01.18.00'), false, 'formatos diferentes: não sabe, não avisa');
  assert.equal(D.biosNewer('', '1.2'), false);
});

test('download: erros novos do pacote têm texto próprio', () => {
  assert.match(D.phaseText({ phase: 'error', error: 'changed' }), /mudou depois do download/);
  assert.match(D.phaseText({ phase: 'error', error: 'inner' }), /instalador de dentro do pacote/);
});

/* ---------------- Projeto 2, parte 2: fabricantes de peça ---------------- */
test('parte 2: peças Intel sem pacote do PC ganham o assistente oficial da Intel (e não quando ele já está instalado)', () => {
  const model = D.build(sample(), NOW);
  const all = model.groups.flatMap((g) => g.items);
  const wifi = all.find((i) => i.name === 'Intel(R) Wi-Fi 6E AX211 160MHz');
  const plan = D.downloadFor(model, wifi.id);
  assert.equal(plan.url, 'https://dsadata.intel.com/installer');
  assert.deepEqual(plan.domains, ['dsadata.intel.com', 'downloadmirror.intel.com']);
  assert.equal(plan.fileName, 'Intel-Driver-and-Support-Assistant-Installer.exe');
  assert.equal(plan.signer, 'Intel Corporation');
  assert.match(plan.label, /assistente da Intel/);
  assert.equal(plan.primary, true, 'driver básico do Windows: o Nexo sabe que vale trocar');
  const bt = all.find((i) => i.name === 'Intel(R) Wireless Bluetooth(R)');
  assert.equal(D.downloadFor(model, bt.id).primary, false, 'sem lista para comparar: botão discreto');
  const data = sample();
  data.runtimes.uninstall.push({ name: 'Intel® Driver & Support Assistant', version: '25.6.1' });
  const withDsa = D.build(data, NOW);
  const wifi2 = withDsa.groups.flatMap((g) => g.items).find((i) => i.name === wifi.name);
  assert.equal(wifi2.download, null);
  assert.match(wifi2.note, /assistente da Intel já está instalado/);
});
