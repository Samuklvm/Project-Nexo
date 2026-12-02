'use strict';
/*
 * O "parar" do defrag do Cortex (n2-2). Matar o defrag.exe não cancela o serviço defragsvc, então o corte pede
 * `sc stop defragsvc`. Só que o serviço é um só: se a pessoa (pela sala ou pelo "Otimizar unidades" do Windows) ou a
 * manutenção agendada do Windows estiver otimizando também, parar o serviço cortaria o trabalho dela. Por isso, logo
 * antes de disparar, confere que o único defrag rodando é o que o Cortex começou (pid e hora de início gravados no
 * spawn; o mesmo pid com outro início é um pid reusado) e que a pessoa não começou nada pela sala. Na dúvida (leitura
 * que falha), não para: a espera do Cortex (teto de 30 min) cobre o resto.
 */

/** Tolerância entre a hora do spawn (Node) e a StartTime que o Windows informa para o mesmo processo. */
const OWN_START_TOLERANCE_MS = 10000;

/** Saída do PowerShell (ConvertTo-Json de defrag/dfrgui) → [{ pid, name, start }]. Vazio é lista vazia; lixo lança. */
function parseDefragList(stdout) {
  const text = String(stdout == null ? '' : stdout).trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.filter((p) => p && typeof p === 'object').map((p) => ({ pid: Number(p.pid), name: String(p.name || ''), start: Number(p.start) }));
}

function isOwn(p, own) {
  return /^defrag$/i.test(p.name) && p.pid === own.pid && Number.isFinite(p.start) && Math.abs(p.start - own.startedAt) <= OWN_START_TOLERANCE_MS;
}

/**
 * deps: personRunning() (a sala está rodando uma otimização da pessoa), listDefrag() (async, [{ pid, name, start }]
 * de defrag e dfrgui), stop() (async, o `sc stop defragsvc`).
 */
function createStopDefrag({ personRunning, listDefrag, stop }) {
  return async function stopDefrag(own) {
    if (!own || !Number.isInteger(own.pid) || !Number.isFinite(own.startedAt)) return { stopped: false, motivo: 'sem-processo' };
    if (personRunning()) return { stopped: false, motivo: 'pessoa' };
    let list;
    try { list = await listDefrag(); } catch (_) { return { stopped: false, motivo: 'leitura' }; }
    if (!Array.isArray(list)) return { stopped: false, motivo: 'leitura' };
    if (list.some((p) => !isOwn(p, own))) return { stopped: false, motivo: 'outro' };
    if (personRunning()) return { stopped: false, motivo: 'pessoa' }; // de novo, logo antes de disparar
    await stop();
    return { stopped: true };
  };
}

module.exports = { createStopDefrag, parseDefragList, OWN_START_TOLERANCE_MS };
