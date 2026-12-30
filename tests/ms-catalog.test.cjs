/*
 * Catálogo do Microsoft Update: o driver certo para o modelo exato da peça. Os trechos busca-*.html e driver-*.html vieram do site
 * de verdade; as páginas de mentira saem deles, trocando só os códigos, a versão e a data.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../electron/ms-catalog.cjs');
const P = require('../electron/drivers/catalogo-paginas.cjs');
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'mscatalog', name), 'utf8');
const WIFI = fixture('driver-wifi.html.txt');
/** A página de um driver, com os códigos pedidos no lugar dos de verdade. */
function pagina(ids, { version = '24.40.0.4', date = '4/13/2026', cls = 'Networking', arch = 'AMD64' } = {}) {
  const inicio = WIFI.indexOf('<div', WIFI.indexOf('id="driverhwIDs"'));
  const fim = WIFI.indexOf('<div>depois da caixa');
  return `${WIFI.slice(0, inicio)}${ids.map((id) => `<div>${id.toLowerCase().replaceAll('&', '&amp;')}</div>`).join('\n')}</div>${WIFI.slice(fim)}`
    .replace('24.40.0.4', version).replace('4/13/2026', date).replace('>Networking<', `>${cls}<`).replace('AMD64', arch);
}
/** O site de mentira: a busca devolve sempre as mesmas linhas, e cada driver tem a sua página. */
function site({ busca = fixture('busca-wifi.html.txt'), paginas = () => WIFI, dialogo = fixture('dialog.txt') } = {}) {
  const pedidos = [];
  const fetchText = async (url, opts = {}) => {
    pedidos.push(`${opts.method || 'GET'} ${decodeURIComponent(url.split('/').pop())}`);
    if (url.includes('Search.aspx')) return busca;
    if (url.includes('ScopedViewInline')) return paginas(url.split('=').pop());
    return dialogo;
  };
  return { pedidos, fetchText };
}
async function perguntar(fake, peca, { build = 26200, ...opts } = {}) {
  const cat = C.createMsCatalog({ fetchText: fake.fetchText, ...opts });
  const p = { key: 'k', ...peca };
  const antes = cat.lookup([p], { build });
  await cat.settled();
  const r = cat.lookup([p], { build });
  return { antes, info: r.items.k ?? null, estado: r.estados.k, cat };
}
const PECA = { hwids: ['PCI\\VEN_8086&DEV_272B&SUBSYS_00F48086&REV_1A', 'PCI\\VEN_8086&DEV_272B&SUBSYS_00F48086', 'PCI\\VEN_8086&DEV_272B&REV_1A', 'PCI\\VEN_8086&DEV_272B'], compat: ['PCI\\VEN_8086&CC_0280'] };

test('catálogo: busca vira linhas com id, título, classificação, data e versão', () => {
  const rows = C.parseSearch(fixture('search.html.txt'));
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { id: '0a1b2c3d-1111-2222-3333-444455556666', title: 'Fabricante X - Other hardware - Leitor & Cia', products: 'Windows 10 and later drivers,Windows 10 S and Later Servicing Drivers', classification: 'Drivers (Other Hardware)', date: '2024-03-14', version: '1.2.3.4', size: '1.1 MB' });
  assert.equal(rows[1].date, '2026-09-16');
  assert.deepEqual(C.parseSearch('<html>nada</html>'), []);
});

test('catálogo: as páginas de verdade viram dados, com os códigos em maiúsculas e sem o que vem depois da caixa', () => {
  const linhas = P.parseSearch(fixture('busca-wifi.html.txt'));
  assert.deepEqual([linhas.length, linhas[0].version, linhas[0].date], [7, '24.40.0.4', '2026-04-12']);
  assert.deepEqual(linhas.map((l) => P.comecaEm(l.products)), [26100, 19041, 17763, 26200, 22621, 22621, 17763]);
  const d = P.parseDetalhes(WIFI);
  assert.deepEqual([d.amd64, d.version, d.date, d.cls, d.ids.length, d.ids[0]], [true, '24.40.0.4', '2026-04-13', 'Networking', 8, 'PCI\\VEN_8086&DEV_272B&SUBSYS_00F08086']);
  assert.equal(P.parseDetalhes(fixture('driver-audio.html.txt')).cls, 'Sound');
  for (const ruim of ['', '<html>erro</html>', null]) assert.equal(P.parseDetalhes(ruim), null);
});

test('catálogo: olha só as linhas que valem para este Windows, sem repetir a mesma versão dezenas de vezes', () => {
  const linhas = P.parseSearch(fixture('busca-wifi.html.txt'));
  const de = (opts) => P.amostra(linhas, opts).map((l) => [l.version, P.comecaEm(l.products)]);
  assert.deepEqual(de({ build: 26200 }).slice(0, 2), [['24.40.0.4', 26200], ['24.40.0.4', 26100]], 'o ramo mais próximo primeiro');
  assert.ok(de({ build: 26200 }).some(([v]) => v === '24.30.1.1'), 'a versão anterior também é olhada');
  assert.deepEqual(de({ build: 19045 }), [['24.40.0.4', 19041], ['24.40.0.4', 17763], ['24.30.1.1', 17763]]);
  assert.deepEqual(de({ build: 26200, desde: '2026-05-01' }), [], 'nada mais velho que o driver instalado');
  assert.equal(P.amostra(P.parseSearch(fixture('search.html.txt'))).at(0).id, '9f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff', 'nunca firmware nem Windows Server');
  const arm = [{ ...linhas[0], title: 'Foo ARM64 driver' }];
  assert.deepEqual(P.amostra(arm), []);
});

test('catálogo: o link do arquivo só vale nos servidores de download da Microsoft e só .cab', () => {
  assert.equal(C.parseDownload(fixture('dialog.txt')), 'https://catalog.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab/leitor_1.3.0.0_x64.cab');
  assert.equal(C.parseDownload("downloadInformation[0].files[0].url = 'https://evil.example/x.cab';"), null);
  assert.equal(C.parseDownload("downloadInformation[0].files[0].url = 'https://download.windowsupdate.com/x.exe';"), null);
  assert.equal(C.parseDownload(''), null);
});

test('catálogo: termos de busca, do modelo exato para o chip, e corpo do pedido de download', () => {
  assert.deepEqual(C.searchTerms(['PCI\\VEN_ABCD&DEV_1234&SUBSYS_00011028&REV_02', 'PCI\\VEN_ABCD&DEV_1234']), ['PCI\\VEN_ABCD&DEV_1234&SUBSYS_00011028', 'PCI\\VEN_ABCD&DEV_1234']);
  assert.deepEqual(C.searchTerms(['USB\\VID_0BDA&PID_8771&REV_0200']), ['USB\\VID_0BDA&PID_8771']);
  assert.deepEqual(C.searchTerms(['ACPI\\VEN_ELAN&DEV_0001', 'ACPI\\ELAN0001']), ['ACPI\\ELAN0001'], 'o Catálogo só conhece o nome curto');
  assert.deepEqual(C.searchTerms(['ROOT\\X']), []);
  assert.equal(C.dialogBody('9f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff'), 'updateIDs=%5B%7B%22size%22%3A0%2C%22languages%22%3A%22%22%2C%22uidInfo%22%3A%229f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff%22%2C%22updateID%22%3A%229f8e7d6c-aaaa-bbbb-cccc-ddddeeeeffff%22%7D%5D');
  assert.throws(() => C.dialogBody('x"]'), /id/);
});

test('catálogo: o pacote certo é o que lista ESTA peça, não o mais novo do chip', async () => {
  const [novo, certo] = P.amostra(P.parseSearch(fixture('busca-wifi.html.txt')), { build: 26200 });
  const deOutraMarca = pagina(['PCI\\VEN_8086&DEV_272B&SUBSYS_17301A56']);
  const fake = site({ paginas: (id) => (id === certo.id ? WIFI : deOutraMarca) });
  const { antes, info, estado } = await perguntar(fake, PECA);
  assert.deepEqual([antes.pending, antes.estados.k, estado], [true, 'perguntando', 'conferido']);
  assert.deepEqual([info.id, info.version, info.date], [certo.id, '24.40.0.4', '2026-04-13']);
  assert.match(info.url, /^https:\/\/catalog\.sf\.dl\.delivery\.mp\.microsoft\.com\//);
  assert.deepEqual(fake.pedidos, ['GET Search.aspx?q=PCI\\VEN_8086&DEV_272B&SUBSYS_00F48086', `GET ScopedViewInline.aspx?updateid=${novo.id}`, `GET ScopedViewInline.aspx?updateid=${certo.id}`, 'POST DownloadDialog.aspx'], 'achou o código completo, parou');
});

test('catálogo: nada serve na peça (outra marca, ARM, extensão): conferido, sem oferta', async () => {
  for (const html of [pagina(['PCI\\VEN_8086&DEV_272B&SUBSYS_17301A56']), pagina(['PCI\\VEN_8086&DEV_272B'], { arch: 'ARM64' }), pagina(['PCI\\VEN_8086&DEV_272B'], { cls: 'Extensions' }), '<html></html>']) {
    const fake = site({ paginas: () => html });
    const { info, estado } = await perguntar(fake, PECA);
    assert.deepEqual([info, estado], [null, 'conferido']);
    assert.equal(fake.pedidos.filter((p) => p.includes('Search.aspx')).length, 2, 'o código completo e depois o do chip');
  }
});

test('catálogo: com driver instalado, só oferece o que o próprio Windows aceitaria no lugar', async () => {
  const oferta = async (instalado, html = WIFI) => (await perguntar(site({ paginas: () => html }), { ...PECA, instalado })).info?.version ?? null;
  assert.equal(await oferta({ nota: 0x00ff0001, version: '23.10.0.1', date: '2024-01-10' }), '24.40.0.4');
  assert.equal(await oferta({ nota: 0x00ff0001, version: '24.40.0.4', date: '2026-04-13' }), null, 'a mesma versão');
  assert.equal(await oferta({ nota: 0x00ff0001, version: '25.0.0.1', date: '2026-09-01' }), null, 'nunca volta para trás');
  assert.equal(await oferta({ nota: 0x00ff0001, version: '23.10.0.1', date: '2024-01-10' }, pagina(['PCI\\VEN_8086&DEV_272B'])), null, 'o do chip perde do que foi feito para o modelo');
  assert.equal(await oferta({ nota: 0x00ff2000, version: '23.10.0.1', date: '2024-01-10' }, pagina(['PCI\\VEN_8086&DEV_272B'])), '24.40.0.4');
});

test('catálogo: cache de 24 h; se o site falhar ou não der o arquivo, diz que falhou e tenta de novo em 1 h', async () => {
  let t = 1_000_000;
  const fake = site();
  const { cat } = await perguntar(fake, PECA, { now: () => t });
  const total = fake.pedidos.length;
  const depois = async (horas) => { t += horas * 3600 * 1000; cat.lookup([{ key: 'k', ...PECA }], { build: 26200 }); await cat.settled(); return fake.pedidos.length; };
  assert.equal(await depois(23), total);
  assert.ok(await depois(2) > total);
  for (const fetchText of [async () => { throw new Error('offline'); }, site({ dialogo: '' }).fetchText]) {
    let vezes = 0;
    const r = await perguntar({ fetchText: (...a) => { vezes += 1; return fetchText(...a); } }, PECA, { now: () => t });
    assert.deepEqual([r.info, r.estado], [null, 'falhou']);
    const primeira = vezes;
    r.cat.lookup([{ key: 'k', ...PECA }], { build: 26200 });
    await r.cat.settled();
    assert.equal(vezes, primeira, 'não insiste na hora');
    t += 3600 * 1000;
    r.cat.lookup([{ key: 'k', ...PECA }], { build: 26200 });
    await r.cat.settled();
    assert.ok(vezes > primeira);
  }
  const parado = await perguntar({ fetchText: () => new Promise(() => {}) }, PECA, { limitMs: 20 });
  assert.equal(parado.estado, 'falhou', 'site mudo não segura a fila');
});

test('catálogo: três peças por vez, até 60, e peça sem código de busca não fica girando', async () => {
  let abertas = 0; let maximo = 0;
  const fake = site({ paginas: () => pagina(['X']) });
  const cat = C.createMsCatalog({ fetchText: async (...a) => { abertas += 1; maximo = Math.max(maximo, abertas); await new Promise((ok) => { setImmediate(ok); }); abertas -= 1; return fake.fetchText(...a); } });
  const muitas = Array.from({ length: 70 }, (_, i) => ({ key: `p${i}`, hwids: [`PCI\\VEN_8086&DEV_${(0x1000 + i).toString(16).toUpperCase()}`] }));
  const r = cat.lookup([{ key: 'raiz', hwids: ['ROOT\\X'] }, { key: 'vazia' }, ...muitas], { build: 26200 });
  assert.deepEqual([r.estados.raiz, r.estados.vazia, Object.keys(r.estados).length], ['sem-codigo', undefined, 59]);
  await cat.settled();
  assert.equal(maximo, 3);
  assert.equal(cat.lookup(muitas.slice(0, 50), { build: 26200 }).pending, false);
  assert.deepEqual(C.createMsCatalog({ fetchText: async () => '' }).lookup([]), { pending: false, items: {}, estados: {} });
});
