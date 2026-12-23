/*
 * Ryzen com o TPM dentro do processador e BIOS antiga (v0.11.20, item 39). A AMD confirmou (artigo PA-410): nesses PCs o
 * Windows inteiro engasga de vez em quando, com som e tudo, enquanto o TPM fala com a memória da BIOS. O conserto é uma
 * BIOS feita com o AGESA 1207 ou mais novo, que as fabricantes começaram a soltar em maio de 2022.
 *
 * Só leitura, três perguntas ao Windows. O Nexo nunca mexe no TPM nem na BIOS: com o BitLocker ligado, trocar o TPM sem
 * a chave de recuperação tranca o disco.
 *
 *   createFtpm({ run }) → { ler() → { suspeito, bios } }   suspeito: true, false ou null (não deu para saber)
 */
const { systemTool } = require('../system-path.cjs');
const { decodeCpu } = require('../../src/hardware-kb.js');

const CORRIGIDA = Date.parse('2022-05-01');
const CHAVE_BIOS = 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS';

/** A data que a BIOS informa, "07/14/2021" → AAAA-MM-DD, ou null. */
function dataDaBios(saida) {
  const m = /BIOSReleaseDate\s+REG_SZ\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(String(saida));
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
}
/** O TPM é da própria AMD (dentro do processador)? null quando o Windows não disse de quem é. */
function tpmDaAmd(saida) {
  const m = /\bID\b[^:\r\n]{0,40}:\s*([A-Z]{3,4})\b/.exec(String(saida));
  return m ? m[1] === 'AMD' : null;
}
/** Só os Ryzen em que a falha existiu: os Zen 4 em diante já nasceram com a BIOS corrigida. */
const daEpoca = (nome) => /Ryzen/i.test(nome) && ['zen', 'zen+', 'zen2', 'zen3', 'zen3+'].includes(decodeCpu({ name: nome })?.zen);

function createFtpm({ run, cpu = () => require('os').cpus()[0]?.model || '', tool = systemTool } = {}) {
  let lido = null;
  async function perguntar() {
    if (!daEpoca(cpu())) return { suspeito: false, bios: null };
    const ler = (exe, args) => run(tool(exe), args).then((r) => r?.stdout ?? '').catch(() => '');
    const bios = dataDaBios(await ler('reg.exe', ['query', CHAVE_BIOS, '/v', 'BIOSReleaseDate']));
    if (!bios || Date.parse(bios) >= CORRIGIDA) return { suspeito: bios ? false : null, bios };
    return { suspeito: tpmDaAmd(await ler('tpmtool.exe', ['getdeviceinformation'])), bios };
  }
  /** Uma vez por abertura do app: a BIOS e o TPM não mudam com o Windows ligado. */
  function ler() { lido ||= perguntar(); return lido; }
  return { ler };
}

module.exports = { createFtpm, dataDaBios, tpmDaAmd };
