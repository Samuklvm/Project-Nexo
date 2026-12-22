/*
 * Memória do Cortex · busca por sentido (v0.11.19, item 14 e fatia 19.1f).
 *
 * O FTS5 acha as mesmas palavras; os vetores acham a mesma ideia ("jogo engasgando" e "quedas de FPS"). Cada texto da
 * memória ganha um vetor de 256 números de 1 byte, feito neste PC por electron/ia/embeddings.cjs. As duas listas se
 * juntam por posição (Reciprocal Rank Fusion, k = 60), sem comparar notas que não têm a mesma escala.
 *
 * O vizinho mais próximo é exato, por produto interno direto: são poucos milhares de textos por ano, e assim o app não
 * precisa carregar uma extensão nativa no SQLite. A tabela busca_vetor não é memória eterna: refaz-se dos registros.
 *
 *   vetoresPendentes({ modelo, limit }) → [{ id, texto }]  os mais novos ainda sem vetor deste modelo
 *   guardarVetores({ modelo, itens: [{ id, v }] }) → quantos gravou (v null: este texto não vira vetor)
 *   vizinhos(v, { modelo, limit, kinds, minimo }) → [{ id, cos }], o mais próximo primeiro
 *   buscar(texto, { limit, kinds, vetor, modelo }) → como antes; com vetor, as duas buscas juntas
 */
'use strict';

const DIM = 256;
const RRF_K = 60;
const COS_MINIMO = 0.3; // abaixo disto o "vizinho" não tem a ver com a pergunta
// numa conversa comum ("o que era?", "meu pc") palavra igual diz pouco e vale metade; num nome técnico vale inteira
const PESO_PALAVRA = 0.5;
const NOME_TECNICO = /[\d_.]|\b[A-Z]{3,}\b/;

const SCHEMA = 'CREATE TABLE IF NOT EXISTS busca_vetor (id INTEGER PRIMARY KEY, modelo TEXT NOT NULL, v BLOB NOT NULL)';

/** Junta listas de ids (o melhor primeiro) por posição, cada lista com seu peso. -> Map id → nota, da maior para a menor. */
function rrf(listas, pesos = [], k = RRF_K) {
  const notas = new Map();
  listas.forEach((lista, l) => lista.forEach((id, i) => notas.set(id, (notas.get(id) || 0) + (pesos[l] ?? 1) / (k + i + 1))));
  return new Map([...notas].sort((a, b) => b[1] - a[1]));
}

/** Corta para 256 dimensões (Matryoshka) e guarda cada uma em 1 byte. Nulo se o vetor não presta. */
function quantizar(bruto, dim = DIM) {
  if (!bruto || bruto.length < dim) return null;
  let maior = 0;
  for (let i = 0; i < dim; i += 1) {
    if (!Number.isFinite(bruto[i])) return null;
    maior = Math.max(maior, Math.abs(bruto[i]));
  }
  if (maior === 0) return null;
  const v = new Int8Array(dim);
  for (let i = 0; i < dim; i += 1) v[i] = Math.round((bruto[i] / maior) * 127);
  return v;
}

function cosseno(a, b) {
  let ab = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < a.length; i += 1) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

const emBytes = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const emVetor = (b) => new Int8Array(b.buffer, b.byteOffset, b.byteLength);
const valido = (v) => v instanceof Int8Array && v.length === DIM;

function instalar(ctx) {
  const { KINDS, TEXTO_DE, buscar: buscarTexto, leitura, parse, rowOf, seguro, textoDe, transacao } = ctx;
  ctx.db.exec(SCHEMA);
  const comTexto = Object.keys(TEXTO_DE);
  const marcas = (n) => Array(n).fill('?').join(',');
  const q = {
    pendentes: ctx.db.prepare(`SELECT r.id, r.kind, r.data FROM registros r LEFT JOIN busca_vetor b ON b.id = r.id AND b.modelo = ? WHERE b.id IS NULL AND r.kind IN (${marcas(comTexto.length)}) ORDER BY r.id DESC LIMIT ?`),
    guardar: ctx.db.prepare('INSERT OR REPLACE INTO busca_vetor (id, modelo, v) SELECT id, ?, ? FROM registros WHERE id = ?')
  };

  /** O que não vira vetor ganha um vazio, para não voltar como pendente para sempre. */
  const VAZIO = new Uint8Array(0);
  function vetoresPendentes({ modelo, limit = 16 } = {}) {
    if (!modelo) return [];
    const linhas = leitura(() => q.pendentes.all(String(modelo), ...comTexto, Math.max(1, Math.min(200, Math.floor(limit)))), []);
    const itens = linhas.map((r) => ({ id: r.id, texto: textoDe(r.kind, parse(r.data)).trim() }));
    const vazios = itens.filter((i) => !i.texto);
    if (vazios.length) seguro(() => transacao(() => { for (const i of vazios) q.guardar.run(String(modelo), VAZIO, i.id); }), null);
    return itens.filter((i) => i.texto);
  }

  function guardarVetores({ modelo, itens } = {}) {
    const bons = (Array.isArray(itens) ? itens : []).filter((i) => i && Number.isInteger(i.id) && (i.v === null || valido(i.v)));
    if (!modelo || !bons.length) return 0;
    return seguro(() => transacao(() => bons.reduce((n, i) => n + Number(q.guardar.run(String(modelo), i.v ? emBytes(i.v) : VAZIO, i.id).changes), 0)), 0);
  }

  function vizinhos(v, { modelo, limit = 30, kinds = null, minimo = COS_MINIMO } = {}) {
    if (!valido(v) || !modelo) return [];
    const tipos = Array.isArray(kinds) && kinds.length ? kinds.filter((k) => KINDS.includes(k)) : [];
    const filtro = tipos.length ? ` AND r.kind IN (${marcas(tipos.length)})` : '';
    return leitura(() => {
      const achados = [];
      for (const r of ctx.db.prepare(`SELECT b.id, b.v FROM busca_vetor b JOIN registros r ON r.id = b.id WHERE b.modelo = ?${filtro}`).iterate(String(modelo), ...tipos)) {
        if (r.v.byteLength !== DIM) continue;
        const cos = cosseno(v, emVetor(r.v));
        if (cos >= minimo) achados.push({ id: r.id, cos });
      }
      return achados.sort((a, b) => b.cos - a.cos || b.id - a.id).slice(0, limit);
    }, []);
  }

  function buscar(texto, { vetor = null, modelo = null, ...opcoes } = {}) {
    const porPalavra = buscarTexto(texto, opcoes);
    const porSentido = vizinhos(vetor, { modelo, limit: opcoes.limit || 30, kinds: opcoes.kinds });
    if (!porSentido.length) return porPalavra;
    const linhas = new Map(porPalavra.map((r) => [r.id, r]));
    const faltam = porSentido.map((r) => r.id).filter((id) => !linhas.has(id));
    if (faltam.length) for (const r of leitura(() => ctx.db.prepare(`SELECT * FROM registros WHERE id IN (${marcas(faltam.length)})`).all(...faltam), [])) linhas.set(r.id, rowOf(r));
    const peso = NOME_TECNICO.test(String(texto || '')) ? 1 : PESO_PALAVRA;
    return [...rrf([porPalavra.map((r) => r.id), porSentido.map((r) => r.id)], [peso, 1])]
      .filter(([id]) => linhas.has(id)).slice(0, opcoes.limit || 30)
      .map(([id, rank]) => ({ ...linhas.get(id), rank }));
  }

  Object.assign(ctx, { buscar, guardarVetores, vetoresPendentes, vizinhos });
}

module.exports = Object.assign(instalar, { COS_MINIMO, DIM, cosseno, quantizar, rrf });
