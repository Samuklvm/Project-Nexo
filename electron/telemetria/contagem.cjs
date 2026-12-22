/*
 * A contagem de uso ("este PC abriu hoje" e o "+1 desligou"), separada da telemetria: outro código, outro envelope.
 * O estado é o do cloud.json (electron/cloud.cjs é quem lê e grava).
 */
'use strict';
const crypto = require('node:crypto');

/** Código do PC: SHA-256("nexo-pc-v1|" + id do sistema), 64 hex. O instalador (installer/count.ps1) faz a mesma conta. */
const pcCodeFrom = (id) => crypto.createHash('sha256').update(`nexo-pc-v1|${String(id).trim().toLowerCase()}`, 'utf8').digest('hex');
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

function createContagem({ load, save, request, ingest, base, inflight, version, platform, now, machineId, state }) {
  /** O "+1 desligou" pendente (sem código nenhum). */
  async function sendOptout() {
    if (!state().optoutPending || !base) return { skipped: true };
    if (ingest) {
      state().optoutId ||= crypto.randomUUID(); // o mesmo id até dar certo: tentar de novo não conta duas vezes
      await ingest.direto({ kind: 'optout', origem: 'app' }, { id: state().optoutId, version, platform });
    } else await request('POST', '/v1/optout', { auth: false, body: { origem: 'app' } });
    state().optoutId = null;
    state().optoutPending = false;
    state().lastOptoutDay = dayOf(now());
    await save().catch(() => {});
    return { sent: true };
  }

  /**
   * Código do PC: do identificador do sistema. Sem ele, só no Linux (sem machine-id) usa um código reserva aleatório
   * guardado nos dados do app; no Windows o MachineGuid sempre existe, então uma falha de leitura (reg.exe lento na
   * hora do login) devolve null e o dia é tentado de novo depois, sem inventar um segundo PC.
   */
  let pcCache = null;
  async function pcCode() {
    if (pcCache) return pcCache;
    await load();
    const id = await Promise.resolve(machineId()).catch(() => null);
    if (typeof id === 'string' && id.trim()) pcCache = pcCodeFrom(id);
    else if (platform === 'win32') return null;
    else {
      if (!/^[0-9a-f]{64}$/.test(String(state().pcFallback || ''))) { state().pcFallback = crypto.randomBytes(32).toString('hex'); await save().catch(() => {}); }
      pcCache = state().pcFallback;
    }
    return pcCache;
  }

  /**
   * Sinal de vida do dia: no máximo um por dia (UTC), só com a contagem ligada. Também manda o "+1 desligou" que ficou
   * pendente. Falha de rede não vira erro no registro: tenta de novo na próxima vez.
   */
  function sendPulse() {
    if (inflight.has('pulse')) return inflight.get('pulse');
    const run = (async () => {
      await load();
      if (state().optoutPending) await sendOptout().catch(() => {});
      if (!state().count) return { skipped: true, off: true };
      if (!base) return { skipped: true };
      const day = dayOf(now());
      if (state().lastPulseDay === day) return { skipped: true, already: true };
      const pc = await pcCode();
      if (!pc) return { skipped: true, failed: true };
      // A pessoa pode ter desligado a contagem enquanto o código do PC era lido: confere de novo antes de mandar.
      if (!state().count) return { skipped: true, off: true };
      try {
        if (ingest) await ingest.direto({ kind: 'pulse', pc }, { id: crypto.randomUUID(), version, platform });
        else await request('POST', '/v1/pulse', { auth: false, body: { pc, version, platform } });
      }
      catch (error) { state().countProblem = { at: now(), message: String(error?.message || error).slice(0, 160) }; await save().catch(() => {}); return { skipped: true, failed: true, ...(error?.status ? { status: error.status } : {}) }; }
      state().lastPulseDay = day;
      state().countProblem = null;
      await save().catch(() => {});
      return { sent: true };
    })().finally(() => inflight.delete('pulse'));
    inflight.set('pulse', run);
    return run;
  }

  return { sendOptout, sendPulse, pcCode };
}

module.exports = { createContagem, pcCodeFrom };
