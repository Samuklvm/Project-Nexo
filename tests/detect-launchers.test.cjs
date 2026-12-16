// Fatia 17.6 (A10): autodescoberta multi-launcher (Riot, Battle.net, Lutris + os de games.cjs) e guarda do Vanguard.
const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const L = require('../electron/detect/launchers.cjs');
const Games = require('../electron/games.cjs');
const { TASKS } = require('../electron/elevate.cjs');

/** Protobuf mínimo: campo length-delimited. */
function campo(numero, conteudo) {
  const bytes = Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo, 'utf8');
  return Buffer.concat([Buffer.from([(numero << 3) | 2, bytes.length]), bytes]);
}
const instalacao = (uid, pasta) => campo(1, Buffer.concat([campo(1, uid), campo(2, uid), campo(3, Buffer.concat([campo(1, pasta), campo(2, 'us'), campo(3, 'enUS')]))]));

test('Riot: só conta produto com product_install_full_path; ignora o cliente da Riot', () => {
  assert.strictEqual(L.lerYamlRiot('product_install_full_path: "C:/Riot Games/VALORANT/live"\nproduct_install_root: "C:/Riot Games"'), 'C:\\Riot Games\\VALORANT\\live');
  assert.strictEqual(L.lerYamlRiot("product_install_root: 'C:/Riot Games'\n"), null, 'sem o caminho completo é resto de desinstalação');
  assert.strictEqual(L.lerYamlRiot('product_install_full_path: "../../etc"'), null, 'caminho sem unidade é recusado');
  assert.deepStrictEqual(L.produtoRiot('valorant.live'), { produto: 'valorant', canal: 'live' });
  assert.strictEqual(L.produtoRiot('riot_client'), null);
});

test('Battle.net: product.db lido sem esquema, com o código do produto antes do caminho', () => {
  const db = Buffer.concat([instalacao('agent', 'C:/ProgramData/Battle.net/Agent'), instalacao('wow', 'C:/Program Files (x86)/World of Warcraft'), instalacao('pro', 'D:/Games/Overwatch'), instalacao('xyz9', 'E:/Outro Jogo')]);
  const jogos = L.lerProductDb(db);
  assert.deepStrictEqual(jogos.map((j) => j.nome), ['World of Warcraft', 'Overwatch 2', 'Outro Jogo']);
  assert.strictEqual(jogos[0].pasta, 'C:\\Program Files (x86)\\World of Warcraft');
  assert.deepStrictEqual(L.lerProductDb(Buffer.from([0xff, 0x0a, 0x99, 0x01])), [], 'lixo não quebra');
  assert.deepStrictEqual(L.lerProductDb(null), []);
});

test('Lutris: só instalados, com tolerância a colunas ausentes', () => {
  const jogos = L.jogosLutris([
    { name: 'Diablo II', slug: 'diablo-ii', runner: 'wine', directory: '/home/a/Games/diablo-ii', installed: 1, lastplayed: 1700000000 },
    { name: 'Não instalado', installed: 0 },
    { slug: 'sem-nome', installed: 1 }
  ]);
  assert.strictEqual(jogos.length, 1);
  assert.deepStrictEqual([jogos[0].id, jogos[0].source, jogos[0].runner, jogos[0].lastPlayed], ['lutris-diabloii', 'lutris', 'wine', 1700000000000]);
});

test('guarda do Vanguard: risco só com Vanguard presente e DevOverrideEnable diferente de 0', () => {
  assert.deepStrictEqual(L.avaliarVanguard({ vgk: true, vgc: true, devOverride: 1 }), { presente: true, devOverride: 1, risco: true, acao: 'vanguard-dev-override' });
  assert.strictEqual(L.avaliarVanguard({ vgk: true, devOverride: 0 }).risco, false);
  assert.strictEqual(L.avaliarVanguard({ vgc: true, devOverride: null }).risco, false, 'valor ausente já é o certo');
  assert.strictEqual(L.avaliarVanguard({ devOverride: 1 }).risco, false, 'sem Vanguard, o Nexo não mexe');
  assert.strictEqual(L.avaliarVanguard(null).presente, false);
});

test('correção do Vanguard: tarefa fechada do elevate, só zera se ligado, nunca reinicia', () => {
  assert.strictEqual(typeof TASKS['vanguard-dev-override'], 'function');
  const corpo = TASKS['vanguard-dev-override']({ qualquer: 'coisa' });
  assert.match(corpo, /Image File Execution Options/);
  assert.match(corpo, /-ne 0\) \{ Set-ItemProperty .*'DevOverrideEnable' -Value 0 -Type DWord/);
  assert.doesNotMatch(corpo, /Restart-Computer|shutdown|bcdedit/i, 'reiniciar é com a pessoa');
  assert.doesNotMatch(L.VANGUARD_SCRIPT, /Set-ItemProperty|New-ItemProperty|Remove-Item/, 'a checagem só lê');
});

test('quatro launchers numa varredura real: Riot + Battle.net (Windows) e Lutris + Heroic (Linux), sem duplicar', async () => {
  const raiz = await fsp.mkdtemp(path.join(os.tmpdir(), 'nexo-launchers-'));
  const pd = path.join(raiz, 'ProgramData');
  for (const [pasta, yaml] of [['valorant.live', 'product_install_full_path: "C:/Riot Games/VALORANT/live"'], ['league_of_legends.live', 'product_install_full_path: "C:/Riot Games/League of Legends"'], ['bacon.live', 'locale: pt_BR'], ['riot_client', 'product_install_full_path: "C:/Riot Games/Riot Client"']]) {
    await fsp.mkdir(path.join(pd, 'Riot Games', 'Metadata', pasta), { recursive: true });
    await fsp.writeFile(path.join(pd, 'Riot Games', 'Metadata', pasta, `${pasta}.product_settings.yaml`), yaml);
  }
  await fsp.mkdir(path.join(pd, 'Battle.net', 'Agent'), { recursive: true });
  await fsp.writeFile(path.join(pd, 'Battle.net', 'Agent', 'product.db'), Buffer.concat([instalacao('fenris', 'C:/Games/Diablo IV'), instalacao('s2', 'C:/Games/StarCraft II')]));
  const win = L.createLaunchers({ fs: fsp, path, env: { ProgramData: pd }, platform: 'win32' });
  const achados = await win.scan();
  assert.deepStrictEqual(achados.map((j) => j.name).sort((a, b) => a.localeCompare(b)), ['Diablo IV', 'League of Legends', 'StarCraft II', 'VALORANT']);
  assert.ok(achados.every((j) => j.installed && /^[A-Z]:\\/.test(j.installDir)));

  const home = path.join(raiz, 'home');
  await fsp.mkdir(path.join(home, '.local/share/lutris'), { recursive: true });
  await fsp.writeFile(path.join(home, '.local/share/lutris/pga.db'), 'sqlite-falso');
  await fsp.mkdir(path.join(home, '.config/heroic/legendaryConfig/legendary'), { recursive: true });
  await fsp.writeFile(path.join(home, '.config/heroic/legendaryConfig/legendary/installed.json'), JSON.stringify({ Fortnite: { title: 'Fortnite', install_path: '/g/fn' } }));
  const lutris = L.createLaunchers({ fs: fsp, path, env: { HOME: home }, platform: 'linux', openDb: () => ({ all: () => [{ name: 'Diablo II', slug: 'diablo-ii', installed: 1, directory: '/g/d2', runner: 'wine' }, { name: 'Fortnite', slug: 'fortnite', installed: 1, runner: 'wine' }], close() {} }) });
  const library = Games.createLibrary({ fs: fsp, path, platform: 'linux', env: { HOME: home }, coversDir: path.join(home, 'covers'), manualFile: path.join(home, 'm.json'), runPowerShell: async () => ({ stdout: '{}' }), launchers: lutris });
  const lista = await library.scan();
  const nomes = lista.map((g) => `${g.name}:${g.source}`).sort((a, b) => a.localeCompare(b));
  assert.deepStrictEqual(nomes, ['Diablo II:lutris', 'Fortnite:epic'], 'Fortnite do Heroic tem prioridade sobre o Lutris');
  await fsp.rm(raiz, { recursive: true, force: true });
});

test('banco do Lutris aberto em modo somente leitura (node:sqlite readOnly)', () => {
  const fonte = require('fs').readFileSync(require.resolve('../electron/detect/launchers.cjs'), 'utf8');
  assert.match(fonte, /new DatabaseSync\(file, \{ readOnly: true \}\)/);
});
