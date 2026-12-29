/* As peças que gastam ou falham (0.11.21, itens 35 a 37, 43 e 44): bateria, vida do SSD, erros de memória e o disco urgente. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../src/cortex/imunidade.js');
const Portao = require('../src/cortex/portao.js');
const { createBateria, doColetor } = require('../electron/imunidade/bateria.cjs');
const { createDiscoUrgente } = require('../electron/imunidade/disco-urgente.cjs');
const { createErrosDeMemoria, hora } = require('../electron/imunidade/erros-de-memoria.cjs');
const { createSsdLinux } = require('../electron/imunidade/ssd-linux.cjs');
const { createImunidade } = require('../electron/imunidade.cjs');

const DIA = 86400000;
const HORA = 3600000;
const AGORA = Date.UTC(2026, 11, 29, 12);
const falta = (codigo = 'ENOENT') => Object.assign(new Error(codigo), { code: codigo });
/** Um /sys de mentira: { caminho: conteúdo }; as pastas saem dos próprios caminhos. */
function disco(arquivos) {
  return {
    readFile: async (p) => { if (p in arquivos) return arquivos[p]; throw falta(); },
    readDir: async (p) => {
      const nomes = new Set(Object.keys(arquivos).filter((a) => a.startsWith(`${p}/`)).map((a) => a.slice(p.length + 1).split('/')[0]));
      if (!nomes.size) throw falta();
      return [...nomes];
    }
  };
}
const textos = (sec) => sec.itens.map((i) => i.texto).join(' ');

test('bateria: o coletor do Windows vira porcentagem e o que não faz sentido some', () => {
  const [b, estranha] = doColetor('[{"projeto":50000,"cheia":37000,"relativa":false,"ciclos":412,"quimica":"LiP","temperatura":34.2},{"projeto":10,"cheia":900,"ciclos":0,"quimica":"<b>"}]');
  assert.deepEqual(b, { saude: 0.74, ciclos: 412, quimica: 'LiP', temp: 34.2, paraEm: null, estado: null });
  assert.deepEqual([estranha.saude, estranha.ciclos, estranha.quimica], [null, null, null]);
  assert.deepEqual(doColetor('[]'), []);
  assert.equal(doColetor('erro'), null);
});

test('bateria no Linux: o mouse sem fio fica de fora e o limite de carga não é defeito', async () => {
  const raiz = '/sys/class/power_supply';
  const { readDir, readFile } = disco({
    [`${raiz}/BAT0/type`]: 'Battery\n', [`${raiz}/BAT0/energy_full`]: '27500000\n', [`${raiz}/BAT0/energy_full_design`]: '50000000\n', [`${raiz}/BAT0/cycle_count`]: '903\n',
    [`${raiz}/BAT0/technology`]: 'Li-poly\n', [`${raiz}/BAT0/charge_control_end_threshold`]: '80\n', [`${raiz}/BAT0/health`]: 'Good\n', [`${raiz}/BAT0/temp`]: '312\n',
    [`${raiz}/hidpp_battery_0/type`]: 'Battery\n', [`${raiz}/hidpp_battery_0/scope`]: 'Device\n', [`${raiz}/AC/type`]: 'Mains\n'
  });
  const lidas = await createBateria({ platform: 'linux', readDir, readFile }).ler();
  assert.deepEqual(lidas, [{ saude: 0.55, ciclos: 903, quimica: 'Li-poly', temp: 31.2, paraEm: 80, estado: null }]);
  const r = I.bateria(lidas);
  assert.equal(r.estado, 'atencao');
  assert.match(textos(r), /55\s?%.*80\s?% de propósito/);
  assert.equal(I.bateria([]), null, 'PC de mesa não ganha cartão');
  assert.equal(I.bateria([{ saude: 0.93 }]).estado, 'ok');
  assert.equal(I.bateria([{ saude: 0.7 }]).estado, 'info');
  assert.equal(I.bateria([{ saude: null, estado: 'morta' }]).estado, 'critico');
});

test('SSD: o limite de gravação sai do próprio disco e do ritmo deste PC', () => {
  const log = (used, tb) => ({ critical: 0, used, unitsWritten: (tb * 1e12) / 512000 });
  const r = I.nvme(log(20, 100), [{ at: AGORA - 30 * DIA, used: 20, tb: 97 }], AGORA);
  assert.deepEqual(r.gravacao, { gbPorDia: 100, limiteTb: 500, meses: 131 });
  assert.match(textos(r), /mais de 10 anos/);
  const pesado = I.nvme(log(50, 300), [{ at: AGORA - 30 * DIA, used: 50, tb: 285 }], AGORA);
  assert.equal(pesado.gravacao.meses, 20);
  assert.equal(pesado.itens.find((i) => /500 GB por dia/.test(i.texto)).nivel, 'info');
  assert.equal(I.nvme(log(2, 10), [{ at: AGORA - 30 * DIA, used: 2, tb: 8 }], AGORA).gravacao, null, 'com 2% gastos a conta erra demais');
  assert.equal(I.nvme(log(20, 100), [{ at: AGORA - 3 * DIA, used: 20, tb: 97 }], AGORA).gravacao, null, 'três dias não mostram o ritmo');
  assert.equal(I.nvme(log(20, 100), [{ at: AGORA - 30 * DIA, used: 20 }], AGORA).gravacao, null, 'histórico antigo, sem os TB');
});

test('disco urgente: só o que perde dados passa pelo "Sem interrupções" e pelo jogo', async () => {
  for (const [critical, urgente] of [[0x01, true], [0x04, true], [0x08, true], [0x02, false], [0, false]]) assert.equal(I.nvme({ critical }).urgente, urgente, `aviso ${critical}`);
  const [aviso] = I.avisos({ nvme: [{ ...I.nvme({ falhando: true }), id: 'a' }] });
  const ocupado = { semInterrupcoes: true, jogo: true };
  assert.equal(Portao.decide(aviso, ocupado).mostrar, true);
  assert.equal(Portao.decide({ ...aviso, urgente: undefined }, ocupado).mostrar, false, 'os outros críticos continuam guardados');

  const avisados = [];
  const vigia = createDiscoUrgente({ ler: async () => [{ id: 'bom', log: { critical: 0 } }, { id: 'ruim', log: { critical: 8 } }, { id: 'mudo', log: null }], avisar: (d) => avisados.push(d.id) });
  assert.equal(await vigia.conferir(), 1);
  assert.deepEqual(avisados, ['ruim']);
  assert.equal(await createDiscoUrgente({ ler: async () => { throw new Error('x'); }, avisar: assert.fail }).conferir(), 0);
});

const dado = (data) => ({ data });
const U = 'org.freedesktop.UDisks2';
function udisks(avisos = []) {
  const objetos = {
    '/org/freedesktop/UDisks2/drives/NVME_1': {
      [`${U}.Drive`]: { Serial: dado('S1'), Model: dado('Samsung SSD <980>') },
      [`${U}.NVMe.Controller`]: { SmartUpdated: dado(1767000000), SmartCriticalWarning: dado(avisos), SmartTemperature: dado(312), SmartPowerOnHours: dado(1200) }
    },
    '/org/freedesktop/UDisks2/drives/HD_1': {
      [`${U}.Drive`]: { Serial: dado('S2'), Model: dado('WDC') },
      [`${U}.Drive.Ata`]: { SmartEnabled: dado(true), SmartUpdated: dado(1767000000), SmartFailing: dado(true), SmartTemperature: dado(0), SmartPowerOnSeconds: dado(7200) }
    },
    '/org/freedesktop/UDisks2/drives/PENDRIVE': { [`${U}.Drive`]: { Serial: dado('S3') } }
  };
  const pedidos = [];
  const run = async (_busctl, args) => {
    pedidos.push(args);
    const atributos = args.includes('SmartGetAttributes');
    return { code: 0, stdout: JSON.stringify({ data: [atributos ? { avail_spare: dado(98), spare_thresh: dado(10), percent_used: dado(20), total_data_written: dado(1e14) } : objetos] }) };
  };
  return { pedidos, ssd: createSsdLinux({ run, achar: () => '/usr/bin/busctl' }) };
}

test('SSD no Linux sem senha: o UDisks2 responde o NVMe e o SATA', async () => {
  const { pedidos, ssd } = udisks(['spare', 'readonly']);
  const [nvme, sata, ...resto] = await ssd.ler();
  assert.equal(resto.length, 0, 'pendrive não tem registro de saúde');
  assert.equal(nvme.nome, 'Samsung SSD 980');
  assert.deepEqual([nvme.log.critical, nvme.log.tempC, nvme.log.used, nvme.log.unitsWritten], [0x09, 39, 20, 1e14 / 512000]);
  assert.deepEqual(sata.log, { fonte: 'udisks', falhando: true, tempC: null, powerOnHours: 2 });
  assert.ok(pedidos.at(-1).includes('auth.no_user_interaction'), 'nunca abre pedido de senha');
  assert.equal(await createSsdLinux({ run: async () => ({ code: 1, stdout: '' }), achar: () => '/usr/bin/busctl' }).ler(), null);
  assert.equal(await createSsdLinux({ run: assert.fail, achar: () => null }).ler(), null);
});

test('a leitura do Linux guarda os TB por dia e junta bateria e memória', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-pecas-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  let agora = AGORA;
  const { readDir, readFile } = disco({ '/proc/sys/kernel/tainted': '0' });
  const imu = createImunidade({
    platform: 'linux', userData: pasta, home: '/casa', readDir, readFile, stat: async () => { throw falta(); }, now: () => agora, ssdLinux: udisks().ssd,
    bateria: { ler: async () => [{ saude: 0.9 }] }, errosDeMemoria: { ler: async () => { throw new Error('banco estragado'); } }
  });
  await imu.scan();
  agora += DIA;
  const lido = await imu.scan({ force: true });
  assert.deepEqual(lido.nvme[0].historico, [{ at: AGORA, used: 20, tb: 100 }]);
  assert.deepEqual([lido.baterias.length, lido.memoria], [1, null], 'uma peça que falha não derruba as outras');
  assert.doesNotMatch(JSON.stringify(lido.nvme), /"S[12]"/, 'o número de série não sai');
});

test('memória: um erro isolado é normal, um surto e um erro sem conserto não são', () => {
  const erro = (horas, extra = {}) => ({ at: AGORA - horas * HORA, de: 'memoria', n: 1, grave: false, ...extra });
  const lida = (eventos, extra = {}) => ({ corrigidos: null, semConserto: null, eventos, anotador: 'lendo', trancado: false, ...extra });
  assert.equal(I.memoria(lida([erro(90), erro(5)])).estado, 'info');
  assert.equal(I.memoria(lida(Array.from({ length: 10 }, (_, i) => erro(20 - i)))).estado, 'info', 'dez em dez horas ainda são isolados');
  assert.equal(I.memoria(lida(Array.from({ length: 10 }, (_, i) => erro(20 - i / 20)))).estado, 'atencao');
  assert.equal(I.memoria(lida(Array.from({ length: 30 }, () => erro(1, { de: 'pcie' })))).estado, 'info', 'a PCIe repete pacotes sozinha');
  assert.equal(I.memoria(lida([erro(2, { grave: true, de: 'processador' })])).estado, 'critico');
  assert.equal(I.memoria(lida([], { corrigidos: 0, semConserto: 0, anotador: null })).estado, 'ok');
  assert.equal(I.memoria(lida([], { corrigidos: 2, semConserto: 1, anotador: null })).estado, 'critico');
  assert.match(textos(I.memoria(lida([], { trancado: true }))), /lockdown/);
  assert.equal(I.memoria(lida([])), null, 'rasdaemon sem nada anotado não vira cartão');
  assert.equal(I.memoria(null), null);
});

test('rasdaemon de verdade: o banco é lido, e sem permissão isso é dito', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-ras-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }));
  const arquivo = path.join(pasta, 'ras.db');
  const db = new DatabaseSync(arquivo);
  db.exec(`CREATE TABLE mc_event (id INTEGER PRIMARY KEY, timestamp TEXT, err_count INTEGER, err_type TEXT);
    CREATE TABLE mce_record (id INTEGER PRIMARY KEY, timestamp TEXT, mcistatus_msg TEXT);
    INSERT INTO mc_event VALUES (1, '2026-12-28 09:00:00 -0300', 3, 'Corrected'), (2, '2026-10-01 09:00:00 -0300', 1, 'Uncorrected');
    INSERT INTO mce_record VALUES (1, '2026-12-29 08:00:00 -0300', 'Uncorrected_error');`);
  db.close();
  const pecas = (extra) => createErrosDeMemoria({ ...disco({ '/sys/kernel/security/lockdown': 'none [integrity] confidentiality\n' }), stat: async () => ({}), abrir: () => new DatabaseSync(arquivo, { readOnly: true }), now: () => AGORA, ...extra });
  assert.deepEqual(await pecas().ler(), {
    corrigidos: null, semConserto: null, anotador: 'lendo', trancado: false,
    eventos: [{ at: hora('2026-12-28 09:00:00 -0300'), de: 'memoria', n: 3, grave: false }, { at: hora('2026-12-29 08:00:00 -0300'), de: 'processador', n: 1, grave: true }]
  });
  assert.equal((await pecas({ abrir: () => { throw new Error('unable to open database file'); } }).ler()).anotador, 'fechado');
  assert.equal((await pecas({ stat: async () => { throw falta('EACCES'); } }).ler()).anotador, 'fechado');
  assert.equal(await pecas({ stat: async () => { throw falta(); } }).ler(), null, 'sem rasdaemon e sem EDAC, nada a dizer');
});

test('EDAC: as contas de todos os controladores entram', async () => {
  const mc = '/sys/devices/system/edac/mc';
  const pecas = disco({ [`${mc}/mc0/ce_count`]: '2\n', [`${mc}/mc0/ue_count`]: '0\n', [`${mc}/mc1/ce_count`]: '3\n', [`${mc}/mc1/ue_count`]: '0\n', [`${mc}/power/control`]: 'auto' });
  const lida = await createErrosDeMemoria({ ...pecas, stat: async () => { throw falta(); } }).ler();
  assert.deepEqual([lida.corrigidos, lida.semConserto, lida.anotador], [5, 0, null]);
  assert.equal(I.memoria(lida).estado, 'info');
});
