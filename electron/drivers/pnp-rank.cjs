/*
 * A mesma conta que o Windows faz para escolher entre dois drivers (v0.11.21, item 59). Ele dá uma nota de 32 bits a cada um,
 * 0xSSGGTHHH, e fica com a MENOR:
 *   SS   = assinatura: 0x80 ou mais quer dizer que o Windows não confia nela
 *   GG   = recursos que o pacote declara (só o Windows sabe, depois de abrir o pacote)
 *   THHH = de quem é o driver: a posição do código do pacote na lista da peça. 0x0000 em diante são os códigos exatos da peça;
 *          0x2000 em diante, os códigos parecidos ("compatíveis")
 * No empate vale a data do driver e, depois, a versão. Com isso o Nexo sabe antes de baixar se o Windows vai aceitar a troca.
 *
 * posicao(codigosDoPacote, peca)  → THHH do pacote para a peça, ou null se ele não serve nela
 * aceita(candidato, instalado)    → true quando o Windows trocaria o driver E ele não é mais velho que o de agora
 * vence(a, b)                     → true quando a é escolha melhor que b (os dois ainda por instalar)
 */
'use strict';

const SEM_CONFIANCA = 0x80000000;
const COMPATIVEL = 0x2000;
const igual = (a, b) => String(a).toUpperCase() === String(b).toUpperCase();

function posicao(codigos, peca) {
  const doPacote = new Set((codigos ?? []).map((c) => String(c).toUpperCase()));
  const achar = (lista) => (lista ?? []).findIndex((c) => doPacote.has(String(c).toUpperCase()));
  const exato = achar(peca?.hwids);
  if (exato >= 0) return exato;
  const parecido = achar(peca?.compat);
  return parecido >= 0 ? COMPATIVEL + parecido : null;
}

/** 1 se a versão a é maior, -1 se é menor, 0 se é igual ou não dá para comparar. */
function versoes(a, b) {
  const [pa, pb] = [a, b].map((v) => String(v ?? '').split('.').map(Number));
  if (![...pa, ...pb].every(Number.isInteger)) return 0;
  for (let i = 0; i < 4; i += 1) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return Math.sign(d); }
  return 0;
}
/** O Catálogo escreve a data no fuso dele, e ela pode sair um dia antes: um dia de diferença é a mesma data. */
const DIA = 24 * 3600 * 1000;
function datas(a, b) {
  const d = Date.parse(a) - Date.parse(b);
  return Number.isFinite(d) && Math.abs(d) > DIA ? Math.sign(d) : 0;
}
const maisNovo = (a, b) => datas(a.date, b.date) || versoes(a.version, b.version);

function vence(a, b) {
  return a.posicao === b.posicao ? maisNovo(a, b) > 0 : a.posicao < b.posicao;
}
function aceita(candidato, instalado) {
  if (!instalado?.version || (Number.isInteger(instalado.nota) && instalado.nota >= SEM_CONFIANCA)) return true;
  if (igual(candidato.version, instalado.version)) return false;
  const novo = maisNovo(candidato, instalado);
  if (!Number.isInteger(instalado.nota)) return novo > 0;
  const deAgora = instalado.nota % 0x10000;
  return candidato.posicao === deAgora ? novo > 0 : candidato.posicao < deAgora && novo >= 0;
}

module.exports = { aceita, maisNovo, posicao, vence };
