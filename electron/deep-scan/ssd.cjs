/*
 * O caminho do SSD até os jogos (v0.11.20, item 66), pelo coletor do Nexo (sensor-host: CaminhoDoSsd.cs e FilaDoSsd.cs). Só Windows.
 *
 *   doColetor(stdout) → { volumes, fila, jogo } | null
 *     volumes  [{ letra, nvme, livre, driver, motivo }]; livre: true (o atalho vale), false (algo impede) ou null (o Windows não tem ou não disse)
 *     fila     [{ juntas, porSegundo, meio, pior }] em leituras de 4 KB, tempos em µs; null sem medida
 *     jogo     { mbs, pior }: 32 blocos de 64 KB ao mesmo tempo, o jeito de ler do DirectStorage
 */
'use strict';

const NVME = 17; // STORAGE_BUS_TYPE
const NAO_ACEITA = new Set([495, 506]); // ERROR_BYPASSIO: criptografia do volume e driver sem suporte
const DE_ARQUIVO = /^(ntfs|refs)\.sys$/i; // quem fala é o sistema de arquivos, sobre o arquivo perguntado: não diz nada do caminho até o SSD
const DE_JOGO = 65536;

const texto = (valor, max) => (typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, max) : null);

function volume(v) {
  let livre = null;
  if (DE_ARQUIVO.test(v.driver)) return { letra: v.letra, nvme: v.barramento === NVME, livre, driver: null, motivo: null };
  if (NAO_ACEITA.has(v.erro)) livre = false;
  else if (v.erro === null && Number.isInteger(v.estado)) livre = v.estado === 0;
  return { letra: v.letra, nvme: v.barramento === NVME, livre, driver: texto(v.driver, 40), motivo: texto(v.motivo, 140) };
}

function doColetor(stdout) {
  let r;
  try { r = JSON.parse(String(stdout)); } catch { return null; }
  if (!Array.isArray(r?.volumes)) return null;
  const pontos = (Array.isArray(r.fila) ? r.fila : []).filter((p) => p.porSegundo > 0 && p.pior > 0);
  const fila = pontos.filter((p) => p.bloco < DE_JOGO).map((p) => ({ juntas: p.fila, porSegundo: Math.round(p.porSegundo), meio: Math.round(p.meio), pior: Math.round(p.pior) }));
  const grande = pontos.find((p) => p.bloco === DE_JOGO);
  return {
    volumes: r.volumes.filter((v) => /^[A-Z]$/i.test(v?.letra)).map(volume), fila: fila.length ? fila : null,
    jogo: grande ? { mbs: Math.round(grande.porSegundo * DE_JOGO / 1e6), pior: Math.round(grande.pior) } : null
  };
}

module.exports = { doColetor };
