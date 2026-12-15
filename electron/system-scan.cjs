/*
 * Raio-X do PC (Windows): varre o registro e o sistema atrás de ajustes de desempenho, mostra o valor atual, o que
 * a evidência diz de cada um e deixa a pessoa aplicar ou reverter.
 *
 * Regras:
 *  - catálogo FECHADO: só as chaves e os valores desta lista. Nada é montado a partir do que vem da interface;
 *  - ler não pede nada; gravar em HKCU não pede permissão; gravar em HKLM passa por UMA elevação (UAC) por vez;
 *  - configurações do plano de energia ATIVO vão pelo powercfg (na tomada), só GUIDs do catálogo e índices que o PC aceita;
 *  - serviços só aparecem se existirem no PC, e nenhum serviço de segurança, atualização, rede ou áudio está na lista;
 *  - todo valor anterior é guardado (inclusive "não existia") para a reversão pelo Diário;
 *  - o que reduz a segurança do PC (antivírus, integridade de memória, mitigações do processador, UAC, atualizações)
 *    fica na lista de recusados: aparece com o motivo, nunca é aplicado.
 */
const { DWORD_MAX, EVIDENCE, GROUPS, MAX_CHANGES } = require('./system-scan/base.cjs');
const {
  ELEVATED_LIMIT, ELEVATED_PRELUDE, REFUSED, catalogStats, createSystemScan, elevatedBody, elevatedSize,
  elevationChunks, interpret, mergePower, readScript, validateChange
} = require('./system-scan/validacao.cjs');
const { TWEAKS } = require('./system-scan/ajustes.cjs');

module.exports = { createSystemScan, TWEAKS, REFUSED, GROUPS, EVIDENCE, validateChange, elevatedBody, elevationChunks, elevatedSize, readScript, interpret, mergePower, catalogStats, DWORD_MAX, MAX_CHANGES, ELEVATED_PRELUDE, ELEVATED_LIMIT };
