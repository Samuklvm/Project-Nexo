/*
 * nexo-docs-logs (v0.11.19, fatia 19.3, item 28): o que o Nexo escreveu sobre este PC. A memória do Cortex, o Diário de
 * mudanças, os erros do próprio Nexo, as telas azuis lidas pela Imunidade e a política do cache de shader. Só leitura; o
 * conteúdo bruto de um despejo de memória nunca sai (pode ter pedaço de qualquer programa): só o código e os drivers.
 */
'use strict';

const LEITURA = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
const hora = (at) => (Number.isFinite(at) ? new Date(at).toISOString().slice(0, 16).replace('T', ' ') : '?');
const hex = (n) => (Number.isFinite(n) ? `0x${n.toString(16).toUpperCase().padStart(8, '0')}` : String(n ?? '?').slice(0, 20));
const curto = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Linhas de texto em páginas: o cursor é o número da próxima linha. */
function emPaginas(linhas, { cursor, bytes }) {
  const inicio = /^\d{1,9}$/.test(cursor || '') ? Number(cursor) : 0;
  const dentro = [];
  let soma = 0;
  for (const linha of linhas.slice(inicio)) {
    soma += Buffer.byteLength(linha) + 1;
    if (dentro.length && soma > bytes) break;
    dentro.push(linha);
  }
  const fim = inicio + dentro.length;
  return { texto: dentro.join('\n'), proximo: fim < linhas.length ? String(fim) : null };
}

/**
 * consultar(comando, args): os comandos de leitura da memória. eventos(tipo, dias): eventos crus. erros(): os grupos do
 * registro de erros. telasAzuis(): [{ at, bugcheck, params, modulos }] ou null. shader(): { itens, caches, podeLimpar } ou null.
 */
function criarDocumentos({ consultar, eventos, erros, telasAzuis, shader }) {
  const semLeitura = 'A Imunidade ainda não leu isso nesta abertura do Nexo.';
  const linhasDeErros = async () => (await erros()).map((e) => `${hora(e.lastAt)} ${e.level} (${e.count}x) ${curto(e.message)}`);
  const linhasDeTelas = async () => {
    const casos = await telasAzuis();
    if (!casos) return [semLeitura];
    return casos.length ? casos.map((c) => `${hora(c.at)} código ${hex(c.bugcheck)} parâmetros ${(c.params || []).map(hex).join(', ') || '?'} suspeitos ${(c.modulos || []).slice(0, 5).map((m) => curto(m?.nome || m?.name || m, 40)).join(', ') || 'nenhum'}`) : ['Nenhuma tela azul guardada.'];
  };
  const linhasDoShader = async () => {
    const s = await shader();
    if (!s) return [semLeitura];
    return [
      'O Nexo nunca apaga sozinho um cache de shader saudável: ele é o que evita travadas. Depois de um driver de vídeo novo, espera 5 aberturas de jogo antes de oferecer a limpeza.',
      ...(s.itens || []).map((i) => `${i.nivel}: ${curto(i.texto)}`),
      ...(s.caches || []).map((c) => `${curto(c.nome, 60)}: ${Number.isFinite(c.bytes) ? `${Math.round(c.bytes / 1048576)} MB` : 'tamanho desconhecido'}, ${c.arquivos ?? '?'} arquivos`),
      `Limpeza liberada agora: ${s.podeLimpar ? 'sim, se a pessoa pedir na tela da Imunidade' : 'não'}`
    ];
  };
  const DOCUMENTOS = {
    'nexo://memoria/indice': ['Índice da memória do Cortex', 'O que o Cortex sabe deste PC, com um ponteiro por linha.', async () => { const r = await consultar('inspect_manifest', {}); return String(r?.indice ?? r?.erro ?? '').split('\n'); }],
    'nexo://diario': ['Diário de mudanças', 'O que mudou no PC nos últimos 90 dias, do mais novo ao mais antigo.', async () => (await eventos('diario', 90)).map((e) => `${hora(e.at)} ${curto(e.data?.title || JSON.stringify(e.data))}${e.data?.status ? ` (${curto(e.data.status, 30)})` : ''}`)],
    'nexo://erros': ['Erros do Nexo', 'Os erros do próprio Nexo, agrupados.', linhasDeErros],
    'nexo://telas-azuis': ['Telas azuis', 'Código de parada e drivers suspeitos de cada queda guardada pelo Windows.', linhasDeTelas],
    'nexo://shader': ['Cache de shader', 'A política do Nexo e o tamanho de cada cache neste PC.', linhasDoShader]
  };

  /** Uma busca em tudo: a memória pelo índice de texto (FTS5), o resto linha por linha. */
  async function procurar({ texto }, { bytes }) {
    const alvo = texto.toLowerCase();
    const daMemoria = (await consultar('fts5_query', { pergunta: texto }))?.linhas || [];
    const outras = [];
    for (const uri of ['nexo://diario', 'nexo://erros', 'nexo://telas-azuis']) {
      // eslint-disable-next-line no-await-in-loop -- três leituras curtas
      const linhas = await DOCUMENTOS[uri][2]().catch(() => []);
      outras.push(...linhas.filter((l) => l.toLowerCase().includes(alvo)).map((linha) => ({ de: uri, linha })));
    }
    const todas = [...daMemoria.map((linha) => ({ de: 'memória', linha })), ...outras];
    const dentro = [];
    let soma = 0;
    for (const x of todas) {
      soma += Buffer.byteLength(JSON.stringify(x)) + 1;
      if (dentro.length && soma > bytes * 0.8) break;
      dentro.push(x);
    }
    return { total: todas.length, achados: dentro };
  }

  return {
    nome: 'documentos', titulo: 'O que o Nexo escreveu sobre este PC',
    ferramentas: [{
      nome: 'procurar', descricao: 'Procura um assunto na memória do Cortex, no Diário de mudanças, nos erros do Nexo e nas telas azuis, de uma vez.',
      params: { properties: { texto: { type: 'string', maxLength: 120, pattern: String.raw`\S{2}` } }, required: ['texto'] }, anotacoes: LEITURA, palavras: 'diario mudanca erro tela azul lembranca conclusao shader documento',
      rodar: procurar
    }],
    recursos: async () => Object.entries(DOCUMENTOS).map(([uri, [nome, descricao]]) => ({ uri, nome, descricao })),
    lerRecurso: async (uri, pedido) => {
      if (!Object.hasOwn(DOCUMENTOS, uri)) throw new Error('Esse recurso não existe.');
      return emPaginas(await DOCUMENTOS[uri][2](), pedido);
    }
  };
}

module.exports = { criarDocumentos, emPaginas };
