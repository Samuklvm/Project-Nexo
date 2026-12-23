/*
 * É uma boa hora para reiniciar? (0.11.19, item 59). Seis portões, e a decisão é pura: avaliar(leitura, { clique }).
 *
 *   parado    ninguém mexe no PC há 45 minutos
 *   energia   nenhum programa pediu para o PC ficar acordado (download, gravação, vídeo)
 *   audio     ninguém usa o microfone (chamada) nem toca som
 *   arquivos  nenhuma janela com a marca de "não salvo", e nenhuma que o Windows não deixe conferir
 *   testes    o Nexo não está no meio de um teste, de uma instalação ou de uma mudança
 *   saida     o reinício não força programa a fechar (electron/system/reiniciar.cjs): quem tem algo aberto é perguntado
 *
 * Quem reinicia o PC é sempre a pessoa (decisão de 08/12/2026: o Nexo nunca reinicia sozinho). Com o clique dela, o
 * portão "parado" está dispensado e o que é só provável vira aviso; o que faria perder coisa continua bloqueando até
 * ela confirmar de novo. Sem clique, qualquer dúvida bloqueia: é a regra para quem um dia chamar isto sozinho.
 *
 * Estados: livre | aviso | bloqueado | desconhecido (não deu para ler) | dispensado.
 */
'use strict';

const OCIOSO_S = 45 * 60;
const SISTEMA_ACORDADO = 1;
const TELA_ACORDADA = 2;
/** O próprio Nexo e os processos dele: a escuta do microfone da Conversa não é uma chamada. */
const DO_NEXO = /^(?:nexo device care|nexo\.\w+|nexo-device-care|electron)$/i;

const lista = (valor) => (Array.isArray(valor) ? valor.filter((item) => item && typeof item === 'object') : null);
const nomeDe = (valor) => String(valor || '').replace(/[^\p{L}\p{N} ._+()-]/gu, '').trim().slice(0, 60);

/** A linha do coletor ("--reboot-check") → { estado, som, microfone, janelas }; o que não veio certo fica null. */
function lerColetor(texto) {
  let bruto;
  try { bruto = JSON.parse(String(texto).trim()); } catch { bruto = null; }
  const programas = (valor) => lista(valor)?.slice(0, 60).map((p) => ({ pid: Number(p.pid) || 0, nome: nomeDe(p.nome), marca: p.marca === true, protegida: p.protegida === true, volta: p.volta === true })) ?? null;
  return {
    estado: Number.isSafeInteger(bruto?.estado) ? bruto.estado : null,
    som: programas(bruto?.som), microfone: programas(bruto?.microfone), janelas: programas(bruto?.janelas)
  };
}

const nomes = (programas) => [...new Set((programas || []).map((p) => p.nome).filter(Boolean))].slice(0, 4);

function portaoEnergia({ estado, pedidos, inibidores }) {
  const quem = [...(pedidos || []), ...(inibidores || []).map((i) => i.quem)].map(nomeDe).filter((nome) => nome && !DO_NEXO.test(nome));
  if (quem.length) return { estado: 'aviso', nomes: [...new Set(quem)].slice(0, 4) };
  // Sem os nomes (o serviço de ajustes não está instalado), o Windows ainda diz se alguém pediu.
  if (!pedidos && Number.isInteger(estado)) return { estado: estado & (SISTEMA_ACORDADO | TELA_ACORDADA) ? 'aviso' : 'livre', nomes: [] };
  return { estado: pedidos || inibidores ? 'livre' : 'desconhecido', nomes: [] };
}

function portaoAudio({ microfone, som }) {
  if (microfone?.length) return { estado: 'bloqueado', nomes: nomes(microfone), detalhe: 'microfone' };
  if (som?.length) return { estado: 'aviso', nomes: nomes(som), detalhe: 'som' };
  return { estado: microfone && som ? 'livre' : 'desconhecido', nomes: [] };
}

function portaoArquivos({ janelas }) {
  if (!janelas) return { estado: 'desconhecido', nomes: [] };
  const sujas = janelas.filter((j) => j.marca);
  if (sujas.length) return { estado: 'bloqueado', nomes: nomes(sujas), detalhe: 'marca' };
  if (janelas.some((j) => j.protegida)) return { estado: 'aviso', nomes: [], detalhe: 'protegida' };
  return { estado: 'livre', nomes: [] };
}

/**
 * leitura: { ociosoS, estado, pedidos: [nome]|null, inibidores: [{ quem }]|null, microfone, som, janelas, testes: [id],
 * ignorar: [pid] } → { livre, portoes: [{ id, estado, nomes, detalhe? }], voltam: [nome] }
 */
function avaliar(leitura = {}, { clique = false } = {}) {
  const ignorar = new Set(leitura.ignorar || []);
  const deFora = (programas) => programas?.filter((p) => !ignorar.has(p.pid) && !DO_NEXO.test(p.nome)) ?? null;
  const lido = { ...leitura, microfone: deFora(leitura.microfone), som: deFora(leitura.som), janelas: deFora(leitura.janelas) };
  const parado = Number.isFinite(lido.ociosoS) && lido.ociosoS >= OCIOSO_S ? 'livre' : 'bloqueado';
  const portoes = [
    { id: 'parado', estado: clique ? 'dispensado' : parado, nomes: [] },
    { id: 'energia', ...portaoEnergia(lido) },
    { id: 'audio', ...portaoAudio(lido) },
    { id: 'arquivos', ...portaoArquivos(lido) },
    { id: 'testes', estado: lido.testes?.length ? 'bloqueado' : 'livre', nomes: [], detalhe: lido.testes?.[0] },
    { id: 'saida', estado: 'livre', nomes: [] }
  ];
  const passa = clique ? ({ estado }) => estado !== 'bloqueado' : ({ estado }) => estado === 'livre';
  return { livre: portoes.every(passa), portoes, voltam: nomes((lido.janelas || []).filter((j) => j.volta)) };
}

module.exports = { OCIOSO_S, avaliar, lerColetor };
