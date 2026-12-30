/*
 * Os drivers no Linux (v0.11.21, item 60): cada peça e o driver dela, os módulos que o sistema compila (DKMS), o firmware pelo fwupd
 * e os pacotes de driver com versão nova. Só leitura e sem senha: quem atualiza é a distribuição.
 *
 * createLinuxEngine({ run, readFile, readDir, tool, release, now }) → .ler({ online, force }) → {
 *   kernel, kernelNovo, trocado,                // kernelNovo: já instalado, entra no próximo reinício (ou null); trocado: o de agora já saiu do disco
 *   nvidia,                                     // a versão do driver oficial da NVIDIA em uso (ou null)
 *   pecas: [{ slot, tipo, nome, fabricante, ids, driver, modulos }],            // null sem o lspci
 *   modulos: [{ nome, versao, neste, noNovo }],                                 // null sem o DKMS
 *   firmware: { estado: 'ok' | 'ausente' | 'falhou', aparelhos: [{ id, nome, fabricante, versao, nova, resumo, placaMae, falhou }] },
 *   pacotes: { gerenciador, novos: [{ nome, de, para }] } }                     // null sem gerenciador conhecido ou sem resposta;
 *                                                                               // 'imagem': o sistema inteiro se atualiza de uma vez
 * run(programa, args, ms) → { code, stdout, rodou } (nunca lança). Um programa que não existe não derruba o resto.
 */
'use strict';

const DIA = 24 * 3600 * 1000;
const LIMITE = 25000; // a primeira pergunta ao fwupd acorda o serviço dele, que examina os aparelhos
const texto = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ---- As peças: `lspci -vmmknn` dá um bloco por peça, com "Campo:\tvalor [código]" ---- */
const TIPOS = [[/^03/, 'video'], [/^02|^0d/, 'rede'], [/^04/, 'audio'], [/^01/, 'disco'], [/^0c03/, 'usb']];
const semCodigo = (v) => texto(v.replace(/\s*\[[0-9a-f]{4}\]$/i, ''));
const codigo = (v) => (/\[([0-9a-f]{4})\]$/i.exec(v ?? '')?.[1] ?? '').toLowerCase();
function lerPecas(saida) {
  return String(saida).split(/\n\s*\n/).slice(0, 400).map((bloco) => {
    const campos = {};
    for (const linha of bloco.split('\n')) {
      const corte = linha.indexOf(':\t');
      if (corte < 1) continue;
      const [chave, valor] = [linha.slice(0, corte), linha.slice(corte + 2).trim()];
      if (chave === 'Module') (campos.Module ??= []).push(texto(valor, 40)); else campos[chave] = valor;
    }
    const tipo = TIPOS.find(([re]) => re.test(codigo(campos.Class)))?.[1];
    if (!tipo || !campos.Slot) return null;
    return { slot: texto(campos.Slot, 20), tipo, nome: semCodigo(campos.Device ?? ''), fabricante: semCodigo(campos.Vendor ?? ''), ids: `${codigo(campos.Vendor)}:${codigo(campos.Device)}`.toUpperCase(),
      driver: texto(campos.Driver, 40) || null, modulos: campos.Module ?? [] };
  }).filter(Boolean);
}

/* ---- DKMS: "nvidia/550.90, 6.8.0-45-generic, x86_64: installed", "nvidia, 550.90, ..." nas versões antigas, "nvidia/550.90: added" ---- */
function lerDkms(saida, { kernel, kernelNovo }) {
  const porModulo = new Map();
  for (const linha of String(saida).split('\n').slice(0, 200)) {
    const corte = linha.lastIndexOf(': ');
    if (corte < 1) continue;
    const [primeiro, ...resto] = linha.slice(0, corte).split(', ');
    const [nome, versao = resto.shift()] = primeiro.split('/');
    if (!/^[\w.+-]+$/.test(nome) || !versao) continue;
    const m = porModulo.get(nome) ?? { nome: texto(nome, 60), versao: texto(versao, 40), instalado: new Set() };
    if (/^installed/.test(linha.slice(corte + 2)) && resto[0]) { m.instalado.add(resto[0]); m.versao = texto(versao, 40); }
    porModulo.set(nome, m);
  }
  return [...porModulo.values()].map(({ nome, versao, instalado }) => ({ nome, versao, neste: instalado.has(kernel), noNovo: kernelNovo ? instalado.has(kernelNovo) : null }));
}

/* ---- fwupd ---- */
const json = (saida) => { try { return JSON.parse(saida); } catch { return null; } };
const UPDATE_FALHOU = [3, 5, 'failed', 'failed-transient']; // FwupdUpdateState, em número ou por extenso conforme a versão
function lerFirmware(aparelhos, atualizacoes) {
  const novas = new Map((atualizacoes ?? []).map((d) => [d.DeviceId, d.Releases?.[0]]));
  return (aparelhos ?? []).filter((d) => d.DeviceId && (d.Flags ?? []).includes('updatable')).slice(0, 60).map((d) => {
    const nova = novas.get(d.DeviceId);
    return { id: texto(d.DeviceId, 60), nome: texto(d.Name), fabricante: texto(d.Vendor, 60), versao: texto(d.Version, 40) || null, nova: nova ? texto(nova.Version, 40) || null : null,
      resumo: nova ? texto(nova.Summary) : '', placaMae: /^uefi/.test(d.Plugin ?? ''), falhou: UPDATE_FALHOU.includes(d.UpdateState) };
  });
}

/* ---- Pacotes: só os de driver, firmware e kernel, como cada gerenciador os chama ---- */
const DE_DRIVER = /^(linux-firmware|firmware-|linux-image|linux-modules|linux-generic|linux$|linux-(zen|lts|hardened)$|kernel(-core|-default|-modules)?$|mesa|libgl1-mesa|libgbm|libdrm|vulkan-|lib32-(mesa|vulkan|nvidia)|nvidia|libnvidia|akmod-|kmod-nvidia|xorg-x11-drv-|xserver-xorg-video-|xf86-video-|intel-(media|microcode|ucode)|amd-?ucode|amd64-microcode|microcode_ctl|alsa-firmware|sof-firmware|bluez$|broadcom-|dkms$)/;
const GERENCIADORES = [
  { nome: 'apt', programa: 'apt-get', args: ['-s', '-o', 'Debug::NoLocking=1', 'dist-upgrade'], ok: [0], linha: /^Inst (\S+) \[([^\]]+)\] \((\S+)/ },
  { nome: 'dnf', programa: 'dnf', args: ['-C', '-q', 'check-update'], ok: [0, 100], linha: /^([\w.+-]+)\.\w+\s+(\d\S*)\s+\S+\s*$/, soNova: true },
  { nome: 'zypper', programa: 'zypper', args: ['--non-interactive', '--no-refresh', '-q', 'list-updates'], ok: [0], linha: /^v\s*\|[^|]+\|\s*(\S+)\s*\|\s*(\S+)\s*\|\s*(\S+)\s*\|/ },
  { nome: 'pacman', programa: 'pacman', args: ['-Qu'], ok: [0, 1], linha: /^(\S+) (\S+) -> (\S+)/ }
];
function lerPacotes(saida, { linha, soNova }) {
  const novos = new Map();
  for (const uma of String(saida).split('\n').slice(0, 5000)) {
    const m = linha.exec(uma);
    if (m && DE_DRIVER.test(m[1])) novos.set(m[1], { nome: texto(m[1], 80), de: soNova ? null : texto(m[2], 60), para: texto(soNova ? m[2] : m[3], 60) });
  }
  return [...novos.values()].slice(0, 80);
}

/** Do mais novo para o mais velho, comparando número com número ("6.8.0-45" vem depois de "6.8.0-9"). */
const maisNovoPrimeiro = (a, b) => b.localeCompare(a, 'en', { numeric: true });
/** "6.8.0-45-generic" e "6.6.58-1-lts" são famílias diferentes: quem usa o LTS não vai reiniciar no outro. */
const familia = (kernel) => kernel.replace(/[\d.]+/g, '');

function createLinuxEngine({ run, readFile, readDir, tool, release, now = () => Date.now() }) {
  let ultimo = null;
  let conferidoEm = 0;
  let emCurso = null;
  const chamar = async (nome, args, ms = LIMITE) => {
    const programa = tool(nome);
    if (!programa) return null;
    const r = await run(programa, args, ms);
    return r?.rodou ? r : { code: -1, stdout: '' };
  };

  /** SteamOS, Bazzite e parecidos: o gerenciador de pacotes existe, mas quem atualiza é a imagem inteira. */
  async function ehImagem() {
    if (await readFile('/run/ostree-booted').then(() => true, () => false)) return true;
    return /^ID="?(steamos|chromeos)"?$/m.test(String(await readFile('/etc/os-release', 'utf8').catch(() => '')));
  }
  /** O kernel mais novo do disco, se ele não é o que está rodando. Só conta pasta com a lista de módulos (as outras são restos). */
  async function kernelDoReinicio(kernel) {
    const pastas = await readDir('/lib/modules').catch(() => []);
    const prontos = [];
    for (const p of pastas.map(String).filter((x) => /^[\w.+~-]+$/.test(x)).slice(0, 40)) if (await readFile(`/lib/modules/${p}/modules.dep`).then(() => true, () => false)) prontos.push(p); // eslint-disable-line no-await-in-loop
    const novo = prontos.filter((p) => familia(p) === familia(kernel)).sort(maisNovoPrimeiro)[0];
    return { kernelNovo: novo && novo !== kernel ? novo : null, trocado: Boolean(novo) && !prontos.includes(kernel) };
  }
  async function firmware(online) {
    if (!tool('fwupdmgr')) return { estado: 'ausente', aparelhos: [] };
    if (online && now() - conferidoEm > DIA) { conferidoEm = now(); await chamar('fwupdmgr', ['refresh', '--no-authenticate']); }
    const lista = await chamar('fwupdmgr', ['get-devices', '--json']);
    const aparelhos = json(lista.stdout)?.Devices;
    if (!Array.isArray(aparelhos)) return { estado: 'falhou', aparelhos: [] };
    // Código 2 quer dizer "nada para atualizar", e não erro. Aí nem sempre vem um JSON.
    const novas = await chamar('fwupdmgr', ['get-updates', '--json']);
    return { estado: novas.code === 0 || novas.code === 2 ? 'ok' : 'falhou', aparelhos: lerFirmware(aparelhos, json(novas.stdout)?.Devices) };
  }
  async function pacotes() {
    if (await ehImagem()) return { gerenciador: 'imagem', novos: [] };
    const g = GERENCIADORES.find((x) => tool(x.programa));
    if (!g) return null;
    const r = await chamar(g.programa, g.args, 40000);
    return g.ok.includes(r.code) ? { gerenciador: g.nome, novos: lerPacotes(r.stdout, g) } : null;
  }
  async function perguntar(online) {
    const kernel = release();
    const { kernelNovo, trocado } = await kernelDoReinicio(kernel);
    const nvidia = texto(await readFile('/sys/module/nvidia/version', 'utf8').catch(() => ''), 40) || null;
    const [pci, dkms, fw, pkg] = await Promise.all([chamar('lspci', ['-vmmknn']), chamar('dkms', ['status']), firmware(online), pacotes()]);
    ultimo = { at: now(), kernel, kernelNovo, trocado, nvidia, pecas: pci?.code === 0 ? lerPecas(pci.stdout) : null, modulos: dkms?.code === 0 ? lerDkms(dkms.stdout, { kernel, kernelNovo }) : null, firmware: fw, pacotes: pkg };
    return ultimo;
  }
  return {
    async ler({ online = true, force = false } = {}) {
      if (ultimo && !force && now() - ultimo.at < 10 * 60 * 1000) return ultimo;
      emCurso ??= perguntar(online).finally(() => { emCurso = null; });
      return emCurso;
    }
  };
}

module.exports = { createLinuxEngine, lerDkms, lerFirmware, lerPacotes, lerPecas, GERENCIADORES };
