/*
 * nexo-filesystem (v0.11.19, fatia 19.3, item 29): lê registros de texto das pastas liberadas em electron/mcp/raizes.cjs.
 * Não escreve, não apaga e não abre nada fora delas. Os registros do Windows passam de 100 MB: a leitura é por pedaços,
 * do fim para o começo (o mais novo primeiro), cortando sempre em linha inteira.
 */
'use strict';

const { TETO_BYTES } = require('./ligar.cjs');

const LEITURA = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: true }); // registro é texto que outros programas escreveram
const PROCURA_BYTES = 20 * 1024 * 1024;
const ARQUIVOS_MAX = 200;
const FUNDO_MAX = 2;
const LINHA_MAX = 2000;
const URI = /^nexo:\/\/registros\/([a-z][a-z0-9-]{1,29})\/(.{1,260})$/;

function criarArquivos({ fs, path, raizes }) {
  const SO_LER = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);

  /** Um pedaço do arquivo, direto do descritor: o tamanho e o conteúdo são do mesmo arquivo que foi conferido. */
  async function comArquivo(id, arquivo, fazer) {
    const { real } = raizes.resolver(id, arquivo);
    const mao = await fs.promises.open(real, SO_LER);
    try {
      const info = await mao.stat();
      if (!info.isFile()) throw new Error('Isso não é um arquivo comum.');
      const ler = async (de, ate) => {
        const buffer = Buffer.alloc(Math.max(0, ate - de));
        let lidos = 0;
        while (lidos < buffer.length) {
          // eslint-disable-next-line no-await-in-loop -- o sistema pode devolver menos do que foi pedido
          const { bytesRead } = await mao.read(buffer, lidos, buffer.length - lidos, de + lidos);
          if (!bytesRead) break;
          lidos += bytesRead;
        }
        return buffer.subarray(0, lidos);
      };
      const marca = await ler(0, Math.min(2, info.size));
      return await fazer({ ler, tamanho: info.size, utf16: marca[0] === 0xff && marca[1] === 0xfe });
    } finally { await mao.close(); }
  }
  const texto = (buffer, utf16) => buffer.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\0', '');

  /** As últimas linhas antes de `ate` (o fim do arquivo quando não vem). proximo: onde começa o pedaço anterior. */
  async function pedaco(id, arquivo, { cursor, bytes }) {
    if (cursor && !/^\d{1,15}$/.test(cursor)) throw new Error('Cursor inválido: use o "proximo" da página anterior.');
    return comArquivo(id, arquivo, async ({ ler, tamanho, utf16 }) => {
      const ate = Math.min(tamanho, cursor ? Number(cursor) : tamanho);
      let de = Math.max(0, ate - Math.min(bytes, TETO_BYTES));
      if (utf16 && de % 2) de += 1;
      const buffer = await ler(de, ate);
      if (de > 0) {
        // Começa na primeira linha inteira; uma linha maior que o pedaço sai cortada mesmo, para a leitura andar.
        const quebra = buffer.indexOf(utf16 ? Buffer.from('\n', 'utf16le') : 0x0a);
        const pular = quebra >= 0 && quebra < buffer.length - 2 ? quebra + (utf16 ? 2 : 1) : 0;
        return { texto: texto(buffer.subarray(pular), utf16), proximo: String(de + pular) };
      }
      return { texto: texto(buffer, utf16), proximo: null };
    });
  }

  async function listarPasta(id) {
    const base = raizes.pastaDe(id);
    if (!base) throw new Error(`Essa pasta não está liberada. As que estão: ${raizes.lista().map((r) => r.id).join(', ') || 'nenhuma'}.`);
    const achados = [];
    async function andar(pasta, relativo, fundo) {
      let itens = [];
      try { itens = await fs.promises.readdir(pasta, { withFileTypes: true }); } catch { return; } // sem permissão: fica de fora
      for (const item of itens) {
        if (achados.length >= ARQUIVOS_MAX) return;
        const nome = relativo ? `${relativo}/${item.name}` : item.name;
        // eslint-disable-next-line no-await-in-loop -- pastas pequenas, uma por vez
        if (item.isDirectory() && fundo < FUNDO_MAX) await andar(path.join(pasta, item.name), nome, fundo + 1);
        else if (item.isFile() && raizes.aceita(id, item.name)) { // atalho não é isFile(): não entra
          // eslint-disable-next-line no-await-in-loop -- idem
          const info = await fs.promises.stat(path.join(pasta, item.name)).catch(() => null);
          if (info) achados.push({ arquivo: nome, bytes: info.size, mudouEm: new Date(info.mtimeMs).toISOString().slice(0, 16) });
        }
      }
    }
    await andar(base, '', 0);
    return achados.sort((a, b) => b.mudouEm.localeCompare(a.mudouEm));
  }

  /** As linhas com o texto, da mais nova para a mais antiga, nos últimos 20 MB do arquivo. */
  async function procurar({ raiz, arquivo, texto: alvo }, { bytes }) {
    const busca = alvo.toLowerCase();
    return comArquivo(raiz, arquivo, async ({ ler, tamanho, utf16 }) => {
      let de = Math.max(0, tamanho - PROCURA_BYTES);
      if (utf16 && de % 2) de += 1;
      const linhas = texto(await ler(de, tamanho), utf16).split(/\r?\n/).filter((l) => l.toLowerCase().includes(busca)).reverse();
      const dentro = [];
      let soma = 0;
      for (const l of linhas) {
        const linha = l.trim().slice(0, LINHA_MAX);
        soma += Buffer.byteLength(linha) + 4;
        if (dentro.length && soma > bytes * 0.8) break;
        dentro.push(linha);
      }
      return { total: linhas.length, linhas: dentro, ...(de > 0 ? { soOsUltimosMb: PROCURA_BYTES / 1048576 } : {}) };
    });
  }

  const RAIZ = { type: 'string', maxLength: 30 };
  const ARQUIVO = { type: 'string', maxLength: 260 };
  return {
    nome: 'arquivos', titulo: 'Registros do Nexo e do sistema',
    ferramentas: [
      {
        nome: 'listar', descricao: `Lista os arquivos de registro de uma pasta liberada (raiz: ${raizes.lista().map((r) => `${r.id} = ${r.titulo}`).join('; ') || 'nenhuma'}).`,
        params: { properties: { raiz: RAIZ }, required: ['raiz'] }, anotacoes: LEITURA, palavras: 'log registro arquivo pasta instalacao driver atualizacao windows erro',
        rodar: async ({ raiz }, { bytes }) => {
          const todos = await listarPasta(raiz);
          const arquivos = todos.slice(0, Math.max(1, Math.floor(bytes / 140)));
          return { total: todos.length, arquivos };
        }
      },
      {
        nome: 'ler', descricao: 'Lê um arquivo de registro do fim para o começo, um pedaço por vez (cursor = o "proximo" da página anterior).',
        params: { properties: { raiz: RAIZ, arquivo: ARQUIVO, cursor: { type: 'string', maxLength: 20 } }, required: ['raiz', 'arquivo'] }, anotacoes: LEITURA, palavras: 'log registro abrir conteudo',
        rodar: ({ raiz, arquivo, cursor }, { bytes }) => pedaco(raiz, arquivo, { cursor, bytes: Math.floor(bytes * 0.7) })
      },
      {
        nome: 'procurar', descricao: 'Procura um texto num arquivo de registro (os últimos 20 MB), a linha mais nova primeiro.',
        params: { properties: { raiz: RAIZ, arquivo: ARQUIVO, texto: { type: 'string', maxLength: 80, pattern: String.raw`\S{2}` } }, required: ['raiz', 'arquivo', 'texto'] }, anotacoes: LEITURA, palavras: 'log registro buscar erro falha',
        rodar: procurar
      }
    ],
    recursos: async () => raizes.lista().map((r) => ({ uri: `nexo://registros/${r.id}/`, nome: r.titulo, descricao: `Junte o nome de um arquivo (arquivos.listar com raiz ${r.id}).` })),
    lerRecurso: async (uri, { cursor, bytes }) => {
      const lido = URI.exec(String(uri));
      if (!lido) throw new Error('Esse recurso não existe.');
      return pedaco(lido[1], lido[2], { cursor, bytes });
    }
  };
}

module.exports = { criarArquivos };
