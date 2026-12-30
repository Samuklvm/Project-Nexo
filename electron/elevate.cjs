/*
 * ÚNICO ponto do Nexo que pede elevação (UAC). Ninguém contorna o UAC: o Windows mostra a janela e a pessoa decide.
 *  - Só tarefas com nome na lista TASKS podem ser elevadas, e o corpo de cada uma é montado aqui, a partir de dados validados.
 *  - O script vai por -EncodedCommand (nada de .ps1 gravado em pasta do usuário que outro programa poderia trocar
 *    entre a gravação e a elevação). Script comprido demais para a linha de comando vai num arquivo com o SHA-256 dentro do
 *    -EncodedCommand: o administrador lê o arquivo uma vez, confere e roda o que leu; trocado, não roda.
 *  - A resposta volta por um arquivo JSON em userData; se a pessoa recusar o UAC, devolve { declined: true }.
 */
const {
  LINUX_TOOLS, OPTIMIZER_LIMIT, PAWNIO, SENSOR_SERVICE, TASKS, TIMEOUTS, TOOLS, createElevator, encode,
  linuxPrivileged, netDnsBody, netIpv6Body, netMtuBody, netResetBody, optimizerBatchBody, sensorServiceBody, toolLauncher
} = require('./elevate/servicos-e-ajustes.cjs');
const {
  SID_PERF_LOG_USERS, USER_SID, driverInstallBody, perfLogUsersBody, psQuote, restorePointBody, restorePointCore
} = require('./elevate/drivers-e-restauracao.cjs');

module.exports = { driverInstallBody, TIMEOUTS, optimizerBatchBody, OPTIMIZER_LIMIT, restorePointCore, netDnsBody, netIpv6Body, netMtuBody, netResetBody, PAWNIO, SENSOR_SERVICE, sensorServiceBody, createElevator, toolLauncher, TOOLS, linuxPrivileged, LINUX_TOOLS, restorePointBody, perfLogUsersBody, TASKS, SID_PERF_LOG_USERS, USER_SID, psQuote, encode };
