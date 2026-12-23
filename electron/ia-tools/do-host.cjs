/*
 * As portas do host MCP, as habilidades e o leitor de registros como ferramentas da Conversa (v0.11.19, fatia 19.3).
 * Entram na tools.discover (electron/mcp/acoes.cjs): o pedido de sistema ganha poucas linhas, e o catálogo dos servidores
 * só aparece quando a IA procura.
 */
'use strict';

const { t, tp } = require('../../src/i18n.js');

const PAGINA = 3200;
const CABE = 3900; // a fala guarda até 4.000 letras por ação
const DIGERIR_BYTES = 48 * 1024;
const NOME = { type: 'string', maxLength: 80 };
const DOCUMENTO = { type: 'string', maxLength: 320 };
const CURSOR = { type: 'string', maxLength: 40 };

function createFerramentasDoHost({ host, skills, subagente, fala = () => ({ erro: 'Sem conversa aberta.' }) }) {
  const pronta = (dados) => ({ ok: true, resumo: t('system.ia.leitura.pronta'), dados });
  /** O erro vai para a IA nos dados; a pessoa lê uma frase curta no cartão. */
  const falhou = (erro) => ({ ok: false, resumo: t('system.ia.leitura.semAcesso'), dados: { erro: String(erro).slice(0, 600) } });
  const resposta = (r) => (r?.erro ? falhou(r.erro) : pronta(r));
  /** Registro cheio de barra invertida dobra de tamanho em JSON: pede de novo, pela metade, até a página caber. */
  async function queCaiba(pedir) {
    let r;
    for (let bytes = PAGINA; bytes >= 512; bytes = Math.floor(bytes / 2)) {
      // eslint-disable-next-line no-await-in-loop -- só tenta outra vez quando não coube
      r = await pedir(bytes);
      if (r.erro || JSON.stringify(r).length <= CABE) return r;
    }
    return { erro: 'Essa resposta é grande demais para a conversa. Peça menos linhas.' };
  }
  const ferramenta = (name, description, params, run) => ({ name, classe: 'leitura', description, params, longa: true, run });

  return [
    ferramenta('mcp_discover', 'Procura, pelo assunto, ferramentas e documentos que não estão nesta lista: números crus por minuto, registros do Windows, telas azuis, Diário.', { properties: { busca: { type: 'string', maxLength: 120 } }, required: ['busca'] },
      async ({ busca }) => { const r = await host.descobrir(busca); return { ok: true, resumo: tp('system.ia.leitura.itens', r.achados.length), dados: r }; }),
    ferramenta('mcp_inspect_schema', 'O schema completo de uma ferramenta achada na procura.', { properties: { ferramenta: NOME }, required: ['ferramenta'] }, async ({ ferramenta: nome }) => resposta(await host.esquema(nome))),
    ferramenta('mcp_invoke', 'Roda uma ferramenta achada na procura. Resposta grande vem em páginas: repita com o cursor.', { properties: { ferramenta: NOME, argumentos: { type: 'object' } }, required: ['ferramenta'] },
      async ({ ferramenta: nome, argumentos }) => { const r = await queCaiba((bytes) => host.chamar(nome, argumentos || {}, { bytes })); return r.erro ? falhou(r.erro) : pronta(r.dados); }),
    ferramenta('mcp_read_resource', 'Lê um documento achado na procura, uma página por vez.', { properties: { documento: DOCUMENTO, cursor: CURSOR }, required: ['documento'] },
      async ({ documento, cursor }) => resposta(await queCaiba((bytes) => host.ler(documento, { cursor, bytes })))),
    ferramenta('mcp_digerir', 'Para um documento comprido: uma IA grátis à parte lê os últimos 48 KB e devolve só os trechos que respondem à pergunta.', { properties: { documento: DOCUMENTO, pergunta: { type: 'string', maxLength: 300 } }, required: ['documento', 'pergunta'] },
      async ({ documento, pergunta }) => {
        const lido = await host.ler(documento, { bytes: DIGERIR_BYTES });
        if (lido.erro) return falhou(lido.erro);
        const r = await subagente.digerir({ texto: lido.texto, pergunta });
        return r.ocupado ? { ok: false, resumo: t('system.ia.leitura.leitorOcupado') } : { ok: true, resumo: tp('system.ia.leitura.itens', r.achados.length), dados: r };
      }),
    ferramenta('nexo_habilidade', 'Abre uma habilidade: a receita passo a passo para investigar um tipo de problema. Com anexo, lê um dos anexos dela.', { properties: { nome: { type: 'string', maxLength: 50 }, anexo: { type: 'string', maxLength: 60 } }, required: ['nome'] },
      async ({ nome, anexo }) => resposta(skills.abrir(nome, anexo))),
    ferramenta('nexo_fala', 'Lê inteira uma fala antiga desta conversa que veio só em resumo. n: o número que aparece no resumo.', { properties: { n: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['n'] },
      async ({ n }) => resposta(fala(n)))
  ];
}

module.exports = { PAGINA, createFerramentasDoHost };
