/*
 * Ler um arquivo grande sem encher a memória do PC (v0.11.21, item 12).
 *
 * Ao conferir um driver de 1 GB, o sistema guarda na memória tudo o que passou, e para caber tira de lá os arquivos do
 * jogo que a pessoa está jogando. Aqui a leitura vai direto ao disco, em pedaços de até 4 MB, e nada fica guardado.
 *
 * O sistema só aceita isso com o endereço da memória, a posição e o tamanho alinhados. Onde ele não aceita (disco de
 * rede, pasta na memória), a leitura é a comum: o conteúdo é o mesmo, só o cuidado com a memória se perde.
 *
 *   lerDireto(fs, arquivo, cada, { ate }) → { bytes, direto }   fs é o node:fs/promises; cada(pedaço) recebe os bytes
 */
'use strict';

const { constants } = require('node:fs');

const PEDACO = 4 * 1024 * 1024; // o roteiro pede no máximo 5 MB por leitura
const ALINHADO = 4096; // o maior setor dos discos de hoje; serve também nos de 512
const PASSO = 8; // a memória que o Node entrega começa sempre num múltiplo de 8
// No Windows o Node não publica a opção, mas a repassa: é a UV_FS_O_DIRECT da libuv (FILE_FLAG_NO_BUFFERING).
const SEM_GUARDAR = process.platform === 'win32' ? 0x02000000 : constants.O_DIRECT;

/** A fatia do buffer que o sistema aceita: a memória vem de um endereço qualquer, então procura o começo certo. */
async function alinhar(mao, bruto) {
  for (let i = 0; i < ALINHADO; i += PASSO) {
    const fatia = bruto.subarray(i, i + PEDACO);
    try { return { fatia, lidos: (await mao.read(fatia, 0, PEDACO, 0)).bytesRead }; } catch (erro) { if (erro.code !== 'EINVAL') throw erro; }
  }
  return null;
}

async function abrirDireto(fs, arquivo) {
  if (!SEM_GUARDAR) return null;
  const mao = await fs.open(arquivo, constants.O_RDONLY | SEM_GUARDAR).catch(() => null);
  if (!mao) return null;
  const pronto = await alinhar(mao, Buffer.allocUnsafeSlow(PEDACO + ALINHADO)).catch(() => null);
  if (pronto) return { mao, ...pronto };
  await mao.close();
  return null;
}

async function abrirComum(fs, arquivo) {
  const mao = await fs.open(arquivo, 'r');
  try {
    const fatia = Buffer.allocUnsafeSlow(PEDACO);
    return { mao, fatia, lidos: (await mao.read(fatia, 0, PEDACO, 0)).bytesRead };
  } catch (erro) { await mao.close(); throw erro; }
}

async function lerDireto(fs, arquivo, cada, { ate = Infinity } = {}) {
  const direta = await abrirDireto(fs, arquivo);
  const { mao, fatia, lidos: primeiros } = direta || await abrirComum(fs, arquivo);
  let bytes = 0;
  try {
    for (let lidos = primeiros; lidos > 0;) {
      const uteis = Math.min(lidos, ate - bytes);
      cada(fatia.subarray(0, uteis));
      bytes += uteis;
      // Pedaço incompleto é o fim do arquivo: a posição seguinte já não seria alinhada.
      if (lidos < PEDACO || bytes >= ate) break;
      ({ bytesRead: lidos } = await mao.read(fatia, 0, PEDACO, bytes));
    }
  } finally { await mao.close(); }
  return { bytes, direto: Boolean(direta) };
}

module.exports = { PEDACO, lerDireto };
