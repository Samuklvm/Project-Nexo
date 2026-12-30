/* Os drivers no Linux (0.11.21): o que o Nexo lê do lspci, do DKMS, do fwupd e do gerenciador de pacotes, e o que a página mostra. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const E = require('../electron/drivers/linux-engine.cjs');
const D = require('../src/drivers.js');

const amostra = (nome) => fs.readFileSync(path.join(__dirname, 'fixtures', 'linux-drivers', nome), 'utf8').replace(/\r\n/g, '\n');
const pacote = (nome) => E.GERENCIADORES.find((g) => g.nome === nome);
const item = (modelo, id) => modelo.groups.flatMap((g) => g.items).find((x) => x.id === id);
const VAZIO = { at: 1, kernel: '6.14.0-33-generic', kernelNovo: null, trocado: false, nvidia: null, pecas: [], modulos: [], firmware: { estado: 'ok', aparelhos: [] }, pacotes: { gerenciador: 'apt', novos: [] } };
const PLACA = { slot: '01:00.0', tipo: 'video', nome: 'AD104 [GeForce RTX 4070]', fabricante: 'NVIDIA Corporation', ids: '10DE:2786', driver: 'nvidia', modulos: ['nouveau', 'nvidia'] };

/** Um Linux de mentira: cada programa responde a sua saída; `arquivos` é o que dá para ler do disco. */
function motor({ saidas = {}, arquivos = {}, kernels = [], release = '6.14.0-33-generic', now } = {}) {
  const chamadas = [];
  const m = E.createLinuxEngine({
    now, release: () => release, tool: (nome) => (nome in saidas ? `/usr/bin/${nome}` : null),
    readDir: async () => kernels,
    readFile: async (p) => { const k = /modules\/([^/]+)\/modules\.dep$/.exec(p)?.[1]; if (k && kernels.includes(k)) return ''; if (p in arquivos) return arquivos[p]; throw new Error('ENOENT'); },
    run: async (programa, args) => {
      const nome = path.posix.basename(programa);
      chamadas.push([nome, ...args]);
      const r = saidas[nome];
      const resposta = typeof r === 'function' ? r(args) : r;
      return typeof resposta === 'string' ? { code: 0, stdout: resposta, rodou: true } : resposta;
    }
  });
  return { m, chamadas };
}

test('lspci de verdade: só as peças que interessam, com o driver em uso', () => {
  const pecas = E.lerPecas(amostra('lspci.txt'));
  assert.deepEqual(pecas.map((p) => p.tipo), ['disco', 'rede']);
  assert.deepEqual(pecas[1], { slot: '00:0a.0', tipo: 'rede', nome: 'Virtio 1.0 network device', fabricante: 'Red Hat, Inc.', ids: '1AF4:1041', driver: 'virtio-pci', modulos: [] });
  const [sem] = E.lerPecas('Slot:\t08:00.0\nClass:\tNetwork controller [0280]\nVendor:\tMEDIATEK Corp. [14c3]\nDevice:\tMT7922 [0616]\nModule:\tmt7921e\n');
  assert.equal(sem.driver, null);
  assert.deepEqual(sem.modulos, ['mt7921e']);
});

test('DKMS: o módulo vale por kernel, nos dois formatos do programa', () => {
  const kernels = { kernel: '6.14.0-33-generic', kernelNovo: '6.14.0-37-generic' };
  assert.deepEqual(E.lerDkms('nvidia/570.169, 6.14.0-33-generic, x86_64: installed\nxone/0.3.1, 6.14.0-37-generic, x86_64: installed (WARNING! Diff between built and installed module!)\nxone/0.3.1, 6.14.0-33-generic, x86_64: installed\nexemplo/1.0: added\n', kernels), [
    { nome: 'nvidia', versao: '570.169', neste: true, noNovo: false }, { nome: 'xone', versao: '0.3.1', neste: true, noNovo: true }, { nome: 'exemplo', versao: '1.0', neste: false, noNovo: false }]);
  assert.deepEqual(E.lerDkms('nvidia, 390.157, 5.15.0-91-generic, x86_64: installed', { kernel: '5.15.0-91-generic', kernelNovo: null }), [{ nome: 'nvidia', versao: '390.157', neste: true, noNovo: null }]);
});

test('fwupd de verdade: o aparelho, a versão nova e o que falhou da última vez', () => {
  const aparelhos = JSON.parse(amostra('fwupd-aparelhos.json')).Devices;
  const lidos = E.lerFirmware(aparelhos, JSON.parse(amostra('fwupd-novas.json')).Devices);
  assert.equal(lidos.length, 1);
  assert.deepEqual([lidos[0].versao, lidos[0].nova, lidos[0].placaMae, lidos[0].falhou], ['1.2.2', '1.2.4', false, false]);
  assert.equal(E.lerFirmware([{ DeviceId: 'x', Flags: ['updatable'], Plugin: 'uefi_capsule', UpdateState: 3 }], [])[0].falhou, true);
});

test('pacotes: só driver, firmware e kernel, em cada gerenciador', () => {
  const apt = E.lerPacotes('Inst firefox [140.0] (141.0 Ubuntu:24.04/noble [amd64])\nInst linux-firmware [20240318] (20250901 Ubuntu:24.04/noble-updates [amd64])\nInst novo-sem-antiga (1.0 Ubuntu [amd64])\nConf linux-firmware (20250901 Ubuntu [amd64])\n', pacote('apt'));
  assert.deepEqual(apt, [{ nome: 'linux-firmware', de: '20240318', para: '20250901' }]);
  assert.deepEqual(E.lerPacotes('\nmesa-dri-drivers.x86_64      25.2.3-1.fc42     updates\nfirefox.x86_64   141.0-1.fc42   updates\n', pacote('dnf')), [{ nome: 'mesa-dri-drivers', de: null, para: '25.2.3-1.fc42' }]);
  assert.deepEqual(E.lerPacotes('mesa 1:25.1.0-1 -> 1:25.2.3-1\nlinux 6.16.1.arch1-1 -> 6.16.8.arch1-1\nzsh 5.8 -> 5.9\n', pacote('pacman')).map((p) => p.nome), ['mesa', 'linux']);
  assert.deepEqual(E.lerPacotes('S | Repository | Name | Current Version | Available Version | Arch\n--+---+---+---+---+---\nv | Update | kernel-default | 6.4.0-1 | 6.4.0-9 | x86_64\n', pacote('zypper')), [{ nome: 'kernel-default', de: '6.4.0-1', para: '6.4.0-9' }]);
});

test('o kernel do próximo reinício é o mais novo da mesma família, e pasta sem módulos não conta', async () => {
  const novo = (kernels, release) => motor({ kernels, release }).m.ler().then((r) => [r.kernelNovo, r.trocado]);
  assert.deepEqual(await novo(['6.14.0-9-generic', '6.14.0-33-generic', '6.14.0-37-generic']), ['6.14.0-37-generic', false]);
  assert.deepEqual(await novo(['6.6.58-1-lts', '6.16.8-arch1-1'], '6.6.58-1-lts'), [null, false], 'quem usa o LTS continua nele');
  assert.deepEqual(await novo(['6.16.8-arch1-1'], '6.16.1-arch1-1'), ['6.16.8-arch1-1', true], 'o pacman já tirou o kernel em uso');
  assert.deepEqual(await novo([]), [null, false]);
});

test('fwupd: nada novo não é erro, sem resposta é dito, e a lista só é baixada uma vez por dia', async () => {
  let agora = 10 * 24 * 3600e3;
  const saidas = { fwupdmgr: (args) => (args[0] === 'get-devices' ? amostra('fwupd-aparelhos.json') : { code: 2, stdout: '', rodou: true }) };
  const { m, chamadas } = motor({ saidas, now: () => agora });
  const r = await m.ler();
  assert.deepEqual([r.firmware.estado, r.firmware.aparelhos[0].nova, r.pecas, r.modulos, r.pacotes], ['ok', null, null, null, null], 'o que não existe neste Linux fica como "não sei"');
  agora += 3600e3;
  await m.ler({ force: true });
  await m.ler();
  assert.equal(chamadas.filter((c) => c[1] === 'refresh').length, 1);
  assert.equal(chamadas.filter((c) => c[1] === 'get-devices').length, 2);
  const mudo = motor({ saidas: { fwupdmgr: () => ({ code: null, stdout: '', rodou: false }) } });
  assert.deepEqual((await mudo.m.ler({ online: false })).firmware, { estado: 'falhou', aparelhos: [] });
  assert.ok(!mudo.chamadas.some((c) => c[1] === 'refresh'), 'sem internet permitida, não baixa nada');
});

test('nenhum programa pede senha nem muda alguma coisa', async () => {
  const saidas = { lspci: '', dkms: '', fwupdmgr: '{"Devices":[]}', 'apt-get': '' };
  const { m, chamadas } = motor({ saidas });
  await m.ler();
  assert.deepEqual(chamadas.map((c) => c.slice(0, 3).join(' ')).sort(), ['apt-get -s -o', 'dkms status', 'fwupdmgr get-devices --json', 'fwupdmgr get-updates --json', 'fwupdmgr refresh --no-authenticate', 'lspci -vmmknn']);
});

test('SteamOS e parecidos: o gerenciador de pacotes nem é chamado', async () => {
  const { m, chamadas } = motor({ saidas: { pacman: 'mesa 1 -> 2' }, arquivos: { '/etc/os-release': 'NAME="SteamOS"\nID=steamos\nID_LIKE=arch\n' } });
  assert.deepEqual((await m.ler()).pacotes, { gerenciador: 'imagem', novos: [] });
  assert.equal(chamadas.length, 0);
  assert.equal(item(D.build({ linux: { ...VAZIO, pacotes: { gerenciador: 'imagem', novos: [] } } }), 'lin-pacotes').comando, undefined);
});

test('a página: a placa de vídeo mostra o pacote dela, e o resto fica no cartão da distribuição', () => {
  const novos = [{ nome: 'nvidia-driver-570', de: '570.169', para: '570.195' }, { nome: 'mesa-vulkan-drivers', de: '25.0', para: '25.2' }];
  const m = D.build({ linux: { ...VAZIO, nvidia: '570.169', pecas: [PLACA], pacotes: { gerenciador: 'pacman', novos } } });
  const placa = item(m, 'lin-01:00.0');
  assert.deepEqual([placa.name, placa.state, placa.installed.version, placa.latest.version, placa.comando], ['GeForce RTX 4070', 'update', '570.169', '570.195', 'sudo pacman -Syu']);
  assert.deepEqual(item(m, 'lin-pacotes').extra, ['mesa-vulkan-drivers: 25.0 → 25.2']);
  assert.equal(m.summary.update, 2);
  assert.equal(D.navDot(m), false, 'pacote novo é rotina: não acende a bolinha');
  assert.deepEqual(D.updatePlan(m), [], 'nada para o Nexo baixar');
  const aberto = item(D.build({ linux: { ...VAZIO, pecas: [{ ...PLACA, driver: 'nouveau' }], pacotes: { gerenciador: 'apt', novos } } }), 'lin-01:00.0');
  assert.equal(aberto.state, 'optional');
  assert.match(aberto.note, /nouveau/);
});

test('a página: módulo que falta e peça sem driver pedem atenção; USB igual não vira uma lista', () => {
  const usb = { slot: '0b:00.3', tipo: 'usb', nome: 'USB 3.1', fabricante: 'AMD', ids: '1022:15B6', driver: 'xhci_hcd', modulos: [] };
  const wifi = { slot: '08:00.0', tipo: 'rede', nome: 'MT7922', fabricante: 'MEDIATEK Corp.', ids: '14C3:0616', driver: null, modulos: ['mt7921e'] };
  const linux = { ...VAZIO, kernelNovo: '6.14.0-37-generic', pecas: [usb, wifi, { ...usb, slot: 'x', driver: null }, { ...usb, slot: 'y', driver: null }], modulos: [{ nome: 'nvidia', versao: '570', neste: true, noNovo: false }, { nome: 'xone', versao: '1', neste: true, noNovo: true }] };
  const m = D.build({ linux });
  assert.equal(item(D.build({ linux: { ...VAZIO, pecas: [{ ...usb, tipo: 'disco', nome: 'SSD S4LV008[Pascal]' }] } }), 'lin-0b:00.3').name, 'SSD S4LV008[Pascal]');
  assert.deepEqual(m.groups[0].items.map((x) => x.id), ['lin-08:00.0', 'lin-x']);
  assert.match(item(m, 'lin-08:00.0').note, /mt7921e/);
  assert.match(item(m, 'lin-x').note, /1022:15B6/);
  assert.deepEqual([item(m, 'lin-dkms-nvidia').state, item(m, 'lin-dkms-xone').state], ['problem', 'ok']);
  assert.match(item(m, 'lin-dkms-nvidia').note, /6\.14\.0-37-generic/);
  assert.equal(item(m, 'lin-dkms-nvidia').comando, 'sudo dkms autoinstall -k 6.14.0-37-generic');
  assert.equal(D.navDot(m), true);
  const trocado = D.build({ linux: { ...linux, trocado: true, modulos: [{ nome: 'nvidia', versao: '570', neste: false, noNovo: true }] } });
  assert.equal(item(trocado, 'lin-dkms-nvidia').state, 'ok', 'o kernel em uso já saiu do disco: só falta reiniciar');
});

test('a página: firmware novo dá o comando e o cuidado; sem o fwupd, diz como ter', () => {
  const bios = { id: 'a45d', nome: 'System Firmware', fabricante: 'LENOVO', versao: '1.18', nova: '1.21', resumo: '', placaMae: true, falhou: true };
  const novo = item(D.build({ linux: { ...VAZIO, firmware: { estado: 'ok', aparelhos: [bios] } } }), 'lin-fw-a45d');
  assert.deepEqual([novo.state, novo.comando], ['update', 'fwupdmgr update a45d']);
  assert.match(novo.note, /carregador.*não deu certo/s);
  const sem = D.build({ linux: { ...VAZIO, firmware: { estado: 'ausente', aparelhos: [] } } });
  assert.equal(item(sem, 'lin-fwupd').state, 'optional');
  assert.equal(sem.online, false);
});
