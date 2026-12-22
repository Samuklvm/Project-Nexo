/*
 * Flags remotas (v0.11.18, item 57): decide aqui, no PC, o que cada regra do painel significa para ele. É a mesma conta de
 * server/src/routes/flags.js (recorte por versão e sistema, sorteio por SHA-256 de "chave|código"), mas o código do
 * sorteio é só deste arquivo e nunca sai do PC. Elas ficam abaixo da escolha da pessoa (flags-locais.cjs).
 */
'use strict';

const crypto = require('node:crypto');

const numeros = (versao) => String(versao || '').split('.').map((n) => Number.parseInt(n, 10) || 0);
function compara(a, b) {
  const [x, y] = [numeros(a), numeros(b)];
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/** Balde 0..99 estável para (chave, código do sorteio). */
const balde = (chave, codigo) => Number.parseInt(crypto.createHash('sha256').update(`${chave}|${codigo}`).digest('hex').slice(0, 8), 16) % 100;

/** { chave: boolean } do que alcança este PC. Fora do recorte a chave não vem: vale o padrão do app. */
function decidir(regras, { versao, plataforma, codigo }) {
  const saida = {};
  for (const regra of Array.isArray(regras) ? regras : []) {
    if (typeof regra?.key !== 'string' || typeof regra.enabled !== 'boolean') continue;
    if ((regra.min && compara(versao, regra.min) < 0) || (regra.max && compara(versao, regra.max) > 0)) continue;
    if (regra.platforms && !String(regra.platforms).split(',').includes(plataforma)) continue;
    saida[regra.key] = regra.enabled && (regra.rollout >= 100 || balde(regra.key, codigo) < Number(regra.rollout));
  }
  return saida;
}

/** O código do sorteio: criado uma vez, guardado num arquivo. Sem conseguir gravar, vale só até o app fechar. */
function codigoDoSorteio({ fs, arquivo }) {
  try { const lido = fs.readFileSync(arquivo, 'utf8').trim(); if (/^[0-9a-f-]{36}$/.test(lido)) return lido; } catch { /* primeira vez */ }
  const novo = crypto.randomUUID();
  try { fs.mkdirSync(require('node:path').dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo, novo); } catch { /* segue com ele na memória */ }
  return novo;
}

module.exports = { balde, codigoDoSorteio, decidir };
