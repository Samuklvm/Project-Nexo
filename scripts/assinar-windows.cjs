/*
 * Assinatura do Windows em etapas (0.11.21, fatia 21.6). Quem assina é um serviço de fora (SignPath), que recebe os
 * arquivos, espera a aprovação à mão e devolve os mesmos arquivos assinados. Um instalador já montado não pode ser aberto
 * para assinar o que está dentro, então a ordem é de dentro para fora:
 *   1. os programas do Nexo, o desinstalador e o programa do instalador visual;
 *   2. o instalador, remontado com os assinados dentro;
 *   3. o instalador visual, remontado com o instalador assinado dentro.
 *   node scripts/assinar-windows.cjs separar <etapa>   copia o que assinar para assinar/<etapa>
 *   node scripts/assinar-windows.cjs juntar <etapa>    confere assinar/<etapa>-assinado e põe cada um no lugar
 * Um arquivo só volta se for, byte a byte, o que saiu daqui mais a assinatura. O que é de terceiros não entra na lista.
 */
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const DESINSTALADOR = 'Desinstalar-Nexo.exe';

/** O que cada etapa assina: nome no pedido (sem repetir) e lugar no projeto. */
function etapas(versao) {
  const app = 'release/win-unpacked';
  return {
    1: [
      { nome: 'Nexo Device Care.exe', em: `${app}/Nexo Device Care.exe` },
      { nome: 'Nexo.SensorHost.exe', em: `${app}/resources/sensor-host/Nexo.SensorHost.exe` },
      { nome: 'Nexo.PrivilegeHost.exe', em: `${app}/resources/privilege-host/Nexo.PrivilegeHost.exe` },
      // É uma DLL do Windows com outra terminação: vai como .dll, que é o que o serviço reconhece.
      { nome: 'nexo_shm.dll', em: `${app}/resources/shm/nexo_shm.node` },
      { nome: DESINSTALADOR, em: `assinar/${DESINSTALADOR}` },
      { nome: 'Nexo Instalador.exe', em: 'installer-launcher/dist/win-unpacked/Nexo Instalador.exe' }
    ],
    2: [{ nome: `Nexo-Setup-${versao}.exe`, em: `release/Nexo-Setup-${versao}.exe` }],
    3: [{ nome: `Nexo-Instalador-${versao}.exe`, em: `installer-launcher/dist/Nexo-Instalador-${versao}.exe` }]
  };
}

/** Onde ficam, num executável do Windows, a soma de conferência e o endereço da assinatura (null se não é um). */
function lugares(buffer) {
  if (buffer.length < 0x40 || buffer.toString('latin1', 0, 2) !== 'MZ') return null;
  const pe = buffer.readUInt32LE(0x3c);
  if (pe + 26 > buffer.length || buffer.toString('latin1', pe, pe + 4) !== 'PE\0\0') return null;
  const opcional = pe + 24;
  const inicioDosDados = { 0x10b: 96, 0x20b: 112 }[buffer.readUInt16LE(opcional)];
  if (!inicioDosDados) return null;
  const certificados = opcional + inicioDosDados + 4 * 8;
  if (certificados + 8 > buffer.length) return null;
  return { soma: opcional + 64, certificados, inicio: buffer.readUInt32LE(certificados), tamanho: buffer.readUInt32LE(certificados + 4) };
}

const assinado = (buffer) => { const l = lugares(buffer); return Boolean(l?.inicio && l.tamanho); };

/** O programa sem a assinatura: a soma e o endereço zerados, e a tabela de certificados do fim cortada. */
function semAssinatura(buffer) {
  const l = lugares(buffer);
  if (!l) throw new Error('Não é um executável do Windows.');
  if (l.inicio && l.inicio + l.tamanho !== buffer.length) throw new Error('Há bytes depois da assinatura.');
  const limpo = Buffer.from(l.inicio ? buffer.subarray(0, l.inicio) : buffer);
  limpo.writeUInt32LE(0, l.soma);
  limpo.fill(0, l.certificados, l.certificados + 8);
  return limpo;
}

/** true se o assinado é o original mais a assinatura (quem assina completa o arquivo com zeros até um múltiplo de 8). */
function mesmoPrograma(original, comAssinatura) {
  const antes = semAssinatura(original);
  const depois = semAssinatura(comAssinatura);
  const sobra = depois.length - antes.length;
  return sobra >= 0 && sobra < 8 && depois.subarray(0, antes.length).equals(antes) && depois.subarray(antes.length).every((b) => b === 0);
}

/** latest.yml do instalador assinado: só a soma e o tamanho mudam. */
function novoLatest(texto, { sha512, size }) {
  const trocar = (de, padrao, por, vezes) => {
    if ((de.match(padrao) || []).length !== vezes) throw new Error('O latest.yml não está no formato esperado.');
    return de.replaceAll(padrao, (_tudo, antes) => antes + por);
  };
  return trocar(trocar(texto, /^( *sha512: ).+$/gm, sha512, 2), /^( *size: )\d+$/gm, String(size), 1);
}

/** Assinar muda o instalador: o mapa de blocos e o latest.yml, que a atualização automática lê, são refeitos. */
async function atualizarSomas(instalador) {
  const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');
  const info = await buildBlockMap(instalador, 'gzip', `${instalador}.blockmap`);
  const latest = path.join(path.dirname(instalador), 'latest.yml');
  fs.writeFileSync(latest, novoLatest(fs.readFileSync(latest, 'utf8'), info));
  return info;
}

function separar(etapa, { raiz = RAIZ, versao } = {}) {
  const lista = etapas(versao)[etapa];
  const pasta = path.join(raiz, 'assinar', String(etapa));
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta, { recursive: true });
  for (const { nome, em } of lista) {
    const original = fs.readFileSync(path.join(raiz, em));
    if (!lugares(original)) throw new Error(`${em} não é um executável do Windows.`);
    if (assinado(original)) throw new Error(`${em} já está assinado.`);
    fs.writeFileSync(path.join(pasta, nome), original);
  }
  return lista.map((item) => item.nome);
}

async function juntar(etapa, { raiz = RAIZ, versao } = {}) {
  const lista = etapas(versao)[etapa];
  const ida = path.join(raiz, 'assinar', String(etapa));
  const volta = `${ida}-assinado`;
  const sobrando = fs.readdirSync(volta).filter((nome) => !lista.some((item) => item.nome === nome));
  if (sobrando.length) throw new Error(`Voltou o que não foi pedido: ${sobrando.join(', ')}.`);
  // Confere todos antes de trocar o primeiro: ou volta a etapa inteira, ou nada.
  const prontos = lista.map(({ nome, em }) => {
    const novo = fs.readFileSync(path.join(volta, nome));
    if (!assinado(novo)) throw new Error(`${nome} voltou sem assinatura.`);
    if (!mesmoPrograma(fs.readFileSync(path.join(ida, nome)), novo)) throw new Error(`${nome} voltou diferente do que foi enviado.`);
    return { em: path.join(raiz, em), novo };
  });
  for (const { em, novo } of prontos) fs.writeFileSync(em, novo);
  if (Number(etapa) === 2) await atualizarSomas(prontos[0].em);
  return lista.map((item) => item.nome);
}

/**
 * Gancho de assinatura do electron-builder (assinar-config.cjs). O desinstalador só existe no meio da montagem do
 * instalador: na primeira volta ele é guardado para assinar; na segunda, o assinado entra no lugar dele.
 */
function gancho({ path: arquivo }, { raiz = RAIZ, segunda = process.env.NEXO_ASSINATURA === 'segunda' } = {}) {
  if (!arquivo.endsWith('__uninstaller.exe')) return;
  const guardado = path.join(raiz, 'assinar', DESINSTALADOR);
  if (!segunda) {
    fs.mkdirSync(path.dirname(guardado), { recursive: true });
    fs.copyFileSync(arquivo, guardado);
    return;
  }
  const pronto = fs.readFileSync(guardado);
  if (!assinado(pronto)) throw new Error('O desinstalador ainda não foi assinado.');
  fs.writeFileSync(arquivo, pronto);
}

module.exports = { assinado, etapas, gancho, juntar, mesmoPrograma, novoLatest, semAssinatura, separar };

async function principal([acao, etapa]) {
  const fazer = { separar, juntar }[acao];
  if (!fazer || !['1', '2', '3'].includes(etapa)) throw new Error('Uso: assinar-windows.cjs separar|juntar 1|2|3');
  const nomes = await fazer(etapa, { versao: require('../package.json').version });
  console.log(`Etapa ${etapa}, ${acao}: ${nomes.join(', ')}`);
}

if (require.main === module) principal(process.argv.slice(2)).catch((erro) => { console.error(erro.message); process.exitCode = 1; });
