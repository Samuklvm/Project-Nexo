/*
 * Hardware e PCI IDs reais (v0.11.17, item 47): VEN/DEV/SUBSYS/REV do ID de instância do Windows ou do sysfs do Linux,
 * fabricante pelo código PCI-SIG, BIOS e chipset (ponte LPC/eSPI/ISA, classe 0601). Só leitura e sem rede: o nome
 * comercial exato fica para o Win32/lspci; aqui o que importa é o ID que identifica a peça sem ambiguidade.
 */
const FABRICANTES = Object.freeze({
  '10DE': 'NVIDIA', '1002': 'AMD', '1022': 'AMD', '8086': 'Intel', '10EC': 'Realtek', '14E4': 'Broadcom', '168C': 'Qualcomm Atheros',
  '17CB': 'Qualcomm', '1B21': 'ASMedia', '144D': 'Samsung', '15B7': 'SanDisk/WD', '1987': 'Phison', '1C5C': 'SK hynix', '126F': 'Silicon Motion',
  '1E0F': 'KIOXIA', '1CC1': 'ADATA', '1B4B': 'Marvell', '1106': 'VIA', '1912': 'Renesas', '1043': 'ASUS', '1462': 'MSI', '1458': 'Gigabyte',
  '1849': 'ASRock', '1028': 'Dell', '103C': 'HP', '17AA': 'Lenovo', '1025': 'Acer', '3842': 'EVGA', '19DA': 'ZOTAC', '1569': 'Palit', '1DA2': 'Sapphire',
  '148C': 'PowerColor', '1682': 'XFX', '7377': 'Colorful', '10B5': 'PLX', '1344': 'Micron', '2646': 'Kingston', 'C0A9': 'Crucial'
});
const HEX = (tamanho) => new RegExp(`^[0-9A-F]{${tamanho}}$`);
const H4 = HEX(4);

/** Fabricante pelo código de 4 dígitos (null quando não está na tabela). */
const fabricante = (ven) => FABRICANTES[String(ven || '').toUpperCase()] || null;

/** "PCI\VEN_10DE&DEV_2684&SUBSYS_16F110DE&REV_A1\4&..." -> partes; qualquer outra coisa -> null. */
function lerPnp(id) {
  const texto = String(id || '').toUpperCase();
  const pega = (chave, tamanho) => {
    const m = new RegExp(`${chave}_([0-9A-F]{${tamanho}})(?![0-9A-F])`).exec(texto);
    return m ? m[1] : null;
  };
  const ven = pega('VEN', 4);
  const dev = pega('DEV', 4);
  if (!ven || !dev) return null;
  const subsys = pega('SUBSYS', 8);
  return {
    ven, dev, subsys, rev: pega('REV', 2),
    // SUBSYS vem como DDDDVVVV: aparelho da placa primeiro, fabricante da placa depois.
    subVen: subsys ? subsys.slice(4) : null, subDev: subsys ? subsys.slice(0, 4) : null,
    fabricante: fabricante(ven), fabricantePlaca: subsys ? fabricante(subsys.slice(4)) : null
  };
}

/** sysfs: { vendor: '0x10de', device: '0x2684', subsystem_vendor, subsystem_device, revision, class } -> mesmas partes. */
function lerSysfs(dados) {
  const limpa = (valor, tamanho) => {
    const t = String(valor || '').trim().toUpperCase().replace(/^0X/, '').padStart(tamanho, '0').slice(-tamanho);
    return HEX(tamanho).test(t) ? t : null;
  };
  const ven = limpa(dados?.vendor, 4);
  const dev = limpa(dados?.device, 4);
  if (!ven || !dev) return null;
  const subVen = limpa(dados?.subsystem_vendor, 4);
  const subDev = limpa(dados?.subsystem_device, 4);
  return {
    ven, dev, subsys: subVen && subDev ? `${subDev}${subVen}` : null, rev: limpa(dados?.revision, 2), subVen, subDev,
    classe: limpa(dados?.class, 6), fabricante: fabricante(ven), fabricantePlaca: fabricante(subVen)
  };
}

/** Classe 0x0601 (ponte ISA/LPC) ou nome com LPC/eSPI: é o chipset. Devolve { fabricante, dev, nome } ou null. */
function chipset(dispositivos) {
  for (const d of dispositivos || []) {
    const ids = d.ids || lerPnp(d.id);
    if (!ids || !H4.test(ids.dev)) continue;
    const ehPonte = (ids.classe && ids.classe.startsWith('0601')) || /\b(LPC|eSPI|ISA)\b/i.test(String(d.nome || ''));
    if (ehPonte) return { fabricante: ids.fabricante, ven: ids.ven, dev: ids.dev, nome: d.nome ? String(d.nome).slice(0, 120) : null };
  }
  return null;
}

/** BIOS: fabricante, versão e data (aceita "20240315000000.000000+000" do WMI ou "03/15/2024" do DMI). */
function bios(dados) {
  if (!dados) return null;
  const bruto = String(dados.data || '').trim();
  let data = null;
  const wmi = /^(\d{4})(\d{2})(\d{2})/.exec(bruto);
  const dmi = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(bruto);
  if (wmi) data = `${wmi[1]}-${wmi[2]}-${wmi[3]}`;
  else if (dmi) data = `${dmi[3]}-${dmi[1]}-${dmi[2]}`;
  const corta = (valor) => (valor ? String(valor).trim().slice(0, 80) || null : null);
  return { fabricante: corta(dados.fabricante), versao: corta(dados.versao), data, placa: corta(dados.placa), fabricantePlaca: corta(dados.fabricantePlaca) };
}

module.exports = { FABRICANTES, fabricante, lerPnp, lerSysfs, chipset, bios };
