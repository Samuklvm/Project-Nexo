/*
 * Exportador 1-clique para o Claude Code (0.11.17, item 53): o pacote de um erro em Markdown (para colar numa conversa)
 * e em JSON (para ferramentas), com mensagem, pilha, contexto, versões, sistemas, PCs, ocorrências, status e a
 * telemetria de saúde do mesmo período. NUNCA e-mail, conta ou código de PC: o pacote pode ir para qualquer lugar.
 */
import { compareVersions } from '../validate.js';

const iso = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString().slice(0, 16).replace('T', ' ') : '?');
/** Cerca de código que nunca fecha antes da hora: mais crases que a maior sequência do próprio texto. */
function cerca(texto) {
  let maior = 0;
  let atual = 0;
  for (const ch of String(texto)) {
    atual = ch === '`' ? atual + 1 : 0;
    maior = Math.max(maior, atual);
  }
  return '`'.repeat(Math.max(3, maior + 1));
}
const bloco = (texto, lingua = '') => {
  const t = String(texto || '').trim();
  if (!t) return '_(vazio)_';
  const c = cerca(t);
  return `${c}${lingua}\n${t}\n${c}`;
};

/** detalhe = errorDetailRows(env, assinatura) -> { group, results }. Devolve { markdown, json }. */
export function montarPacote(detalhe, { versaoServidor = null } = {}) {
  const { group, results = [] } = detalhe;
  const porVersao = new Map();
  const sistemas = new Set();
  let ocorrencias = 0;
  for (const r of results) {
    const v = porVersao.get(r.version) || { versao: r.version, pcs: 0, ocorrencias: 0 };
    v.pcs += 1;
    v.ocorrencias += Number(r.count) || 0;
    porVersao.set(r.version, v);
    sistemas.add(r.platform);
    ocorrencias += Number(r.count) || 0;
  }
  const versoes = [...porVersao.values()].sort((a, b) => compareVersions(b.versao, a.versao));
  let contexto = group.context || null;
  try { contexto = contexto ? JSON.parse(contexto) : null; } catch { /* fica o texto */ }
  const json = {
    assinatura: group.signature, origem: group.source, nivel: group.level, mensagem: group.message, pilha: group.stack || null, contexto,
    status: group.status, corrigidoEm: group.fixed_in || null, nota: group.note || null, primeiraVez: group.first_at, ultimaVez: group.last_at,
    pcs: results.length, ocorrencias, versoes, sistemas: [...sistemas].sort((a, b) => a.localeCompare(b)), servidor: versaoServidor
  };
  const corrigido = group.fixed_in ? ' (corrigido em ' + group.fixed_in + ')' : '';
  const linhasVersao = versoes.map((v) => `| ${v.versao} | ${v.pcs} | ${v.ocorrencias} |`).join('\n') || '| ? | 0 | 0 |';
  const markdown = [
    `# Erro do Nexo \`${group.signature}\` (${group.level}, ${group.source})`,
    '',
    `**Mensagem:** ${String(group.message || '').replace(/\r?\n/g, ' ')}`,
    `**Status:** ${group.status}${corrigido} · **PCs:** ${results.length} · **Ocorrências:** ${ocorrencias}`,
    `**Visto:** de ${iso(group.first_at)} a ${iso(group.last_at)} (UTC) · **Sistemas:** ${json.sistemas.join(', ') || '?'}`,
    '',
    '## Por versão', '', '| Versão | PCs | Ocorrências |', '|---|---|---|', linhasVersao,
    '', '## Pilha', '', bloco(group.stack),
    '', '## Contexto', '', bloco(typeof contexto === 'string' ? contexto : JSON.stringify(contexto, null, 2), 'json'),
    ...(group.note ? ['', '## Nota do painel', '', String(group.note)] : []),
    '', '## Pedido', '',
    'Ache a causa no código do Project-Nexo (procure pela mensagem e pela pilha), corrija com teste e diga em qual versão a correção sai.'
  ].join('\n');
  return { markdown, json };
}
