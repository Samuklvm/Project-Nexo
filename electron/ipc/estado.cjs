/*
 * Processo principal · estado pós-boot (0.11.17, item 7): o barramento tipado de mão única e o state.db que guarda os
 * modos do Cortex (permissão, "testar mesmo em uso", "Sem interrupções") para voltarem depois de reiniciar.
 *
 * Abre o state.db só quando o Cortex começa (nunca segura a abertura do app); sem SQLite, tudo vira não-faz-nada e o
 * Cortex segue com a memória dele, que continua mandando. O modo extremo nunca volta sozinho.
 */
const { app } = require('electron');
const path = require('path');
const { createEventBus } = require('../runtime/event-bus.cjs');
const { createStatePersist } = require('../runtime/state-persist.cjs');
const { bindModes, publishModes, checkpointModes, resumeModes } = require('../runtime/resume-modes.cjs');

module.exports = function instalar(nx) {
  const { errorLog } = nx;
  const log = (entry) => { try { errorLog.record({ source: 'principal', level: entry.level || 'aviso', message: `${entry.source || 'estado'}: ${String(entry.message || '').slice(0, 300)}`, context: { etapa: 'estado' } }); } catch { /* registro indisponível */ } };
  const bus = createEventBus({ log });
  let persist = null;
  const cancelar = [];

  /** Abre o state.db (uma vez) e liga quem escuta: os modos do Cortex e o pedido de ponto de retomada da tela. */
  function abrirEstado() {
    if (persist) return persist;
    persist = createStatePersist({ file: path.join(app.getPath('userData'), 'state.db') });
    if (!persist.ok) log({ source: 'state-persist', message: `o state.db não abriu (${persist.error || 'sem motivo'}); os modos ficam só na memória do Cortex` });
    cancelar.push(bindModes({ bus, persist, log }));
    cancelar.push(bus.subscribe('runtime', 'ui:checkpoint', (p) => { pontoDeRetomada(p.motivo); }));
    return persist;
  }
  /** O Cortex publica os modos de agora (na abertura e a cada mudança de configuração). */
  function publicarModos(settings) {
    try { if (persist && nx.cortex) publishModes(bus, settings || nx.cortex.settings()); } catch (e) { log({ source: 'barramento', message: String((e && e.message) || e) }); }
  }
  /** Depois do Cortex começar: a memória dele manda; só sem a escolha guardada os modos do state.db voltam. */
  async function retomarModos() {
    abrirEstado();
    let out = { resumed: false, reason: 'erro' };
    try { out = await resumeModes({ persist, cortex: nx.cortex, log }); } catch (e) { log({ source: 'state-persist', message: `retomada falhou: ${String((e && e.message) || e)}` }); }
    publicarModos();
    return out;
  }
  /** Grava os modos numa transação com o motivo (fechar, reiniciar, desligar). Sem state.db aberto, não faz nada. */
  function pontoDeRetomada(motivo) {
    if (!persist || !persist.ok || !nx.cortex) return false;
    return checkpointModes({ persist, cortex: nx.cortex, reason: String(motivo || 'fechar').slice(0, 60) });
  }
  function fecharEstado() {
    while (cancelar.length) { try { cancelar.pop()(); } catch { /* já cancelado */ } }
    try { persist?.close(); } catch { /* o WAL termina na próxima abertura */ }
    persist = null;
  }
  Object.assign(nx, { bus, abrirEstado, publicarModos, retomarModos, pontoDeRetomada, fecharEstado });
};
