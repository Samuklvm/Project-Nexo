/*
 * Página de Drivers: leitura (scripts e parsers), fontes oficiais (NVIDIA, .NET), regras dos cartões, fabricantes e
 * ícones oficiais (só do domínio do fabricante, só imagem de verdade, com cache).
 */
// Parte 3 de 4 de drivers.test.cjs (dividido pela guarda de tamanho).
const test = require('node:test');
const assert = require('node:assert/strict');
const { fs, path, Main, D, NOW, dev, nvInfo, sample, AUDIO_ID, oemData, cardsOf, bulkFake, planOf } = require('./drivers.comum.cjs');

test('parte 2: periférico Logitech sem o G HUB ganha o programa oficial; com ele instalado, em dia', () => {
  const model = D.build(sample(), NOW);
  const card = model.groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-logitech');
  assert.ok(card, 'tem o cartão do G HUB');
  assert.equal(card.state, 'optional');
  assert.equal(card.download.url, 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe');
  assert.equal(card.download.primary, false);
  assert.ok(card.download.signers.includes('Logitech Inc'));
  const data = sample();
  data.runtimes.uninstall.push({ name: 'Logitech G HUB', version: '2026.6.981214' });
  const ok = D.build(data, NOW).groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-logitech');
  assert.equal(ok.state, 'ok');
  assert.equal(ok.download, null);
  assert.match(ok.note, /se atualiza sozinho/);
  const razer = sample();
  razer.others.push(dev('Razer DeathAdder V3', 'MOUSE', 'Razer Inc', '1.0', '2024-01-01', '1532:00B2'));
  const r = D.build(razer, NOW).groups.find((g) => g.id === 'outros').items.find((i) => i.id === 'perif-razer');
  assert.equal(r.download, null, 'Razer: sem link estável, abre o site');
  assert.match(r.action.url, /razer\.com/);
});

test('parte 2: Visual C++ antigo que falta vira cartão com Baixar oficial da Microsoft (32 bits)', () => {
  const model = D.build(sample(), NOW);
  const jogos = model.groups.find((g) => g.id === 'jogos').items;
  assert.ok(!jogos.some((i) => i.id === 'vc-2010'), '2010 já instalado');
  const c2013 = jogos.find((i) => i.id === 'vc-2013');
  assert.ok(c2013);
  assert.equal(c2013.download.url, 'https://download.microsoft.com/download/C/C/2/CC2DF5F8-4454-44B4-802D-5EA68D086676/vcredist_x86.exe');
  assert.equal(c2013.download.fileName, 'vcredist-2013-x86.exe');
  assert.equal(c2013.download.signer, 'Microsoft Corporation');
  assert.equal(c2013.download.primary, false, 'só se um jogo pedir');
  assert.ok(jogos.find((i) => i.id === 'vc-2005').download.url.startsWith('https://download.microsoft.com/download/8/B/4/8B42259F-5D70-43F4-AC2E-4B208FD8D66A/'));
});

test('parte 2: a leitura do PC traz os programas dos periféricos e o assistente da Intel', () => {
  assert.match(Main.RUNTIMES_SCRIPT, /Logitech G HUB/);
  assert.match(Main.RUNTIMES_SCRIPT, /SteelSeries GG/);
  assert.match(Main.RUNTIMES_SCRIPT, /Driver & Support Assistant|Driver . Support Assistant/);
  assert.match(Main.RUNTIMES_SCRIPT, /HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall/);
});

/* ---------------- Projeto 2, parte 3: Catálogo da Microsoft ---------------- */
test('parte 3: toda peça sem driver é procurada no Catálogo da Microsoft; a desativada pela pessoa, não', async () => {
  const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', 'mscatalog', n), 'utf8');
  const doLeitor = fx('driver-wifi.html.txt').replace('24.40.0.4', '1.3.0.0').replace('4/13/2026', '9/16/2026').replace('pci\\ven_8086&amp;dev_272b&amp;subsys_00f08086', 'pci\\ven_abcd&amp;dev_1242');
  const searched = [];
  const svc = Main.createDrivers({
    platform: 'win32', now: () => NOW,
    fetchJson: async () => { throw new Error('offline'); },
    fetchText: async (url) => { searched.push(url); return url.includes('Search.aspx') ? fx('search.html.txt') : url.includes('ScopedView') ? doLeitor : fx('dialog.txt'); },
    runPowerShellCode: async (script) => {
      if (script.includes('Win32_PnPSignedDriver | Where-Object')) return { stdout: JSON.stringify({ devices: [], others: [], generic: 0, genericDevices: [] }) };
      return { stdout: JSON.stringify({ os: { build: 22631 }, board: {}, missing: [
        { name: 'Controlador desconhecido', code: 28, ids: 'ABCD:1242', hwids: ['PCI\\VEN_ABCD&DEV_1242&SUBSYS_86751043'] },
        { name: 'Placa Realtek', code: 28, ids: '10EC:8125', hwids: ['PCI\\VEN_10EC&DEV_8125'] },
        { name: 'Desativado', code: 22, ids: 'ABCD:9999', hwids: ['PCI\\VEN_ABCD&DEV_9999'] }
      ] }) };
    }
  });
  const first = await svc.scan();
  assert.equal(first.latest.catalog.pending, true);
  await svc.oemSettled();
  const r = await svc.scan();
  const buscas = searched.filter((u) => u.includes('Search.aspx'));
  assert.ok(['ABCD%26DEV_1242', '10EC%26DEV_8125'].every((codigo) => buscas.some((u) => u.includes(codigo))));
  assert.ok(!buscas.some((u) => u.includes('9999')), 'a peça desativada não precisa de driver');
  assert.deepEqual(Object.keys(r.latest.catalog.items), ['Controlador desconhecido-ABCD:1242'], 'o pacote do leitor não serve na Realtek');
  const model = D.build(r, NOW);
  const card = model.groups.find((g) => g.id === 'semdriver').items.find((i) => i.name === 'Controlador desconhecido');
  assert.equal(card.download.url, 'https://catalog.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab/leitor_1.3.0.0_x64.cab');
  assert.equal(card.download.kind, 'cab');
  assert.deepEqual(card.download.signers, ['Microsoft Corporation']);
  assert.equal(card.download.primary, true);
  assert.match(card.download.label, /Catálogo da Microsoft/);
  assert.match(card.note, /Catálogo da Microsoft: Fabricante X - Other hardware - Leitor.* \(1\.3\.0\.0, set\. de 2026\)/);
  assert.equal(D.downloadFor(model, card.id).fileName, 'catalogo-abcd-1242.cab');
});

/* ---------------- Projeto 2, parte 4: "Atualizar tudo" ---------------- */
test('parte 4: atualizar tudo segue a ordem certa (placa → … → vídeo por último) e não baixa o mesmo arquivo duas vezes', () => {
  const model = D.build(oemData({ missing: [{ name: 'PCI Serial IO', code: 28, ids: 'PCI:VEN_8086&DEV_7A4C', hwids: ['PCI\\\\VEN_8086&DEV_7A4C&SUBSYS_0BEB1028&REV_01'] }] }), NOW);
  const ids = D.updatePlan(model);
  const all = model.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.id })));
  const byId = Object.fromEntries(all.map((i) => [i.id, i]));
  assert.ok(ids.length >= 2);
  for (const id of ids) assert.equal(byId[id].download?.primary, true, `${id} é atualização conhecida`);
  const order = ['placa', 'disco', 'rede', 'audio', 'bluetooth', 'semdriver', 'outros', 'jogos', 'video'];
  const rank = ids.map((id) => order.indexOf(byId[id].group));
  assert.deepEqual(rank, [...rank].sort((a, b) => a - b), 'na ordem dos grupos');
  assert.equal(new Set(ids.map((id) => byId[id].download.url)).size, ids.length, 'sem arquivo repetido');
  assert.deepEqual(D.updatePlan(null), []);
});

/* ---------------- Projeto 3: inteligência ---------------- */
test('projeto 3: lê nas notas da NVIDIA para quais jogos o driver é Game Ready', () => {
  const notes = encodeURIComponent('<b>Game Ready for Warhammer 40,000: Dawn of War IV &amp; Where Winds Meet</b><br/>This new Game Ready Driver provides the best gaming experience for the latest new games including Assetto Corsa Rally.');
  const info = { Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: notes } }] };
  assert.deepEqual(Main.parseNvidia(info).gameReady, ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet']);
  assert.deepEqual(Main.parseNvidia(nvInfo).gameReady, []);
  const many = encodeURIComponent('<b>Game Ready for Alpha, Beta, Gamma and Delta</b>');
  assert.deepEqual(Main.parseNvidia({ Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: many } }] }).gameReady, ['Alpha', 'Beta', 'Gamma', 'Delta']);
});

test('projeto 3: o cartão de vídeo diz quais jogos Game Ready você tem instalados', () => {
  const data = sample();
  data.latest.nvidia.modern.gameReady = ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet', 'Cyberpunk 2077'];
  const model = D.build(data, NOW, { games: ['Where Winds Meet™', 'Counter-Strike 2', 'CYBERPUNK 2077'] });
  const gpu = model.groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA');
  assert.deepEqual(gpu.gameReady, { all: ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet', 'Cyberpunk 2077'], yours: ['Where Winds Meet', 'Cyberpunk 2077'] });
  assert.equal(D.gameReadyText(gpu.gameReady), 'Game Ready para Where Winds Meet e Cyberpunk 2077, que você tem instalados.');
  assert.equal(D.gameReadyText({ all: ['A', 'B'], yours: [] }), 'Game Ready para A e B.');
  assert.equal(D.gameReadyText({ all: ['X'], yours: ['X'] }), 'Game Ready para X, que você tem instalado.');
  assert.equal(D.gameReadyText(null), '');
  const none = D.build(sample(), NOW);
  assert.equal(none.groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA').gameReady, null);
});

test('projeto 3: histórico de versões guarda as mudanças e diz quais drivers subiram agora', () => {
  const m1 = { groups: [{ id: 'video', items: [{ id: 'video-a', installed: { version: '566.14' } }, { id: 'x', installed: null }] }] };
  const first = D.trackHistory({}, m1, NOW);
  assert.deepEqual(first.history, { 'video-a': [{ v: '566.14', at: NOW }] });
  assert.deepEqual(first.changed, [], 'primeira vez não comemora');
  const m2 = { groups: [{ id: 'video', items: [{ id: 'video-a', installed: { version: '621.14' } }] }] };
  const second = D.trackHistory(first.history, m2, NOW + 1000);
  assert.deepEqual(second.changed, ['video-a']);
  assert.deepEqual(second.history['video-a'].map((h) => h.v), ['566.14', '621.14']);
  assert.deepEqual(D.trackHistory(second.history, m2, NOW + 2000).changed, [], 'mesma versão não comemora de novo');
  let h = second.history;
  for (let i = 0; i < 10; i += 1) h = D.trackHistory(h, { groups: [{ items: [{ id: 'video-a', installed: { version: `700.${i}` } }] }] }, NOW + i).history;
  assert.equal(h['video-a'].length, 6, 'guarda só as 6 últimas');
  assert.match(D.historyText(second.history['video-a']), /^Antes: 566\.14 \(\d{2}\/\d{2}\)$/);
  assert.equal(D.historyText([{ v: '1', at: NOW }]), '');
});

/* ---------------- Projeto 4: usabilidade ---------------- */
test('projeto 4: ordem guiada dentro do grupo (o que precisa de ação primeiro), filtro de atenção, busca e chips', () => {
  const model = D.build(sample(), NOW);
  const order = ['update', 'missing', 'problem', 'generic', 'old', 'oem', 'check', 'checking', 'ended', 'ok', 'windows', 'optional'];
  for (const g of model.groups) {
    const ranks = g.items.filter((i) => !i.plain).map((i) => order.indexOf(i.state));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), `grupo ${g.id} em ordem`);
  }
  const att = D.filterModel(model, { attention: true });
  assert.ok(att.groups.length > 0);
  for (const g of att.groups) for (const i of g.items) assert.ok(D.needsAttention(i), `${i.id} precisa de atenção`);
  assert.ok(!att.groups.some((g) => g.items.length === 0), 'sem grupo vazio');
  const found = D.filterModel(model, { query: 'realtek' });
  assert.ok(found.groups.flatMap((g) => g.items).every((i) => /realtek/i.test(`${i.name} ${i.maker || ''} ${i.purpose}`)));
  assert.ok(found.groups.flatMap((g) => g.items).length >= 1);
  assert.deepEqual(D.filterModel(model, { query: 'xyzxyz' }).groups, []);
  assert.equal(D.filterModel(model, {}).groups.length, model.groups.length);
  const chips = D.chips(model);
  assert.deepEqual(chips.map((c) => c.id), model.groups.map((g) => g.id));
  const video = chips.find((c) => c.id === 'video');
  assert.equal(video.title, 'Vídeo');
  assert.equal(video.count, model.groups.find((g) => g.id === 'video').items.length);
  assert.equal(video.attention, model.groups.find((g) => g.id === 'video').items.filter(D.needsAttention).length);
  assert.equal(D.needsAttention({ state: 'update' }), true);
  assert.equal(D.needsAttention({ state: 'update', coveredBy: 'oem-x' }), false);
  assert.equal(D.needsAttention({ state: 'check' }), false);
  assert.equal(D.needsAttention({ state: 'ok' }), false);
  assert.equal(D.navDot({ summary: { update: 0, missing: 0 } }), false);
  assert.equal(D.navDot({ summary: { update: 1, missing: 0 } }), true);
  assert.equal(D.navDot(null), false);
});

/* ---------------- Projeto 5: constelação dos drivers ---------------- */
test('projeto 5: constelação com uma estrela por driver, uma constelação por grupo, cores do que o app sabe', () => {
  const model = D.build(sample(), NOW);
  const sky = D.constellation(model, { width: 1000, height: 160 });
  const items = model.groups.flatMap((g) => g.items).filter((i) => !i.plain && i.state !== 'optional');
  assert.equal(sky.stars.length, items.length);
  assert.deepEqual(sky.groups.map((g) => g.id), model.groups.map((g) => g.id));
  assert.equal(sky.groups.find((g) => g.id === 'placa').title, 'Placa', 'rótulo curto no céu');
  for (const s of sky.stars) {
    assert.ok(s.x >= 8 && s.x <= 992 && s.y >= 8 && s.y <= 132, `${s.id} dentro do céu (${s.x},${s.y})`);
    assert.ok(s.r >= 1.5 && s.r <= 5);
  }
  const tone = (state) => sky.stars.find((s) => s.state === state)?.tone;
  assert.equal(tone('update'), 'update');
  assert.equal(tone('missing'), 'missing');
  assert.equal(tone('ok'), 'ok');
  assert.equal(tone('check'), 'unknown', 'o que o app não sabe fica apagado');
  assert.deepEqual(D.constellation(model, { width: 1000, height: 160 }), sky, 'sempre o mesmo desenho para o mesmo PC');
  assert.ok(sky.lines.length >= sky.stars.length - sky.groups.length - 1);
  const xs = sky.groups.map((g) => g.x);
  assert.deepEqual(xs, [...xs].sort((a, b) => a - b), 'constelações da esquerda para a direita');
  assert.deepEqual(D.constellation(null, { width: 1000, height: 160 }), { groups: [], stars: [], lines: [] });
});

test('projeto 3: versão que desce (reinstalou um mais velho) entra no histórico mas não comemora', () => {
  const m = (v) => ({ groups: [{ items: [{ id: 'a', installed: { version: v } }] }] });
  const h1 = D.trackHistory({}, m('621.14'), NOW).history;
  const down = D.trackHistory(h1, m('566.14'), NOW + 1);
  assert.deepEqual(down.changed, []);
  assert.deepEqual(down.history.a.map((x) => x.v), ['621.14', '566.14']);
  assert.deepEqual(D.trackHistory(down.history, m('630.01'), NOW + 2).changed, ['a']);
  assert.deepEqual(D.trackHistory(h1, m('Adrenalin 26.1'), NOW + 3).changed, ['a'], 'formato que não compara: mudou é mudou');
});
test('atualizar tudo: ponto de restauração só some depois de criado; recusa do administrador para tudo', async () => {
  const f = bulkFake({ phases: { a: undefined, b: undefined, c: undefined }, results: { a: { ok: false, restore: null, note: 'assinatura' } } });
  const out = await D.runBulk({ ids: ['a', 'b', 'c'], restoreOn: true, ...f.deps });
  assert.deepEqual(f.log.filter((l) => l[0] === 'install').map((l) => [l[1], l[2]]), [['a', true], ['b', true], ['c', false]], 'b ainda pede o ponto (o de a não foi criado)');
  assert.deepEqual(out.done, ['b', 'c']);
  assert.deepEqual(out.failed, ['a']);
  const g = bulkFake({ phases: { a: undefined, b: undefined }, results: { a: { ok: false, declined: true } } });
  const out2 = await D.runBulk({ ids: ['a', 'b'], restoreOn: true, ...g.deps });
  assert.equal(out2.declined, true);
  assert.deepEqual(g.log.filter((l) => l[0] === 'install').map((l) => l[1]), ['a'], 'não pede administrador de novo');
  assert.ok(g.log.some((l) => l[0] === 'cancel' && l[1] === 'b'), 'cancela o download que sobrou');
});
test('atualizar tudo: já instalado conta como feito, parar cancela o que falta, sem limite de tempo para download lento', async () => {
  const f = bulkFake({ phases: { a: 'installed', b: undefined, c: undefined } });
  let stop = false;
  const out = await D.runBulk({ ids: ['a', 'b', 'c'], restoreOn: false, ...f.deps, install: async (id, o) => { stop = true; return f.deps.install(id, o); }, stopped: () => stop });
  assert.deepEqual(out.done, ['a', 'b']);
  assert.equal(out.stopped, true);
  assert.ok(f.log.some((l) => l[0] === 'cancel' && l[1] === 'c'));
  let ticks = 0;
  const slow = bulkFake({ phases: { a: undefined } });
  const res = await D.runBulk({ ids: ['a'], restoreOn: false, ...slow.deps, sleep: async () => { ticks += 1; if (ticks > 9000) slow.phase.a = 'ready'; } });
  assert.deepEqual(res.done, ['a'], 'esperou o download lento terminar');
});
test('atualizar tudo: nomes do confirmar com "+N" e o assistente da Intel dito com todas as letras', () => {
  const model = D.build(sample(), NOW);
  const ids = D.updatePlan(model);
  const names = D.bulkNames(model, ids, 3);
  assert.ok(names.length <= 4);
  if (ids.length > 3) assert.match(names[names.length - 1], /^e mais \d+$/);
  const intel = model.groups.flatMap((g) => g.items).find((i) => i.download?.fileName === 'Intel-Driver-and-Support-Assistant-Installer.exe' && i.download.primary);
  if (intel) assert.ok(D.bulkNames(model, [intel.id], 3)[0].includes('Assistente da Intel'));
});

test('Game Ready: não quebra nome de jogo com "and"/"&" e só diz "você tem" com o mesmo jogo', () => {
  const nv = (notes) => Main.parseNvidia({ Success: '1', IDS: [{ downloadInfo: { ...nvInfo.IDS[0].downloadInfo, ReleaseNotes: encodeURIComponent(`<b>Game Ready for ${notes}</b>`) } }] }).gameReady;
  assert.deepEqual(nv('Indiana Jones and the Great Circle'), ['Indiana Jones and the Great Circle']);
  assert.deepEqual(nv('Ratchet &amp; Clank: Rift Apart'), ['Ratchet & Clank: Rift Apart']);
  assert.deepEqual(nv('Warhammer 40,000: Dawn of War IV &amp; Where Winds Meet'), ['Warhammer 40,000: Dawn of War IV', 'Where Winds Meet']);
  assert.deepEqual(nv('Alpha, Beta and Gamma'), ['Alpha', 'Beta', 'Gamma']);
  const data = sample();
  data.latest.nvidia.modern.gameReady = ['Call of Duty: Black Ops 7', 'DOOM: The Dark Ages', 'Cyberpunk 2077', 'Hades II'];
  const gpu = D.build(data, NOW, { games: ['Call of Duty', 'DOOM', 'Cyberpunk 2077 Ultimate Edition', 'Hades'] }).groups.find((g) => g.id === 'video').items.find((i) => i.maker === 'NVIDIA');
  assert.deepEqual(gpu.gameReady.yours, ['Cyberpunk 2077'], 'edição do mesmo jogo vale; outro jogo da série, não');
});

test('constelação: peça coberta pelo pacote fica com a cor do pacote, não "em dia"', () => {
  const model = D.build(oemData({ installed: '6.0.1.9500.1' }), NOW);
  const sky = D.constellation(model, { width: 1000, height: 160 });
  const audio = sky.stars.find((s) => s.id === 'audio-Realtek Audio');
  assert.equal(audio.tone, 'unknown', 'pacote em estado neutro: estrela apagada');
  assert.equal(audio.covered, true);
  const upd = D.constellation(D.build(oemData(), NOW), { width: 1000, height: 160 }).stars.find((s) => s.id === 'audio-Realtek Audio');
  assert.equal(upd.tone, 'update');
});
test('pacote que cobre peça sem driver é sempre atualização (mesmo junto de peça com driver)', () => {
  const data = oemData({ installed: '6.0.1.9500.1', missing: [{ name: 'Audio sem driver', code: 28, ids: '10EC:0295', hwids: [AUDIO_ID] }] });
  const pkg = cardsOf(D.build(data, NOW)).find((c) => c.id === 'oem-dell-R1VKP');
  assert.equal(pkg.state, 'update');
});
test('periférico: só conta peça USB/HID (código PCI com o mesmo número não vale)', () => {
  const data = sample();
  data.others = [dev('Placa PCI estranha', 'SYSTEM', 'Foo', '1', '2024-01-01', '046D:1234')];
  data.genericDevices = [];
  assert.equal(D.build(data, NOW).groups.find((g) => g.id === 'outros')?.items.find((i) => i.id === 'perif-logitech'), undefined);
});
test('Visual C++ antigos: o resumo não repete os que faltam (eles têm cartão próprio)', () => {
  const card = D.build(sample(), NOW).groups.find((g) => g.id === 'jogos').items.find((i) => i.id === 'vc-antigos');
  assert.equal(card.note, null);
  assert.match(card.purpose, /cartão próprio|logo abaixo|abaixo/);
});
test('histórico: some o driver que não existe mais', () => {
  const h = { velho: [{ v: '1.0', at: 1 }], a: [{ v: '2.0', at: 1 }] };
  const out = D.trackHistory(h, { groups: [{ items: [{ id: 'a', installed: { version: '2.0' } }] }] }, NOW);
  assert.deepEqual(Object.keys(out.history), ['a']);
});
test('leitura do PC: programas dos periféricos vêm antes do resto da lista de programas', () => {
  const s = Main.RUNTIMES_SCRIPT;
  assert.match(s, /Select-Object -First 80/);
  assert.match(s, /Sort-Object/);
});
test('constelação: grupo grande ganha estrelas menores (não vira um borrão)', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, name: `X ${i}`, state: 'ok' }));
  const sky = D.constellation({ groups: [{ id: 'outros', title: 'Outros', items }, { id: 'rede', title: 'Rede', items: [{ id: 'r', name: 'R', state: 'ok' }] }] }, { width: 1000, height: 160 });
  const big = Math.max(...sky.stars.filter((s) => s.group === 'outros').map((s) => s.r));
  const small = sky.stars.find((s) => s.id === 'r').r;
  assert.ok(big < small, `${big} < ${small}`);
});
test('silencioso: cada fonte ganha o seu perfil e o botão diz "Baixar e instalar"', () => {
  const model = D.build(sample(), NOW);
  const nv = model.groups.flatMap((g) => g.items).find((i) => i.maker === 'NVIDIA' && i.id.startsWith('video-')).download;
  assert.equal(nv.silent, 'nvidia');
  assert.match(nv.label, /^Baixar e instalar/);
  assert.equal(planOf(model, 'vc-x86').silent, 'burn');
  assert.equal(planOf(model, 'perif-logitech').silent, 'lghub');
  assert.match(planOf(model, 'perif-logitech').label, /^Instalar o /);
  for (const year of ['2005', '2008', '2010']) { const p = planOf(model, `vc-${year}`); if (p) assert.equal(p.silent, `vc${year}`); }
  for (const year of ['2012', '2013']) { const p = planOf(model, `vc-${year}`); if (p) assert.equal(p.silent, 'burn'); }
  const intel = model.groups.flatMap((g) => g.items).find((i) => i.download?.fileName === 'Intel-Driver-and-Support-Assistant-Installer.exe');
  if (intel) assert.equal(intel.download.silent, 'detect');
  for (const item of model.groups.flatMap((g) => g.items)) if (item.download) assert.ok(item.download.silent === null || ['nvidia', 'amd', 'burn', 'vc2005', 'vc2008', 'vc2010', 'dell', 'hp', 'inno', 'lenovo', 'nsis', 'msi', 'installshield', 'lghub', 'dxweb', 'detect'].includes(item.download.silent), `${item.id}: ${item.download.silent}`);
});
