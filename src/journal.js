/*
 * Diário de alterações: registro auditável de tudo o que o Nexo alterou, com valor anterior e novo,
 * a autorização, a medição (se houver) e o resultado da reversão. Fica só neste computador.
 * O armazenamento é injetado para que o módulo seja testável fora do navegador.
 *
 * Schema v2 (0.11.18, item 22): cada entrada guarda também o valor anterior cru (`previousRawValue`, os bytes exatos,
 * em hex, para REG_BINARY como o MSI-X), o tipo dele no Registro (`previousRegType`), se a mudança pede reinício
 * (`requiresReboot`) e a diferença medida (`evidenceDelta`). Entradas v1 continuam válidas (os campos novos vêm nulos).
 * Desde a 0.11.21 uma entrada pode trazer `ganhos` medidos, e o que passa das 100 linhas vira conta (src/placar.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoJournal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { t } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  const Placar = typeof module === 'object' && module.exports ? require('./placar.js') : self.NexoPlacar;
  const MAX_ENTRIES = 100;
  const SCHEMA = 2;
  const REG_TYPES = ['REG_SZ', 'REG_EXPAND_SZ', 'REG_MULTI_SZ', 'REG_DWORD', 'REG_QWORD', 'REG_BINARY', 'REG_NONE', 'AUSENTE'];
  const RAW_MAX = 4096; // bytes: um valor de Registro maior que isso não é ajuste, não entra cru no Diário
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  /** Bytes (Uint8Array, Buffer, lista de números ou hex) → { enc: 'hex', data } para caber no JSON; null se inválido. */
  function rawFrom(value) {
    if (value == null) return null;
    if (typeof value === 'object' && value.enc === 'hex' && typeof value.data === 'string') value = value.data;
    let bytes;
    if (typeof value === 'string') {
      const hex = value.replace(/[\s,]/g, '');
      if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) return null;
      bytes = hex.match(/../g) || [];
      if (bytes.length > RAW_MAX) return null;
      return { enc: 'hex', data: bytes.join('').toLowerCase() };
    }
    if (typeof value.length !== 'number' || value.length > RAW_MAX) return null;
    bytes = Array.from(value, Number);
    if (!bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) return null;
    return { enc: 'hex', data: bytes.map((b) => b.toString(16).padStart(2, '0')).join('') };
  }
  /** O valor anterior cru de uma entrada, byte a byte (Uint8Array), ou null. */
  function rawBytes(entry) {
    const raw = entry && entry.previousRawValue;
    if (!raw || raw.enc !== 'hex' || typeof raw.data !== 'string') return null;
    return Uint8Array.from((raw.data.match(/../g) || []).map((h) => parseInt(h, 16)));
  }
  /** A diferença medida, em %, de um resultado de medição (deltaPct, delta ou change), ou null. */
  function deltaOf(measure) {
    const v = measure && [measure.deltaPct, measure.delta, measure.change].find((x) => typeof x === 'number' && Number.isFinite(x));
    return v === undefined ? null : Math.round(v * 10) / 10;
  }
  /** Lê uma entrada v1 ou v2 no formato v2 (sem reescrever o que está guardado). */
  const asV2 = (entry) => ({ previousRawValue: null, previousRegType: null, requiresReboot: false, evidenceDelta: null, ...entry, schema: entry.schema === SCHEMA ? SCHEMA : 1 });

  /** Cria o Diário de alterações (gravar, marcar revertida, listar), guardado no armazenamento local. */
  function create(storage) {
    const load = () => { const stored = storage.get(); return Array.isArray(stored) ? stored.filter((entry) => entry && typeof entry.id === 'string').map(asV2) : []; };
    const arquivo = () => storage.getArquivo?.() || null;
    const save = (entries) => {
      if (entries.length > MAX_ENTRIES) storage.setArquivo?.(Placar.somar(arquivo(), Placar.contar(entries.slice(0, -MAX_ENTRIES))));
      return storage.set(entries.slice(-MAX_ENTRIES));
    };

    /** status: applied | reverted | failed. `authorization` descreve como o usuário autorizou. */
    function record({ actionId, title, risk = 'baixo', reversible = false, before = null, after = null, detail = '', status = 'applied', authorization = t('cortex.diario.confirmacaoInterface'), riskSession = false, origem = '', previousRawValue = null, previousRegType = null, requiresReboot = null, evidenceDelta = null, ganhos = [], now = Date.now() }) {
      const entries = load();
      const reboot = requiresReboot === null ? Boolean(after && after.reboot && after.reboot !== 'nao') : requiresReboot === true;
      const entry = { id: newId(), schema: SCHEMA, at: now, actionId, title, risk, reversible: reversible === true || reversible === 'parcial' ? reversible : false, before, after, detail, status, authorization, riskSession: riskSession === true, ...(origem ? { origem } : {}), measure: null, revertedAt: null, revertNote: '',
        previousRawValue: rawFrom(previousRawValue), previousRegType: REG_TYPES.includes(previousRegType) ? previousRegType : null, requiresReboot: reboot, evidenceDelta: typeof evidenceDelta === 'number' && Number.isFinite(evidenceDelta) ? evidenceDelta : null, ganhos: Placar.ganhosLimpos(ganhos) };
      entries.push(entry);
      save(entries);
      return entry;
    }

    function update(id, patch) {
      const entries = load();
      const index = entries.findIndex((entry) => entry.id === id);
      if (index < 0) return null;
      entries[index] = { ...entries[index], ...patch };
      save(entries);
      return entries[index];
    }

    /**
     * 29.16/29.17: antes de reverter, compara o estado atual com o que o Nexo deixou.
     * `current` é o estado lido agora (ex.: { activeGuid }). Devolve { ok, conflict, reason }.
     */
    function canRevert(entry, current) {
      if (!entry || entry.status !== 'applied') return { ok: false, conflict: false, reason: t('cortex.diario.estaAlteracaoJaFoiRevertida') };
      if (entry.reversible !== true) return { ok: false, conflict: false, reason: t('cortex.diario.estaOperacaoNaoTemReversao') };
      if (entry.actionId === 'power-plan-switch') {
        if (!entry.before?.guid) return { ok: false, conflict: false, reason: t('cortex.diario.planoAnteriorNaoFoiGuardado') };
        if (current?.activeGuid && current.activeGuid !== entry.after?.guid) {
          return { ok: true, conflict: true, reason: current.activeName ? t('cortex.diario.planoMudou', { plano: current.activeName }) : t('cortex.diario.planoMudouOutro') };
        }
        return { ok: true, conflict: false, reason: '' };
      }
      if (entry.actionId === 'perf-log-users') {
        if (entry.after?.member !== true) return { ok: false, conflict: false, reason: t('cortex.diario.nexoNaoChegouAlterarGrupo') };
        if (current && current.member === false) return { ok: false, conflict: false, reason: t('cortex.diario.seuUsuarioJaNaoEsta') };
        return { ok: true, conflict: false, reason: '' };
      }
      if (entry.actionId === 'registry-tweak') {
        if (!entry.before?.id || !Array.isArray(entry.before.values)) return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        const changed = Array.isArray(current?.values) && JSON.stringify(current.values) !== JSON.stringify(entry.after?.values);
        return { ok: true, conflict: changed, reason: changed ? t('cortex.diario.esseAjusteMudouNovoDepois') : '' };
      }
      if (entry.actionId === 'silencio') return { ok: true, conflict: false, reason: '' }; // reverter é desligar
      if (['microfone', 'tela-hz'].includes(entry.actionId)) {
        if (!entry.before?.id) return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        return { ok: true, conflict: false, reason: '' };
      }
      if (entry.actionId === 'rede-linux') {
        if (!entry.before?.item) return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        return { ok: true, conflict: false, reason: '' }; // o que outro programa pôs no lugar, a casca não toca
      }
      if (entry.actionId === 'lab-linux') {
        if (!Array.isArray(entry.before?.itens) || !entry.before.itens.length) return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        return { ok: true, conflict: false, reason: '' }; // quem confere se mudou é o processo principal, na hora
      }
      if (entry.actionId === 'opt-run') {
        // Os valores anteriores ficam no processo principal (registro das otimizações); aqui só o id da otimização.
        if (!entry.before?.runId) return { ok: false, conflict: false, reason: t('cortex.diario.otimizacaoNaoFoiGuardada') };
        return { ok: true, conflict: false, reason: '' };
      }
      if (entry.actionId === 'opt-irq') {
        // Quem devolve é o serviço de ajustes, com a volta que o processo principal guardou; os bytes daqui são para a pessoa ver.
        if (!entry.before?.runId || !entry.before.recordId) return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        return { ok: true, conflict: false, reason: '' };
      }
      if (['net-dns', 'net-mtu', 'net-ipv4-prefer', 'net-proxy-off', 'net-autodetect-off'].includes(entry.actionId)) {
        if (!entry.before || typeof entry.before !== 'object') return { ok: false, conflict: false, reason: t('cortex.diario.valorAnteriorNaoFoiGuardado') };
        return { ok: true, conflict: false, reason: '' };
      }
      return { ok: false, conflict: false, reason: t('cortex.diario.naoHaReversaoAutomaticaEsta') };
    }

    /** Uma linha por placa que passou a chamar o processador de outro jeito, com o valor cru de antes (item 16 da 0.11.21). */
    function recordPlacas(runId, records, authorization) {
      for (const { id, title, risk, antes } of records) {
        const cru = antes.previousRawValue;
        record({ actionId: 'opt-irq', title, risk, reversible: true, riskSession: true, requiresReboot: true, authorization, before: { runId, recordId: id }, ...antes,
          detail: antes.previousRegType === 'AUSENTE' ? t('cortex.diario.placaSemValor') : t('cortex.diario.placaMudou', { antes: `${antes.previousRegType} ${cru}` }) });
      }
    }
    /** Os registros `ids` da otimização voltaram por outro caminho (todos, sem `ids`): as linhas das placas saem do "valendo". */
    function placasVoltaram(runId, ids, note) {
      const minhas = load().filter((e) => e.actionId === 'opt-irq' && e.status === 'applied' && e.before?.runId === runId && (!ids || ids.includes(e.before.recordId)));
      for (const { id } of minhas) update(id, { status: 'reverted', revertedAt: Date.now(), revertNote: note });
      return minhas.length;
    }

    return {
      record, recordPlacas, placasVoltaram, update, canRevert, arquivo,
      list: (limit = MAX_ENTRIES) => load().slice(-limit).reverse(),
      get: (id) => load().find((entry) => entry.id === id) || null,
      attachMeasurement: (id, measure) => update(id, { measure, evidenceDelta: deltaOf(measure) }),
      rawBytes,
      markReverted: (id, note = '', now = Date.now()) => update(id, { status: 'reverted', revertedAt: now, revertNote: note }),
      clear: () => { storage.setArquivo?.(null); return save([]); }
    };
  }

  return { create, MAX_ENTRIES, SCHEMA, REG_TYPES, rawFrom, rawBytes, deltaOf };
});
