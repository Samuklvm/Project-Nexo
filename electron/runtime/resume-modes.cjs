/*
 * Os modos do Cortex voltam depois de reiniciar (v0.11.17, item 7): liga o barramento (cortex:modos) ao state-persist e
 * faz a retomada na abertura.
 *
 * Regra: a memória do Cortex manda. Se ela guarda a escolha da pessoa (o normal), nada muda. Só quando a memória
 * voltou sem a escolha (foi refeita depois de um arquivo corrompido, por exemplo) os modos guardados aqui voltam:
 * permissão, "testar mesmo com o PC em uso" (emUso) e "Sem interrupções". O modo extremo NÃO volta sozinho: ele pede a
 * pessoa de novo (consentimento reforçado). A retomada é uma intenção idempotente: roda uma vez por modo guardado.
 */

const KEY = 'cortex.modos';

/** Os modos que importam para voltar, a partir do settings() do Cortex. */
function modosOf(settings, at) {
  const s = settings && typeof settings === 'object' ? settings : {};
  return {
    at,
    permission: ['observar', 'pedir', 'sozinho'].includes(s.permission) ? s.permission : 'observar',
    emUso: s.emUso === true,
    semInterrupcoes: Boolean(s.semInterrupcoes && s.semInterrupcoes.on === true),
    chosen: s.chosen === true
  };
}

/** O state-persist escuta os modos do Cortex no barramento (camada runtime, no fim da mão única). -> cancelar */
function bindModes({ bus, persist, log = () => {} }) {
  return bus.subscribe('runtime', 'cortex:modos', (modos) => {
    try { persist.save(KEY, modos); } catch (e) { log({ level: 'aviso', source: 'state-persist', message: `os modos não gravaram: ${String((e && e.message) || e).slice(0, 160)}` }); }
  });
}

/** O Cortex publica os modos (a cada mudança de configuração e na abertura). */
function publishModes(bus, settings, now = Date.now) {
  return bus.publisher('cortex').publish('cortex:modos', modosOf(settings, now()));
}

/** Ponto de retomada: grava os modos de agora numa transação, com o motivo (fechar, reiniciar, desligar). */
function checkpointModes({ persist, cortex, reason, now = Date.now }) {
  try { return persist.checkpoint(reason, [[KEY, modosOf(cortex.settings(), now())]]); } catch { return false; }
}

/**
 * Na abertura, depois do Cortex começar. -> { resumed: boolean, reason, settings? }
 */
async function resumeModes({ persist, cortex, log = () => {} }) {
  const saved = persist.load(KEY);
  const modos = saved && saved.value;
  if (!modos || modos.chosen !== true) return { resumed: false, reason: 'nada-guardado' };
  const cur = cortex.settings();
  if (cur && cur.ativo === false) return { resumed: false, reason: 'cortex-desligado' };
  if (cur && cur.chosen === true) return { resumed: false, reason: 'memoria-guarda' };
  const id = `retomar:${KEY}:${modos.at}`;
  const fresh = persist.intent(id, 'retomar-modos', modos);
  if (!fresh && !persist.pending().some((p) => p.id === id)) return { resumed: false, reason: 'ja-retomado' };
  const patch = { permission: modos.permission, ...(modos.permission !== 'observar' ? { emUso: modos.emUso } : {}) };
  const out = await cortex.setSettings(patch);
  if (!out || out.ok !== true) { log({ level: 'aviso', source: 'state-persist', message: `retomada dos modos recusada: ${(out && out.reason) || 'sem motivo'}` }); return { resumed: false, reason: 'recusado' }; }
  if (modos.semInterrupcoes) await cortex.setSettings({ semInterrupcoes: true });
  persist.done(id);
  log({ level: 'info', source: 'state-persist', message: `modos do Cortex retomados (${modos.permission}${modos.emUso ? ', em uso' : ''})` });
  return { resumed: true, reason: 'retomado', settings: cortex.settings() };
}

module.exports = { KEY, modosOf, bindModes, publishModes, checkpointModes, resumeModes };
