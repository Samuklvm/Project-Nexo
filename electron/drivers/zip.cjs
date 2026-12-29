/*
 * Lê arquivos de dentro de um .zip na memória, sem gravar nada no disco. Só o que as listas oficiais usam (guardado ou deflate);
 * zip com senha, dividido ou de 64 bits não abre. Tudo vem da internet: cada posição é conferida antes de ler.
 *
 * lerDoZip(buffer, nomes, { max }) → Map(nome → Buffer), só com os nomes pedidos que existem. Zip quebrado lança.
 */
'use strict';
const zlib = require('node:zlib');

const FIM = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const quebrado = () => new Error('zip-quebrado');

/** O fim do zip fica no final do arquivo, antes de um comentário de até 64 KB. */
function acharFim(b) {
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i -= 1) if (b.readUInt32LE(i) === FIM) return i;
  throw quebrado();
}

function conteudo(b, item, max) {
  if (item.local + 30 > b.length || b.readUInt32LE(item.local) !== LOCAL) throw quebrado();
  const inicio = item.local + 30 + b.readUInt16LE(item.local + 26) + b.readUInt16LE(item.local + 28);
  if (inicio + item.guardado > b.length || item.tamanho > max) throw quebrado();
  const bruto = b.subarray(inicio, inicio + item.guardado);
  // O limite vale para o que sai de verdade, não para o que o zip diz que vai sair.
  const dados = item.metodo === 0 ? bruto : zlib.inflateRawSync(bruto, { maxOutputLength: max });
  if (dados.length !== item.tamanho) throw quebrado();
  return dados;
}

function lerDoZip(b, nomes, { max = 16 * 1024 * 1024 } = {}) {
  const fim = acharFim(b);
  const quantos = b.readUInt16LE(fim + 10);
  let p = b.readUInt32LE(fim + 16);
  const out = new Map();
  for (let i = 0; i < quantos; i += 1) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== CENTRAL) throw quebrado();
    const [nome, extra, nota] = [28, 30, 32].map((onde) => b.readUInt16LE(p + onde));
    const chave = b.toString('utf8', p + 46, p + 46 + nome);
    const metodo = b.readUInt16LE(p + 10);
    const comSenha = b.readUInt16LE(p + 8) % 2 === 1;
    if (nomes.includes(chave) && !comSenha && (metodo === 0 || metodo === 8)) {
      out.set(chave, conteudo(b, { metodo, guardado: b.readUInt32LE(p + 20), tamanho: b.readUInt32LE(p + 24), local: b.readUInt32LE(p + 42) }, max));
    }
    p += 46 + nome + extra + nota;
  }
  return out;
}

module.exports = { lerDoZip };
